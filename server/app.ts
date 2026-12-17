import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getBoardAdapter, listBoardAdapters } from '../src/shared/adapters';
import { detectCandidateDuplicate, normalizeEmail } from '../src/shared/candidateDuplicate';
import { parseApplicationEmail } from '../src/shared/emailParser';
import { buildBoardPayload, sanitizeText } from '../src/shared/payloadMapper';
import {
  CANDIDATE_STAGES,
  POSTING_STATUS_META,
  type BoardSessionStatus,
  type CandidateRecord,
  type CandidateResumeMeta,
  type CandidateSourcePlatform,
  type CandidateStage,
  type EmailImportLog,
  type FillTelemetryEvent,
  type JobRequisition,
  type PostingRun,
  type PostingStatus,
  type ResumeUploadPayload,
  type UnfilledFieldReport,
} from '../src/shared/types';
import { LocalJsonStore } from './store';
import {
  issueCaptureToken,
  issueExtensionToken,
  verifyExtensionToken,
  type ExtensionTokenClaims,
} from './tokenService';

const VALID_POSTING_STATUSES = new Set<PostingStatus>(Object.keys(POSTING_STATUS_META) as PostingStatus[]);
const VALID_CANDIDATE_STAGES = new Set<CandidateStage>(CANDIDATE_STAGES);
const VALID_SOURCE_PLATFORMS = new Set<CandidateSourcePlatform>([
  'naukri',
  'linkedin',
  'indeed',
  'internshala',
  'unstop',
  'email',
  'manual',
]);
const TERMINAL_STATUSES = new Set<PostingStatus>(['published', 'failed']);
const FORBIDDEN_CREDENTIAL_KEY_RE = /^(password|passcode|secret|cookies?|credentials?|authToken|sessionCookie)$/i;
const DUPLICATE_RUN_WINDOW_MS = 15 * 60 * 1000;

interface AuthenticatedRequest extends Request {
  extensionClaims?: ExtensionTokenClaims;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function containsForbiddenCredentialKeys(value: unknown, depth = 0): boolean {
  if (depth > 5 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenCredentialKeys(item, depth + 1));
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_CREDENTIAL_KEY_RE.test(key)) {
      return true;
    }
    if (containsForbiddenCredentialKeys(nested, depth + 1)) {
      return true;
    }
  }
  return false;
}

