import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Lock,
  RefreshCw,
  SkipForward,
  X,
} from 'lucide-react';
import type { ExtensionConnectionMode } from '../services/extensionBridge';
import {
  POSTING_STATUS_META,
  type PostingQueueState,
  type PostingRun,
  type PostingStatus,
} from '../shared/types';
import { StatusBadge } from './StatusBadge';

interface PostingProgressPanelProps {
  run: PostingRun;
  queue: PostingQueueState | null;
  runMode?: ExtensionConnectionMode;
  compact?: boolean;
  onToggleCompact?: () => void;
  onResumeAfterLogin: () => void;
  onRetryFill: () => void;
  onSwitchToSandbox?: () => void;
  onConfirmManualPublish?: (publishedUrl?: string) => Promise<void>;
  onOpenBoardView: () => void;
  onAdvanceQueue: () => void;
  onSkipCurrentBoard: () => void;
  onDismiss: () => void;
}

const ORDERED_STAGES: Array<{ id: PostingStatus; shortLabel: string }> = [
  { id: 'not_started', shortLabel: 'Start' },
  { id: 'connecting', shortLabel: 'Connect' },
  { id: 'opening_board', shortLabel: 'Open' },
  { id: 'waiting_for_login', shortLabel: 'Login' },
  { id: 'filling_details', shortLabel: 'Auto-Fill' },
  { id: 'ready_for_review', shortLabel: 'Review' },
  { id: 'published', shortLabel: 'Published' },
];

