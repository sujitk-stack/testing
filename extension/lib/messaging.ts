import type { AtsToExtensionMessage } from './types';

const ALLOWED_ATS_ORIGINS = new Set(['http://localhost:3000', 'http://127.0.0.1:3000']);
const AI_STUDIO_RUN_APP_RE = /^ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i;

export function isTrustedAtsOrigin(origin: string): boolean {
  if (ALLOWED_ATS_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'https:' && AI_STUDIO_RUN_APP_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function isSafeNavigationUrl(url: string, atsBaseUrl: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') return true;
    const atsOrigin = new URL(atsBaseUrl).origin;
    return parsed.origin === atsOrigin && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
  } catch {
    return false;
  }
}

export function validateAtsMessage(raw: unknown): AtsToExtensionMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const msg = raw as Record<string, unknown>;

  if (typeof msg.requestId !== 'string' || !msg.requestId) return null;

  if (msg.type === 'ATS_PING') {
    return {
      type: 'ATS_PING',
      requestId: msg.requestId,
      atsBaseUrl: typeof msg.atsBaseUrl === 'string' ? msg.atsBaseUrl : undefined,
    };
  }

  if (msg.type === 'ATS_RESUME_AFTER_LOGIN') {
    if (typeof msg.runId !== 'string' || !msg.runId) return null;
    return { type: 'ATS_RESUME_AFTER_LOGIN', requestId: msg.requestId, runId: msg.runId };
  }

  if (msg.type === 'ATS_CHECK_BOARD_SESSION') {
    if (
      typeof msg.atsBaseUrl !== 'string' ||
      !msg.atsBaseUrl.trim() ||
      typeof msg.boardId !== 'string' ||
      !msg.boardId.trim()
    ) {
      return null;
    }
    return {
      type: 'ATS_CHECK_BOARD_SESSION',
      requestId: msg.requestId,
      atsBaseUrl: msg.atsBaseUrl,
      boardId: msg.boardId,
    };
  }

  if (msg.type === 'ATS_START_POSTING') {
    const requiredStrings = [
      'atsBaseUrl',
      'extensionToken',
      'tokenExpiresAt',
      'jobId',
      'jobTitle',
      'boardId',
      'runId',
    ] as const;

    for (const key of requiredStrings) {
      if (typeof msg[key] !== 'string' || !(msg[key] as string).trim()) {
        return null;
      }
    }

    return {
      type: 'ATS_START_POSTING',
      requestId: msg.requestId,
      atsBaseUrl: msg.atsBaseUrl as string,
      extensionToken: msg.extensionToken as string,
      tokenExpiresAt: msg.tokenExpiresAt as string,
      jobId: msg.jobId as string,
      jobTitle: msg.jobTitle as string,
      boardId: msg.boardId as string,
      runId: msg.runId as string,
    };
  }

  return null;
}
