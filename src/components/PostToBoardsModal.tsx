import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Chrome,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { fetchBoardPayloadPreview } from '../services/atsApi';
import type { ExtensionConnectionMode } from '../services/extensionBridge';
import type {
  BoardAdapterConfig,
  BoardPayloadResponse,
  BoardSessionStatus,
  JobRequisition,
  PostingRun,
} from '../shared/types';
import { InfoTooltip } from './ui/InfoTooltip';

interface PostToBoardsModalProps {
  isOpen: boolean;
  job: JobRequisition;
  adapters: BoardAdapterConfig[];
  sessions: Record<string, BoardSessionStatus>;
  activeRuns?: PostingRun[];
  preselectedBoardId?: string | null;
  extensionDetected: boolean;
  connectionMode: ExtensionConnectionMode;
  onChangeMode: (mode: ExtensionConnectionMode) => void;
  onRecheckExtension?: () => Promise<boolean>;
  onOpenBoardAdapters: () => void;
  onFixMissingFields?: () => void;
  onResumeExistingRun?: (run: PostingRun) => void;
  onClose: () => void;
  onStartPostingQueue: (
    boardIds: string[],
    mode: ExtensionConnectionMode,
    allowDuplicate?: boolean
  ) => Promise<void>;
}

export function PostToBoardsModal({
  isOpen,
  job,
  adapters,
  sessions,
  activeRuns = [],
  preselectedBoardId = null,
  extensionDetected,
  connectionMode,
  onChangeMode,
  onRecheckExtension,
  onOpenBoardAdapters,
  onFixMissingFields,
  onResumeExistingRun,
  onClose,
  onStartPostingQueue,
}: PostToBoardsModalProps) {
  const sandboxAdapters = adapters.filter((a) => a.enabled);

  const [selectedBoardIds, setSelectedBoardIds] = useState<string[]>(['naukri-sandbox']);
  const [payloadsByBoard, setPayloadsByBoard] = useState<Record<string, BoardPayloadResponse>>({});
  const [loadingValidation, setLoadingValidation] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [checkingExt, setCheckingExt] = useState(false);
  const [showExtGuide, setShowExtGuide] = useState(false);
  const [allowDuplicateOverride, setAllowDuplicateOverride] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setAllowDuplicateOverride(false);
    setLaunchError(null);
    if (preselectedBoardId && sandboxAdapters.some((a) => a.boardId === preselectedBoardId)) {
      setSelectedBoardIds([preselectedBoardId]);
      return;
    }
    const connectedIds = sandboxAdapters
      .filter((a) => sessions[a.boardId]?.isAuthenticated)
      .map((a) => a.boardId);
    setSelectedBoardIds(connectedIds.length > 0 ? connectedIds : ['naukri-sandbox']);
  }, [isOpen, preselectedBoardId]);

  useEffect(() => {
    if (!isOpen || selectedBoardIds.length === 0) {
      setPayloadsByBoard({});
      return;
    }

    let cancelled = false;
    setLoadingValidation(true);
    setValidationError(null);

    void Promise.all(
      selectedBoardIds.map(async (boardId) => {
        const res = await fetchBoardPayloadPreview(job.id, boardId);
        return [boardId, res] as const;
      })
    )
      .then((entries) => {
        if (!cancelled) {
          setPayloadsByBoard(Object.fromEntries(entries));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setValidationError(err instanceof Error ? err.message : 'Unable to validate board fields.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingValidation(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, job.id, selectedBoardIds]);

  if (!isOpen) return null;

  const toggleBoard = (boardId: string) => {
    setLaunchError(null);
    setSelectedBoardIds((prev) =>
      prev.includes(boardId) ? prev.filter((id) => id !== boardId) : [...prev, boardId]
    );
  };

  const selectAllConnected = () => {
    const connected = sandboxAdapters
      .filter((a) => sessions[a.boardId]?.isAuthenticated)
      .map((a) => a.boardId);
    if (connected.length > 0) setSelectedBoardIds(connected);
  };

  const missingSummary = selectedBoardIds.flatMap((boardId) => {
    const payload = payloadsByBoard[boardId];
    if (!payload || payload.isValidForLaunch) return [];
    const boardName = sandboxAdapters.find((a) => a.boardId === boardId)?.shortName ?? boardId;
    return payload.missingRequiredFields.map((issue) => ({
      boardName,
      ...issue,
    }));
  });

  const unauthenticatedSelected = selectedBoardIds.filter(
    (id) => !sessions[id]?.isAuthenticated
  );

  const nowMs = Date.now();
  const conflictingRuns = activeRuns.filter(
    (run) =>
      run.jobId === job.id &&
      selectedBoardIds.includes(run.boardId) &&
      run.status !== 'published' &&
      run.status !== 'failed' &&
      nowMs - new Date(run.updatedAt).getTime() < 15 * 60 * 1000
  );

  const allSelectedValid =
    selectedBoardIds.length > 0 &&
    selectedBoardIds.every((id) => payloadsByBoard[id]?.isValidForLaunch);

  const blockedByDuplicate = conflictingRuns.length > 0 && !allowDuplicateOverride;
  const canLaunch = allSelectedValid && !loadingValidation && !launching && !blockedByDuplicate;

  const handleLaunch = async () => {
    if (!canLaunch) return;
    setLaunchError(null);
    setLaunching(true);
    try {
      await onStartPostingQueue(selectedBoardIds, connectionMode, allowDuplicateOverride);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : 'Unable to start posting workflow.');
    } finally {
      setLaunching(false);
    }
  };

  const handleRecheck = async () => {
    if (!onRecheckExtension) return;
    setCheckingExt(true);
    try {
      await onRecheckExtension();
    } finally {
      setCheckingExt(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-modal-title"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-xl sm:rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-4 sm:px-6 py-4">
          <div className="min-w-0">
            <h2 id="post-modal-title" className="text-base sm:text-lg font-bold text-slate-900">
              Post to Job Boards
            </h2>
            <p className="mt-0.5 truncate text-xs sm:text-sm text-slate-500">
              <span className="font-mono">{job.code}</span> · {job.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Step 1: Runner Mode */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <Chrome className="h-5 w-5 text-slate-700 shrink-0" aria-hidden="true" />
              <div>
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <span>{extensionDetected ? 'Chrome Extension Ready' : 'Sandbox Bridge Active'}</span>
                  <InfoTooltip
                    label="Connection mode details"
                    text="Use Sandbox Bridge to test inside AiQod immediately, or switch to Chrome Extension MV3 when unpacked in your browser."
                  />
                </div>
                {!extensionDetected && (
                  <div className="mt-0.5 flex items-center gap-3 text-xs">
                    {onRecheckExtension && (
                      <button
                        type="button"
                        disabled={checkingExt}
                        onClick={() => void handleRecheck()}
                        className="inline-flex items-center gap-1 font-medium text-[#3B5BDB] hover:underline"
                      >
                        <RefreshCw className={`h-3 w-3 ${checkingExt ? 'animate-spin' : ''}`} aria-hidden="true" />
                        <span>{checkingExt ? 'Checking...' : 'Re-check Extension'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowExtGuide((prev) => !prev)}
                      className="font-medium text-slate-600 hover:underline"
                    >
                      {showExtGuide ? 'Hide Setup' : 'Setup Guide'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-200/80 p-1 self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => onChangeMode('sandbox_bridge')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  connectionMode === 'sandbox_bridge'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sandbox
              </button>
              <button
                type="button"
                disabled={!extensionDetected}
                onClick={() => onChangeMode('chrome_extension')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${
                  connectionMode === 'chrome_extension'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Extension
              </button>
            </div>
          </div>

          {showExtGuide && !extensionDetected && (
            <ol className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1 text-xs text-slate-600 list-decimal pl-5">
              <li>Run <code className="font-mono text-slate-800">npm install && npm run build</code> inside <code className="font-mono text-slate-800">/extension</code>.</li>
              <li>Load <code className="font-mono text-slate-800">extension/.output/chrome-mv3</code> via <code className="font-mono text-slate-800">chrome://extensions</code>.</li>
              <li>Click <strong>Re-check Extension</strong> above.</li>
            </ol>
          )}

          {/* Step 2: Select Boards */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                1. Choose Job Boards ({selectedBoardIds.length})
              </h3>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={selectAllConnected}
                  className="font-semibold text-[#3B5BDB] hover:underline"
                >
                  Select Connected
                </button>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBoardAdapters();
                  }}
                  className="font-medium text-slate-600 hover:text-slate-900 hover:underline"
                >
                  Connect Boards
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {sandboxAdapters.map((adapter) => {
                const selected = selectedBoardIds.includes(adapter.boardId);
                const isConnected = Boolean(sessions[adapter.boardId]?.isAuthenticated);

                return (
                  <button
                    key={adapter.boardId}
                    type="button"
                    onClick={() => toggleBoard(adapter.boardId)}
                    className={`flex min-h-[54px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[#3B5BDB] bg-[#EEF2FF]/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        selected
                          ? 'border-[#3B5BDB] bg-[#3B5BDB] text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>

                    <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900">
                        {adapter.shortName}
                      </span>
                      {isConnected ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Connected</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 whitespace-nowrap">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Login needed</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {unauthenticatedSelected.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <span>
                {unauthenticatedSelected.length} selected board(s) will pause at login until you sign in.
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBoardAdapters();
                }}
                className="font-semibold underline whitespace-nowrap shrink-0"
              >
                Sign In Now
              </button>
            </div>
          )}

          {conflictingRuns.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 text-amber-700 shrink-0" aria-hidden="true" />
                <div>
                  Active run (<span className="font-mono">{conflictingRuns[0].runId}</span>) is already in progress for{' '}
                  <strong>{conflictingRuns.map((r) => r.boardName).join(', ')}</strong>.
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowDuplicateOverride}
                    onChange={(e) => setAllowDuplicateOverride(e.target.checked)}
                    className="rounded border-amber-400 text-[#3B5BDB]"
                  />
                  <span>Start a fresh run anyway</span>
                </label>
                {onResumeExistingRun && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onResumeExistingRun(conflictingRuns[0]);
                    }}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                  >
                    Resume Existing Run
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Step 3: Readiness Check */}
          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">2. Field Readiness</h3>
              <div className="inline-flex items-center gap-1 text-xs text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-[#3B5BDB]" aria-hidden="true" />
                <span>Manual Publish Required</span>
                <InfoTooltip
                  label="Manual publish safety"
                  text="Automation fills supported fields and stops for your review. You always click the final Publish button manually."
                />
              </div>
            </div>

            {selectedBoardIds.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">Select at least one board to validate fields.</p>
            ) : loadingValidation ? (
              <div className="mt-2.5 h-5 w-1/2 animate-pulse rounded bg-slate-200" />
            ) : validationError ? (
              <div className="mt-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {validationError}
              </div>
            ) : missingSummary.length > 0 ? (
              <div className="mt-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-red-800">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Missing required job fields</span>
                  </div>
                  {onFixMissingFields && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onFixMissingFields();
                      }}
                      className="rounded-lg bg-red-700 px-3 py-1 text-xs font-semibold text-white hover:bg-red-800"
                    >
                      Fix Missing Fields
                    </button>
                  )}
                </div>
                <ul className="space-y-1 text-xs text-red-700 list-disc pl-5">
                  {missingSummary.map((issue, idx) => (
                    <li key={`${issue.boardName}-${issue.boardFieldId}-${idx}`}>
                      <strong>{issue.boardName} — {issue.boardFieldLabel}</strong>: {issue.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="mt-2.5 flex items-center gap-2 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>All required fields ready for {selectedBoardIds.length} board(s).</span>
              </div>
            )}
          </div>

          {launchError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {launchError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-slate-200 bg-slate-50 px-4 sm:px-6 py-3.5">
          <span className="text-xs text-slate-500">
            {selectedBoardIds.length > 1
              ? `Sequential queue (${selectedBoardIds.length} boards)`
              : 'Single-board run'}
          </span>
          <div className="flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canLaunch}
              onClick={() => void handleLaunch()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#3B5BDB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2F4BC4] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>
                {launching
                  ? 'Starting...'
                  : selectedBoardIds.length > 1
                    ? `Start Queue (${selectedBoardIds.length})`
                    : 'Start Posting'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
