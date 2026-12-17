import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BoardSessionStatus,
  CandidateRecord,
  CandidateResumeMeta,
  EmailImportLog,
  FillTelemetryEvent,
  JobRequisition,
  PostingRun,
  ResumeUploadPayload,
} from '../src/shared/types';

export interface AtsDatabaseState {
  jobs: JobRequisition[];
  postingRuns: PostingRun[];
  telemetry: FillTelemetryEvent[];
  boardSessions: Record<string, BoardSessionStatus>;
  candidates: CandidateRecord[];
  emailImports: EmailImportLog[];
}

const DEFAULT_BOARD_SESSIONS: Record<string, BoardSessionStatus> = {
  'naukri-sandbox': {
    boardId: 'naukri-sandbox',
    isAuthenticated: true,
    accountLabel: 'recruiter@aetheris.example.com',
    verifiedAt: '2026-12-16T09:00:00.000Z',
    mode: 'sandbox',
  },
  'indeed-sandbox': {
    boardId: 'indeed-sandbox',
    isAuthenticated: false,
    accountLabel: null,
    verifiedAt: null,
    mode: 'sandbox',
  },
  'linkedin-sandbox': {
    boardId: 'linkedin-sandbox',
    isAuthenticated: false,
    accountLabel: null,
    verifiedAt: null,
    mode: 'sandbox',
  },
  'internshala-sandbox': {
    boardId: 'internshala-sandbox',
    isAuthenticated: false,
    accountLabel: null,
    verifiedAt: null,
    mode: 'sandbox',
  },
  'unstop-sandbox': {
    boardId: 'unstop-sandbox',
    isAuthenticated: false,
    accountLabel: null,
    verifiedAt: null,
    mode: 'sandbox',
  },
  'hiremee-sandbox': {
    boardId: 'hiremee-sandbox',
    isAuthenticated: false,
    accountLabel: null,
    verifiedAt: null,
    mode: 'sandbox',
  },
};

