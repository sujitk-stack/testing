import {
  extractCandidateFromDocument,
  isSupportedCandidateProfilePage,
} from '../../src/shared/candidateExtractors';
import {
  detectLoginState,
  detectPublishSuccess,
  fillFormWithAdapter,
  waitForFormReady,
} from '../../src/shared/formFiller';
import { CANDIDATE_STAGES, type BoardAdapterConfig, type DuplicateCheckResult } from '../../src/shared/types';
import { isTrustedAtsOrigin } from '../lib/messaging';
import type { BackgroundToContentMessage } from '../lib/types';

let activePublishObserver: MutationObserver | null = null;

function stopPublishObserver(): void {
  if (activePublishObserver) {
    activePublishObserver.disconnect();
    activePublishObserver = null;
  }
}

function observeManualPublish(runId: string, adapter: BoardAdapterConfig): void {
  stopPublishObserver();

  const reportOutcome = (result: ReturnType<typeof detectPublishSuccess>): boolean => {
    if (result.published) {
      stopPublishObserver();
      void chrome.runtime.sendMessage({
        type: 'CONTENT_PUBLISHED',
        runId,
        publishedUrl: result.publishedUrl,
      });
      return true;
    }
    if (result.ambiguous) {
      stopPublishObserver();
      void chrome.runtime.sendMessage({
        type: 'CONTENT_PUBLISH_UNCERTAIN',
        runId,
        reason: result.reason || 'Published confirmation could not be verified automatically.',
      });
      return true;
    }
    return false;
  };

  if (reportOutcome(detectPublishSuccess(document, adapter))) {
    return;
  }

  if (!document.body) return;
  activePublishObserver = new MutationObserver(() => {
    reportOutcome(detectPublishSuccess(document, adapter));
  });

  activePublishObserver.observe(document.body, { childList: true, subtree: true, attributes: true });
}

function createStyledEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Partial<CSSStyleDeclaration>,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  Object.assign(el.style, styles);
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

