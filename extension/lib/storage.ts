import type { ActivePostingSession } from './types';

export const SESSION_STORAGE_KEY = 'talonbridge_active_posting_session';

export interface SessionStorageAdapter {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

function getStorageArea(customArea?: SessionStorageAdapter): SessionStorageAdapter {
  if (customArea) return customArea;
  const chromeRef = (
    globalThis as unknown as {
      chrome?: { storage?: { session?: SessionStorageAdapter } };
    }
  ).chrome;
  if (chromeRef?.storage?.session) {
    return chromeRef.storage.session;
  }
  throw new Error('chrome.storage.session is unavailable in this environment.');
}

export async function saveActiveSession(
  session: ActivePostingSession,
  area?: SessionStorageAdapter
): Promise<void> {
  const storage = getStorageArea(area);
  await storage.set({ [SESSION_STORAGE_KEY]: session });
}

export async function loadActiveSession(
  area?: SessionStorageAdapter
): Promise<ActivePostingSession | null> {
  const storage = getStorageArea(area);
  const data = await storage.get(SESSION_STORAGE_KEY);
  const raw = data[SESSION_STORAGE_KEY];
  if (!raw || typeof raw !== 'object') return null;

  const candidate = raw as Partial<ActivePostingSession>;
  if (!candidate.runId || !candidate.jobId || !candidate.boardId || !candidate.extensionToken) {
    return null;
  }
  return candidate as ActivePostingSession;
}

export async function patchActiveSession(
  patch: Partial<ActivePostingSession>,
  area?: SessionStorageAdapter
): Promise<ActivePostingSession | null> {
  const current = await loadActiveSession(area);
  if (!current) return null;
  const updated: ActivePostingSession = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await saveActiveSession(updated, area);
  return updated;
}

export async function clearActiveSession(area?: SessionStorageAdapter): Promise<void> {
  const storage = getStorageArea(area);
  await storage.remove(SESSION_STORAGE_KEY);
}

const LAST_ATS_URL_KEY = 'talonbridge_last_ats_url';

export async function saveLastAtsBaseUrl(
  baseUrl: string,
  area?: SessionStorageAdapter
): Promise<void> {
  const storage = getStorageArea(area);
  await storage.set({ [LAST_ATS_URL_KEY]: baseUrl });
}

export async function loadLastAtsBaseUrl(area?: SessionStorageAdapter): Promise<string | null> {
  const storage = getStorageArea(area);
  const data = await storage.get(LAST_ATS_URL_KEY);
  const val = data[LAST_ATS_URL_KEY];
  return typeof val === 'string' && val ? val : null;
}