const DEFAULT_SEED_DATA: AtsDatabaseState = {
  jobs: [
    {
      id: 'job-101',
      code: 'REQ-2026-014',
      title: 'Senior Full-Stack Engineer (Platform)',
      companyName: 'Aetheris Cloud Systems',
      department: 'Core Platform Engineering',
      employmentType: 'Full-time',
      workMode: 'Hybrid',
      location: 'Bengaluru, Karnataka',
      salaryRange: { min: 2800000, max: 4200000, currency: 'INR', period: 'Annual' },
      experienceRange: { minYears: 5, maxYears: 8 },
      skills: ['TypeScript', 'Angular', 'React', 'Node.js', 'PostgreSQL', 'REST APIs'],
      qualifications: [
        'B.E. / B.Tech or equivalent practical software engineering background',
        '5+ years designing production web platforms and APIs',
      ],
      responsibilities: [
        'Architect and ship multi-tenant workflow services in Node.js and TypeScript',
        'Lead frontend architecture reviews and mentor engineers across squads',
        'Maintain strong security, observability, and API reliability guarantees',
      ],
      benefits: ['Health & Dental Cover', 'Hybrid Work Stipend', 'Learning Budget', 'Flexible Hours'],
      description:
        'We are hiring a Senior Full-Stack Engineer to lead core hiring workflow automation services.\n\nYou will collaborate closely with product, security, and platform teams to deliver reliable enterprise integrations.',
      applicationBaseUrl: 'https://careers.aetheris.example.com/jobs/101',
      recruiterContact: {
        name: 'Ananya Deshmukh',
        email: 'ananya.d@aetheris.example.com',
        phone: '+91-80-4100-9210',
      },
      status: 'Open',
      createdAt: '2026-12-08T09:30:00.000Z',
      updatedAt: '2026-12-15T14:20:00.000Z',
    },
    {
      id: 'job-102',
      code: 'REQ-2026-019',
      title: 'Staff Product Designer (Enterprise Systems)',
      companyName: 'Aetheris Cloud Systems',
      department: 'Product Design',
      employmentType: 'Full-time',
      workMode: 'Remote',
      location: 'Mumbai, Maharashtra',
      salaryRange: { min: 3200000, max: 4600000, currency: 'INR', period: 'Annual' },
      experienceRange: { minYears: 8, maxYears: 12 },
      skills: ['Design Systems', 'Figma', 'Information Architecture', 'Accessibility', 'Prototyping'],
      qualifications: [
        'Proven track record leading B2B SaaS workflows and design systems',
        'Deep understanding of WCAG AA accessibility and dense enterprise UI patterns',
      ],
      responsibilities: [
        'Define end-to-end UX architecture for talent acquisition and workflow tools',
        'Partner with frontend engineering to enforce component and token standards',
      ],
      benefits: ['Remote Home-Office Setup', 'Medical Insurance', 'Annual Sabbatical'],
      description:
        'Shape the next generation of enterprise hiring interfaces with crisp information hierarchy and zero-friction recruiter workflows.',
      applicationBaseUrl: 'https://careers.aetheris.example.com/jobs/102',
      recruiterContact: {
        name: 'Rohan Kulkarni',
        email: 'rohan.k@aetheris.example.com',
      },
      status: 'Open',
      createdAt: '2026-12-10T11:15:00.000Z',
      updatedAt: '2026-12-14T16:45:00.000Z',
    },
    {
      id: 'job-103',
      code: 'REQ-2026-023',
      title: 'Lead Data Platform Engineer',
      companyName: 'Aetheris Cloud Systems',
      department: 'Data Infrastructure',
      employmentType: 'Full-time',
      workMode: 'Onsite',
      location: '',
      salaryRange: null,
      experienceRange: { minYears: 5, maxYears: 8 },
      skills: ['Python', 'Apache Spark', 'Kafka', 'Snowflake'],
      qualifications: ['5+ years building distributed event pipelines'],
      responsibilities: ['Scale real-time telemetry ingestion and analytical storage layers'],
      benefits: ['Comprehensive Health Plan', 'Relocation Support'],
      description:
        'Lead our real-time analytical data infrastructure powering enterprise reporting across customer tenants.',
      applicationBaseUrl: 'https://careers.aetheris.example.com/jobs/103',
      recruiterContact: {
        name: 'Ananya Deshmukh',
        email: 'ananya.d@aetheris.example.com',
      },
      status: 'Draft',
      createdAt: '2026-12-12T08:00:00.000Z',
      updatedAt: '2026-12-16T10:10:00.000Z',
    },
  ],
  postingRuns: [
    {
      runId: 'run-seed-001',
      jobId: 'job-102',
      jobTitle: 'Staff Product Designer (Enterprise Systems)',
      boardId: 'naukri-sandbox',
      boardName: 'Naukri Employer Portal (Sandbox PoC)',
      adapterVersion: '1.2.0',
      status: 'published',
      filledFields: [
        'jobTitle',
        'companyName',
        'employmentType',
        'workMode',
        'location',
        'experienceRange',
        'salaryRange',
        'skills',
        'jobDescription',
        'responsibilities',
        'qualifications',
        'benefits',
        'applicationUrl',
        'recruiterEmail',
      ],
      unfilledFields: [],
      publishedUrl: '/mock-board/naukri-sandbox?publishedJobId=NAUKRI-704192',
      errorMessage: null,
      createdAt: '2026-12-14T17:10:00.000Z',
      updatedAt: '2026-12-14T17:14:22.000Z',
    },
    {
      runId: 'run-seed-002',
      jobId: 'job-101',
      jobTitle: 'Senior Full-Stack Engineer (Platform)',
      boardId: 'naukri-sandbox',
      boardName: 'Naukri Employer Portal (Sandbox PoC)',
      adapterVersion: '1.2.0',
      status: 'failed',
      filledFields: ['jobTitle', 'companyName'],
      unfilledFields: [
        {
          boardFieldId: 'skills',
          label: 'Key Skills',
          reason: 'Timed out waiting for dynamic form section before employer session expired.',
          required: true,
        },
      ],
      publishedUrl: null,
      errorMessage: 'Employer session expired mid-run; re-authenticate and retry.',
      createdAt: '2026-12-15T11:05:00.000Z',
      updatedAt: '2026-12-15T11:06:18.000Z',
    },
  ],
  telemetry: [],
  boardSessions: structuredClone(DEFAULT_BOARD_SESSIONS),
  candidates: [],
  emailImports: [],
};

const MAX_RESUME_BYTES = 5 * 1024 * 1024;
const ALLOWED_RESUME_EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
};

function resolveResumeExtension(fileName: string, mimeType: string): string | null {
  const normMime = mimeType.trim().toLowerCase();
  if (ALLOWED_RESUME_EXTENSIONS[normMime]) {
    return ALLOWED_RESUME_EXTENSIONS[normMime];
  }
  const ext = path.extname(fileName).toLowerCase().replace('.', '');
  if (['pdf', 'doc', 'docx', 'txt'].includes(ext)) {
    return ext;
  }
  return null;
}

