import { isTrustedAtsOrigin } from './messaging';
import type { PostingStatus, UnfilledFieldReport } from './types';

function assertSafeBaseUrl(baseUrl: string): string {
  const parsed = new URL(baseUrl);
  if (!isTrustedAtsOrigin(parsed.origin)) {
    throw new Error('Untrusted ATS API origin blocked by extension security policy.');
  }
  return parsed.origin;
}

export async function fetchBoardAdapter(baseUrl: string, boardId: string) {
  const origin = assertSafeBaseUrl(baseUrl);
  const res = await fetch(`${origin}/api/adapters/${encodeURIComponent(boardId)}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch board adapter (${res.status}).`);
  }
  const data = (await res.json()) as { adapter: Record<string, unknown> };
  return data.adapter;
}

export async function fetchJobBoardPayload(
  baseUrl: string,
  jobId: string,
  boardId: string,
  token: string
) {
  const origin = assertSafeBaseUrl(baseUrl);
  const res = await fetch(
    `${origin}/api/jobs/${encodeURIComponent(jobId)}/board-payload?board=${encodeURIComponent(boardId)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Failed to fetch job payload (${res.status}).`);
  }
  return (await res.json()) as {
    jobId: string;
    boardId: string;
    adapterVersion: string;
    mappedValues: Record<string, string>;
    isValidForLaunch: boolean;
  };
}

export async function postStatusUpdate(params: {
  baseUrl: string;
  jobId: string;
  boardId: string;
  runId: string;
  token: string;
  status: PostingStatus;
  adapterVersion: string;
  filledFields?: string[];
  unfilledFields?: UnfilledFieldReport[];
  publishedUrl?: string | null;
  errorMessage?: string | null;
}) {
  const origin = assertSafeBaseUrl(params.baseUrl);
  const res = await fetch(
    `${origin}/api/jobs/${encodeURIComponent(params.jobId)}/board-status`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({
        runId: params.runId,
        boardId: params.boardId,
        status: params.status,
        adapterVersion: params.adapterVersion,
        filledFields: params.filledFields,
        unfilledFields: params.unfilledFields,
        publishedUrl: params.publishedUrl,
        errorMessage: params.errorMessage,
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`ATS status update failed (${res.status}).`);
  }
  return res.json();
}

export async function postFillTelemetry(params: {
  baseUrl: string;
  token: string;
  runId: string;
  boardId: string;
  adapterVersion: string;
  totalFields: number;
  filledCount: number;
  failedFields: Array<{ boardFieldId: string; reason: string }>;
  durationMs: number;
}) {
  const origin = assertSafeBaseUrl(params.baseUrl);
  await fetch(`${origin}/api/telemetry/fill-run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      runId: params.runId,
      boardId: params.boardId,
      adapterVersion: params.adapterVersion,
      totalFields: params.totalFields,
      filledCount: params.filledCount,
      failedFields: params.failedFields,
      durationMs: params.durationMs,
    }),
  });
}

export async function fetchJobsForCapture(baseUrl: string) {
  const origin = assertSafeBaseUrl(baseUrl);
  const res = await fetch(`${origin}/api/jobs`);
  if (!res.ok) {
    throw new Error(`Failed to fetch ATS jobs (${res.status}).`);
  }
  const data = (await res.json()) as {
    jobs: Array<{ id: string; code: string; title: string; status: string }>;
  };
  return data.jobs;
}

export async function issueCaptureSessionToken(baseUrl: string) {
  const origin = assertSafeBaseUrl(baseUrl);
  const res = await fetch(`${origin}/api/auth/capture-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    throw new Error(`Unable to obtain candidate capture token (${res.status}).`);
  }
  return (await res.json()) as { token: string; expiresAt: string; purpose: string };
}

export async function checkCandidateDuplicate(
  baseUrl: string,
  candidate: { fullName?: string; email?: string; phone?: string; profileUrl?: string }
) {
  const origin = assertSafeBaseUrl(baseUrl);
  const res = await fetch(`${origin}/api/candidates/check-duplicate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(candidate),
  });
  if (!res.ok) {
    throw new Error(`Duplicate check failed (${res.status}).`);
  }
  return res.json();
}

export async function submitCandidateCapture(
  baseUrl: string,
  token: string,
  payload: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  const origin = assertSafeBaseUrl(baseUrl);
  const res = await fetch(`${origin}/api/candidates/capture`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, body };
}
