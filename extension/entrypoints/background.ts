import {
  checkCandidateDuplicate,
  fetchBoardAdapter,
  fetchJobBoardPayload,
  fetchJobsForCapture,
  issueCaptureSessionToken,
  postFillTelemetry,
  postStatusUpdate,
  submitCandidateCapture,
} from '../lib/apiClient';
import { isSafeNavigationUrl, isTrustedAtsOrigin, validateAtsMessage } from '../lib/messaging';
import {
  loadActiveSession,
  loadLastAtsBaseUrl,
  patchActiveSession,
  saveActiveSession,
  saveLastAtsBaseUrl,
} from '../lib/storage';
import type { ActivePostingSession, ContentToBackgroundMessage } from '../lib/types';

function isTokenExpired(session: ActivePostingSession): boolean {
  const expiresMs = Date.parse(session.tokenExpiresAt);
  return !Number.isFinite(expiresMs) || Date.now() >= expiresMs;
}

async function syncStatusToAts(session: ActivePostingSession): Promise<void> {
  try {
    await postStatusUpdate({
      baseUrl: session.atsBaseUrl,
      jobId: session.jobId,
      boardId: session.boardId,
      runId: session.runId,
      token: session.extensionToken,
      status: session.status,
      adapterVersion: session.adapterVersion,
      filledFields: session.filledFields,
      unfilledFields: session.unfilledFields,
      publishedUrl: session.publishedUrl,
      errorMessage: session.errorMessage,
    });
  } catch (err) {
    console.warn('[AiQod Background] Unable to sync status to ATS:', err);
  }
}

async function sendTabMessageWithRetry(tabId: number, payload: unknown, attempts = 3): Promise<void> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      await chrome.tabs.sendMessage(tabId, payload);
      return;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Could not reach job board content script.');
}

async function runFillOnTab(session: ActivePostingSession, tabId: number): Promise<void> {
  if (isTokenExpired(session)) {
    const expired = await patchActiveSession({
      status: 'failed',
      errorMessage: 'Extension session token expired. Launch a fresh run from the ATS.',
    });
    if (expired) await syncStatusToAts(expired);
    return;
  }

  const adapter = await fetchBoardAdapter(session.atsBaseUrl, session.boardId);
  const payload = await fetchJobBoardPayload(
    session.atsBaseUrl,
    session.jobId,
    session.boardId,
    session.extensionToken
  );

  const updated = await patchActiveSession({
    status: 'filling_details',
    adapterVersion: payload.adapterVersion,
    targetTabId: tabId,
  });
  if (updated) await syncStatusToAts(updated);

  await sendTabMessageWithRetry(tabId, {
    type: 'EXT_EXECUTE_FILL',
    runId: session.runId,
    adapter,
    mappedValues: payload.mappedValues,
  });
}