async function openCandidateCaptureModal(): Promise<void> {
  const existing = document.getElementById('aiqod-capture-overlay');
  if (existing) existing.remove();

  const draft = extractCandidateFromDocument(document, window.location.href);

  const overlay = createStyledEl('div', {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483647',
    background: 'rgba(15, 23, 42, 0.55)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
    fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  });
  overlay.id = 'aiqod-capture-overlay';

  const card = createStyledEl('div', {
    width: '100%',
    maxWidth: '520px',
    maxHeight: '90vh',
    overflowY: 'auto',
    background: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #cbd5e1',
    boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
    padding: '20px',
    color: '#0f172a',
  });

  const header = createStyledEl('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid #e2e8f0',
    paddingBottom: '12px',
    marginBottom: '14px',
  });
  const title = createStyledEl('div', { fontSize: '16px', fontWeight: '700' }, 'Save Candidate to AiQod ATS');
  const closeBtn = createStyledEl(
    'button',
    {
      border: '1px solid #cbd5e1',
      background: '#fff',
      borderRadius: '6px',
      padding: '4px 10px',
      cursor: 'pointer',
      fontSize: '12px',
    },
    'Close'
  );
  closeBtn.type = 'button';
  closeBtn.onclick = () => overlay.remove();
  header.append(title, closeBtn);
  card.appendChild(header);

  if (draft.policyNote) {
    const notice = createStyledEl(
      'div',
      {
        fontSize: '12px',
        background: '#eef2ff',
        border: '1px solid #c7d2fe',
        borderRadius: '8px',
        padding: '8px 10px',
        marginBottom: '12px',
        color: '#1e293b',
      },
      draft.policyNote
    );
    card.appendChild(notice);
  }

  const initRes = (await chrome.runtime.sendMessage({
    type: 'CONTENT_REQUEST_CAPTURE_INIT',
    candidate: {
      fullName: draft.fullName,
      email: draft.email,
      phone: draft.phone,
      profileUrl: draft.profileUrl,
    },
  })) as {
    ok?: boolean;
    error?: string;
    jobs?: Array<{ id: string; code: string; title: string; status: string }>;
    duplicate?: DuplicateCheckResult | null;
  };

  const statusBanner = createStyledEl('div', {
    display: 'none',
    fontSize: '12px',
    borderRadius: '8px',
    padding: '10px',
    marginBottom: '12px',
  });
  card.appendChild(statusBanner);

  const showBanner = (bg: string, border: string, color: string, text: string) => {
    statusBanner.style.display = 'block';
    statusBanner.style.background = bg;
    statusBanner.style.border = `1px solid ${border}`;
    statusBanner.style.color = color;
    statusBanner.textContent = text;
  };

  if (initRes?.duplicate && initRes.duplicate.status !== 'none') {
    showBanner(
      initRes.duplicate.status === 'conflict' ? '#fef2f2' : '#fffbeb',
      initRes.duplicate.status === 'conflict' ? '#fecaca' : '#fde68a',
      initRes.duplicate.status === 'conflict' ? '#991b1b' : '#92400e',
      initRes.duplicate.reason || 'Potential duplicate candidate found in ATS.'
    );
  }

  const addInput = (labelText: string, initialValue: string, type = 'text') => {
    const wrap = createStyledEl('div', { marginBottom: '10px' });
    const label = createStyledEl('label', { display: 'block', fontSize: '12px', fontWeight: '600', marginBottom: '4px' }, labelText);
    const input = createStyledEl('input', {
      width: '100%',
      boxSizing: 'border-box',
      padding: '8px 10px',
      borderRadius: '6px',
      border: '1px solid #cbd5e1',
      fontSize: '13px',
    });
    input.type = type;
    input.value = initialValue;
    wrap.append(label, input);
    card.appendChild(wrap);
    return input;
  };

  const nameInput = addInput('Full Name *', draft.fullName);
  const emailInput = addInput('Email', draft.email, 'email');
  const phoneInput = addInput('Phone Number', draft.phone);
  const titleInput = addInput('Current Job Title', draft.currentTitle);
  const expInput = addInput('Work Experience', draft.experienceSummary);
  const skillsInput = addInput('Skills (comma-separated)', draft.skills.join(', '));

  const jobWrap = createStyledEl('div', { marginBottom: '10px' });
  const jobLabel = createStyledEl('label', { display: 'block', fontSize: '12px', fontWeight: '600', marginBottom: '4px' }, 'Target Job Requisition *');
  const jobSelect = createStyledEl('select', {
    width: '100%',
    padding: '8px 10px',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    fontSize: '13px',
    background: '#fff',
  });
  for (const job of initRes?.jobs ?? []) {
    const opt = document.createElement('option');
    opt.value = job.id;
    opt.textContent = `${job.code} · ${job.title}`;
    jobSelect.appendChild(opt);
  }
  jobWrap.append(jobLabel, jobSelect);
  card.appendChild(jobWrap);

  const stageWrap = createStyledEl('div', { marginBottom: '14px' });
  const stageLabel = createStyledEl('label', { display: 'block', fontSize: '12px', fontWeight: '600', marginBottom: '4px' }, 'Initial Pipeline Stage');
  const stageSelect = createStyledEl('select', {
    width: '100%',
    padding: '8px 10px',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    fontSize: '13px',
    background: '#fff',
  });
  for (const st of CANDIDATE_STAGES) {
    const opt = document.createElement('option');
    opt.value = st;
    opt.textContent = st;
    stageSelect.appendChild(opt);
  }
  stageSelect.value = 'Sourced';
  stageWrap.append(stageLabel, stageSelect);
  card.appendChild(stageWrap);

  const actions = createStyledEl('div', { display: 'flex', gap: '8px', justifyContent: 'flex-end' });
  const saveBtn = createStyledEl(
    'button',
    {
      padding: '9px 16px',
      borderRadius: '6px',
      border: 'none',
      background: '#3b5bdb',
      color: '#ffffff',
      fontSize: '13px',
      fontWeight: '600',
      cursor: 'pointer',
    },
    'Save to ATS'
  );
  saveBtn.type = 'button';

  const submitWithResolution = async (resolution: 'auto' | 'merge' | 'create_new') => {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
    const res = (await chrome.runtime.sendMessage({
      type: 'CONTENT_SAVE_CANDIDATE',
      payload: {
        fullName: nameInput.value.trim(),
        email: emailInput.value.trim(),
        phone: phoneInput.value.trim(),
        profileUrl: draft.profileUrl,
        currentTitle: titleInput.value.trim(),
        experienceSummary: expInput.value.trim(),
        skills: skillsInput.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        sourcePlatform: draft.sourcePlatform,
        jobId: jobSelect.value,
        stage: stageSelect.value,
        resolution,
      },
    })) as { ok?: boolean; status?: number; action?: string; error?: string };

    saveBtn.disabled = false;
    saveBtn.textContent = 'Save to ATS';

    if (res?.ok) {
      showBanner(
        '#ecfdf5',
        '#a7f3d0',
        '#065f46',
        res.action === 'updated'
          ? 'Candidate merged with existing ATS profile.'
          : 'Candidate saved to AiQod ATS pipeline.'
      );
      setTimeout(() => overlay.remove(), 1400);
      return;
    }

    if (res?.status === 409) {
      showBanner('#fef2f2', '#fecaca', '#991b1b', res.error || 'Duplicate conflict detected.');
      const mergeBtn = createStyledEl(
        'button',
        {
          padding: '8px 12px',
          borderRadius: '6px',
          border: '1px solid #cbd5e1',
          background: '#fff',
          fontSize: '12px',
          fontWeight: '600',
          cursor: 'pointer',
        },
        'Merge Existing'
      );
      mergeBtn.type = 'button';
      mergeBtn.onclick = () => void submitWithResolution('merge');
      actions.prepend(mergeBtn);
      return;
    }

    showBanner('#fef2f2', '#fecaca', '#991b1b', res?.error || 'Could not save candidate.');
  };

  saveBtn.onclick = () => void submitWithResolution('auto');
  actions.append(closeBtn.cloneNode(true), saveBtn);
  (actions.firstChild as HTMLButtonElement).onclick = () => overlay.remove();
  card.appendChild(actions);

  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