export class LocalJsonStore {
  private readonly filePath: string;
  private readonly resumeDir: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath = path.resolve(process.cwd(), '.data', 'ats-store.json')) {
    this.filePath = path.resolve(filePath);
    this.resumeDir = path.resolve(path.dirname(this.filePath), 'resumes');
  }

  private async ensureInitialized(): Promise<AtsDatabaseState> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AtsDatabaseState>;
      const mergedSessions = {
        ...structuredClone(DEFAULT_BOARD_SESSIONS),
        ...(parsed.boardSessions ?? {}),
      };
      return {
        jobs: parsed.jobs ?? structuredClone(DEFAULT_SEED_DATA.jobs),
        postingRuns: parsed.postingRuns ?? structuredClone(DEFAULT_SEED_DATA.postingRuns),
        telemetry: parsed.telemetry ?? [],
        boardSessions: mergedSessions,
        candidates: parsed.candidates ?? [],
        emailImports: parsed.emailImports ?? [],
      };
    } catch {
      const seed = structuredClone(DEFAULT_SEED_DATA);
      await this.persist(seed);
      return seed;
    }
  }

  private async persist(data: AtsDatabaseState): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmpPath, this.filePath);
  }

  private enqueue<T>(fn: (state: AtsDatabaseState) => Promise<{ state: AtsDatabaseState; result: T }>): Promise<T> {
    const next = this.writeChain.then(async () => {
      const current = await this.ensureInitialized();
      const { state, result } = await fn(current);
      await this.persist(state);
      return result;
    });
    this.writeChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async listJobs(): Promise<JobRequisition[]> {
    const state = await this.ensureInitialized();
    return state.jobs;
  }

  async getJob(jobId: string): Promise<JobRequisition | undefined> {
    const state = await this.ensureInitialized();
    return state.jobs.find((j) => j.id === jobId);
  }

  async updateJob(jobId: string, patch: Partial<JobRequisition>): Promise<JobRequisition | undefined> {
    return this.enqueue(async (state) => {
      const idx = state.jobs.findIndex((j) => j.id === jobId);
      if (idx === -1) return { state, result: undefined };
      const existing = state.jobs[idx];
      const updated: JobRequisition = {
        ...existing,
        ...patch,
        id: existing.id,
        code: existing.code,
        updatedAt: new Date().toISOString(),
      };
      state.jobs[idx] = updated;
      return { state, result: updated };
    });
  }

  async listBoardSessions(): Promise<Record<string, BoardSessionStatus>> {
    const state = await this.ensureInitialized();
    return state.boardSessions;
  }

  async upsertBoardSession(session: BoardSessionStatus): Promise<BoardSessionStatus> {
    return this.enqueue(async (state) => {
      state.boardSessions[session.boardId] = session;
      return { state, result: session };
    });
  }

  async listPostingRuns(filters?: {
    jobId?: string;
    boardId?: string;
    status?: string;
    q?: string;
  }): Promise<PostingRun[]> {
    const state = await this.ensureInitialized();
    let runs = [...state.postingRuns];

    if (filters?.jobId) {
      runs = runs.filter((r) => r.jobId === filters.jobId);
    }
    if (filters?.boardId) {
      runs = runs.filter((r) => r.boardId === filters.boardId);
    }
    if (filters?.status && filters.status !== 'all') {
      runs = runs.filter((r) => r.status === filters.status);
    }
    if (filters?.q) {
      const q = filters.q.trim().toLowerCase();
      runs = runs.filter(
        (r) =>
          r.jobTitle.toLowerCase().includes(q) ||
          r.boardName.toLowerCase().includes(q) ||
          (r.errorMessage ?? '').toLowerCase().includes(q)
      );
    }

    return runs.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  async getPostingRun(runId: string): Promise<PostingRun | undefined> {
    const state = await this.ensureInitialized();
    return state.postingRuns.find((r) => r.runId === runId);
  }

  async upsertPostingRun(run: PostingRun): Promise<PostingRun> {
    return this.enqueue(async (state) => {
      const idx = state.postingRuns.findIndex((r) => r.runId === run.runId);
      if (idx === -1) {
        state.postingRuns.unshift(run);
      } else {
        state.postingRuns[idx] = run;
      }
      return { state, result: run };
    });
  }

  async recordTelemetry(event: FillTelemetryEvent): Promise<FillTelemetryEvent> {
    return this.enqueue(async (state) => {
      state.telemetry.unshift(event);
      if (state.telemetry.length > 500) {
        state.telemetry = state.telemetry.slice(0, 500);
      }
      return { state, result: event };
    });
  }

  async listTelemetry(): Promise<FillTelemetryEvent[]> {
    const state = await this.ensureInitialized();
    return state.telemetry;
  }

  async saveResumeFile(upload: ResumeUploadPayload): Promise<CandidateResumeMeta> {
    const ext = resolveResumeExtension(upload.fileName, upload.mimeType);
    if (!ext) {
      throw new Error('Unsupported resume format. Allowed types: PDF, DOC, DOCX, TXT.');
    }

    const cleanBase64 = upload.contentBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
      throw new Error('Invalid base64 resume file content.');
    }

    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0) {
      throw new Error('Uploaded resume file is empty.');
    }
    if (buffer.length > MAX_RESUME_BYTES) {
      throw new Error('Resume file exceeds the 5 MB upload limit.');
    }

    const safeDisplayName =
      path
        .basename(upload.fileName || `resume.${ext}`)
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .slice(0, 120) || `resume.${ext}`;

    const fileId = `res-${crypto.randomUUID()}`;
    const storedFileName = `${fileId}.${ext}`;
    const targetPath = path.resolve(this.resumeDir, storedFileName);
    if (!targetPath.startsWith(this.resumeDir + path.sep)) {
      throw new Error('Blocked invalid resume storage path.');
    }

    await fs.mkdir(this.resumeDir, { recursive: true });
    await fs.writeFile(targetPath, buffer);

    return {
      fileId,
      fileName: safeDisplayName,
      mimeType: upload.mimeType || (ext === 'pdf' ? 'application/pdf' : 'application/octet-stream'),
      sizeBytes: buffer.length,
      uploadedAt: new Date().toISOString(),
    };
  }

  async readResumeFile(meta: CandidateResumeMeta): Promise<Buffer | null> {
    if (!/^res-[a-z0-9-]+$/i.test(meta.fileId)) {
      return null;
    }
    const ext = resolveResumeExtension(meta.fileName, meta.mimeType) || 'pdf';
    const targetPath = path.resolve(this.resumeDir, `${meta.fileId}.${ext}`);
    if (!targetPath.startsWith(this.resumeDir + path.sep)) {
      return null;
    }
    try {
      return await fs.readFile(targetPath);
    } catch {
      return null;
    }
  }

  async listCandidates(filters?: {
    jobId?: string;
    stage?: string;
    source?: string;
    q?: string;
  }): Promise<CandidateRecord[]> {
    const state = await this.ensureInitialized();
    let list = [...state.candidates];

    if (filters?.jobId && filters.jobId !== 'all') {
      list = list.filter((c) => c.applications.some((a) => a.jobId === filters.jobId));
    }
    if (filters?.stage && filters.stage !== 'all') {
      list = list.filter((c) => c.applications.some((a) => a.stage === filters.stage));
    }
    if (filters?.source && filters.source !== 'all') {
      list = list.filter((c) => c.sourcePlatform === filters.source);
    }
    if (filters?.q) {
      const q = filters.q.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.fullName.toLowerCase().includes(q) ||
          (c.email ?? '').toLowerCase().includes(q) ||
          (c.currentTitle ?? '').toLowerCase().includes(q) ||
          c.skills.some((s) => s.toLowerCase().includes(q))
      );
    }

    return list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  async getCandidate(candidateId: string): Promise<CandidateRecord | undefined> {
    const state = await this.ensureInitialized();
    return state.candidates.find((c) => c.id === candidateId);
  }

  async upsertCandidate(candidate: CandidateRecord): Promise<CandidateRecord> {
    return this.enqueue(async (state) => {
      const idx = state.candidates.findIndex((c) => c.id === candidate.id);
      if (idx === -1) {
        state.candidates.unshift(candidate);
      } else {
        state.candidates[idx] = candidate;
      }
      return { state, result: candidate };
    });
  }

  async listEmailImports(): Promise<EmailImportLog[]> {
    const state = await this.ensureInitialized();
    return [...state.emailImports].sort(
      (a, b) => new Date(b.importedAt).getTime() - new Date(a.importedAt).getTime()
    );
  }

  async recordEmailImport(log: EmailImportLog): Promise<EmailImportLog> {
    return this.enqueue(async (state) => {
      state.emailImports.unshift(log);
      if (state.emailImports.length > 200) {
        state.emailImports = state.emailImports.slice(0, 200);
      }
      return { state, result: log };
    });
  }
}
