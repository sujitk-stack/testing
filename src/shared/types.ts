export type WorkMode = 'Onsite' | 'Hybrid' | 'Remote';

export type EmploymentType = 'Full-time' | 'Part-time' | 'Contract' | 'Internship';

export type PostingStatus =
  | 'not_started'
  | 'connecting'
  | 'opening_board'
  | 'waiting_for_login'
  | 'filling_details'
  | 'ready_for_review'
  | 'requires_manual_action'
  | 'published'
  | 'failed';

export type FieldType = 'text' | 'textarea' | 'select' | 'typeahead' | 'richtext';

export interface SalaryRange {
  min: number;
  max: number;
  currency: string;
  period: 'Annual' | 'Monthly';
}

export interface ExperienceRange {
  minYears: number;
  maxYears: number;
}

export interface RecruiterContact {
  name: string;
  email: string;
  phone?: string;
}

export interface JobRequisition {
  id: string;
  code: string;
  title: string;
  companyName: string;
  department: string;
  employmentType: EmploymentType;
  workMode: WorkMode;
  location: string;
  salaryRange: SalaryRange | null;
  experienceRange: ExperienceRange;
  skills: string[];
  qualifications: string[];
  responsibilities: string[];
  benefits: string[];
  description: string;
  applicationBaseUrl: string;
  recruiterContact: RecruiterContact;
  status: 'Open' | 'Draft' | 'Paused';
  createdAt: string;
  updatedAt: string;
}

export type FieldTransform =
  | 'join_comma'
  | 'join_bullets'
  | 'salary_formatted'
  | 'experience_range'
  | 'application_url_with_src'
  | 'html_paragraphs';

export interface FieldMappingRule {
  atsField: string;
  boardFieldId: string;
  boardFieldLabel: string;
  selector: string;
  type: FieldType;
  required: boolean;
  transform?: FieldTransform;
  optionMap?: Record<string, string>;
  typeaheadOptionSelector?: string;
}

export interface LoginDetectionRules {
  unauthenticatedSelectors: string[];
  authenticatedSelectors: string[];
  loginUrlPatterns: string[];
}

export interface ReadinessDetectionRules {
  formRootSelector: string;
  requiredReadySelectors: string[];
  timeoutMs: number;
}

export interface SuccessDetectionRules {
  confirmationSelector: string;
  publishedUrlSelector: string;
  publishedUrlAttribute?: string;
}

export interface BoardAdapterConfig {
  boardId: string;
  displayName: string;
  shortName: string;
  version: string;
  enabled: boolean;
  isSandbox: boolean;
  statusLabel: 'Operational (Sandbox)' | 'Operational (PoC)' | 'Planned (Not Implemented)';
  description: string;
  postUrl: string;
  allowedOrigins: string[];
  loginDetection: LoginDetectionRules;
  readinessDetection: ReadinessDetectionRules;
  fieldMappings: FieldMappingRule[];
  successDetection: SuccessDetectionRules;
  complianceNote: string;
}

export interface BoardSessionStatus {
  boardId: string;
  isAuthenticated: boolean;
  accountLabel: string | null;
  verifiedAt: string | null;
  mode: 'sandbox' | 'extension';
}

export interface MissingFieldIssue {
  boardFieldId: string;
  boardFieldLabel: string;
  atsField: string;
  reason: string;
}

export interface BoardPayloadResponse {
  jobId: string;
  jobTitle: string;
  boardId: string;
  adapterVersion: string;
  applicationUrl: string;
  mappedValues: Record<string, string>;
  missingRequiredFields: MissingFieldIssue[];
  optionalGaps: Array<{
    boardFieldId: string;
    boardFieldLabel: string;
    atsField: string;
  }>;
  isValidForLaunch: boolean;
}

export interface UnfilledFieldReport {
  boardFieldId: string;
  label: string;
  reason: string;
  required: boolean;
}