export function PostingProgressPanel({
  run,
  queue,
  runMode = 'sandbox_bridge',
  compact = false,
  onToggleCompact,
  onResumeAfterLogin,
  onRetryFill,
  onSwitchToSandbox,
  onConfirmManualPublish,
  onOpenBoardView,
  onAdvanceQueue,
  onSkipCurrentBoard,
  onDismiss,
}: PostingProgressPanelProps) {
  const statusMeta = POSTING_STATUS_META[run.status];
  const [showUnfilledDetails, setShowUnfilledDetails] = useState(false);
  const [manualUrlDraft, setManualUrlDraft] = useState('');
  const [confirmingManual, setConfirmingManual] = useState(false);
  const [manualConfirmError, setManualConfirmError] = useState<string | null>(null);

  const hasMoreQueued = Boolean(queue && queue.activeIndex < queue.items.length - 1);
  const nextQueuedBoard =
    queue && hasMoreQueued ? queue.items[queue.activeIndex + 1] : null;

  const getStageStepState = (stage: PostingStatus): 'done' | 'current' | 'pending' => {
    const currentIdx = ORDERED_STAGES.findIndex(
      (s) => s.id === (run.status === 'requires_manual_action' ? 'ready_for_review' : run.status)
    );
    const stageIdx = ORDERED_STAGES.findIndex((s) => s.id === stage);
    if (run.status === 'failed') {
      return stageIdx <= 1 ? 'done' : 'pending';
    }
    if (stageIdx < currentIdx) return 'done';
    if (stageIdx === currentIdx) return 'current';
    return 'pending';
  };

  if (compact) {
    return (
      <section
        aria-label="Active posting status summary"
        className="flex flex-col gap-2.5 rounded-xl border border-indigo-200/80 bg-white px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <StatusBadge status={run.status} />
          <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
            {run.boardName}
          </span>
          <span className="text-xs text-slate-500 truncate hidden sm:inline">
            {run.jobTitle}
          </span>
          {queue && queue.items.length > 1 && (
            <span className="font-mono text-xs font-semibold text-[#3B5BDB] tabular-nums">
              {queue.activeIndex + 1}/{queue.items.length}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {run.status === 'waiting_for_login' && (
            <button
              type="button"
              onClick={onResumeAfterLogin}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Resume</span>
            </button>
          )}
          {run.status === 'published' && nextQueuedBoard && (
            <button
              type="button"
              onClick={onAdvanceQueue}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#3B5BDB] px-3 py-1 text-xs font-semibold text-white hover:bg-[#2F4BC4] whitespace-nowrap"
            >
              <span>Next: {nextQueuedBoard.boardName}</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenBoardView}
            className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            Open Board
          </button>
          {onToggleCompact && (
            <button
              type="button"
              onClick={onToggleCompact}
              aria-label="Expand posting tracker"
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
            >
              <span>Details</span>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close posting tracker"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
      {/* Multi-board queue strip */}
      {queue && queue.items.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-900">
              Queue ({queue.activeIndex + 1}/{queue.items.length})
            </span>
            {queue.items.map((item, idx) => {
              const isCurrent = idx === queue.activeIndex;
              return (
                <span
                  key={item.boardId}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                    item.state === 'published'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : isCurrent
                        ? 'border-[#3B5BDB] bg-[#EEF2FF] text-[#1E3A8A] font-semibold'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                  }`}
                >
                  <span className="font-mono tabular-nums">{idx + 1}.</span>
                  <span>{item.boardName}</span>
                </span>
              );
            })}
          </div>
          {hasMoreQueued && run.status !== 'published' && (
            <button
              type="button"
              onClick={onSkipCurrentBoard}
              className="inline-flex min-h-[32px] items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Skip Board</span>
            </button>
          )}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusBadge status={run.status} />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {run.boardName}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 truncate">
            {run.jobTitle} · <span className="font-mono">{run.runId}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenBoardView}
            className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            Focus Board
          </button>
          {onToggleCompact && (
            <button
              type="button"
              onClick={onToggleCompact}
              aria-label="Minimize posting tracker"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
            >
              <span>Minimize</span>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close posting tracker"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Visual 7-Stage Pipeline */}
      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
        {ORDERED_STAGES.map((stage, idx) => {
          const stepState = getStageStepState(stage.id);
          return (
            <div
              key={stage.id}
              className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                stepState === 'current'
                  ? 'border-[#3B5BDB] bg-[#EEF2FF] text-[#1E3A8A] font-semibold'
                  : stepState === 'done'
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                    : 'border-slate-200 bg-slate-50 text-slate-400'
              }`}
            >
              <span className="font-mono text-[10px] tabular-nums mr-1">0{idx + 1}</span>
              <span>{stage.shortLabel}</span>
            </div>
          );
        })}
      </div>

      {/* Single Focused Next Action */}
      <div className="border-t border-slate-200 pt-3.5">
        {run.status === 'waiting_for_login' ? (
          <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs sm:text-sm text-amber-900">
              <Lock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>Sign in on {run.boardName} below, then resume auto-fill.</span>
            </div>
            <button
              type="button"
              onClick={onResumeAfterLogin}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Check Login & Resume</span>
            </button>
          </div>
        ) : run.status === 'ready_for_review' || run.status === 'requires_manual_action' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-[#EEF2FF]/70 px-3.5 py-2.5 text-xs text-slate-900">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span className="tabular-nums">{run.filledFields.length} auto-filled</span>
                </span>
                {run.unfilledFields.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowUnfilledDetails((prev) => !prev)}
                    className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline"
                  >
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    <span className="tabular-nums">
                      {run.unfilledFields.length} manual ({showUnfilledDetails ? 'Hide' : 'View'})
                    </span>
                  </button>
                )}
                <span className="text-slate-600">
                  Next: Review form & click <strong>Publish Job</strong> manually.
                </span>
              </div>

              <button
                type="button"
                onClick={onRetryFill}
                className="inline-flex items-center gap-1 font-semibold text-[#3B5BDB] hover:underline whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Re-run Fill</span>
              </button>
            </div>

            {showUnfilledDetails && run.unfilledFields.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                {run.unfilledFields.map((field) => (
                  <li key={field.boardFieldId}>
                    <strong>{field.label}</strong>: {field.reason}
                  </li>
                ))}
              </ul>
            )}

            {run.status === 'requires_manual_action' && onConfirmManualPublish && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2 text-xs text-amber-900">
                {run.errorMessage && <div className="font-semibold">{run.errorMessage}</div>}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={manualUrlDraft}
                    onChange={(e) => {
                      setManualUrlDraft(e.target.value);
                      setManualConfirmError(null);
                    }}
                    placeholder="Paste published job URL (optional)"
                    aria-label="Verified published job URL"
                    className="flex-1 min-h-[38px] rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={confirmingManual}
                    onClick={() => {
                      setManualConfirmError(null);
                      setConfirmingManual(true);
                      void onConfirmManualPublish(manualUrlDraft.trim() || undefined)
                        .catch((err) => {
                          setManualConfirmError(
                            err instanceof Error ? err.message : 'Invalid confirmation URL.'
                          );
                        })
                        .finally(() => setConfirmingManual(false));
                    }}
                    className="min-h-[38px] rounded-lg bg-amber-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-900 disabled:opacity-50 whitespace-nowrap"
                  >
                    {confirmingManual ? 'Confirming...' : 'Confirm Published Manually'}
                  </button>
                </div>
                {manualConfirmError && (
                  <div className="font-medium text-red-700">{manualConfirmError}</div>
                )}
              </div>
            )}
          </div>
        ) : run.status === 'published' ? (
          <div className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-emerald-900">
                Published on {run.boardName} and synced to Posting History.
              </div>
              {run.publishedUrl && (
                <a
                  href={run.publishedUrl}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenBoardView();
                  }}
                  className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs font-medium text-emerald-800 hover:underline break-all"
                >
                  <span>{run.publishedUrl}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              )}
            </div>

            {nextQueuedBoard && (
              <button
                type="button"
                onClick={onAdvanceQueue}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#3B5BDB] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#2F4BC4] whitespace-nowrap shrink-0"
              >
                <span>Next: {nextQueuedBoard.boardName}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        ) : run.status === 'failed' ? (
          <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs sm:text-sm text-red-800">
              {run.errorMessage || 'Posting run encountered an error.'}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {runMode === 'chrome_extension' && onSwitchToSandbox && (
                <button
                  type="button"
                  onClick={onSwitchToSandbox}
                  className="min-h-[38px] rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap"
                >
                  Switch to Sandbox
                </button>
              )}
              <button
                type="button"
                onClick={onRetryFill}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-600">{statusMeta.description}</div>
        )}
      </div>
    </section>
  );
}
