import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Check,
  CheckCircle2,
  Edit3,
  History,
  Link2,
  MapPin,
  Search,
  Send,
  UserCheck,
} from 'lucide-react';
import { buildSourceAttributedUrl } from '../shared/payloadMapper';
import type { BoardAdapterConfig, BoardSessionStatus, JobRequisition, PostingRun } from '../shared/types';
import { StatusBadge } from './StatusBadge';
import { InfoTooltip } from './ui/InfoTooltip';

interface JobDetailsViewProps {
  jobs: JobRequisition[];
  selectedJobId: string;
  externalEditTrigger?: number;
  runs?: PostingRun[];
  adapters?: BoardAdapterConfig[];
  sessions?: Record<string, BoardSessionStatus>;
  onSelectJob: (jobId: string) => void;
  onOpenPostModal: () => void;
  onUpdateJob: (jobId: string, patch: Partial<JobRequisition>) => Promise<void>;
  onNavigateTab?: (tab: 'history' | 'adapters' | 'mock_board') => void;
}

type DetailTab = 'overview' | 'requirements';

export function JobDetailsView({
  jobs,
  selectedJobId,
  externalEditTrigger = 0,
  runs = [],
  adapters = [],
  sessions = {},
  onSelectJob,
  onOpenPostModal,
  onUpdateJob,
  onNavigateTab,
}: JobDetailsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Open' | 'Draft' | 'Paused'>('All');
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [editingFields, setEditingFields] = useState(false);

  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? jobs[0];

  const [locationDraft, setLocationDraft] = useState('');
  const [salaryMinDraft, setSalaryMinDraft] = useState('');
  const [salaryMaxDraft, setSalaryMaxDraft] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingPatch, setSavingPatch] = useState(false);

  useEffect(() => {
    if (externalEditTrigger > 0 && selectedJob) {
      setLocationDraft(selectedJob.location);
      setSalaryMinDraft(selectedJob.salaryRange ? String(selectedJob.salaryRange.min) : '2400000');
      setSalaryMaxDraft(selectedJob.salaryRange ? String(selectedJob.salaryRange.max) : '3600000');
      setEditError(null);
      setEditingFields(true);
    }
  }, [externalEditTrigger]);

  const filteredJobs = jobs.filter((job) => {
    const matchesStatus = statusFilter === 'All' || job.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      job.title.toLowerCase().includes(q) ||
      job.code.toLowerCase().includes(q) ||
      job.department.toLowerCase().includes(q) ||
      job.location.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  // Real metrics strictly derived from live API state
  const openRolesCount = jobs.filter((j) => j.status === 'Open').length;
  const enabledAdapters = adapters.filter((a) => a.enabled);
  const connectedBoardsCount = enabledAdapters.filter(
    (a) => sessions[a.boardId]?.isAuthenticated
  ).length;
  const publishedRunsCount = runs.filter((r) => r.status === 'published').length;
  const attentionRunsCount = runs.filter(
    (r) =>
      r.status === 'failed' ||
      r.status === 'requires_manual_action' ||
      r.status === 'waiting_for_login'
  ).length;
  const recentRuns = runs.slice(0, 3);

  const missingCoreFields: string[] = [];
  if (selectedJob) {
    if (!selectedJob.location.trim()) missingCoreFields.push('Location');
    if (!selectedJob.salaryRange) missingCoreFields.push('Salary Range');
  }
  const jobIsPostReady = Boolean(selectedJob && missingCoreFields.length === 0);

  const startEditing = () => {
    if (!selectedJob) return;
    setLocationDraft(selectedJob.location);
    setSalaryMinDraft(selectedJob.salaryRange ? String(selectedJob.salaryRange.min) : '2400000');
    setSalaryMaxDraft(selectedJob.salaryRange ? String(selectedJob.salaryRange.max) : '3600000');
    setEditError(null);
    setEditingFields(true);
  };

  const saveQuickEdit = async () => {
    if (!selectedJob) return;
    const trimmedLocation = locationDraft.trim();
    const min = Number(salaryMinDraft);
    const max = Number(salaryMaxDraft);

    if (!trimmedLocation) {
      setEditError('Enter a job location (for example: Bengaluru, Karnataka).');
      return;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) {
      setEditError('Maximum salary must be greater than or equal to minimum salary.');
      return;
    }

    setEditError(null);
    setSavingPatch(true);
    try {
      await onUpdateJob(selectedJob.id, {
        location: trimmedLocation,
        salaryRange: {
          min,
          max,
          currency: selectedJob.salaryRange?.currency || 'INR',
          period: selectedJob.salaryRange?.period || 'Annual',
        },
      });
      setEditingFields(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setSavingPatch(false);
    }
  };

  const connectedRatio =
    enabledAdapters.length > 0 ? Math.round((connectedBoardsCount / enabledAdapters.length) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Real-Data Workspace Overview Strip */}
      <section aria-label="Recruiting workspace summary" className="rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
          <div className="p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Open Roles</span>
              <Briefcase className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {openRolesCount}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">of {jobs.length} total</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab?.('adapters')}
            className="p-4 text-left transition-colors hover:bg-slate-50 sm:p-5"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Connected Boards</span>
              <Link2 className="h-4 w-4 text-[#3B5BDB]" aria-hidden="true" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {connectedBoardsCount}/{enabledAdapters.length || 6}
              </span>
              <span className="text-xs font-medium text-[#3B5BDB]">Manage</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#3B5BDB] transition-[width] duration-300"
                style={{ width: `${connectedRatio}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab?.('history')}
            className="p-4 text-left transition-colors hover:bg-slate-50 sm:p-5"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Published Runs</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {publishedRunsCount}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                of {runs.length} runs
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab?.('history')}
            className="p-4 text-left transition-colors hover:bg-slate-50 sm:p-5"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Needs Attention</span>
              <AlertCircle
                className={`h-4 w-4 ${attentionRunsCount > 0 ? 'text-amber-600' : 'text-slate-400'}`}
                aria-hidden="true"
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`font-mono text-2xl font-bold tabular-nums ${
                  attentionRunsCount > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {attentionRunsCount}
              </span>
              <span className="text-xs text-slate-500">
                {attentionRunsCount > 0 ? 'Review history' : 'All clear'}
              </span>
            </div>
          </button>
        </div>

        {/* Compact Recent Activity Bar */}
        {recentRuns.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-center gap-2 overflow-x-auto text-xs text-slate-600">
              <History className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="font-medium text-slate-700 shrink-0">Recent:</span>
              {recentRuns.map((run, idx) => (
                <span key={run.runId} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  {idx > 0 && <span className="text-slate-300" aria-hidden="true">·</span>}
                  <span className="font-medium text-slate-800">{run.boardName.replace(' (Sandbox PoC)', '').replace(' (Sandbox)', '')}</span>
                  <StatusBadge status={run.status} />
                </span>
              ))}
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('history')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#3B5BDB] hover:underline whitespace-nowrap shrink-0"
              >
                <span>View All Runs</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </section>

      {/* Main Two-Column Requisitions Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Mobile / Tablet compact selector */}
        <section className="xl:hidden rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="mobile-job-select" className="text-sm font-semibold text-slate-900">
              Active Requisition
            </label>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {filteredJobs.length} roles
            </span>
          </div>

          <select
            id="mobile-job-select"
            value={selectedJob?.id ?? ''}
            onChange={(e) => {
              onSelectJob(e.target.value);
              setEditingFields(false);
            }}
            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#3B5BDB] focus:bg-white focus:outline-none"
          >
            {jobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.code} — {job.title} ({job.status})
              </option>
            ))}
          </select>
        </section>

        {/* Desktop Left column: Requisition selector */}
        <section className="hidden xl:block xl:col-span-4 rounded-xl border border-slate-200 bg-white self-start">
          <div className="border-b border-slate-200 p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">Requisitions</h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {filteredJobs.length} roles
              </span>
            </div>

            <div className="mt-3 relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, ID, city..."
                aria-label="Search job requisitions"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#3B5BDB] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="mt-3 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['All', 'Open', 'Draft', 'Paused'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            {filteredJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-8 text-center">
                <Search className="h-8 w-8 text-slate-300" aria-hidden="true" />
                <div className="mt-2 text-sm font-medium text-slate-700">No matching roles</div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('All');
                  }}
                  className="mt-2 text-xs font-semibold text-[#3B5BDB] hover:underline"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              filteredJobs.map((job) => {
                const isSelected = selectedJob?.id === job.id;
                const needsFix = !job.location.trim() || !job.salaryRange;
                return (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => {
                      onSelectJob(job.id);
                      setEditingFields(false);
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#3B5BDB] ${
                      isSelected ? 'bg-[#EEF2FF]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-500 tabular-nums">{job.code}</span>
                      <span
                        className={`font-semibold ${
                          job.status === 'Open'
                            ? 'text-emerald-700'
                            : job.status === 'Draft'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-semibold text-slate-900">{job.title}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                      <span className="truncate">{job.workMode}</span>
                      <span aria-hidden="true">·</span>
                      <span className={needsFix ? 'font-medium text-amber-700 truncate' : 'truncate'}>
                        {needsFix ? 'Needs details' : job.location}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right column: Selected job detail inspector */}
        <section className="xl:col-span-8 rounded-xl border border-slate-200 bg-white">
          {!selectedJob ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Briefcase className="h-10 w-10 text-slate-300" aria-hidden="true" />
              <div className="mt-3 text-sm font-semibold text-slate-900">No requisition selected</div>
              <p className="mt-1 text-xs text-slate-500">Choose a job role to inspect or post to boards.</p>
            </div>
          ) : (
            <div>
              {/* Header */}
              <div className="flex flex-col gap-4 border-b border-slate-200 p-4 sm:p-6 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums">{selectedJob.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedJob.companyName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedJob.department}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-semibold ${
                        selectedJob.status === 'Open' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {selectedJob.status}
                    </span>
                  </div>

                  <h1 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 text-balance">
                    {selectedJob.title}
                  </h1>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                    <span>{selectedJob.employmentType}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedJob.workMode}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span className={selectedJob.location ? '' : 'font-semibold text-amber-700'}>
                        {selectedJob.location || 'Missing location'}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={editingFields ? () => setEditingFields(false) : startEditing}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Edit3 className="h-4 w-4" aria-hidden="true" />
                    <span>{editingFields ? 'Cancel' : 'Edit Details'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenPostModal}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#3B5BDB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2F4BC4] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>Post to Job Boards</span>
                  </button>
                </div>
              </div>

              {/* Visual Readiness Banner */}
              <div
                className={`flex flex-col gap-2 border-b border-slate-200 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6 ${
                  jobIsPostReady ? 'bg-emerald-50/50 text-emerald-900' : 'bg-amber-50/80 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  {jobIsPostReady ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
                      <span>Ready for job board posting</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
                      <span>Missing before posting: {missingCoreFields.join(', ')}</span>
                    </>
                  )}
                  <InfoTooltip
                    label="Posting readiness info"
                    text="Job boards require a valid location and salary range before automation can open the posting form."
                  />
                </div>
                {!jobIsPostReady && !editingFields && (
                  <button
                    type="button"
                    onClick={startEditing}
                    className="font-semibold text-amber-900 underline self-start sm:self-auto"
                  >
                    Complete Missing Fields
                  </button>
                )}
              </div>

              {/* Structured Quick Edit Form */}
              {editingFields && (
                <div className="border-b border-slate-200 bg-slate-50 p-4 sm:p-6">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">Edit Required Job Details</h3>
                    <span className="text-xs text-slate-500">* Required fields</span>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label htmlFor="edit-job-location" className="block text-xs font-medium text-slate-700">
                        Job Location *
                      </label>
                      <input
                        id="edit-job-location"
                        type="text"
                        value={locationDraft}
                        onChange={(e) => setLocationDraft(e.target.value)}
                        placeholder="e.g. Bengaluru, Karnataka"
                        className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-salary-min" className="block text-xs font-medium text-slate-700">
                        Min Salary (INR / Year) *
                      </label>
                      <input
                        id="edit-salary-min"
                        type="number"
                        min={1}
                        value={salaryMinDraft}
                        onChange={(e) => setSalaryMinDraft(e.target.value)}
                        placeholder="2400000"
                        className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#3B5BDB] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-salary-max" className="block text-xs font-medium text-slate-700">
                        Max Salary (INR / Year) *
                      </label>
                      <input
                        id="edit-salary-max"
                        type="number"
                        min={1}
                        value={salaryMaxDraft}
                        onChange={(e) => setSalaryMaxDraft(e.target.value)}
                        placeholder="3600000"
                        className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#3B5BDB] focus:outline-none"
                      />
                    </div>
                  </div>

                  {editError && (
                    <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                      {editError}
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingFields(false)}
                      className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingPatch}
                      onClick={() => void saveQuickEdit()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B1120] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>{savingPatch ? 'Saving...' : 'Save Changes'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* At-a-Glance Summary Metrics */}
              <div className="grid grid-cols-1 gap-4 p-4 sm:p-6 sm:grid-cols-3 border-b border-slate-200">
                <div>
                  <div className="text-xs font-medium text-slate-500">Compensation</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {selectedJob.salaryRange
                      ? `${selectedJob.salaryRange.currency} ${selectedJob.salaryRange.min.toLocaleString('en-US')} – ${selectedJob.salaryRange.max.toLocaleString('en-US')}`
                      : 'Not set'}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {selectedJob.salaryRange ? `${selectedJob.salaryRange.period} CTC` : 'Required'}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-slate-500">Experience</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {selectedJob.experienceRange.minYears}–{selectedJob.experienceRange.maxYears} years
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">Target range</div>
                </div>

                <div>
                  <div className="text-xs font-medium text-slate-500">Recruiter Contact</div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <UserCheck className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">{selectedJob.recruiterContact.name}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 truncate">
                    {selectedJob.recruiterContact.email}
                  </div>
                </div>
              </div>

              {/* Clean Sub-Tabs to Reduce Text Density Without Hiding Any Data */}
              <div className="flex items-center gap-6 border-b border-slate-200 px-4 sm:px-6">
                <button
                  type="button"
                  onClick={() => setDetailTab('overview')}
                  className={`border-b-2 py-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                    detailTab === 'overview'
                      ? 'border-[#3B5BDB] text-[#3B5BDB]'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Overview & Skills
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('requirements')}
                  className={`border-b-2 py-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                    detailTab === 'requirements'
                      ? 'border-[#3B5BDB] text-[#3B5BDB]'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Responsibilities & Qualifications
                </button>
              </div>

              {detailTab === 'overview' ? (
                <div className="space-y-6 p-4 sm:p-6">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Role Overview</h3>
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                      {selectedJob.description}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2 border-t border-slate-200 pt-5">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Required Skills</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-700">
                        {selectedJob.skills.join(' · ')}
                      </p>
                    </div>

                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Benefits & Perks</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-700">
                        {selectedJob.benefits.join(' · ')}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <span>Application URL</span>
                      <InfoTooltip
                        label="Source attribution info"
                        text="AiQod automatically appends ?src=<board> so candidate applications track back to each job board."
                      />
                    </div>
                    <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                      <code className="truncate font-mono text-xs text-slate-800">
                        {buildSourceAttributedUrl(selectedJob.applicationBaseUrl, 'naukri-sandbox')}
                      </code>
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-slate-500 shrink-0">
                        <span>?src=board</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-6 p-4 sm:p-6 md:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Key Responsibilities</h3>
                    <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-slate-700 list-disc pl-4">
                      {selectedJob.responsibilities.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Qualifications</h3>
                    <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-slate-700 list-disc pl-4">
                      {selectedJob.qualifications.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
