import { describe, expect, it } from 'vitest';
import {
  isSafeNavigationUrl,
  isTrustedAtsOrigin,
  validateAtsMessage,
} from '../extension/lib/messaging';
import {
  clearActiveSession,
  loadActiveSession,
  loadLastAtsBaseUrl,
  patchActiveSession,
  saveActiveSession,
  saveLastAtsBaseUrl,
  type SessionStorageAdapter,
} from '../extension/lib/storage';
import type { ActivePostingSession } from '../extension/lib/types';

function createMemorySessionStorage(): SessionStorageAdapter {
  const store = new Map<string, unknown>();
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (store.has(k)) out[k] = store.get(k);
      }
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) {
        store.set(k, v);
      }
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) store.delete(k);
    },
  };
}

describe('Extension Messaging Validation & MV3 Service Worker Recovery', () => {
  it('accepts trusted ATS origins and rejects untrusted origins including arbitrary run.app hosts', () => {
    expect(isTrustedAtsOrigin('http://localhost:3000')).toBe(true);
    expect(isTrustedAtsOrigin('http://127.0.0.1:3000')).toBe(true);
    expect(
      isTrustedAtsOrigin('https://ais-dev-vn77l36ss3zgacccp6uub7-290968095503.asia-northeast1.run.app')
    ).toBe(true);
    expect(
      isTrustedAtsOrigin('https://ais-pre-vn77l36ss3zgacccp6uub7-290968095503.asia-northeast1.run.app')
    ).toBe(true);
    expect(isTrustedAtsOrigin('https://attacker-controlled.run.app')).toBe(false);
    expect(isTrustedAtsOrigin('https://evil-job-board.example.com')).toBe(false);
    expect(isTrustedAtsOrigin('http://evil-ats.example.com:3000')).toBe(false);
  });

  it('validates target navigation URLs safely', () => {
    expect(isSafeNavigationUrl('https://employer.naukri.com/post', 'http://localhost:3000')).toBe(true);
    expect(isSafeNavigationUrl('http://localhost:3000/mock-board/naukri-sandbox', 'http://localhost:3000')).toBe(
      true
    );
    expect(isSafeNavigationUrl('javascript:alert(1)', 'http://localhost:3000')).toBe(false);
    expect(isSafeNavigationUrl('http://evil.example.com/phish', 'http://localhost:3000')).toBe(false);
  });

  it('validates ATS_START_POSTING messages strictly', () => {
    expect(validateAtsMessage(null)).toBeNull();
    expect(validateAtsMessage({ type: 'ATS_START_POSTING', requestId: 'r1' })).toBeNull();

    const valid = validateAtsMessage({
      type: 'ATS_START_POSTING',
      requestId: 'req-1',
      atsBaseUrl: 'http://localhost:3000',
      extensionToken: 'tok.abc.def',
      tokenExpiresAt: '2026-12-17T00:00:00.000Z',
      jobId: 'job-101',
      jobTitle: 'Senior Engineer',
      boardId: 'naukri-sandbox',
      runId: 'run-123',
    });

    expect(valid?.type).toBe('ATS_START_POSTING');

    const checkSession = validateAtsMessage({
      type: 'ATS_CHECK_BOARD_SESSION',
      requestId: 'req-2',
      atsBaseUrl: 'http://localhost:3000',
      boardId: 'linkedin-sandbox',
    });
    expect(checkSession?.type).toBe('ATS_CHECK_BOARD_SESSION');
    expect(
      validateAtsMessage({
        type: 'ATS_CHECK_BOARD_SESSION',
        requestId: 'req-3',
        atsBaseUrl: 'http://localhost:3000',
      })
    ).toBeNull();
  });

  it('persists and recovers active posting session and ATS base URL across service worker restarts', async () => {
    const mockStorage = createMemorySessionStorage();
    await saveLastAtsBaseUrl('http://localhost:3000', mockStorage);
    expect(await loadLastAtsBaseUrl(mockStorage)).toBe('http://localhost:3000');

    const initial: ActivePostingSession = {
      runId: 'run-abc',
      jobId: 'job-101',
      jobTitle: 'Senior Full-Stack Engineer',
      boardId: 'naukri-sandbox',
      boardName: 'Naukri Employer Portal (Sandbox PoC)',
      adapterVersion: '1.2.0',
      atsBaseUrl: 'http://localhost:3000',
      extensionToken: 'signed-token',
      tokenExpiresAt: '2026-12-17T00:00:00.000Z',
      targetTabId: 42,
      status: 'waiting_for_login',
      filledFields: [],
      unfilledFields: [],
      publishedUrl: null,
      errorMessage: null,
      updatedAt: '2026-12-16T00:00:00.000Z',
    };

    await saveActiveSession(initial, mockStorage);
    const recovered = await loadActiveSession(mockStorage);
    expect(recovered?.runId).toBe('run-abc');
    expect(recovered?.targetTabId).toBe(42);
    expect(recovered?.status).toBe('waiting_for_login');

    const updated = await patchActiveSession({ status: 'ready_for_review', filledFields: ['jobTitle'] }, mockStorage);
    expect(updated?.status).toBe('ready_for_review');
    expect(updated?.filledFields).toEqual(['jobTitle']);

    await clearActiveSession(mockStorage);
    expect(await loadActiveSession(mockStorage)).toBeNull();
  });
});

