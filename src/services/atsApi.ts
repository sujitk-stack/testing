import type {
  BoardAdapterConfig,
  BoardPayloadResponse,
  BoardSessionStatus,
  CandidateRecord,
  CandidateSourcePlatform,
  CandidateStage,
  DuplicateCheckResult,
  EmailImportLog,
  FillTelemetryEvent,
  JobRequisition,
  PostingRun,
  PostingStatus,
  ResumeUploadPayload,
  UnfilledFieldReport,
} from '../shared/types';

export class DuplicateRunError extends Error {
  readonly existingRun?: PostingRun;

  constructor(message: string, existingRun?: PostingRun) {
    super(message);
    this.name = 'DuplicateRunError';
    this.existingRun = existingRun;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      existingRun?: PostingRun;
    };
    if (res.status === 409 && body.existingRun) {
      throw new DuplicateRunError(
        body.error || 'An active posting run is already in progress.',
        body.existingRun
      );
    }
    throw new Error(body.error || `Request failed with status ${res.status}.`);
  }
  return res.json() as Promise<T>;
}

export async function fetchJobs(): Promise<JobRequisition[]> {
  const data = await parseJson<{ jobs: JobRequisition[] }>(await fetch('/api/jobs'));
  return data.jobs;
}

export async function updateJobFields(
  jobId: string,
  patch: Partial<JobRequisition>
): Promise<JobRequisition> {
  const data = await parseJson<{ job: JobRequisition }>(
    await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
  );
  return data.job;
}

export async function fetchAdapters(): Promise<BoardAdapterConfig[]> {
  const data = await parseJson<{ adapters: BoardAdapterConfig[] }>(await fetch('/api/adapters'));
  return data.adapters;
}

export async function fetchAdapter(boardId: string): Promise<BoardAdapterConfig> {
  const data = await parseJson<{ adapter: BoardAdapterConfig }>(
    await fetch(`/api/adapters/${encodeURIComponent(boardId)}`)
  );
  return data.adapter;
}

export async function fetchBoardSessions(): Promise<Record<string, BoardSessionStatus>> {
  const data = await parseJson<{ sessions: Record<string, BoardSessionStatus> }>(
    await fetch('/api/board-sessions')
  );
  return data.sessions;
}