function mountSaveToAtsButton(): void {
  if (isTrustedAtsOrigin(window.location.origin)) return;
  if (!isSupportedCandidateProfilePage(window.location.href, document)) return;
  if (document.getElementById('aiqod-save-candidate-fab')) return;

  const fab = createStyledEl(
    'button',
    {
      position: 'fixed',
      bottom: '24px',
      right: '24px',
      zIndex: '2147483646',
      background: '#3b5bdb',
      color: '#ffffff',
      border: 'none',
      borderRadius: '10px',
      padding: '12px 18px',
      fontSize: '13px',
      fontWeight: '600',
      boxShadow: '0 10px 25px rgba(59, 91, 219, 0.35)',
      cursor: 'pointer',
      fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    },
    'Save to ATS'
  );
  fab.id = 'aiqod-save-candidate-fab';
  fab.type = 'button';
  fab.onclick = () => void openCandidateCaptureModal();
  document.body?.appendChild(fab);
}

export default defineContentScript({
  matches: ['http://localhost:3000/*', 'http://127.0.0.1:3000/*', 'https://*/*'],
  runAt: 'document_idle',
  main() {
    mountSaveToAtsButton();

    // 1. Secure postMessage relay when running on trusted ATS origin
    if (isTrustedAtsOrigin(window.location.origin)) {
      window.addEventListener('message', (event) => {
        if (event.source !== window || !isTrustedAtsOrigin(event.origin)) return;
        const data = event.data as Record<string, unknown> | null;
        if (!data || data.source !== 'TALONBRIDGE_ATS' || typeof data.type !== 'string') return;

        void chrome.runtime
          .sendMessage(data.payload)
          .then((response) => {
            window.postMessage(
              {
                source: 'TALONBRIDGE_EXTENSION',
                requestId: (data.payload as { requestId?: string })?.requestId,
                response,
              },
              event.origin
            );
          })
          .catch((err) => {
            window.postMessage(
              {
                source: 'TALONBRIDGE_EXTENSION',
                requestId: (data.payload as { requestId?: string })?.requestId,
                response: {
                  ok: false,
                  error: err instanceof Error ? err.message : 'Extension unreachable.',
                },
              },
              event.origin
            );
          });
      });
    }

    // 2. Job-board form filler & candidate capture handler
    chrome.runtime.onMessage.addListener((message: BackgroundToContentMessage, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return;

      if (message.type === 'EXT_OPEN_CAPTURE_PREVIEW') {
        void openCandidateCaptureModal().then(() => sendResponse({ ok: true }));
        return true;
      }

      if (message.type === 'EXT_EXECUTE_FILL') {
        void (async () => {
          const adapter = message.adapter as BoardAdapterConfig;
          const loginState = detectLoginState(document, window.location.href, adapter);

          if (loginState === 'unauthenticated') {
            await chrome.runtime.sendMessage({
              type: 'CONTENT_LOGIN_REQUIRED',
              runId: message.runId,
            });
            sendResponse({ ok: true, state: 'waiting_for_login' });
            return;
          }

          const ready = await waitForFormReady(document, adapter);
          if (!ready) {
            await chrome.runtime.sendMessage({
              type: 'CONTENT_ERROR',
              runId: message.runId,
              errorMessage: 'Timed out waiting for the job-posting form fields to render.',
            });
            sendResponse({ ok: false, error: 'Form readiness timeout.' });
            return;
          }

          const result = await fillFormWithAdapter(document, adapter, message.mappedValues);
          await chrome.runtime.sendMessage({
            type: 'CONTENT_FILL_RESULT',
            runId: message.runId,
            filledFields: result.filledFields,
            unfilledFields: result.unfilledFields,
            durationMs: result.durationMs,
            totalFields: adapter.fieldMappings.length,
          });

          observeManualPublish(message.runId, adapter);
          sendResponse({ ok: true, state: 'ready_for_review' });
        })();
        return true;
      }
    });
  },
});
