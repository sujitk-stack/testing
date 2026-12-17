import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Mail,
  RefreshCw,
  Search,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { importCandidateEmailApi, updateCandidateStageApi } from '../services/atsApi';
import {
  CANDIDATE_SOURCE_LABELS,
  CANDIDATE_STAGES,
  CANDIDATE_STAGE_META,
  type CandidateRecord,
  type CandidateStage,
  type EmailImportLog,
  type JobRequisition,
  type ResumeUploadPayload,
} from '../shared/types';

function StageLabel({ stage }: { stage: CandidateStage }) {
  const meta = CANDIDATE_STAGE_META[stage];
  const toneClass: Record<typeof meta.tone, string> = {
    neutral: 'text-slate-700 bg-slate-100',
    info: 'text-[#3B5BDB] bg-[#EEF2FF]',
    warning: 'text-amber-800 bg-amber-50',
    success: 'text-emerald-800 bg-emerald-50',
    danger: 'text-red-800 bg-red-50',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${toneClass[meta.tone]}`}
    >
      {meta.label}
    </span>
  );
}

interface CandidatesPipelineViewProps {
  candidates: CandidateRecord[];
  jobs: JobRequisition[];
  emailImports: EmailImportLog[];
  loading: boolean;
  onRefresh: () => void;
  onCandidateUpdated: (candidate: CandidateRecord) => void;
  onEmailImported: () => void;
  onOpenSandboxCapture: () => void;
}

const SAMPLE_RAW_EML = `From: Naukri Application Alerts <notifications@naukri.com>
Subject: New Application for REQ-2026-014 - Senior Full-Stack Engineer (Platform)

Candidate Name: Kavya Srinivasan
Candidate Email: kavya.srinivasan@example.com
Phone: +91-98450-11223
Current Role: Senior Software Engineer at FinStack
Experience: 6.5 Years
Skills: TypeScript, React, Node.js, PostgreSQL, REST APIs
Profile URL: https://www.naukri.com/profile/kavya-srinivasan

Notes: Looking for Senior Full-Stack Engineer (Platform) opportunities in Bengaluru.`;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read attachment file.'));
    reader.readAsDataURL(file);
  });
}

function isSafeExternalUrl(url: string | null): url is string {
  if (!url) return false;
  return /^https?:\/\//i.test(url);
}

export function CandidatesPipelineView({
  candidates,
  jobs,
  emailImports,
  loading,
  onRefresh,
  onCandidateUpdated,
  onEmailImported,
  onOpenSandboxCapture,
}: CandidatesPipelineViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [jobFilter, setJobFilter] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  // Separate Email-Based Candidate Import Modal State
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailMode, setEmailMode] = useState<'raw' | 'structured'>('raw');
  const [rawEmail, setRawEmail] = useState(SAMPLE_RAW_EML);
  const [emailFrom, setEmailFrom] = useState('notifications@indeed.com');
  const [emailSubject, setEmailSubject] = useState('Application: Staff Product Designer (REQ-2026-019)');
  const [emailBody, setEmailBody] = useState(
    'Candidate Name: Devika Rao\nCandidate Email: devika.rao@example.com\nPhone: +91-98201-55443\nExperience: 8 Years\nSkills: Design Systems, Figma, Accessibility'
  );
  const [emailJobOverride, setEmailJobOverride] = useState('');
  const [emailStage, setEmailStage] = useState<CandidateStage>('Applied');
  const [emailAttachment, setEmailAttachment] = useState<ResumeUploadPayload | null>(null);
  const [importingEmail, setImportingEmail] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailConflict, setEmailConflict] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState<string | null>(null);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return candidates.filter((c) => {
      if (jobFilter !== 'all' && !c.applications.some((a) => a.jobId === jobFilter)) return false;
      if (stageFilter !== 'all' && !c.applications.some((a) => a.stage === stageFilter)) return false;
      if (sourceFilter !== 'all' && c.sourcePlatform !== sourceFilter) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q) ||
        (c.currentTitle ?? '').toLowerCase().includes(q) ||
        c.skills.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [candidates, jobFilter, stageFilter, sourceFilter, searchQuery]);

  const metrics = useMemo(() => {
    const interviewing = candidates.filter((c) =>
      c.applications.some((a) => a.stage === 'Interview' || a.stage === 'Offer' || a.stage === 'Hired')
    ).length;
    const withResume = candidates.filter((c) => Boolean(c.resume)).length;
    return {
      total: candidates.length,
      interviewing,
      withResume,
      emailImports: emailImports.filter((e) => e.outcome === 'created' || e.outcome === 'updated').length,
    };
  }, [candidates, emailImports]);

  const handleStageChange = async (candidateId: string, jobId: string, stage: CandidateStage) => {
    setUpdatingId(candidateId);
    setNotice(null);
    try {
      const updated = await updateCandidateStageApi(candidateId, jobId, stage);
      onCandidateUpdated(updated);
      setNotice({ tone: 'success', text: `Updated ${updated.fullName} to ${stage}.` });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update candidate stage.',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleAttachmentSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const contentBase64 = await fileToBase64(file);
      setEmailAttachment({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64,
      });
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'Unable to read attachment.');
    }
  };

  const handleRunEmailImport = async (resolution: 'auto' | 'merge' | 'create_new' = 'auto') => {
    setImportingEmail(true);
    setEmailError(null);
    setEmailSuccess(null);
    setEmailConflict(false);
    try {
      const res = await importCandidateEmailApi({
        rawEmail: emailMode === 'raw' ? rawEmail : undefined,
        from: emailMode === 'structured' ? emailFrom : undefined,
        subject: emailMode === 'structured' ? emailSubject : undefined,
        textBody: emailMode === 'structured' ? emailBody : undefined,
        jobId: emailJobOverride || undefined,
        stage: emailStage,
        attachment: emailAttachment,
        resolution,
      });

      if (res.status === 409) {
        setEmailConflict(true);
        setEmailError(res.error || 'Duplicate candidate conflict detected.');
        onEmailImported();
        return;
      }
      if (!res.ok) {
        setEmailError(res.error || 'Inbound email import failed.');
        onEmailImported();
        return;
      }

      setEmailSuccess(
        res.action === 'updated'
          ? `Merged email candidate into existing record (${res.candidate?.fullName}).`
          : `Imported ${res.candidate?.fullName} into candidate pipeline.`
      );
      setEmailAttachment(null);
      onEmailImported();
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'Inbound email import failed.');
    } finally {
      setImportingEmail(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Candidates
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Captured job board profiles and email applications mapped to open requisitions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenSandboxCapture}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <UserPlus className="h-4 w-4 text-[#3B5BDB]" aria-hidden="true" />
            <span>Test Board Capture</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEmailModalOpen(true);
              setEmailError(null);
              setEmailSuccess(null);
              setEmailConflict(false);
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#3B5BDB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2F4BC4]"
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            <span>Import from Email</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh candidates"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Pipeline Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Total Candidates</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.total}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Interview &amp; Offer</div>
          <div className="mt-1 font-display text-2xl font-bold text-[#3B5BDB] tabular-nums">
            {metrics.interviewing}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Resumes Stored</div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums">
            {metrics.withResume}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Email Imports</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.emailImports}
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-xs ${
            notice.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, email, skill..."
            aria-label="Search candidates"
            className="w-full min-h-[40px] rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
          />
        </div>

        <select
          value={jobFilter}
          onChange={(e) => setJobFilter(e.target.value)}
          aria-label="Filter by job"
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-[#3B5BDB] focus:outline-none"
        >
          <option value="all">All Job Requisitions</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.code} · {j.title}
            </option>
          ))}
        </select>

        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          aria-label="Filter by stage"
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-[#3B5BDB] focus:outline-none"
        >
          <option value="all">All Pipeline Stages</option>
          {CANDIDATE_STAGES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          aria-label="Filter by source"
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-[#3B5BDB] focus:outline-none"
        >
          <option value="all">All Sources</option>
          {Object.entries(CANDIDATE_SOURCE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {/* Candidate List or Empty State */}
      {filteredCandidates.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <Users className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-slate-900">
            {candidates.length === 0 ? 'No candidates captured yet' : 'No matching candidates'}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Capture profiles directly from job boards using the floating Save to ATS button, or import candidate application emails.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onOpenSandboxCapture}
              className="min-h-[40px] rounded-lg bg-[#3B5BDB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2F4BC4]"
            >
              Capture from Sandbox Profile
            </button>
            <button
              type="button"
              onClick={() => setEmailModalOpen(true)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Import Application Email
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredCandidates.map((cand) => {
            const primaryApp = cand.applications[0];
            const isExpanded = expandedId === cand.id;

            return (
              <div
                key={cand.id}
                className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 transition-colors"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : cand.id)}
                        className="inline-flex items-center gap-1.5 text-left font-display text-base font-bold text-slate-900 hover:text-[#3B5BDB]"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-slate-400" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-400" />
                        )}
                        <span>{cand.fullName}</span>
                      </button>
                      {primaryApp && <StageLabel stage={primaryApp.stage} />}
                      <span className="text-xs font-medium text-slate-500">
                        · {CANDIDATE_SOURCE_LABELS[cand.sourcePlatform]}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pl-5">
                      {cand.currentTitle && <span className="font-medium text-slate-800">{cand.currentTitle}</span>}
                      {cand.experienceSummary && <span>{cand.experienceSummary}</span>}
                      {cand.email && <span className="font-mono">{cand.email}</span>}
                      {cand.phone && <span className="font-mono">{cand.phone}</span>}
                    </div>

                    {cand.skills.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-5 pt-1">
                        {cand.skills.slice(0, 5).map((skill) => (
                          <span
                            key={skill}
                            className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                          >
                            {skill}
                          </span>
                        ))}
                        {cand.skills.length > 5 && (
                          <span className="text-[11px] text-slate-500">
                            +{cand.skills.length - 5} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pl-5 lg:pl-0 shrink-0">
                    {primaryApp && (
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[11px] font-medium text-slate-500">
                          {primaryApp.jobCode} · {primaryApp.jobTitle}
                        </span>
                        <select
                          aria-label={`Stage for ${cand.fullName}`}
                          value={primaryApp.stage}
                          disabled={updatingId === cand.id}
                          onChange={(e) =>
                            void handleStageChange(
                              cand.id,
                              primaryApp.jobId,
                              e.target.value as CandidateStage
                            )
                          }
                          className="min-h-[36px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#3B5BDB] focus:outline-none"
                        >
                          {CANDIDATE_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {cand.resume && (
                      <a
                        href={`/api/candidates/${encodeURIComponent(cand.id)}/resume`}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5 text-[#3B5BDB]" aria-hidden="true" />
                        <span>Resume</span>
                      </a>
                    )}

                    {isSafeExternalUrl(cand.profileUrl) && (
                      <a
                        href={cand.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <span>Profile</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-4 border-t border-slate-200 pt-4 pl-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Job Applications ({cand.applications.length})
                      </div>
                      <ul className="mt-2 space-y-2 text-xs">
                        {cand.applications.map((app) => (
                          <li
                            key={`${app.jobId}-${app.capturedAt}`}
                            className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                          >
                            <div>
                              <span className="font-mono font-semibold text-slate-800">{app.jobCode}</span>{' '}
                              <span className="text-slate-700">{app.jobTitle}</span>
                            </div>
                            <StageLabel stage={app.stage} />
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Audit &amp; Activity History
                      </div>
                      <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                        {cand.notes.map((n) => (
                          <li key={n.id} className="rounded-md bg-slate-50 px-2.5 py-1.5">
                            <span className="font-medium text-slate-800">{n.summary}</span>
                            <span className="ml-2 text-[11px] text-slate-400">
                              {new Date(n.timestamp).toLocaleString()}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Email-Based Candidate Import Modal */}
      {emailModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="email-import-title"
        >
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Mail className="h-5 w-5 text-[#3B5BDB]" aria-hidden="true" />
                <div>
                  <h2 id="email-import-title" className="text-base font-bold text-slate-900">
                    Import Candidate from Email
                  </h2>
                  <p className="text-xs text-slate-500">
                    Parses inbound application emails, matches job requisitions, and saves resume attachments.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                aria-label="Close email import"
                className="rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="flex gap-2 border-b border-slate-200 pb-3">
                <button
                  type="button"
                  onClick={() => setEmailMode('raw')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    emailMode === 'raw'
                      ? 'bg-[#3B5BDB] text-white'
                      : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  Raw Notification / .EML
                </button>
                <button
                  type="button"
                  onClick={() => setEmailMode('structured')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    emailMode === 'structured'
                      ? 'bg-[#3B5BDB] text-white'
                      : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  Email Fields
                </button>
              </div>

              {emailMode === 'raw' ? (
                <div>
                  <label htmlFor="eml-raw-input" className="block text-xs font-semibold text-slate-700">
                    Raw Email Headers &amp; Body
                  </label>
                  <textarea
                    id="eml-raw-input"
                    rows={9}
                    value={rawEmail}
                    onChange={(e) => setRawEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="eml-from" className="block text-xs font-medium text-slate-700">
                        From Address
                      </label>
                      <input
                        id="eml-from"
                        type="text"
                        value={emailFrom}
                        onChange={(e) => setEmailFrom(e.target.value)}
                        className="mt-1 w-full min-h-[38px] rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="eml-subject" className="block text-xs font-medium text-slate-700">
                        Subject
                      </label>
                      <input
                        id="eml-subject"
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        className="mt-1 w-full min-h-[38px] rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="eml-body" className="block text-xs font-medium text-slate-700">
                      Email Body
                    </label>
                    <textarea
                      id="eml-body"
                      rows={5}
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="eml-job-override" className="block text-xs font-semibold text-slate-700">
                    Job Assignment
                  </label>
                  <select
                    id="eml-job-override"
                    value={emailJobOverride}
                    onChange={(e) => setEmailJobOverride(e.target.value)}
                    className="mt-1 w-full min-h-[38px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
                  >
                    <option value="">Auto-match from email subject/body</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.code} · {j.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="eml-stage" className="block text-xs font-semibold text-slate-700">
                    Target Stage
                  </label>
                  <select
                    id="eml-stage"
                    value={emailStage}
                    onChange={(e) => setEmailStage(e.target.value as CandidateStage)}
                    className="mt-1 w-full min-h-[38px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
                  >
                    {CANDIDATE_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span>
                    Attachment:{' '}
                    {emailAttachment ? (
                      <strong className="text-emerald-700">{emailAttachment.fileName}</strong>
                    ) : (
                      <span className="text-slate-500">Optional (.pdf, .docx, .txt)</span>
                    )}
                  </span>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Attach Resume</span>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.txt"
                    onChange={(e) => void handleAttachmentSelect(e)}
                    className="sr-only"
                  />
                </label>
              </div>

              {emailError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {emailError}
                </div>
              )}

              {emailSuccess && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                  {emailSuccess}
                </div>
              )}

              {emailImports.length > 0 && (
                <div className="border-t border-slate-200 pt-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Recent Email Import Log
                  </div>
                  <div className="mt-2 max-h-32 space-y-1.5 overflow-y-auto text-xs">
                    {emailImports.slice(0, 5).map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-1.5"
                      >
                        <span className="truncate text-slate-700">{log.message}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {log.outcome}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                className="min-h-[38px] rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Close
              </button>
              {emailConflict ? (
                <>
                  <button
                    type="button"
                    disabled={importingEmail}
                    onClick={() => void handleRunEmailImport('merge')}
                    className="min-h-[38px] rounded-md border border-[#3B5BDB] bg-white px-4 py-2 text-xs font-semibold text-[#3B5BDB] hover:bg-[#EEF2FF]"
                  >
                    Merge Existing
                  </button>
                  <button
                    type="button"
                    disabled={importingEmail}
                    onClick={() => void handleRunEmailImport('create_new')}
                    className="min-h-[38px] rounded-md bg-[#3B5BDB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2F4BC4]"
                  >
                    Save as New
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={importingEmail}
                  onClick={() => void handleRunEmailImport('auto')}
                  className="min-h-[38px] rounded-md bg-[#3B5BDB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2F4BC4] disabled:opacity-50"
                >
                  {importingEmail ? 'Parsing & Importing...' : 'Parse & Import Candidate'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