function isSafePublishedUrl(url: string): boolean {
  if (url.startsWith('/mock-board/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function requireExtensionBearer(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer extension session token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const verification = verifyExtensionToken(token);
  if (!verification.valid) {
    res.status(401).json({ error: verification.error });
    return;
  }
  if (verification.claims.purpose === 'candidate_capture') {
    res.status(403).json({ error: 'Candidate capture tokens cannot access job posting endpoints.' });
    return;
  }

  req.extensionClaims = verification.claims;
  next();
}

function requireCaptureBearer(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer candidate capture token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const verification = verifyExtensionToken(token);
  if (!verification.valid) {
    res.status(401).json({ error: verification.error });
    return;
  }
  if (verification.claims.purpose !== 'candidate_capture') {
    res.status(403).json({ error: 'Token is not scoped for candidate capture.' });
    return;
  }

  req.extensionClaims = verification.claims;
  next();
}

export function createApp(store = new LocalJsonStore()): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'talonbridge-ats-api', timestamp: new Date().toISOString() });
  });

  app.get('/api/jobs', async (_req, res) => {
    const jobs = await store.listJobs();
    res.json({ jobs });
  });

  app.get('/api/jobs/:jobId', async (req, res) => {
    const job = await store.getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Job requisition not found.' });
      return;
    }
    res.json({ job });
  });

  app.patch('/api/jobs/:jobId', async (req, res) => {
    const existing = await store.getJob(req.params.jobId);
    if (!existing) {
      res.status(404).json({ error: 'Job requisition not found.' });
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const body = req.body as Partial<JobRequisition>;
    const patch: Partial<JobRequisition> = {};

    if (body.title !== undefined) {
      if (typeof body.title !== 'string' || !sanitizeText(body.title)) {
        res.status(400).json({ error: 'Job title must be a non-empty string.' });
        return;
      }
      patch.title = sanitizeText(body.title);
    }

    if (body.location !== undefined) {
      if (typeof body.location !== 'string') {
        res.status(400).json({ error: 'Location must be a string.' });
        return;
      }
      patch.location = sanitizeText(body.location);
    }

    if (body.description !== undefined) {
      if (typeof body.description !== 'string' || !sanitizeText(body.description)) {
        res.status(400).json({ error: 'Job description must be a non-empty string.' });
        return;
      }
      patch.description = sanitizeText(body.description);
    }

    if (body.workMode !== undefined) {
      if (typeof body.workMode !== 'string' || !['Onsite', 'Hybrid', 'Remote'].includes(body.workMode)) {
        res.status(400).json({ error: 'workMode must be Onsite, Hybrid, or Remote.' });
        return;
      }
      patch.workMode = body.workMode;
    }

    if (body.employmentType !== undefined) {
      if (
        typeof body.employmentType !== 'string' ||
        !['Full-time', 'Part-time', 'Contract', 'Internship'].includes(body.employmentType)
      ) {
        res.status(400).json({ error: 'Invalid employmentType value.' });
        return;
      }
      patch.employmentType = body.employmentType;
    }

    if (body.skills !== undefined) {
      if (!Array.isArray(body.skills)) {
        res.status(400).json({ error: 'skills must be an array of strings.' });
        return;
      }
      patch.skills = body.skills.map((s) => sanitizeText(String(s))).filter(Boolean);
    }

    if (body.salaryRange !== undefined) {
      if (body.salaryRange === null) {
        patch.salaryRange = null;
      } else if (isPlainObject(body.salaryRange)) {
        const min = Number(body.salaryRange.min);
        const max = Number(body.salaryRange.max);
        if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) {
          res.status(400).json({
            error: 'Salary range requires positive numbers with maximum >= minimum.',
          });
          return;
        }
        patch.salaryRange = {
          min,
          max,
          currency: sanitizeText(String(body.salaryRange.currency || 'INR')) || 'INR',
          period: body.salaryRange.period === 'Monthly' ? 'Monthly' : 'Annual',
        };
      } else {
        res.status(400).json({ error: 'salaryRange must be an object or null.' });
        return;
      }
    }

    const updated = await store.updateJob(req.params.jobId, patch);
    res.json({ job: updated });
  });

  app.get('/api/adapters', (_req, res) => {
    res.json({ adapters: listBoardAdapters() });
  });

  app.get('/api/adapters/:board', (req, res) => {
    const adapter = getBoardAdapter(req.params.board);
    if (!adapter) {
      res.status(404).json({ error: `Board adapter "${req.params.board}" was not found.` });
      return;
    }
    res.json({ adapter });
  });

  // Non-sensitive per-board browser session readiness endpoints (never accepts passwords/cookies)
  app.get('/api/board-sessions', async (_req, res) => {
    const sessions = await store.listBoardSessions();
    res.json({ sessions });
  });

  app.post('/api/board-sessions/:boardId', async (req, res) => {
    const adapter = getBoardAdapter(req.params.boardId);
    if (!adapter || !adapter.enabled) {
      res.status(404).json({ error: `Enabled board adapter "${req.params.boardId}" was not found.` });
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const body = req.body;
    if (containsForbiddenCredentialKeys(body)) {
      res.status(400).json({
        error: 'Security policy forbids storing job board passwords, cookies, or credentials.',
      });
      return;
    }

    const isAuthenticated = Boolean(body.isAuthenticated);
    const accountLabel =
      isAuthenticated && typeof body.accountLabel === 'string' && body.accountLabel.trim()
        ? sanitizeText(body.accountLabel)
        : isAuthenticated
          ? 'recruiter@aetheris.example.com'
          : null;

    const updated: BoardSessionStatus = {
      boardId: adapter.boardId,
      isAuthenticated,
      accountLabel,
      verifiedAt: isAuthenticated ? new Date().toISOString() : null,
      mode: body.mode === 'extension' ? 'extension' : 'sandbox',
    };

    const saved = await store.upsertBoardSession(updated);
    res.json({ session: saved });
  });

  app.post('/api/auth/extension-token', async (req, res) => {
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const rawJobId = req.body.jobId;
    const rawBoardId = req.body.boardId;
    const allowDuplicate = req.body.allowDuplicate === true;

    if (
      typeof rawJobId !== 'string' ||
      !rawJobId.trim() ||
      typeof rawBoardId !== 'string' ||
      !rawBoardId.trim()
    ) {
      res.status(400).json({ error: 'Both jobId and boardId strings are required to issue a session token.' });
      return;
    }

    const jobId = rawJobId.trim();
    const boardId = rawBoardId.trim();

    const job = await store.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Job requisition not found.' });
      return;
    }

    const adapter = getBoardAdapter(boardId);
    if (!adapter) {
      res.status(404).json({ error: 'Board adapter not found.' });
      return;
    }
    if (!adapter.enabled) {
      res.status(400).json({
        error: `${adapter.displayName} is not enabled for automated posting yet (${adapter.statusLabel}).`,
      });
      return;
    }

    const payload = buildBoardPayload(job, adapter);
    if (!payload.isValidForLaunch) {
      res.status(422).json({
        error: 'Job requisition is missing required fields for this job board.',
        missingRequiredFields: payload.missingRequiredFields,
      });
      return;
    }

    // Prevent unintended duplicate active posting runs for the same job + board
    if (!allowDuplicate) {
      const existingRuns = await store.listPostingRuns({ jobId: job.id, boardId: adapter.boardId });
      const nowMs = Date.now();
      const activeRun = existingRuns.find(
        (r) =>
          !TERMINAL_STATUSES.has(r.status) &&
          nowMs - new Date(r.updatedAt).getTime() < DUPLICATE_RUN_WINDOW_MS
      );
      if (activeRun) {
        res.status(409).json({
          error: `An active posting run (${activeRun.runId}) is already in progress for ${adapter.shortName}.`,
          existingRun: activeRun,
        });
        return;
      }
    }

    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    const initialRun: PostingRun = {
      runId,
      jobId: job.id,
      jobTitle: job.title,
      boardId: adapter.boardId,
      boardName: adapter.displayName,
      adapterVersion: adapter.version,
      status: 'not_started',
      filledFields: [],
      unfilledFields: [],
      publishedUrl: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    };
    await store.upsertPostingRun(initialRun);

    const { token, expiresAt } = issueExtensionToken({
      userEmail: job.recruiterContact.email || 'recruiter@talonbridge.io',
      tenantId: 'tenant-aetheris',
      jobId: job.id,
      boardId: adapter.boardId,
      runId,
    });

    res.status(201).json({
      token,
      expiresAt,
      run: initialRun,
    });
  });

  app.get('/api/jobs/:jobId/board-payload', async (req, res) => {
    const boardId = typeof req.query.board === 'string' ? req.query.board.trim() : '';
    if (!boardId) {
      res.status(400).json({ error: 'Query parameter "board" is required.' });
      return;
    }

    const authHeader = req.headers.authorization;
    if (authHeader !== undefined) {
      if (!authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Invalid Authorization header format.' });
        return;
      }
      const verification = verifyExtensionToken(authHeader.slice('Bearer '.length).trim());
      if (!verification.valid) {
        res.status(401).json({ error: verification.error });
        return;
      }
      if (
        verification.claims.jobId !== req.params.jobId ||
        verification.claims.boardId !== boardId
      ) {
        res.status(403).json({ error: 'Extension token scope does not match requested job or board.' });
        return;
      }
    }

    const job = await store.getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Job requisition not found.' });
      return;
    }

    const adapter = getBoardAdapter(boardId);
    if (!adapter) {
      res.status(404).json({ error: `Board adapter "${boardId}" was not found.` });
      return;
    }

    const payload = buildBoardPayload(job, adapter);
    res.json(payload);
  });

  app.get('/api/posting-runs', async (req, res) => {
    const runs = await store.listPostingRuns({
      jobId: typeof req.query.jobId === 'string' ? req.query.jobId : undefined,
      boardId: typeof req.query.boardId === 'string' ? req.query.boardId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    res.json({ runs });
  });

  app.post(
    '/api/jobs/:jobId/board-status',
    requireExtensionBearer,
    async (req: AuthenticatedRequest, res) => {
      const claims = req.extensionClaims!;
      const jobId = req.params.jobId;

      if (claims.jobId !== jobId) {
        res.status(403).json({ error: 'Token jobId mismatch.' });
        return;
      }

      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Request body must be a JSON object.' });
        return;
      }

      const body = req.body as {
        runId?: string;
        boardId?: string;
        status?: PostingStatus;
        publishedUrl?: string | null;
        adapterVersion?: string;
        errorMessage?: string | null;
        filledFields?: string[];
        unfilledFields?: UnfilledFieldReport[];
      };

      const boardId = body.boardId || claims.boardId;
      if (boardId !== claims.boardId) {
        res.status(403).json({ error: 'Token boardId mismatch.' });
        return;
      }

      const runId = body.runId || claims.runId;
      if (runId !== claims.runId) {
        res.status(403).json({ error: 'Token runId mismatch.' });
        return;
      }

      if (!body.status || !VALID_POSTING_STATUSES.has(body.status)) {
        res.status(400).json({ error: 'Invalid posting status value.' });
        return;
      }

      if (body.publishedUrl !== undefined && body.publishedUrl !== null) {
        if (typeof body.publishedUrl !== 'string' || !isSafePublishedUrl(body.publishedUrl)) {
          res.status(400).json({ error: 'Published URL must use http, https, or sandbox route.' });
          return;
        }
      }

      const job = await store.getJob(jobId);
      const adapter = getBoardAdapter(boardId);
      if (!job || !adapter) {
        res.status(404).json({ error: 'Job or board adapter not found.' });
        return;
      }

      const existing = await store.getPostingRun(runId);
      if (existing?.status === 'published' && body.status !== 'published') {
        res.status(409).json({ error: 'Cannot revert an already published run back to an earlier stage.' });
        return;
      }

      const now = new Date().toISOString();

      const updatedRun: PostingRun = {
        runId,
        jobId: job.id,
        jobTitle: job.title,
        boardId: adapter.boardId,
        boardName: adapter.displayName,
        adapterVersion: typeof body.adapterVersion === 'string' && body.adapterVersion.trim()
          ? sanitizeText(body.adapterVersion)
          : adapter.version,
        status: body.status,
        filledFields: Array.isArray(body.filledFields)
          ? body.filledFields.map((f) => sanitizeText(String(f)))
          : existing?.filledFields ?? [],
        unfilledFields: Array.isArray(body.unfilledFields)
          ? body.unfilledFields.map((u) => ({
              boardFieldId: sanitizeText(String(u.boardFieldId)),
              label: sanitizeText(String(u.label)),
              reason: sanitizeText(String(u.reason)),
              required: Boolean(u.required),
            }))
          : existing?.unfilledFields ?? [],
        publishedUrl:
          body.publishedUrl !== undefined
            ? body.publishedUrl
              ? sanitizeText(body.publishedUrl)
              : null
            : existing?.publishedUrl ?? null,
        errorMessage:
          body.errorMessage !== undefined
            ? body.errorMessage
              ? sanitizeText(body.errorMessage)
              : null
            : existing?.errorMessage ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      await store.upsertPostingRun(updatedRun);
      res.json({ run: updatedRun });
    }
  );

  app.post(
    '/api/telemetry/fill-run',
    requireExtensionBearer,
    async (req: AuthenticatedRequest, res) => {
      const claims = req.extensionClaims!;
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Request body must be a JSON object.' });
        return;
      }

      const body = req.body as {
        runId?: string;
        boardId?: string;
        adapterVersion?: string;
        totalFields?: number;
        filledCount?: number;
        failedFields?: Array<{ boardFieldId: string; reason: string }>;
        durationMs?: number;
      };

      const boardId = body.boardId || claims.boardId;
      if (boardId !== claims.boardId) {
        res.status(403).json({ error: 'Token boardId mismatch.' });
        return;
      }

      const runId = body.runId || claims.runId;
      if (runId !== claims.runId) {
        res.status(403).json({ error: 'Token runId mismatch.' });
        return;
      }

      const safeCount = (val: unknown): number => {
        const num = Number(val);
        return Number.isFinite(num) && num >= 0 ? Math.floor(num) : 0;
      };

      const event: FillTelemetryEvent = {
        id: `tel-${crypto.randomUUID().slice(0, 8)}`,
        runId,
        jobId: claims.jobId,
        boardId,
        adapterVersion: sanitizeText(String(body.adapterVersion || '1.0.0')),
        totalFields: safeCount(body.totalFields),
        filledCount: safeCount(body.filledCount),
        failedFields: Array.isArray(body.failedFields)
          ? body.failedFields.map((f) => ({
              boardFieldId: sanitizeText(String(f.boardFieldId)),
              reason: sanitizeText(String(f.reason)),
            }))
          : [],
        durationMs: safeCount(body.durationMs),
        timestamp: new Date().toISOString(),
      };

      await store.recordTelemetry(event);
      res.status(201).json({ event });
    }
  );

  app.get('/api/telemetry/fill-run', async (_req, res) => {
    const events = await store.listTelemetry();
    res.json({ events });
  });

  // --- Candidate Pulling & Pipeline Endpoints (Section 3.10 + Inbound Email Import) ---

  app.post('/api/auth/capture-token', (req, res) => {
    if (req.body !== undefined && !isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }
    const rawEmail =
      isPlainObject(req.body) && typeof req.body.recruiterEmail === 'string' && req.body.recruiterEmail.trim()
        ? sanitizeText(req.body.recruiterEmail)
        : 'recruiter@aetheris.example.com';

    const { token, expiresAt } = issueCaptureToken({
      userEmail: rawEmail,
      tenantId: 'tenant-aetheris',
    });

    res.status(201).json({
      token,
      expiresAt,
      purpose: 'candidate_capture',
    });
  });

  app.get('/api/candidates', async (req, res) => {
    const candidates = await store.listCandidates({
      jobId: typeof req.query.jobId === 'string' ? req.query.jobId : undefined,
      stage: typeof req.query.stage === 'string' ? req.query.stage : undefined,
      source: typeof req.query.source === 'string' ? req.query.source : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    res.json({ candidates });
  });

  app.post('/api/candidates/check-duplicate', async (req, res) => {
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const existing = await store.listCandidates();
    const result = detectCandidateDuplicate(
      {
        fullName: typeof body.fullName === 'string' ? body.fullName : null,
        email: typeof body.email === 'string' ? body.email : null,
        phone: typeof body.phone === 'string' ? body.phone : null,
        profileUrl: typeof body.profileUrl === 'string' ? body.profileUrl : null,
      },
      existing
    );
    res.json(result);
  });

  const saveCandidateWithDuplicateResolution = async (params: {
    fullName: string;
    email: string | null;
    phone: string | null;
    profileUrl: string | null;
    currentTitle: string | null;
    experienceSummary: string | null;
    skills: string[];
    sourcePlatform: CandidateSourcePlatform;
    job: JobRequisition;
    stage: CandidateStage;
    resumeUpload: ResumeUploadPayload | null;
    resolution: 'auto' | 'merge' | 'create_new';
    targetCandidateId?: string;
    noteAction: 'captured' | 'email_imported';
    noteSummaryPrefix: string;
  }): Promise<
    | {
        ok: true;
        status: 200 | 201;
        action: 'created' | 'updated';
        candidate: CandidateRecord;
        duplicate: ReturnType<typeof detectCandidateDuplicate>;
      }
    | {
        ok: false;
        status: 400 | 409;
        error: string;
        duplicate?: ReturnType<typeof detectCandidateDuplicate>;
      }
  > => {
    const existingCandidates = await store.listCandidates();
    const duplicate = detectCandidateDuplicate(
      {
        fullName: params.fullName,
        email: params.email,
        phone: params.phone,
        profileUrl: params.profileUrl,
      },
      existingCandidates
    );

    if (duplicate.status === 'conflict' && params.resolution === 'auto') {
      return {
        ok: false,
        status: 409,
        error: duplicate.reason || 'Duplicate candidate conflict requires manual confirmation.',
        duplicate,
      };
    }

    let resumeMeta: CandidateResumeMeta | null = null;
    if (params.resumeUpload) {
      try {
        resumeMeta = await store.saveResumeFile(params.resumeUpload);
      } catch (err) {
        return {
          ok: false,
          status: 400,
          error: err instanceof Error ? err.message : 'Resume file upload failed.',
        };
      }
    }

    const now = new Date().toISOString();
    const shouldMerge =
      params.resolution === 'merge' ||
      (duplicate.status === 'exact_match' && params.resolution === 'auto');

    if (shouldMerge && duplicate.matches.length > 0) {
      const targetId = params.targetCandidateId || duplicate.matches[0].candidateId;
      const matched = existingCandidates.find((c) => c.id === targetId) ?? existingCandidates.find((c) => c.id === duplicate.matches[0].candidateId);

      if (matched) {
        const mergedSkills = Array.from(new Set([...matched.skills, ...params.skills]));
        const existingAppIdx = matched.applications.findIndex((a) => a.jobId === params.job.id);
        const nextApplications = [...matched.applications];

        if (existingAppIdx === -1) {
          nextApplications.unshift({
            jobId: params.job.id,
            jobCode: params.job.code,
            jobTitle: params.job.title,
            stage: params.stage,
            sourcePlatform: params.sourcePlatform,
            capturedAt: now,
            updatedAt: now,
          });
        } else {
          nextApplications[existingAppIdx] = {
            ...nextApplications[existingAppIdx],
            stage: params.stage,
            updatedAt: now,
          };
        }

        const updatedCandidate: CandidateRecord = {
          ...matched,
          fullName: matched.fullName || params.fullName,
          email: matched.email ?? params.email,
          phone: matched.phone ?? params.phone,
          profileUrl: matched.profileUrl ?? params.profileUrl,
          currentTitle: params.currentTitle || matched.currentTitle,
          experienceSummary: params.experienceSummary || matched.experienceSummary,
          skills: mergedSkills,
          resume: resumeMeta ?? matched.resume,
          applications: nextApplications,
          notes: [
            {
              id: `note-${crypto.randomUUID().slice(0, 8)}`,
              action: 'merged',
              summary: `${params.noteSummaryPrefix} merged into existing profile for ${params.job.code} (${params.stage}).`,
              timestamp: now,
            },
            ...matched.notes,
          ],
          updatedAt: now,
        };

        await store.upsertCandidate(updatedCandidate);
        return {
          ok: true,
          status: 200,
          action: 'updated',
          candidate: updatedCandidate,
          duplicate,
        };
      }
    }

    const newCandidate: CandidateRecord = {
      id: `cand-${crypto.randomUUID().slice(0, 8)}`,
      fullName: params.fullName,
      email: params.email,
      phone: params.phone,
      profileUrl: params.profileUrl,
      currentTitle: params.currentTitle,
      experienceSummary: params.experienceSummary,
      skills: params.skills,
      sourcePlatform: params.sourcePlatform,
      resume: resumeMeta,
      applications: [
        {
          jobId: params.job.id,
          jobCode: params.job.code,
          jobTitle: params.job.title,
          stage: params.stage,
          sourcePlatform: params.sourcePlatform,
          capturedAt: now,
          updatedAt: now,
        },
      ],
      notes: [
        {
          id: `note-${crypto.randomUUID().slice(0, 8)}`,
          action: params.noteAction,
          summary: `${params.noteSummaryPrefix} added to ${params.job.code} (${params.stage}).`,
          timestamp: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    await store.upsertCandidate(newCandidate);
    return {
      ok: true,
      status: 201,
      action: 'created',
      candidate: newCandidate,
      duplicate,
    };
  };

  const handleCandidateCapture = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (containsForbiddenCredentialKeys(body)) {
      res.status(400).json({ error: 'Credentials or cookies cannot be submitted to candidate capture.' });
      return;
    }

    const fullName = typeof body.fullName === 'string' ? sanitizeText(body.fullName) : '';
    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Candidate full name is required (at least 2 characters).' });
      return;
    }

    let email: string | null = null;
    if (typeof body.email === 'string' && body.email.trim()) {
      const normalized = normalizeEmail(body.email);
      if (!normalized) {
        res.status(400).json({ error: 'Candidate email address is invalid.' });
        return;
      }
      email = normalized;
    }

    const phone =
      typeof body.phone === 'string' && body.phone.trim() ? sanitizeText(body.phone) : null;

    let profileUrl: string | null = null;
    if (typeof body.profileUrl === 'string' && body.profileUrl.trim()) {
      const rawUrl = body.profileUrl.trim();
      if (!isSafeHttpUrl(rawUrl)) {
        res.status(400).json({ error: 'Profile URL must start with http:// or https://.' });
        return;
      }
      profileUrl = rawUrl;
    }

    const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
    if (!jobId) {
      res.status(400).json({ error: 'Target jobId is required.' });
      return;
    }
    const job = await store.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Selected job requisition was not found.' });
      return;
    }

    const stage = (typeof body.stage === 'string' ? body.stage.trim() : 'Sourced') as CandidateStage;
    if (!VALID_CANDIDATE_STAGES.has(stage)) {
      res.status(400).json({ error: 'Invalid candidate pipeline stage.' });
      return;
    }

    const sourcePlatform = (
      typeof body.sourcePlatform === 'string' ? body.sourcePlatform.trim().toLowerCase() : 'manual'
    ) as CandidateSourcePlatform;
    if (!VALID_SOURCE_PLATFORMS.has(sourcePlatform)) {
      res.status(400).json({ error: 'Unsupported candidate source platform.' });
      return;
    }

    const currentTitle =
      typeof body.currentTitle === 'string' && body.currentTitle.trim()
        ? sanitizeText(body.currentTitle)
        : null;
    const experienceSummary =
      typeof body.experienceSummary === 'string' && body.experienceSummary.trim()
        ? sanitizeText(body.experienceSummary)
        : null;

    let skills: string[] = [];
    if (Array.isArray(body.skills)) {
      skills = Array.from(
        new Set(body.skills.map((s) => sanitizeText(String(s))).filter(Boolean))
      );
    } else if (typeof body.skills === 'string' && body.skills.trim()) {
      skills = Array.from(
        new Set(
          body.skills
            .split(',')
            .map((s) => sanitizeText(s))
            .filter(Boolean)
        )
      );
    }

    let resumeUpload: ResumeUploadPayload | null = null;
    if (body.resume !== undefined && body.resume !== null) {
      if (
        !isPlainObject(body.resume) ||
        typeof body.resume.fileName !== 'string' ||
        typeof body.resume.contentBase64 !== 'string'
      ) {
        res.status(400).json({ error: 'Resume payload must contain fileName, mimeType, and contentBase64.' });
        return;
      }
      resumeUpload = {
        fileName: body.resume.fileName,
        mimeType:
          typeof body.resume.mimeType === 'string'
            ? body.resume.mimeType
            : 'application/octet-stream',
        contentBase64: body.resume.contentBase64,
      };
    }

    const rawResolution = typeof body.resolution === 'string' ? body.resolution.trim() : 'auto';
    if (!['auto', 'merge', 'create_new'].includes(rawResolution)) {
      res.status(400).json({ error: 'Invalid duplicate resolution option.' });
      return;
    }

    const result = await saveCandidateWithDuplicateResolution({
      fullName,
      email,
      phone,
      profileUrl,
      currentTitle,
      experienceSummary,
      skills,
      sourcePlatform,
      job,
      stage,
      resumeUpload,
      resolution: rawResolution as 'auto' | 'merge' | 'create_new',
      targetCandidateId:
        typeof body.targetCandidateId === 'string' ? body.targetCandidateId : undefined,
      noteAction: 'captured',
      noteSummaryPrefix: `Captured from ${sourcePlatform}`,
    });

    if (!result.ok) {
      res.status(result.status).json({
        error: result.error,
        duplicate: result.duplicate,
        resolutionRequired: result.status === 409,
      });
      return;
    }

    res.status(result.status).json({
      action: result.action,
      candidate: result.candidate,
      duplicate: result.duplicate,
    });
  };

  app.post('/api/candidates/capture', requireCaptureBearer, (req, res) => {
    void handleCandidateCapture(req as AuthenticatedRequest, res);
  });

  // Alias matching Section 3.10 specification path
  app.post('/candidates/capture', requireCaptureBearer, (req, res) => {
    void handleCandidateCapture(req as AuthenticatedRequest, res);
  });

  app.patch('/api/candidates/:candidateId', async (req, res) => {
    const existing = await store.getCandidate(req.params.candidateId);
    if (!existing) {
      res.status(404).json({ error: 'Candidate record not found.' });
      return;
    }
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const now = new Date().toISOString();
    let nextCandidate: CandidateRecord = { ...existing, updatedAt: now };
    const notes = [...existing.notes];

    if (typeof body.fullName === 'string' && sanitizeText(body.fullName)) {
      nextCandidate.fullName = sanitizeText(body.fullName);
    }
    if (body.currentTitle !== undefined) {
      nextCandidate.currentTitle =
        typeof body.currentTitle === 'string' && body.currentTitle.trim()
          ? sanitizeText(body.currentTitle)
          : null;
    }
    if (body.experienceSummary !== undefined) {
      nextCandidate.experienceSummary =
        typeof body.experienceSummary === 'string' && body.experienceSummary.trim()
          ? sanitizeText(body.experienceSummary)
          : null;
    }

    if (body.stage !== undefined) {
      const stage = String(body.stage).trim() as CandidateStage;
      if (!VALID_CANDIDATE_STAGES.has(stage)) {
        res.status(400).json({ error: 'Invalid candidate stage value.' });
        return;
      }
      const targetJobId =
        typeof body.jobId === 'string' && body.jobId.trim()
          ? body.jobId.trim()
          : existing.applications[0]?.jobId;

      if (targetJobId) {
        nextCandidate = {
          ...nextCandidate,
          applications: existing.applications.map((appLink) =>
            appLink.jobId === targetJobId
              ? { ...appLink, stage, updatedAt: now }
              : appLink
          ),
        };
        notes.unshift({
          id: `note-${crypto.randomUUID().slice(0, 8)}`,
          action: 'stage_changed',
          summary: `Stage moved to ${stage} for ${
            existing.applications.find((a) => a.jobId === targetJobId)?.jobCode || targetJobId
          }.`,
          timestamp: now,
        });
      }
    }

    nextCandidate.notes = notes;
    await store.upsertCandidate(nextCandidate);
    res.json({ candidate: nextCandidate });
  });

  app.get('/api/candidates/:candidateId/resume', async (req, res) => {
    const candidate = await store.getCandidate(req.params.candidateId);
    if (!candidate || !candidate.resume) {
      res.status(404).json({ error: 'Candidate resume not found.' });
      return;
    }

    const buffer = await store.readResumeFile(candidate.resume);
    if (!buffer) {
      res.status(404).json({ error: 'Stored resume file could not be read.' });
      return;
    }

    const safeFileName = candidate.resume.fileName.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', candidate.resume.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  });

  // --- Separate Email-Based Candidate Import Workflow ---

  app.get('/api/candidates/email-imports', async (_req, res) => {
    const logs = await store.listEmailImports();
    res.json({ logs });
  });

  app.post('/api/candidates/import-email', async (req, res) => {
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (containsForbiddenCredentialKeys(body)) {
      res.status(400).json({ error: 'Email credentials cannot be submitted to inbound parser.' });
      return;
    }

    const jobs = await store.listJobs();
    const parsed = parseApplicationEmail(
      {
        rawEmail: typeof body.rawEmail === 'string' ? body.rawEmail : undefined,
        from: typeof body.from === 'string' ? body.from : undefined,
        subject: typeof body.subject === 'string' ? body.subject : undefined,
        textBody: typeof body.textBody === 'string' ? body.textBody : undefined,
        htmlBody: typeof body.htmlBody === 'string' ? body.htmlBody : undefined,
        attachment: isPlainObject(body.attachment)
          ? {
              fileName: String(body.attachment.fileName || 'resume.pdf'),
              mimeType: String(body.attachment.mimeType || 'application/pdf'),
              contentBase64: String(body.attachment.contentBase64 || ''),
            }
          : null,
      },
      jobs
    );

    const targetJobId =
      typeof body.jobId === 'string' && body.jobId.trim()
        ? body.jobId.trim()
        : parsed.matchedJobId;
    const job = targetJobId ? await store.getJob(targetJobId) : undefined;
    const now = new Date().toISOString();

    if (!job) {
      const log: EmailImportLog = {
        id: `eml-${crypto.randomUUID().slice(0, 8)}`,
        senderEmail: parsed.senderEmail,
        subject: parsed.subject,
        matchedJobId: null,
        matchedJobTitle: null,
        candidateId: null,
        outcome: 'failed',
        attachmentName: parsed.attachment?.fileName ?? null,
        importedAt: now,
        message: 'Could not match email to an open ATS job requisition. Select a target job manually.',
      };
      await store.recordEmailImport(log);
      res.status(422).json({
        error: log.message,
        parsed,
        log,
      });
      return;
    }

    const candidateName =
      typeof body.overrideFullName === 'string' && sanitizeText(body.overrideFullName)
        ? sanitizeText(body.overrideFullName)
        : sanitizeText(parsed.fullName);

    if (!candidateName || candidateName.length < 2) {
      const log: EmailImportLog = {
        id: `eml-${crypto.randomUUID().slice(0, 8)}`,
        senderEmail: parsed.senderEmail,
        subject: parsed.subject,
        matchedJobId: job.id,
        matchedJobTitle: job.title,
        candidateId: null,
        outcome: 'failed',
        attachmentName: parsed.attachment?.fileName ?? null,
        importedAt: now,
        message: 'Could not extract candidate name from email content.',
      };
      await store.recordEmailImport(log);
      res.status(422).json({
        error: log.message,
        parsed,
        log,
      });
      return;
    }

    const stage = (
      typeof body.stage === 'string' && VALID_CANDIDATE_STAGES.has(body.stage as CandidateStage)
        ? body.stage
        : 'Applied'
    ) as CandidateStage;

    const rawResolution = typeof body.resolution === 'string' ? body.resolution.trim() : 'auto';
    const resolution = ['auto', 'merge', 'create_new'].includes(rawResolution)
      ? (rawResolution as 'auto' | 'merge' | 'create_new')
      : 'auto';

    const saveResult = await saveCandidateWithDuplicateResolution({
      fullName: candidateName,
      email: normalizeEmail(parsed.email),
      phone: parsed.phone ? sanitizeText(parsed.phone) : null,
      profileUrl: parsed.profileUrl && isSafeHttpUrl(parsed.profileUrl) ? parsed.profileUrl : null,
      currentTitle: parsed.currentTitle ? sanitizeText(parsed.currentTitle) : null,
      experienceSummary: parsed.experienceSummary ? sanitizeText(parsed.experienceSummary) : null,
      skills: parsed.skills,
      sourcePlatform: parsed.sourcePlatform === 'manual' ? 'email' : parsed.sourcePlatform,
      job,
      stage,
      resumeUpload: parsed.attachment,
      resolution,
      noteAction: 'email_imported',
      noteSummaryPrefix: `Imported via email (${parsed.subject})`,
    });

    if (!saveResult.ok) {
      const log: EmailImportLog = {
        id: `eml-${crypto.randomUUID().slice(0, 8)}`,
        senderEmail: parsed.senderEmail,
        subject: parsed.subject,
        matchedJobId: job.id,
        matchedJobTitle: job.title,
        candidateId: saveResult.duplicate?.matches[0]?.candidateId ?? null,
        outcome: saveResult.status === 409 ? 'conflict' : 'failed',
        attachmentName: parsed.attachment?.fileName ?? null,
        importedAt: now,
        message: saveResult.error,
      };
      await store.recordEmailImport(log);
      res.status(saveResult.status).json({
        error: saveResult.error,
        parsed,
        duplicate: saveResult.duplicate,
        resolutionRequired: saveResult.status === 409,
        log,
      });
      return;
    }

    const log: EmailImportLog = {
      id: `eml-${crypto.randomUUID().slice(0, 8)}`,
      senderEmail: parsed.senderEmail,
      subject: parsed.subject,
      matchedJobId: job.id,
      matchedJobTitle: job.title,
      candidateId: saveResult.candidate.id,
      outcome: saveResult.action,
      attachmentName: parsed.attachment?.fileName ?? null,
      importedAt: now,
      message: `${
        saveResult.action === 'updated' ? 'Merged into existing' : 'Created new'
      } candidate "${saveResult.candidate.fullName}" under ${job.code}.`,
    };
    await store.recordEmailImport(log);

    res.status(saveResult.status).json({
      action: saveResult.action,
      parsed,
      candidate: saveResult.candidate,
      duplicate: saveResult.duplicate,
      log,
    });
  });

  // Return JSON (never HTML stack traces) on malformed JSON bodies or unexpected errors
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (
      err &&
      typeof err === 'object' &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.parse.failed'
    ) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    res.status(500).json({ error: 'Unexpected internal server error.' });
  });

  return app;
}
