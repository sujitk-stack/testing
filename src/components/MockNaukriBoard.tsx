import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Download,
  Lock,
  LogOut,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { extractCandidateFromDocument } from '../shared/candidateExtractors';
import type {
  BoardAdapterConfig,
  BoardSessionStatus,
  CandidateRecord,
  CandidateSourcePlatform,
  ExtractedCandidateDraft,
  JobRequisition,
} from '../shared/types';
import { CandidateCapturePreviewModal } from './CandidateCapturePreviewModal';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface SandboxCandidateSample {
  id: string;
  label: string;
  fullName: string;
  email: string;
  phone: string;
  currentTitle: string;
  experienceSummary: string;
  skills: string[];
  profilePath: string;
  resumeFileName: string | null;
  resumeText: string | null;
}

const SAMPLE_CANDIDATES: SandboxCandidateSample[] = [
  {
    id: 'full-profile',
    label: 'Priya Nair (Complete + Resume)',
    fullName: 'Priya Nair',
    email: 'priya.nair@example.com',
    phone: '+91-98765-43210',
    currentTitle: 'Senior Backend Engineer at CloudPulse',
    experienceSummary: '6 Years · Bengaluru, Karnataka',
    skills: ['TypeScript', 'Node.js', 'PostgreSQL', 'REST APIs', 'React'],
    profilePath: 'priya-nair-9021',
    resumeFileName: 'Priya_Nair_Resume.txt',
    resumeText:
      'PRIYA NAIR\nSenior Backend Engineer\nEmail: priya.nair@example.com | Phone: +91-98765-43210\nExperience: 6 Years\nSkills: TypeScript, Node.js, PostgreSQL, REST APIs, React',
  },
  {
    id: 'partial-profile',
    label: 'Arjun Mehta (Partial / Masked Contact)',
    fullName: 'Arjun Mehta',
    email: '',
    phone: '',
    currentTitle: 'Staff Product Designer at PixelGrid',
    experienceSummary: '9 Years · Mumbai, Maharashtra',
    skills: ['Design Systems', 'Figma', 'Accessibility'],
    profilePath: 'arjun-mehta-design',
    resumeFileName: null,
    resumeText: null,
  },
  {
    id: 'conflict-profile',
    label: 'Priya Nair (Different Phone — Test Conflict)',
    fullName: 'Priya Nair',
    email: 'priya.nair@example.com',
    phone: '+91-99999-00011',
    currentTitle: 'Principal Platform Architect',
    experienceSummary: '7 Years · Bengaluru, Karnataka',
    skills: ['TypeScript', 'Node.js', 'Kafka', 'PostgreSQL'],
    profilePath: 'priya-nair-9021',
    resumeFileName: null,
    resumeText: null,
  },
];

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function resolveCandidatePlatform(boardId: string): CandidateSourcePlatform {
  if (boardId.startsWith('naukri')) return 'naukri';
  if (boardId.startsWith('linkedin')) return 'linkedin';
  if (boardId.startsWith('indeed')) return 'indeed';
  if (boardId.startsWith('internshala')) return 'internshala';
  if (boardId.startsWith('unstop')) return 'unstop';
  return 'naukri';
}

const KNOWN_LOCATIONS = [
  'Bengaluru, Karnataka',
  'Mumbai, Maharashtra',
  'Hyderabad, Telangana',
  'Pune, Maharashtra',
  'Gurugram, Haryana',
  'Chennai, Tamil Nadu',
  'Remote (India)',
];

interface MockNaukriBoardProps {
  board: BoardAdapterConfig;
  allBoards: BoardAdapterConfig[];
  sessions: Record<string, BoardSessionStatus>;
  jobs?: JobRequisition[];
  initialPortalMode?: 'posting' | 'candidate_capture';
  activeRunId?: string | null;
  publishedJobIdFromQuery?: string | null;
  nextQueuedBoardName?: string | null;
  onSelectBoard: (boardId: string) => void;
  onUpdateBoardSession: (
    boardId: string,
    isAuthenticated: boolean,
    accountLabel?: string
  ) => Promise<void>;
  onAuthenticated?: () => void;
  onAdvanceQueue?: () => void;
  onReturnToAts?: () => void;
  onCandidateCaptured?: (candidate: CandidateRecord, action: 'created' | 'updated') => void;
}