export async function updateBoardSession(
  boardId: string,
  payload: { isAuthenticated: boolean; accountLabel?: string; mode?: 'sandbox' | 'extension' }
): Promise<BoardSessionStatus> {
  const data = await parseJson<{ session: BoardSessionStatus }>(
    await fetch(`/api/board-sessions/${encodeURIComponent(boardId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
  return data.session;
}

export async function fetchBoardPayloadPreview(
  jobId: string,
  boardId: string
): Promise<BoardPayloadResponse> {
  return parseJson<BoardPayloadResponse>(
    await fetch(
      `/api/jobs/${encodeURIComponent(jobId)}/board-payload?board=${encodeURIComponent(boardId)}`
    )
  );
}

export async function issueExtensionSessionToken(params: {
  jobId: string;
  boardId: string;
  allowDuplicate?: boolean;
}): Promise<{ token: string; expiresAt: string; run: PostingRun }> {
  return parseJson<{ token: string; expiresAt: string; run: PostingRun }>(
    await fetch('/api/auth/extension-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    })
  );
}

export async function updatePostingRunStatus(params: {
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
}): Promise<PostingRun> {
  const data = await parseJson<{ run: PostingRun }>(
    await fetch(`/api/jobs/${encodeURIComponent(params.jobId)}/board-status`, {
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
    })
  );
  return data.run;
}

export async function recordFillTelemetry(params: {
  token: string;
  runId: string;
  boardId: string;
  adapterVersion: string;
  totalFields: number;
  filledCount: number;
  failedFields: Array<{ boardFieldId: string; reason: string }>;
  durationMs: number;
}): Promise<void> {
  await parseJson<{ event: FillTelemetryEvent }>(
    await fetch('/api/telemetry/fill-run', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify(params),
    })
  );
}

export async function fetchPostingRuns(filters?: {
  status?: string;
  q?: string;
}): Promise<PostingRun[]> {
  const query = new URLSearchParams();
  if (filters?.status && filters.status !== 'all') query.set('status', filters.status);
  if (filters?.q) query.set('q', filters.q);
  const qs = query.toString();
  const data = await parseJson<{ runs: PostingRun[] }>(
    await fetch(`/api/posting-runs${qs ? `?${qs}` : ''}`)
  );
  return data.runs;
}

export async function fetchCandidates(filters?: {
  jobId?: string;
  stage?: string;
  source?: string;
  q?: string;
}): Promise<CandidateRecord[]> {
  const query = new URLSearchParams();
  if (filters?.jobId && filters.jobId !== 'all') query.set('jobId', filters.jobId);
  if (filters?.stage && filters.stage !== 'all') query.set('stage', filters.stage);
  if (filters?.source && filters.source !== 'all') query.set('source', filters.source);
  if (filters?.q) query.set('q', filters.q);
  const qs = query.toString();
  const data = await parseJson<{ candidates: CandidateRecord[] }>(
    await fetch(`/api/candidates${qs ? `?${qs}` : ''}`)
  );
  return data.candidates;
}

export async function issueCaptureSessionToken(): Promise<{
  token: string;
  expiresAt: string;
  purpose: string;
}> {
  return parseJson<{ token: string; expiresAt: string; purpose: string }>(
    await fetch('/api/auth/capture-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
  );
}

export async function checkCandidateDuplicateApi(candidate: {
  fullName?: string;
  email?: string;
  phone?: string;
  profileUrl?: string;
}): Promise<DuplicateCheckResult> {
  return parseJson<DuplicateCheckResult>(
    await fetch('/api/candidates/check-duplicate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(candidate),
    })
  );
}

export interface CaptureCandidatePayload {
  fullName: string;
  email?: string;
  phone?: string;
  profileUrl?: string;
  currentTitle?: string;
  experienceSummary?: string;
  skills?: string[];
  sourcePlatform: CandidateSourcePlatform;
  jobId: string;
  stage: CandidateStage;
  resume?: ResumeUploadPayload | null;
  resolution?: 'auto' | 'merge' | 'create_new';
  targetCandidateId?: string;
}

export interface CaptureCandidateResponse {
  ok: boolean;
  status: number;
  action?: 'created' | 'updated';
  candidate?: CandidateRecord;
  duplicate?: DuplicateCheckResult;
  error?: string;
  resolutionRequired?: boolean;
}

export async function captureCandidateApi(
  token: string,
  payload: CaptureCandidatePayload
): Promise<CaptureCandidateResponse> {
  const res = await fetch('/api/candidates/capture', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as Omit<CaptureCandidateResponse, 'ok' | 'status'>;
  return {
    ok: res.ok,
    status: res.status,
    ...body,
  };
}

export async function updateCandidateStageApi(
  candidateId: string,
  jobId: string,
  stage: CandidateStage
): Promise<CandidateRecord> {
  const data = await parseJson<{ candidate: CandidateRecord }>(
    await fetch(`/api/candidates/${encodeURIComponent(candidateId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, stage }),
    })
  );
  return data.candidate;
}

export async function fetchEmailImports(): Promise<EmailImportLog[]> {
  const data = await parseJson<{ logs: EmailImportLog[] }>(
    await fetch('/api/candidates/email-imports')
  );
  return data.logs;
}

export async function importCandidateEmailApi(payload: {
  rawEmail?: string;
  from?: string;
  subject?: string;
  textBody?: string;
  jobId?: string;
  stage?: CandidateStage;
  overrideFullName?: string;
  attachment?: ResumeUploadPayload | null;
  resolution?: 'auto' | 'merge' | 'create_new';
}): Promise<{
  ok: boolean;
  status: number;
  action?: 'created' | 'updated';
  candidate?: CandidateRecord;
  duplicate?: DuplicateCheckResult;
  log?: EmailImportLog;
  error?: string;
  resolutionRequired?: boolean;
}> {
  const res = await fetch('/api/candidates/import-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    ok: res.ok,
    status: res.status,
    ...(body as object),
  };
}

