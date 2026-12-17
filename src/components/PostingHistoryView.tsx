import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  History,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import type { PostingRun, PostingStatus } from '../shared/types';
import { StatusBadge } from './StatusBadge';

interface PostingHistoryViewProps {
  runs: PostingRun[];
  loading: boolean;
  onRefresh: () => void;
  onOpenPublishedUrl: (url: string) => void;
  onRetryJob: (jobId: string, boardId?: string) => void;
}

export function PostingHistoryView({
  runs,
  loading,
  onRefresh,
  onOpenPublishedUrl,
  onRetryJob,
}: PostingHistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PostingStatus>('all');

  const publishedCount = runs.filter((r) => r.status === 'published').length;
  const reviewCount = runs.filter(
    (r) => r.status === 'ready_for_review' || r.status === 'requires_manual_action'
  ).length;
  const failedCount = runs.filter((r) => r.status === 'failed').length;

  const filtered = runs.filter((run) => {
    const matchesStatus = statusFilter === 'all' || run.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQ =
      !q ||
      run.jobTitle.toLowerCase().includes(q) ||
      run.boardName.toLowerCase().includes(q) ||
      (run.errorMessage ?? '').toLowerCase().includes(q);
    return matchesStatus && matchesQ;
  });

  const formatTimestamp = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-6">
      {/* Visual Summary Bar */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`p-4 text-left transition-colors hover:bg-slate-50 ${
            statusFilter === 'all' ? 'bg-[#EEF2FF]/60' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>All Runs</span>
            <History className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {runs.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('published')}
          className={`p-4 text-left transition-colors hover:bg-slate-50 ${
            statusFilter === 'published' ? 'bg-emerald-50/70' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Published</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {publishedCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('requires_manual_action')}
          className={`p-4 text-left transition-colors hover:bg-slate-50 ${
            statusFilter === 'requires_manual_action' ? 'bg-amber-50/70' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Needs Review / Action</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {reviewCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('failed')}
          className={`p-4 text-left transition-colors hover:bg-slate-50 ${
            statusFilter === 'failed' ? 'bg-red-50/70' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Failed</span>
            <XCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-red-700 tabular-nums">
            {failedCount}
          </div>
        </button>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Posting History</h1>
            <p className="text-xs text-slate-500">
              Track board posting runs, live links, and retries.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {/* Search & Status Filters */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search job or board..."
              aria-label="Filter posting history"
              className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#3B5BDB] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'published', label: 'Published' },
                { id: 'ready_for_review', label: 'Ready' },
                { id: 'requires_manual_action', label: 'Manual Action' },
                { id: 'waiting_for_login', label: 'Login Needed' },
                { id: 'failed', label: 'Failed' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === item.id
                    ? 'bg-[#0B1120] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile Stacked Card Layout (< md) */}
        <div className="divide-y divide-slate-200 md:hidden">
          {loading && runs.length === 0 ? (
            <div className="p-4 space-y-3">
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center">
              <History className="h-9 w-9 text-slate-300" aria-hidden="true" />
              <div className="mt-2 text-sm font-semibold text-slate-800">No runs found</div>
              <p className="mt-1 text-xs text-slate-500">
                Try another filter or post a job to a connected board.
              </p>
            </div>
          ) : (
            filtered.map((run) => (
              <div key={run.runId} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">{run.jobTitle}</div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {run.boardName} · <span className="font-mono">v{run.adapterVersion}</span>
                    </div>
                  </div>
                  <StatusBadge status={run.status} />
                </div>

                <div className="flex items-center justify-between gap-2 font-mono text-xs text-slate-500 tabular-nums">
                  <span>{run.runId}</span>
                  <span>{formatTimestamp(run.updatedAt)}</span>
                </div>

                {run.publishedUrl && (
                  <a
                    href={run.publishedUrl}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenPublishedUrl(run.publishedUrl!);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 font-mono text-xs font-medium text-[#3B5BDB] hover:underline break-all"
                  >
                    <span>Open Published Post</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </a>
                )}

                {run.errorMessage && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                    <span>{run.errorMessage}</span>
                    <button
                      type="button"
                      onClick={() => onRetryJob(run.jobId, run.boardId)}
                      className="font-semibold text-[#3B5BDB] hover:underline whitespace-nowrap shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Desktop Enterprise Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">Job Title</th>
                <th className="px-4 py-3">Board</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Published URL</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-5 py-3">Notes / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading && runs.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx} className="h-12">
                    <td colSpan={6} className="px-5 py-3">
                      <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center">
                      <History className="h-9 w-9 text-slate-300" aria-hidden="true" />
                      <div className="mt-2 text-sm font-semibold text-slate-800">No matching runs</div>
                      <p className="mt-1 text-xs text-slate-500">
                        Select a requisition and click Post to Job Boards to start a run.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((run) => (
                  <tr key={run.runId} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      <div>{run.jobTitle}</div>
                      <div className="font-mono text-xs text-slate-500 tabular-nums">{run.runId}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <div>{run.boardName}</div>
                      <div className="font-mono text-xs text-slate-500">v{run.adapterVersion}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={run.status} />
                    </td>
                    <td className="px-4 py-3">
                      {run.publishedUrl ? (
                        <a
                          href={run.publishedUrl}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenPublishedUrl(run.publishedUrl!);
                          }}
                          className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#3B5BDB] hover:underline"
                        >
                          <span className="max-w-[200px] truncate">{run.publishedUrl}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatTimestamp(run.updatedAt)}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      {run.errorMessage ? (
                        <div className="flex items-center justify-between gap-2 text-red-700">
                          <span className="max-w-xs">{run.errorMessage}</span>
                          <button
                            type="button"
                            onClick={() => onRetryJob(run.jobId, run.boardId)}
                            className="font-semibold text-[#3B5BDB] hover:underline whitespace-nowrap shrink-0"
                          >
                            Retry
                          </button>
                        </div>
                      ) : run.unfilledFields.length > 0 ? (
                        <span className="font-medium text-amber-700">
                          {run.unfilledFields.length} manual field(s)
                        </span>
                      ) : (
                        <span className="text-slate-500">Synced</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
