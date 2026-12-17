import {
  detectLoginState,
  detectPublishSuccess,
  fillFormWithAdapter,
  waitForFormReady,
} from '../shared/formFiller';
import type { BoardAdapterConfig, PostingRun, PostingStatus, UnfilledFieldReport } from '../shared/types';
import {
  fetchAdapter,
  fetchBoardPayloadPreview,
  recordFillTelemetry,
  updatePostingRunStatus,
} from './atsApi';

export type ExtensionConnectionMode = 'chrome_extension' | 'sandbox_bridge';

export interface ActiveRunContext {
  run: PostingRun;
  token: string;
  expiresAt: string;
  mode: ExtensionConnectionMode;
}

export async function detectChromeExtension(timeoutMs = 350): Promise<boolean> {
  return new Promise((resolve) => {
    const requestId = `ping-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { source?: string; requestId?: string; response?: { ok?: boolean } } | null;
      if (data?.source === 'TALONBRIDGE_EXTENSION' && data.requestId === requestId) {
        settled = true;
        window.removeEventListener('message', onMessage);
        resolve(Boolean(data.response?.ok));
      }
    };

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        source: 'TALONBRIDGE_ATS',
        type: 'ATS_PING',
        payload: { type: 'ATS_PING', requestId, atsBaseUrl: window.location.origin },
      },
      window.location.origin
    );

    setTimeout(() => {
      if (!settled) {
        window.removeEventListener('message', onMessage);
        resolve(false);
      }
    }, timeoutMs);
  });
}

export async function sendExtensionStartMessage(params: {
  atsBaseUrl: string;
  extensionToken: string;
  tokenExpiresAt: string;
  jobId: string;
  jobTitle: string;
  boardId: string;
  runId: string;
}): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const requestId = `start-${Date.now()}`;
    let settled = false;

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { source?: string; requestId?: string; response?: { ok?: boolean; error?: string } } | null;
      if (data?.source === 'TALONBRIDGE_EXTENSION' && data.requestId === requestId) {
        settled = true;
        window.removeEventListener('message', onMessage);
        resolve({
          ok: Boolean(data.response?.ok),
          error: data.response?.error,
        });
      }
    };

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        source: 'TALONBRIDGE_ATS',
        type: 'ATS_START_POSTING',
        payload: {
          type: 'ATS_START_POSTING',
          requestId,
          ...params,
        },
      },
      window.location.origin
    );

    setTimeout(() => {
      if (!settled) {
        window.removeEventListener('message', onMessage);
        resolve({ ok: false, error: 'Timed out waiting for Chrome Extension acknowledgment.' });
      }
    }, 2500);
  });
}

/**
 * Coordinates the sandbox form-filling workflow directly inside the mounted mock job board DOM,
 * mirroring the exact WXT content script lifecycle while never auto-clicking Publish.
 */
export class SandboxAutomationCoordinator {
  private publishObserver: MutationObserver | null = null;
  private executionGen = 0;

  stop(): void {
    this.executionGen += 1;
    if (this.publishObserver) {
      this.publishObserver.disconnect();
      this.publishObserver = null;
    }
  }

  async syncStatus(
    ctx: ActiveRunContext,
    status: PostingStatus,
    extra?: {
      filledFields?: string[];
      unfilledFields?: UnfilledFieldReport[];
      publishedUrl?: string | null;
      errorMessage?: string | null;
    }
  ): Promise<PostingRun> {
    return updatePostingRunStatus({
      jobId: ctx.run.jobId,
      boardId: ctx.run.boardId,
      runId: ctx.run.runId,
      token: ctx.token,
      status,
      adapterVersion: ctx.run.adapterVersion,
      ...extra,
    });
  }

  async executeOnDocument(
    doc: Document,
    ctx: ActiveRunContext,
    onRunUpdated: (run: PostingRun) => void
  ): Promise<void> {
    this.stop();
    const myGen = this.executionGen;

    const adapter: BoardAdapterConfig = await fetchAdapter(ctx.run.boardId);
    if (myGen !== this.executionGen) return;

    const payload = await fetchBoardPayloadPreview(ctx.run.jobId, ctx.run.boardId);
    if (myGen !== this.executionGen) return;

    const loginState = detectLoginState(doc, window.location.href, adapter);
    if (loginState === 'unauthenticated') {
      const waiting = await this.syncStatus(ctx, 'waiting_for_login', { errorMessage: null });
      if (myGen === this.executionGen) onRunUpdated(waiting);
      return;
    }

    const filling = await this.syncStatus(ctx, 'filling_details', { errorMessage: null });
    if (myGen !== this.executionGen) return;
    onRunUpdated(filling);

    const ready = await waitForFormReady(doc, adapter);
    if (myGen !== this.executionGen) return;
    if (!ready) {
      const failed = await this.syncStatus(ctx, 'failed', {
        errorMessage: 'Timed out waiting for the job board form fields to finish rendering.',
      });
      if (myGen === this.executionGen) onRunUpdated(failed);
      return;
    }

    const fillResult = await fillFormWithAdapter(doc, adapter, payload.mappedValues);
    if (myGen !== this.executionGen) return;

    const nextStatus: PostingStatus = fillResult.requiresManualAction
      ? 'requires_manual_action'
      : 'ready_for_review';

    const reviewed = await this.syncStatus(ctx, nextStatus, {
      filledFields: fillResult.filledFields,
      unfilledFields: fillResult.unfilledFields,
      errorMessage: null,
    });
    if (myGen !== this.executionGen) return;
    onRunUpdated(reviewed);

    await recordFillTelemetry({
      token: ctx.token,
      runId: ctx.run.runId,
      boardId: ctx.run.boardId,
      adapterVersion: adapter.version,
      totalFields: adapter.fieldMappings.length,
      filledCount: fillResult.filledFields.length,
      failedFields: fillResult.unfilledFields.map((u) => ({
        boardFieldId: u.boardFieldId,
        reason: u.reason,
      })),
      durationMs: fillResult.durationMs,
    }).catch(() => undefined);

    if (myGen !== this.executionGen) return;
    // Watch for manual recruiter click on the board's Publish Job button
    this.observeManualPublish(doc, adapter, ctx, myGen, onRunUpdated);
  }

  private observeManualPublish(
    doc: Document,
    adapter: BoardAdapterConfig,
    ctx: ActiveRunContext,
    myGen: number,
    onRunUpdated: (run: PostingRun) => void
  ): void {
    const checkNow = async () => {
      if (myGen !== this.executionGen) return;
      const result = detectPublishSuccess(doc, adapter);
      if (result.published) {
        this.stop();
        const publishedRun = await this.syncStatus(ctx, 'published', {
          publishedUrl: result.publishedUrl,
          errorMessage: null,
        });
        onRunUpdated(publishedRun);
      } else if (result.ambiguous) {
        this.stop();
        const uncertainRun = await this.syncStatus(ctx, 'requires_manual_action', {
          errorMessage: result.reason || 'Could not confirm published job URL automatically.',
        });
        onRunUpdated(uncertainRun);
      }
    };

    const existing = detectPublishSuccess(doc, adapter);
    if (existing.published || existing.ambiguous) {
      void checkNow();
      return;
    }

    const root = doc.body || doc.documentElement;
    if (!root) return;

    this.publishObserver = new MutationObserver(() => {
      void checkNow();
    });
    this.publishObserver.observe(root, { childList: true, subtree: true, attributes: true });
  }
}