function resolveSenderOrigin(sender: chrome.runtime.MessageSender): string | undefined {
  if (sender.origin) return sender.origin;
  if (sender.tab?.url) {
    try {
      return new URL(sender.tab.url).origin;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export default defineBackground(() => {
  // Recover interrupted MV3 session state on service worker startup
  void (async () => {
    const recovered = await loadActiveSession();
    if (!recovered) return;

    if (recovered.status !== 'published' && recovered.status !== 'failed' && isTokenExpired(recovered)) {
      const expired = await patchActiveSession({
        status: 'failed',
        errorMessage: 'Extension session token expired while idle. Start a fresh run from ATS.',
      });
      if (expired) await syncStatusToAts(expired);
      return;
    }

    if (recovered.targetTabId !== null) {
      try {
        await chrome.tabs.get(recovered.targetTabId);
      } catch {
        if (recovered.status !== 'published' && recovered.status !== 'failed') {
          const failed = await patchActiveSession({
            status: 'failed',
            errorMessage: 'Target job board tab was closed before posting finished.',
          });
          if (failed) await syncStatusToAts(failed);
        }
      }
    }
  })();

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status !== 'complete') return;
    void (async () => {
      const session = await loadActiveSession();
      if (!session || session.targetTabId !== tabId) return;

      if (session.status === 'opening_board' || session.status === 'waiting_for_login') {
        try {
          await runFillOnTab(session, tabId);
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Failed to coordinate board fill.';
          const failed = await patchActiveSession({ status: 'failed', errorMessage: message });
          if (failed) await syncStatusToAts(failed);
        }
      }
    })();
  });

  chrome.tabs.onRemoved.addListener((closedTabId) => {
    void (async () => {
      const session = await loadActiveSession();
      if (!session || session.targetTabId !== closedTabId) return;
      if (session.status !== 'published' && session.status !== 'failed') {
        const failed = await patchActiveSession({
          status: 'failed',
          errorMessage: 'The job board tab was closed before publishing was completed.',
        });
        if (failed) await syncStatusToAts(failed);
      }
    })();
  });

  const handleAtsRequest = async (
    rawMessage: unknown,
    senderOrigin: string | undefined
  ): Promise<Record<string, unknown>> => {
    if (!senderOrigin || !isTrustedAtsOrigin(senderOrigin)) {
      return { ok: false, error: 'Untrusted ATS origin.' };
    }

    const msg = validateAtsMessage(rawMessage);
    if (!msg) {
      return { ok: false, error: 'Invalid ATS message payload.' };
    }

    if (msg.type === 'ATS_PING') {
      if (msg.atsBaseUrl && isTrustedAtsOrigin(msg.atsBaseUrl)) {
        await saveLastAtsBaseUrl(new URL(msg.atsBaseUrl).origin);
      } else {
        await saveLastAtsBaseUrl(senderOrigin);
      }
      const active = await loadActiveSession();
      return { ok: true, type: 'EXT_PONG', version: '0.2.0', activeSession: active };
    }

    if (msg.type === 'ATS_CHECK_BOARD_SESSION') {
      const adapter = (await fetchBoardAdapter(msg.atsBaseUrl, msg.boardId)) as {
        postUrl?: string;
      };
      const targetUrl = adapter.postUrl?.startsWith('/')
        ? `${new URL(msg.atsBaseUrl).origin}${adapter.postUrl}`
        : adapter.postUrl || '';
      if (targetUrl) {
        if (!isSafeNavigationUrl(targetUrl, msg.atsBaseUrl)) {
          return { ok: false, error: 'Blocked unsafe target board URL.' };
        }
        await chrome.tabs.create({ url: targetUrl, active: true });
      }
      return { ok: true, boardId: msg.boardId, openedUrl: targetUrl };
    }

    if (msg.type === 'ATS_RESUME_AFTER_LOGIN') {
      const session = await loadActiveSession();
      if (!session || session.runId !== msg.runId || session.targetTabId === null) {
        return { ok: false, error: 'No active session found to resume.' };
      }
      await runFillOnTab(session, session.targetTabId);
      return { ok: true };
    }

    // ATS_START_POSTING
    if (!isTrustedAtsOrigin(new URL(msg.atsBaseUrl).origin)) {
      return { ok: false, error: 'Untrusted ATS base URL.' };
    }

    const adapter = (await fetchBoardAdapter(msg.atsBaseUrl, msg.boardId)) as {
      displayName?: string;
      version?: string;
      postUrl?: string;
    };

    const targetUrl = adapter.postUrl?.startsWith('/')
      ? `${new URL(msg.atsBaseUrl).origin}${adapter.postUrl}`
      : adapter.postUrl || '';

    if (!targetUrl || !isSafeNavigationUrl(targetUrl, msg.atsBaseUrl)) {
      return { ok: false, error: 'Invalid or unsafe target job board URL.' };
    }

    const initialSession: ActivePostingSession = {
      runId: msg.runId,
      jobId: msg.jobId,
      jobTitle: msg.jobTitle,
      boardId: msg.boardId,
      boardName: adapter.displayName || msg.boardId,
      adapterVersion: adapter.version || '1.0.0',
      atsBaseUrl: new URL(msg.atsBaseUrl).origin,
      extensionToken: msg.extensionToken,
      tokenExpiresAt: msg.tokenExpiresAt,
      targetTabId: null,
      status: 'opening_board',
      filledFields: [],
      unfilledFields: [],
      publishedUrl: null,
      errorMessage: null,
      updatedAt: new Date().toISOString(),
    };

    await saveLastAtsBaseUrl(initialSession.atsBaseUrl);
    await saveActiveSession(initialSession);
    await syncStatusToAts(initialSession);

    const tab = await chrome.tabs.create({ url: targetUrl, active: true });
    if (tab.id !== undefined) {
      await patchActiveSession({ targetTabId: tab.id });
    }

    return { ok: true, runId: msg.runId, tabId: tab.id ?? null };
  };

  chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    void handleAtsRequest(message, resolveSenderOrigin(sender))
      .then(sendResponse)
      .catch((err) => {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Unexpected error.' });
      });
    return true;
  });

  chrome.runtime.onMessage.addListener((message: ContentToBackgroundMessage | unknown, sender, sendResponse) => {
    if (sender.id && sender.id !== chrome.runtime.id) {
      sendResponse({ ok: false, error: 'Unauthorized extension sender.' });
      return false;
    }

    const raw = message as Record<string, unknown>;

    // Relay from ATS content-script bridge or Popup retry triggers
    if (raw && typeof raw.type === 'string' && raw.type.startsWith('ATS_')) {
      void handleAtsRequest(raw, resolveSenderOrigin(sender))
        .then(sendResponse)
        .catch((err) => {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Unexpected error.' });
        });
      return true;
    }

    if (raw && raw.type === 'POPUP_RETRY_FILL') {
      void (async () => {
        const session = await loadActiveSession();
        if (!session || session.targetTabId === null) {
          sendResponse({ ok: false, error: 'No active job board tab to retry.' });
          return;
        }
        await runFillOnTab(session, session.targetTabId);
        sendResponse({ ok: true });
      })().catch((err) => {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Retry failed.' });
      });
      return true;
    }

    if (raw && raw.type === 'POPUP_TRIGGER_CAPTURE') {
      void (async () => {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!activeTab?.id) {
          sendResponse({ ok: false, error: 'No active browser tab found.' });
          return;
        }
        await sendTabMessageWithRetry(activeTab.id, { type: 'EXT_OPEN_CAPTURE_PREVIEW' }, 2);
        sendResponse({ ok: true });
      })().catch((err) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Active page is not a supported candidate profile.',
        });
      });
      return true;
    }

    if (raw && raw.type === 'CONTENT_REQUEST_CAPTURE_INIT') {
      void (async () => {
        const baseUrl = (await loadLastAtsBaseUrl()) || 'http://localhost:3000';
        const jobs = await fetchJobsForCapture(baseUrl);
        const msg = raw as Extract<ContentToBackgroundMessage, { type: 'CONTENT_REQUEST_CAPTURE_INIT' }>;
        const duplicate = msg.candidate
          ? await checkCandidateDuplicate(baseUrl, msg.candidate).catch(() => null)
          : null;
        sendResponse({ ok: true, atsBaseUrl: baseUrl, jobs, duplicate });
      })().catch((err) => {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Could not reach ATS backend.' });
      });
      return true;
    }

    if (raw && raw.type === 'CONTENT_CHECK_DUPLICATE') {
      void (async () => {
        const baseUrl = (await loadLastAtsBaseUrl()) || 'http://localhost:3000';
        const msg = raw as Extract<ContentToBackgroundMessage, { type: 'CONTENT_CHECK_DUPLICATE' }>;
        const duplicate = await checkCandidateDuplicate(baseUrl, msg.candidate);
        sendResponse({ ok: true, duplicate });
      })().catch((err) => {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Duplicate check failed.' });
      });
      return true;
    }

    if (raw && raw.type === 'CONTENT_SAVE_CANDIDATE') {
      void (async () => {
        const baseUrl = (await loadLastAtsBaseUrl()) || 'http://localhost:3000';
        const msg = raw as Extract<ContentToBackgroundMessage, { type: 'CONTENT_SAVE_CANDIDATE' }>;
        const { token } = await issueCaptureSessionToken(baseUrl);
        const { status, body } = await submitCandidateCapture(baseUrl, token, msg.payload);
        sendResponse({
          ok: status >= 200 && status < 300,
          status,
          ...body,
        });
      })().catch((err) => {
        sendResponse({ ok: false, status: 500, error: err instanceof Error ? err.message : 'Candidate save failed.' });
      });
      return true;
    }

    void (async () => {
      const session = await loadActiveSession();
      if (!session || !raw || typeof raw.type !== 'string') {
        sendResponse({ ok: false });
        return;
      }

      if (raw.type === 'CONTENT_LOGIN_REQUIRED') {
        const updated = await patchActiveSession({ status: 'waiting_for_login', errorMessage: null });
        if (updated) await syncStatusToAts(updated);
      } else if (raw.type === 'CONTENT_FILL_RESULT') {
        const msg = raw as Extract<ContentToBackgroundMessage, { type: 'CONTENT_FILL_RESULT' }>;
        const requiresManual = msg.unfilledFields.some((f) => f.required);
        const updated = await patchActiveSession({
          status: requiresManual ? 'requires_manual_action' : 'ready_for_review',
          filledFields: msg.filledFields,
          unfilledFields: msg.unfilledFields,
          errorMessage: null,
        });
        if (updated) {
          await syncStatusToAts(updated);
          await postFillTelemetry({
            baseUrl: updated.atsBaseUrl,
            token: updated.extensionToken,
            runId: updated.runId,
            boardId: updated.boardId,
            adapterVersion: updated.adapterVersion,
            totalFields: msg.totalFields,
            filledCount: msg.filledFields.length,
            failedFields: msg.unfilledFields.map((u) => ({
              boardFieldId: u.boardFieldId,
              reason: u.reason,
            })),
            durationMs: msg.durationMs,
          }).catch(() => undefined);
        }
      } else if (raw.type === 'CONTENT_PUBLISHED') {
        const msg = raw as Extract<ContentToBackgroundMessage, { type: 'CONTENT_PUBLISHED' }>;
        const updated = await patchActiveSession({
          status: 'published',
          publishedUrl: msg.publishedUrl,
          errorMessage: null,
        });
        if (updated) await syncStatusToAts(updated);
      } else if (raw.type === 'CONTENT_PUBLISH_UNCERTAIN') {
        const msg = raw as Extract<ContentToBackgroundMessage, { type: 'CONTENT_PUBLISH_UNCERTAIN' }>;
        const updated = await patchActiveSession({
          status: 'requires_manual_action',
          errorMessage: msg.reason,
        });
        if (updated) await syncStatusToAts(updated);
      } else if (raw.type === 'CONTENT_ERROR') {
        const msg = raw as Extract<ContentToBackgroundMessage, { type: 'CONTENT_ERROR' }>;
        const updated = await patchActiveSession({
          status: 'failed',
          errorMessage: msg.errorMessage,
        });
        if (updated) await syncStatusToAts(updated);
      }

      sendResponse({ ok: true });
    })();

    return true;
  });
});
