// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardAdapter } from '../src/shared/adapters';
import { DuplicateRunError, issueExtensionSessionToken } from '../src/services/atsApi';
import { SandboxAutomationCoordinator, type ActiveRunContext } from '../src/services/extensionBridge';
import type { PostingRun } from '../src/shared/types';

function makeRun(overrides: Partial<PostingRun> = {}): PostingRun {
  return {
    runId: 'run-coord-1',
    jobId: 'job-101',
    jobTitle: 'Senior Engineer',
    boardId: 'naukri-sandbox',
    boardName: 'Naukri Employer Portal (Sandbox PoC)',
    adapterVersion: '1.2.0',
    status: 'not_started',
    filledFields: [],
    unfilledFields: [],
    publishedUrl: null,
    errorMessage: null,
    createdAt: '2026-12-16T00:00:00.000Z',
    updatedAt: '2026-12-16T00:00:00.000Z',
    ...overrides,
  };
}

describe('ATS Client API Errors & SandboxAutomationCoordinator Lifecycle', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('throws DuplicateRunError with existingRun when backend returns 409', async () => {
    const existing = makeRun({ runId: 'run-existing-99', status: 'ready_for_review' });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        error: 'An active posting run (run-existing-99) is already in progress.',
        existingRun: existing,
      }),
    }) as unknown as typeof fetch;

    await expect(
      issueExtensionSessionToken({ jobId: 'job-101', boardId: 'naukri-sandbox' })
    ).rejects.toMatchObject({
      name: 'DuplicateRunError',
      existingRun: existing,
    });

    try {
      await issueExtensionSessionToken({ jobId: 'job-101', boardId: 'naukri-sandbox' });
    } catch (err) {
      expect(err).toBeInstanceOf(DuplicateRunError);
    }
  });

  it('cancels stale in-flight coordinator execution when stop() is called', async () => {
    const adapter = getBoardAdapter('naukri-sandbox')!;
    let resolveAdapterFetch: (value: unknown) => void;
    const adapterPromise = new Promise((resolve) => {
      resolveAdapterFetch = resolve;
    });

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/adapters/')) {
        return adapterPromise;
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({}),
      });
    }) as unknown as typeof fetch;

    const coordinator = new SandboxAutomationCoordinator();
    const ctx: ActiveRunContext = {
      run: makeRun(),
      token: 'tok',
      expiresAt: '2026-12-17T00:00:00.000Z',
      mode: 'sandbox_bridge',
    };
    const onRunUpdated = vi.fn();

    const execPromise = coordinator.executeOnDocument(document, ctx, onRunUpdated);
    coordinator.stop();
    resolveAdapterFetch!({
      ok: true,
      status: 200,
      json: async () => ({ adapter }),
    });
    await execPromise;

    expect(onRunUpdated).not.toHaveBeenCalled();
  });

  it('transitions run to requires_manual_action when publish banner renders without a verified URL', async () => {
    const adapter = getBoardAdapter('naukri-sandbox')!;
    const run = makeRun();

    document.body.innerHTML = `
      <form id="naukri-post-job-form" data-board-authenticated="true">
        <input id="nb-job-title" type="text" />
        <input id="nb-skills-input" type="text" />
        <textarea id="nb-responsibilities"></textarea>
      </form>
    `;

    const syncedStatuses: string[] = [];
    globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/adapters/')) {
        return { ok: true, status: 200, json: async () => ({ adapter }) };
      }
      if (url.includes('/board-payload')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            jobId: 'job-101',
            boardId: 'naukri-sandbox',
            adapterVersion: adapter.version,
            mappedValues: { jobTitle: 'Senior Engineer' },
            missingRequiredFields: [],
            isValidForLaunch: true,
          }),
        };
      }
      if (url.includes('/board-status')) {
        const parsed = JSON.parse(String(init?.body || '{}')) as { status: string; errorMessage?: string | null };
        syncedStatuses.push(parsed.status);
        return {
          ok: true,
          status: 200,
          json: async () => ({ run: makeRun({ status: parsed.status as PostingRun['status'], errorMessage: parsed.errorMessage ?? null }) }),
        };
      }
      return { ok: true, status: 201, json: async () => ({ event: {} }) };
    }) as unknown as typeof fetch;

    const coordinator = new SandboxAutomationCoordinator();
    const ctx: ActiveRunContext = {
      run,
      token: 'tok',
      expiresAt: '2026-12-17T00:00:00.000Z',
      mode: 'sandbox_bridge',
    };
    const updates: PostingRun[] = [];
    await coordinator.executeOnDocument(document, ctx, (u) => updates.push(u));

    // Simulate confirmation DOM appearing without a published URL
    const banner = document.createElement('div');
    banner.setAttribute('data-board-published', 'true');
    document.body.appendChild(banner);

    await new Promise((r) => setTimeout(r, 40));

    expect(syncedStatuses[syncedStatuses.length - 1]).toBe('requires_manual_action');
    coordinator.stop();
  });
});