export interface PostingRun {
  runId: string;
  jobId: string;
  jobTitle: string;
  boardId: string;
  boardName: string;
  adapterVersion: string;
  status: PostingStatus;
  filledFields: string[];
  unfilledFields: UnfilledFieldReport[];
  publishedUrl: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PostingQueueItem {
  boardId: string;
  boardName: string;
  state: 'queued' | 'active' | 'published' | 'skipped' | 'failed';
  runId: string | null;
  publishedUrl: string | null;
  errorMessage: string | null;
}

export interface PostingQueueState {
  queueId: string;
  jobId: string;
  jobTitle: string;
  activeIndex: number;
  items: PostingQueueItem[];
}

export interface FillTelemetryEvent {
  id: string;
  runId: string;
  jobId: string;
  boardId: string;
  adapterVersion: string;
  totalFields: number;
  filledCount: number;
  failedFields: Array<{ boardFieldId: string; reason: string }>;
  durationMs: number;
  timestamp: string;
}

export interface FillExecutionResult {
  filledFields: string[];
  unfilledFields: UnfilledFieldReport[];
  durationMs: number;
  requiresManualAction: boolean;
}

export const POSTING_STATUS_META: Record<
  PostingStatus,
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger'; description: string }
> = {
  not_started: {
    label: 'Not Started',
    tone: 'neutral',
    description: 'Posting run initialized and waiting for launch.',
  },
  connecting: {
    label: 'Connecting to Extension',
    tone: 'info',
    description: 'Verifying session token and extension connection.',
  },
  opening_board: {
    label: 'Opening Job Board',
    tone: 'info',
    description: 'Opening the employer job-posting form.',
  },
  waiting_for_login: {
    label: 'Waiting for Login',
    tone: 'warning',
    description: 'Sign in manually on the job board to continue.',
  },
  filling_details: {
    label: 'Filling Job Details',
    tone: 'info',
    description: 'Applying ATS fields via the board adapter.',
  },
  ready_for_review: {
    label: 'Ready for Review',
    tone: 'success',
    description: 'Supported fields filled. Review details and manually click Publish.',
  },
  requires_manual_action: {
    label: 'Requires Manual Action',
    tone: 'warning',
    description: 'Some fields could not be filled automatically. Complete them manually before publishing.',
  },
  published: {
    label: 'Published',
    tone: 'success',
    description: 'Job published manually by recruiter and synced back to ATS.',
  },
  failed: {
    label: 'Failed',
    tone: 'danger',
    description: 'Posting run encountered an error and needs attention.',
  },
};

export type CandidateStage =
  | 'Sourced'
  | 'Applied'
  | 'Screening'
  | 'Interview'
  | 'Offer'
  | 'Hired'
  | 'Rejected';

export const CANDIDATE_STAGES: CandidateStage[] = [
  'Sourced',
  'Applied',
  'Screening',
  'Interview',
  'Offer',
  'Hired',
  'Rejected',
];

export const CANDIDATE_STAGE_META: Record<
  CandidateStage,
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }
> = {
  Sourced: { label: 'Sourced', tone: 'neutral' },
  Applied: { label: 'Applied', tone: 'info' },
  Screening: { label: 'Screening', tone: 'info' },
  Interview: { label: 'Interview', tone: 'warning' },
  Offer: { label: 'Offer', tone: 'success' },
  Hired: { label: 'Hired', tone: 'success' },
  Rejected: { label: 'Rejected', tone: 'danger' },
};

export type CandidateSourcePlatform =
  | 'naukri'
  | 'linkedin'
  | 'indeed'
  | 'internshala'
  | 'unstop'
  | 'email'
  | 'manual';

export const CANDIDATE_SOURCE_LABELS: Record<CandidateSourcePlatform, string> = {
  naukri: 'Naukri',
  linkedin: 'LinkedIn',
  indeed: 'Indeed',
  internshala: 'Internshala',
  unstop: 'Unstop',
  email: 'Email Import',
  manual: 'Manual Entry',
};

export interface CandidateResumeMeta {
  fileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface ResumeUploadPayload {
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

export interface ExtractedCandidateDraft {
  fullName: string;
  email: string;
  phone: string;
  profileUrl: string;
  currentTitle: string;
  experienceSummary: string;
  skills: string[];
  sourcePlatform: CandidateSourcePlatform;
  resumeUrl?: string | null;
  resumeFileName?: string | null;
  extractedFields: string[];
  missingFields: string[];
  policyNote?: string | null;
}

export interface CandidateApplicationLink {
  jobId: string;
  jobCode: string;
  jobTitle: string;
  stage: CandidateStage;
  sourcePlatform: CandidateSourcePlatform;
  capturedAt: string;
  updatedAt: string;
}

export interface CandidateActivityNote {
  id: string;
  action: 'captured' | 'merged' | 'stage_changed' | 'email_imported' | 'updated';
  summary: string;
  timestamp: string;
}

export interface CandidateRecord {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  profileUrl: string | null;
  currentTitle: string | null;
  experienceSummary: string | null;
  skills: string[];
  sourcePlatform: CandidateSourcePlatform;
  resume: CandidateResumeMeta | null;
  applications: CandidateApplicationLink[];
  notes: CandidateActivityNote[];
  createdAt: string;
  updatedAt: string;
}

export interface DuplicateMatchDetail {
  candidateId: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  profileUrl: string | null;
  currentTitle: string | null;
  matchedOn: Array<'email' | 'phone' | 'profileUrl'>;
}

export interface DuplicateCheckResult {
  status: 'none' | 'exact_match' | 'conflict';
  matches: DuplicateMatchDetail[];
  reason: string | null;
}

export interface EmailImportLog {
  id: string;
  senderEmail: string;
  subject: string;
  matchedJobId: string | null;
  matchedJobTitle: string | null;
  candidateId: string | null;
  outcome: 'created' | 'updated' | 'conflict' | 'failed';
  attachmentName: string | null;
  importedAt: string;
  message: string;
}