export function MockNaukriBoard({
  board,
  allBoards,
  sessions,
  jobs = [],
  initialPortalMode = 'posting',
  activeRunId = null,
  publishedJobIdFromQuery = null,
  nextQueuedBoardName = null,
  onSelectBoard,
  onUpdateBoardSession,
  onAuthenticated,
  onAdvanceQueue,
  onReturnToAts,
  onCandidateCaptured,
}: MockNaukriBoardProps) {
  const isSignedIn = Boolean(sessions[board.boardId]?.isAuthenticated);
  const [portalMode, setPortalMode] = useState<'posting' | 'candidate_capture'>(initialPortalMode);
  const [sampleIdx, setSampleIdx] = useState(0);
  const [captureDraft, setCaptureDraft] = useState<ExtractedCandidateDraft | null>(null);
  const [captureModalOpen, setCaptureModalOpen] = useState(false);

  useEffect(() => {
    setPortalMode(initialPortalMode);
  }, [initialPortalMode]);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const [delayedSectionReady, setDelayedSectionReady] = useState(false);

  const [jobTitle, setJobTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [employmentType, setEmploymentType] = useState('');
  const [workMode, setWorkMode] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const [selectedLocation, setSelectedLocation] = useState('');
  const [showLocationSuggestions, setShowLocationSuggestions] = useState(false);
  const [experienceBand, setExperienceBand] = useState('');
  const [salaryRange, setSalaryRange] = useState('');
  const [skills, setSkills] = useState('');
  const [responsibilities, setResponsibilities] = useState('');
  const [qualifications, setQualifications] = useState('');
  const [benefits, setBenefits] = useState('');
  const [applicationUrl, setApplicationUrl] = useState('');
  const [recruiterEmail, setRecruiterEmail] = useState('');
  const [vacancyCount, setVacancyCount] = useState('1');
  const [publishError, setPublishError] = useState<string | null>(null);

  const [publishedId, setPublishedId] = useState<string | null>(publishedJobIdFromQuery);
  const descriptionRef = useRef<HTMLDivElement | null>(null);
  const lastRunResetRef = useRef<string | null>(activeRunId);

  const clearFormFields = () => {
    setJobTitle('');
    setCompanyName('');
    setEmploymentType('');
    setWorkMode('');
    setLocationQuery('');
    setSelectedLocation('');
    setExperienceBand('');
    setSalaryRange('');
    setSkills('');
    setResponsibilities('');
    setQualifications('');
    setBenefits('');
    setApplicationUrl('');
    setRecruiterEmail('');
    setVacancyCount('1');
    setPublishError(null);
    if (descriptionRef.current) {
      descriptionRef.current.innerHTML = '';
    }
    document.querySelectorAll('[data-ats-filled], [data-ats-unfilled]').forEach((el) => {
      el.removeAttribute('data-ats-filled');
      el.removeAttribute('data-ats-unfilled');
    });
  };

  useEffect(() => {
    clearFormFields();
    setPublishedId(publishedJobIdFromQuery);
    setLoginError(null);
  }, [board.boardId, publishedJobIdFromQuery]);

  useEffect(() => {
    if (activeRunId && activeRunId !== lastRunResetRef.current) {
      lastRunResetRef.current = activeRunId;
      clearFormFields();
      setPublishedId(publishedJobIdFromQuery);
      setLoginError(null);
    } else if (!activeRunId) {
      lastRunResetRef.current = null;
    }
  }, [activeRunId, publishedJobIdFromQuery]);

  useEffect(() => {
    if (!isSignedIn) {
      setDelayedSectionReady(false);
      return;
    }
    setDelayedSectionReady(false);
    const timer = setTimeout(() => {
      setDelayedSectionReady(true);
    }, 450);
    return () => clearTimeout(timer);
  }, [isSignedIn, board.boardId]);

  const matchingLocations = KNOWN_LOCATIONS.filter((loc) =>
    loc.toLowerCase().includes(locationQuery.trim().toLowerCase())
  );

  const handleManualLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginEmail.trim() || !loginPassword.trim()) {
      setLoginError('Enter an employer email and password.');
      return;
    }
    setLoginError(null);
    setAuthBusy(true);
    try {
      await onUpdateBoardSession(board.boardId, true, loginEmail.trim());
      onAuthenticated?.();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleToggleAuth = async () => {
    setAuthBusy(true);
    try {
      await onUpdateBoardSession(
        board.boardId,
        !isSignedIn,
        !isSignedIn ? 'recruiter@aetheris.example.com' : undefined
      );
      setPublishedId(null);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleManualPublish = () => {
    const effectiveTitle =
      (document.querySelector('#nb-job-title') as HTMLInputElement | null)?.value ?? jobTitle;
    const effectiveCompany =
      (document.querySelector('#nb-company-name') as HTMLInputElement | null)?.value ?? companyName;
    const effectiveLocation =
      selectedLocation ||
      (document.querySelector('#nb-location-typeahead') as HTMLInputElement | null)?.value ||
      locationQuery;
    const effectiveSkills =
      (document.querySelector('#nb-skills-input') as HTMLInputElement | null)?.value ?? skills;

    if (
      !effectiveTitle.trim() ||
      !effectiveCompany.trim() ||
      !effectiveLocation.trim() ||
      !effectiveSkills.trim()
    ) {
      setPublishError(
        'Complete Job Title, Company Name, Job Location, and Key Skills before publishing.'
      );
      return;
    }
    setPublishError(null);
    const prefix = board.shortName.toUpperCase().replace(/[^A-Z]/g, '') || 'JOB';
    const id = `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;
    setPublishedId(id);
  };

  const publishedUrl = publishedId
    ? `/mock-board/${board.boardId}?publishedJobId=${publishedId}`
    : null;

  const hasMapping = (boardFieldId: string) =>
    board.fieldMappings.some((m) => m.boardFieldId === boardFieldId);

  const candidatePlatform = resolveCandidatePlatform(board.boardId);
  const activeSample = SAMPLE_CANDIDATES[sampleIdx] ?? SAMPLE_CANDIDATES[0];
  const sampleProfileUrl = `https://www.${candidatePlatform}.com/profile/${activeSample.profilePath}`;
  const sampleResumeDataUrl = activeSample.resumeText
    ? `data:text/plain;base64,${encodeUtf8Base64(activeSample.resumeText)}`
    : null;

  const handleOpenCandidateCapture = () => {
    const extracted = extractCandidateFromDocument(
      document,
      sampleProfileUrl,
      candidatePlatform
    );
    setCaptureDraft(extracted);
    setCaptureModalOpen(true);
  };

  return (
    <div className="space-y-4">
      <CandidateCapturePreviewModal
        isOpen={captureModalOpen}
        draft={captureDraft}
        jobs={jobs}
        onClose={() => setCaptureModalOpen(false)}
        onSaved={(candidate, action) => {
          onCandidateCaptured?.(candidate, action);
        }}
      />

      <ConfirmDialog
        isOpen={confirmResetOpen}
        title="Reset job form?"
        message="This clears all auto-filled and edited values on the current sandbox form."
        confirmLabel="Reset Form"
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          clearFormFields();
          setPublishedId(null);
          setConfirmResetOpen(false);
        }}
      />

      {/* Sandbox Switcher Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2.5">
            <Building2 className="h-5 w-5 text-[#3B5BDB] shrink-0" aria-hidden="true" />
            <div>
              <div className="text-sm font-bold text-slate-900">{board.displayName}</div>
              <div className="text-xs text-slate-500">
                Controlled sandbox · Test Job Posting auto-fill or One-Click Candidate Capture
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setPortalMode('posting')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  portalMode === 'posting'
                    ? 'bg-[#3B5BDB] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Post Job Form
              </button>
              <button
                type="button"
                onClick={() => setPortalMode('candidate_capture')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  portalMode === 'candidate_capture'
                    ? 'bg-[#3B5BDB] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Candidate Profile
              </button>
            </div>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleToggleAuth()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isSignedIn ? 'Sign Out' : 'Quick Sign-In'}</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
            {onReturnToAts && (
              <button
                type="button"
                onClick={onReturnToAts}
                className="min-h-[38px] rounded-lg bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Back to ATS
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-200 pt-3 pb-0.5">
          {allBoards.map((b) => {
            const active = b.boardId === board.boardId;
            const connected = Boolean(sessions[b.boardId]?.isAuthenticated);
            return (
              <button
                key={b.boardId}
                type="button"
                onClick={() => onSelectBoard(b.boardId)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#3B5BDB] text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{b.shortName}</span>
                <span
                  className={
                    active
                      ? 'text-indigo-100'
                      : connected
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                  }
                >
                  · {connected ? 'Connected' : 'Login'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Candidate Profile Capture Sandbox Mode */}
      {portalMode === 'candidate_capture' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
              <UserCheck className="h-4 w-4 text-[#3B5BDB]" aria-hidden="true" />
              <span>Select Sandbox Candidate Profile:</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_CANDIDATES.map((sample, idx) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => setSampleIdx(idx)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    sampleIdx === idx
                      ? 'bg-[#EEF2FF] text-[#3B5BDB] border border-indigo-200'
                      : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          <div
            data-candidate-profile="true"
            data-candidate-platform={candidatePlatform}
            className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2
                  data-candidate-field="fullName"
                  className="font-display text-xl font-bold text-slate-900"
                >
                  {activeSample.fullName}
                </h2>
                <p
                  data-candidate-field="currentTitle"
                  className="mt-0.5 text-sm font-medium text-slate-700"
                >
                  {activeSample.currentTitle}
                </p>
                <p
                  data-candidate-field="experienceSummary"
                  className="mt-1 text-xs text-slate-500"
                >
                  {activeSample.experienceSummary}
                </p>
              </div>

              <button
                type="button"
                onClick={handleOpenCandidateCapture}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#3B5BDB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2F4BC4]"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>Save to ATS</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="font-semibold text-slate-500">Contact Details</div>
                <div>
                  Email:{' '}
                  {activeSample.email ? (
                    <a
                      href={`mailto:${activeSample.email}`}
                      data-candidate-field="email"
                      className="font-mono text-[#3B5BDB] hover:underline"
                    >
                      {activeSample.email}
                    </a>
                  ) : (
                    <span className="text-slate-400">Masked by board privacy settings</span>
                  )}
                </div>
                <div>
                  Phone:{' '}
                  {activeSample.phone ? (
                    <a
                      href={`tel:${activeSample.phone}`}
                      data-candidate-field="phone"
                      className="font-mono text-slate-800"
                    >
                      {activeSample.phone}
                    </a>
                  ) : (
                    <span className="text-slate-400">Not displayed</span>
                  )}
                </div>
                <div>
                  Profile:{' '}
                  <span data-candidate-field="profileUrl" className="font-mono text-slate-600 break-all">
                    {sampleProfileUrl}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="font-semibold text-slate-500">Resume &amp; Skills</div>
                <div className="flex flex-wrap gap-1.5">
                  {activeSample.skills.map((skill) => (
                    <span
                      key={skill}
                      data-candidate-field="skills"
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
                <div>
                  {sampleResumeDataUrl && activeSample.resumeFileName ? (
                    <a
                      href={sampleResumeDataUrl}
                      download={activeSample.resumeFileName}
                      data-candidate-resume="true"
                      data-resume-filename={activeSample.resumeFileName}
                      className="inline-flex items-center gap-1.5 font-medium text-[#3B5BDB] hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{activeSample.resumeFileName}</span>
                    </a>
                  ) : (
                    <span className="text-slate-400">No resume file attached on this board</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Floating Save to ATS Action Button mirroring Extension Overlay */}
          <button
            type="button"
            data-testid="floating-save-to-ats"
            onClick={handleOpenCandidateCapture}
            className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 rounded-xl bg-[#3B5BDB] px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-[#2F4BC4]"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>Save to ATS</span>
          </button>
        </div>
      )}

      {/* Main Portal Body (Job Posting Automation) */}
      {portalMode === 'posting' && (!isSignedIn ? (
        <div
          data-board-login-form="true"
          className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
        >
          <div className="flex items-center gap-2 text-slate-900">
            <Lock className="h-5 w-5 text-amber-700" aria-hidden="true" />
            <h2 className="text-lg font-bold">{board.shortName} Sign In</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Sign in directly to this board session. Passwords stay in this sandbox and are never saved by AiQod.
          </p>

          <form onSubmit={(e) => void handleManualLogin(e)} className="mt-5 space-y-4">
            <div>
              <label htmlFor="naukri-login-email" className="block text-xs font-medium text-slate-700">
                Employer Email *
              </label>
              <input
                id="naukri-login-email"
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="recruiter@aetheris.example.com"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="naukri-login-password" className="block text-xs font-medium text-slate-700">
                Password *
              </label>
              <input
                id="naukri-login-password"
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter sandbox demo password"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            {loginError && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{loginError}</div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  setLoginEmail('recruiter@aetheris.example.com');
                  setLoginPassword('sandbox-demo-session');
                }}
                className="text-left text-xs font-medium text-[#3B5BDB] hover:underline"
              >
                Use Demo Credentials
              </button>
              <button
                type="submit"
                disabled={authBusy}
                className="min-h-[42px] rounded-lg bg-[#3B5BDB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2F4BC4] disabled:opacity-50"
              >
                {authBusy ? 'Signing In...' : 'Sign In'}
              </button>
            </div>
          </form>
        </div>
      ) : publishedId && publishedUrl ? (
        <div
          data-board-authenticated="true"
          data-board-published="true"
          className="rounded-xl border border-emerald-200 bg-white p-5 sm:p-8"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900">
                Published on {board.shortName}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Confirmed manual submission. The live link is synced to Posting History.
              </p>
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div className="text-slate-500">Published Job URL</div>
                <div
                  data-published-job-url={publishedUrl}
                  className="mt-1 font-mono text-sm font-semibold text-[#3B5BDB] break-all"
                >
                  {publishedUrl}
                </div>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                {nextQueuedBoardName && onAdvanceQueue && (
                  <button
                    type="button"
                    onClick={onAdvanceQueue}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#3B5BDB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2F4BC4]"
                  >
                    <span>Next: {nextQueuedBoardName}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    clearFormFields();
                    setPublishedId(null);
                  }}
                  className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Post Another
                </button>
                {onReturnToAts && (
                  <button
                    type="button"
                    onClick={onReturnToAts}
                    className="min-h-[40px] rounded-lg bg-[#0B1120] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    View Posting History
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <form
          id="naukri-post-job-form"
          data-board-authenticated="true"
          data-board-id={board.boardId}
          onSubmit={(e) => e.preventDefault()}
          className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 space-y-6"
        >
          <div className="flex flex-col gap-1 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                {board.shortName} Job Posting Form
              </h2>
              <p className="text-xs text-slate-500">
                Signed in as{' '}
                <span className="font-medium text-slate-800">
                  {sessions[board.boardId]?.accountLabel || 'Employer Session'}
                </span>{' '}
                · Green fields are auto-filled
              </p>
            </div>
            <span className="text-xs text-slate-500">* Required</span>
          </div>

          {/* Section 1: Role Basics */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              1. Role Basics
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="nb-job-title" className="block text-xs font-medium text-slate-700">
                  Job Title *
                </label>
                <input
                  id="nb-job-title"
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="e.g. Senior Full-Stack Engineer"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="nb-company-name" className="block text-xs font-medium text-slate-700">
                  Company Name *
                </label>
                <input
                  id="nb-company-name"
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Aetheris Cloud Systems"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="nb-employment-type" className="block text-xs font-medium text-slate-700">
                  Employment Type *
                </label>
                <select
                  id="nb-employment-type"
                  value={employmentType}
                  onChange={(e) => setEmploymentType(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                >
                  <option value="">Select type</option>
                  <option value="full_time">Full-time, Permanent</option>
                  <option value="part_time">Part-time</option>
                  <option value="contract">Contract / Freelance</option>
                  <option value="internship">Internship</option>
                </select>
              </div>

              <div>
                <label htmlFor="nb-work-mode" className="block text-xs font-medium text-slate-700">
                  Work Mode *
                </label>
                <select
                  id="nb-work-mode"
                  value={workMode}
                  onChange={(e) => setWorkMode(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                >
                  <option value="">Select mode</option>
                  <option value="onsite">Work from Office (Onsite)</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="remote">Remote</option>
                </select>
              </div>

              <div className="relative md:col-span-2">
                <label htmlFor="nb-location-typeahead" className="block text-xs font-medium text-slate-700">
                  Job Location *
                </label>
                <input
                  id="nb-location-typeahead"
                  type="text"
                  autoComplete="off"
                  value={locationQuery}
                  onFocus={() => setShowLocationSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowLocationSuggestions(false), 150)}
                  onChange={(e) => {
                    setLocationQuery(e.target.value);
                    setSelectedLocation('');
                    setShowLocationSuggestions(true);
                  }}
                  placeholder="Type city name (e.g. Bengaluru, Karnataka)"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                />
                {selectedLocation && (
                  <div className="mt-1 text-[11px] font-medium text-emerald-700">
                    Selected: {selectedLocation}
                  </div>
                )}

                {showLocationSuggestions && matchingLocations.length > 0 && (
                  <ul
                    role="listbox"
                    className="absolute z-20 mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
                  >
                    {matchingLocations.map((loc) => (
                      <li
                        key={loc}
                        role="option"
                        aria-selected={selectedLocation === loc}
                        data-location-option={loc}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setLocationQuery(loc);
                          setSelectedLocation(loc);
                          setShowLocationSuggestions(false);
                        }}
                        onClick={() => {
                          setLocationQuery(loc);
                          setSelectedLocation(loc);
                          setShowLocationSuggestions(false);
                        }}
                        className="cursor-pointer px-3 py-2 text-sm text-slate-800 hover:bg-[#EEF2FF]"
                      >
                        {loc}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Compensation & Experience */}
          <div className="space-y-3 border-t border-slate-200 pt-5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              2. Compensation & Experience
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label htmlFor="nb-experience-band" className="block text-xs font-medium text-slate-700">
                  Experience *
                </label>
                <select
                  id="nb-experience-band"
                  value={experienceBand}
                  onChange={(e) => setExperienceBand(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                >
                  <option value="">Select years</option>
                  <option value="0-1">0 – 1 Years</option>
                  <option value="2-5">2 – 5 Years</option>
                  <option value="5-8">5 – 8 Years</option>
                  <option value="8-12">8 – 12 Years</option>
                  <option value="12+">12+ Years</option>
                </select>
              </div>

              <div>
                <label htmlFor="nb-salary-range" className="block text-xs font-medium text-slate-700">
                  Salary Range *
                </label>
                <input
                  id="nb-salary-range"
                  type="text"
                  value={salaryRange}
                  onChange={(e) => setSalaryRange(e.target.value)}
                  placeholder="INR 28,00,000 – 42,00,000 / Annual"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="nb-vacancy-count" className="block text-xs font-medium text-slate-700">
                  Openings (Optional)
                </label>
                <input
                  id="nb-vacancy-count"
                  type="number"
                  min={1}
                  value={vacancyCount}
                  onChange={(e) => setVacancyCount(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#3B5BDB] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Description & Application */}
          {!delayedSectionReady ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
              Loading {board.shortName} specification fields...
            </div>
          ) : (
            <div className="space-y-4 border-t border-slate-200 pt-5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                3. Description & Application
              </h3>
              <div>
                <label htmlFor="nb-skills-input" className="block text-xs font-medium text-slate-700">
                  Key Skills *
                </label>
                <input
                  id="nb-skills-input"
                  type="text"
                  value={skills}
                  onChange={(e) => setSkills(e.target.value)}
                  placeholder="TypeScript, React, Node.js"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                />
              </div>

              <div>
                <label id="nb-description-label" className="block text-xs font-medium text-slate-700">
                  Role Overview *
                </label>
                <div
                  id="nb-description-editor"
                  ref={descriptionRef}
                  contentEditable
                  suppressContentEditableWarning
                  aria-labelledby="nb-description-label"
                  className="mt-1 min-h-[110px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none space-y-2"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="nb-responsibilities" className="block text-xs font-medium text-slate-700">
                    Responsibilities
                  </label>
                  <textarea
                    id="nb-responsibilities"
                    rows={4}
                    value={responsibilities}
                    onChange={(e) => setResponsibilities(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                  />
                </div>

                {hasMapping('qualifications') && (
                  <div>
                    <label htmlFor="nb-qualifications" className="block text-xs font-medium text-slate-700">
                      Qualifications
                    </label>
                    <textarea
                      id="nb-qualifications"
                      rows={4}
                      value={qualifications}
                      onChange={(e) => setQualifications(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {hasMapping('benefits') && (
                <div>
                  <label htmlFor="nb-benefits" className="block text-xs font-medium text-slate-700">
                    Benefits & Perks
                  </label>
                  <textarea
                    id="nb-benefits"
                    rows={2}
                    value={benefits}
                    onChange={(e) => setBenefits(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="nb-application-url" className="block text-xs font-medium text-slate-700">
                    Application URL *
                  </label>
                  <input
                    id="nb-application-url"
                    type="text"
                    value={applicationUrl}
                    onChange={(e) => setApplicationUrl(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                  />
                </div>

                {hasMapping('recruiterEmail') && (
                  <div>
                    <label htmlFor="nb-recruiter-email" className="block text-xs font-medium text-slate-700">
                      Recruiter Email
                    </label>
                    <input
                      id="nb-recruiter-email"
                      type="email"
                      value={recruiterEmail}
                      onChange={(e) => setRecruiterEmail(e.target.value)}
                      className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {publishError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {publishError}
            </div>
          )}

          {/* Manual Final Publish Bar */}
          <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>Review all details before clicking Publish Job manually.</span>
            </div>

            <button
              id="nb-publish-btn"
              type="button"
              data-action="publish"
              data-testid="manual-publish-job"
              onClick={handleManualPublish}
              className="min-h-[44px] rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
            >
              Publish Job
            </button>
          </div>
        </form>
      ))}
    </div>
  );
}
