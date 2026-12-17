import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  History,
  Layers,
  LogOut,
  Menu,
  MonitorPlay,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Users,
  X,
} from 'lucide-react';
import { AdapterRegistryView } from './components/AdapterRegistryView';
import { CandidatesPipelineView } from './components/CandidatesPipelineView';
import { JobDetailsView } from './components/JobDetailsView';
import { MockNaukriBoard } from './components/MockNaukriBoard';
import { PostToBoardsModal } from './components/PostToBoardsModal';
import { PostingHistoryView } from './components/PostingHistoryView';
import { PostingProgressPanel } from './components/PostingProgressPanel';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import {
  fetchAdapters,
  fetchBoardSessions,
  fetchCandidates,
  fetchEmailImports,
  fetchJobs,
  fetchPostingRuns,
  issueExtensionSessionToken,
  updateBoardSession,
  updateJobFields,
} from './services/atsApi';
import {
  detectChromeExtension,
  SandboxAutomationCoordinator,
  sendExtensionStartMessage,
  type ActiveRunContext,
  type ExtensionConnectionMode,
} from './services/extensionBridge';
import type {
  BoardAdapterConfig,
  BoardSessionStatus,
  CandidateRecord,
  EmailImportLog,
  JobRequisition,
  PostingQueueItem,
  PostingQueueState,
  PostingRun,
} from './shared/types';

type WorkspaceTab = 'requisitions' | 'candidates' | 'history' | 'mock_board' | 'adapters';

const SIDEBAR_STORAGE_KEY = 'aiqod_sidebar_collapsed';

function AiQodMark() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="28" height="28" rx="7" fill="#3B5BDB" />
      <path
        d="M14 6.5L20.5 19.5H17.3L16 16.7H12L10.7 19.5H7.5L14 6.5ZM14 10.6L12.8 14.1H15.2L14 10.6Z"
        fill="#FFFFFF"
      />
      <circle cx="20.5" cy="8.5" r="2" fill="#38BDF8" />
    </svg>
  );
}

export default function App() {
  const pathParts =
    typeof window !== 'undefined' ? window.location.pathname.split('/').filter(Boolean) : [];
  const isStandaloneMockRoute = pathParts[0] === 'mock-board' && Boolean(pathParts[1]);
  const standaloneBoardId = isStandaloneMockRoute ? pathParts[1] : 'naukri-sandbox';
  const queryPublishedId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('publishedJobId')
      : null;

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    isStandaloneMockRoute ? 'mock_board' : 'requisitions'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [jobs, setJobs] = useState<JobRequisition[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [adapters, setAdapters] = useState<BoardAdapterConfig[]>([]);
  const [boardSessions, setBoardSessions] = useState<Record<string, BoardSessionStatus>>({});
  const [runs, setRuns] = useState<PostingRun[]>([]);
  const [candidates, setCandidates] = useState<CandidateRecord[]>([]);
  const [emailImports, setEmailImports] = useState<EmailImportLog[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [initialError, setInitialError] = useState<string | null>(null);

  const [extensionDetected, setExtensionDetected] = useState(false);
  const [connectionMode, setConnectionMode] = useState<ExtensionConnectionMode>('sandbox_bridge');
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [preselectedBoardId, setPreselectedBoardId] = useState<string | null>(null);
  const [editFieldsTrigger, setEditFieldsTrigger] = useState(0);
  const [workspaceNotice, setWorkspaceNotice] = useState<{
    tone: 'error' | 'info' | 'success';
    message: string;
  } | null>(null);

  const [activeRunCtx, setActiveRunCtx] = useState<ActiveRunContext | null>(null);
  const [postingQueue, setPostingQueue] = useState<PostingQueueState | null>(null);
  const [trackerExpanded, setTrackerExpanded] = useState<boolean>(isStandaloneMockRoute);

  const [activeSandboxBoardId, setActiveSandboxBoardId] = useState<string>(standaloneBoardId);
  const [sandboxPortalMode, setSandboxPortalMode] = useState<'posting' | 'candidate_capture'>(
    'posting'
  );
  const [sandboxPublishedQueryId, setSandboxPublishedQueryId] = useState<string | null>(
    queryPublishedId
  );

  const coordinatorRef = useRef<SandboxAutomationCoordinator>(new SandboxAutomationCoordinator());

  const navigateToTab = useCallback((tab: WorkspaceTab) => {
    setActiveTab(tab);
    setTrackerExpanded(tab === 'mock_board');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const refreshHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const data = await fetchPostingRuns();
      setRuns(data);
    } catch (err) {
      setWorkspaceNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to refresh posting history.',
      });
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const refreshCandidates = useCallback(async () => {
    setLoadingCandidates(true);
    try {
      const [candidateList, logList] = await Promise.all([
        fetchCandidates(),
        fetchEmailImports(),
      ]);
      setCandidates(candidateList);
      setEmailImports(logList);
    } catch (err) {
      setWorkspaceNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to refresh candidate pipeline.',
      });
    } finally {
      setLoadingCandidates(false);
    }
  }, []);

  const handleRecheckExtension = useCallback(async () => {
    const extOnline = await detectChromeExtension(500);
    setExtensionDetected(extOnline);
    if (extOnline) {
      setConnectionMode('chrome_extension');
    }
    return extOnline;
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [jobList, adapterList, sessionMap, runList, candidateList, importLogs, extOnline] =
          await Promise.all([
            fetchJobs(),
            fetchAdapters(),
            fetchBoardSessions(),
            fetchPostingRuns(),
            fetchCandidates(),
            fetchEmailImports(),
            detectChromeExtension(),
          ]);
        setJobs(jobList);
        if (jobList.length > 0) setSelectedJobId(jobList[0].id);
        setAdapters(adapterList);
        setBoardSessions(sessionMap);
        setRuns(runList);
        setCandidates(candidateList);
        setEmailImports(importLogs);
        setExtensionDetected(extOnline);
        if (extOnline) setConnectionMode('chrome_extension');
      } catch (err) {
        setInitialError(err instanceof Error ? err.message : 'Unable to load ATS workspace data.');
      }
    })();

    return () => {
      coordinatorRef.current.stop();
    };
  }, []);

  useEffect(() => {
    if (
      !activeRunCtx ||
      activeRunCtx.mode !== 'chrome_extension' ||
      activeRunCtx.run.status === 'published' ||
      activeRunCtx.run.status === 'failed'
    ) {
      return;
    }

    const interval = setInterval(() => {
      void fetchPostingRuns().then((latestRuns) => {
        setRuns(latestRuns);
        const match = latestRuns.find((r) => r.runId === activeRunCtx.run.runId);
        if (match) {
          setActiveRunCtx((prev) => (prev ? { ...prev, run: match } : null));
        }
      });
    }, 1500);

    return () => clearInterval(interval);
  }, [activeRunCtx]);

  const sandboxAdapters = adapters.filter((a) => a.enabled);
  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? jobs[0];
  const currentSandboxBoard =
    sandboxAdapters.find((a) => a.boardId === activeSandboxBoardId) ??
    sandboxAdapters[0] ??
    adapters[0];

  const handleUpdateJob = async (jobId: string, patch: Partial<JobRequisition>) => {
    const updated = await updateJobFields(jobId, patch);
    setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
    setWorkspaceNotice({ tone: 'success', message: `Saved updates for ${updated.code}.` });
  };

  const handleUpdateBoardSession = useCallback(
    async (boardId: string, isAuthenticated: boolean, accountLabel?: string) => {
      try {
        const saved = await updateBoardSession(boardId, {
          isAuthenticated,
          accountLabel,
          mode: connectionMode === 'chrome_extension' ? 'extension' : 'sandbox',
        });
        setBoardSessions((prev) => ({ ...prev, [boardId]: saved }));
      } catch (err) {
        setWorkspaceNotice({
          tone: 'error',
          message: err instanceof Error ? err.message : 'Unable to update board session status.',
        });
      }
    },
    [connectionMode]
  );

  const handleLogOut = useCallback(async () => {
    coordinatorRef.current.stop();
    setActiveRunCtx(null);
    setPostingQueue(null);
    setMobileMenuOpen(false);

    const signedInIds = sandboxAdapters
      .filter((a) => boardSessions[a.boardId]?.isAuthenticated)
      .map((a) => a.boardId);

    if (signedInIds.length > 0) {
      await Promise.all(
        signedInIds.map((boardId) => handleUpdateBoardSession(boardId, false))
      );
    }

    setWorkspaceNotice({
      tone: 'info',
      message: 'Logged out and cleared active board sessions.',
    });
  }, [boardSessions, handleUpdateBoardSession, sandboxAdapters]);

  const handleRunUpdated = useCallback((updatedRun: PostingRun) => {
    setActiveRunCtx((prev) =>
      prev && prev.run.runId === updatedRun.runId ? { ...prev, run: updatedRun } : prev
    );
    setRuns((prev) => {
      const idx = prev.findIndex((r) => r.runId === updatedRun.runId);
      if (idx === -1) return [updatedRun, ...prev];
      const next = [...prev];
      next[idx] = updatedRun;
      return next;
    });

    if (updatedRun.status === 'published' || updatedRun.status === 'failed') {
      setPostingQueue((prev) => {
        if (!prev) return prev;
        const items = prev.items.map((item) =>
          item.boardId === updatedRun.boardId
            ? {
                ...item,
                state: (updatedRun.status === 'published'
                  ? 'published'
                  : 'failed') as PostingQueueItem['state'],
                runId: updatedRun.runId,
                publishedUrl: updatedRun.publishedUrl,
                errorMessage: updatedRun.errorMessage,
              }
            : item
        );
        return { ...prev, items };
      });
    }
  }, []);

  const executeSandboxRun = useCallback(
    async (ctx: ActiveRunContext) => {
      const coordinator = coordinatorRef.current;
      setActiveSandboxBoardId(ctx.run.boardId);
      setSandboxPublishedQueryId(null);

      const connecting = await coordinator.syncStatus(ctx, 'connecting');
      handleRunUpdated(connecting);

      const opening = await coordinator.syncStatus(ctx, 'opening_board');
      handleRunUpdated(opening);

      navigateToTab('mock_board');

      requestAnimationFrame(() => {
        setTimeout(() => {
          void coordinator
            .executeOnDocument(document, { ...ctx, run: opening }, handleRunUpdated)
            .catch(async (err) => {
              const failed = await coordinator.syncStatus(ctx, 'failed', {
                errorMessage: err instanceof Error ? err.message : 'Automation execution failed.',
              });
              handleRunUpdated(failed);
            });
        }, 80);
      });
    },
    [handleRunUpdated, navigateToTab]
  );

  const launchSingleBoardRun = useCallback(
    async (
      job: JobRequisition,
      boardId: string,
      mode: ExtensionConnectionMode,
      allowDuplicate = false
    ) => {
      const { token, expiresAt, run } = await issueExtensionSessionToken({
        jobId: job.id,
        boardId,
        allowDuplicate,
      });

      const ctx: ActiveRunContext = { run, token, expiresAt, mode };
      setActiveRunCtx(ctx);
      setRuns((prev) => [run, ...prev]);

      setPostingQueue((prev) => {
        if (!prev) return prev;
        const items = prev.items.map((item) =>
          item.boardId === boardId ? { ...item, state: 'active' as const, runId: run.runId } : item
        );
        return { ...prev, items };
      });

      if (mode === 'chrome_extension') {
        setTrackerExpanded(true);
        const connecting = await coordinatorRef.current.syncStatus(ctx, 'connecting');
        handleRunUpdated(connecting);

        const extRes = await sendExtensionStartMessage({
          atsBaseUrl: window.location.origin,
          extensionToken: token,
          tokenExpiresAt: expiresAt,
          jobId: job.id,
          jobTitle: job.title,
          boardId,
          runId: run.runId,
        });

        if (!extRes.ok) {
          const failed = await coordinatorRef.current.syncStatus(ctx, 'failed', {
            errorMessage: extRes.error || 'Could not reach Chrome Extension service worker.',
          });
          handleRunUpdated(failed);
        }
        return;
      }

      await executeSandboxRun(ctx);
    },
    [executeSandboxRun, handleRunUpdated]
  );

  const handleStartPostingQueue = async (
    boardIds: string[],
    mode: ExtensionConnectionMode,
    allowDuplicate = false
  ) => {
    if (!selectedJob || boardIds.length === 0) return;

    const queueItems: PostingQueueItem[] = boardIds.map((boardId, idx) => ({
      boardId,
      boardName: adapters.find((a) => a.boardId === boardId)?.shortName ?? boardId,
      state: idx === 0 ? 'active' : 'queued',
      runId: null,
      publishedUrl: null,
      errorMessage: null,
    }));

    setPostingQueue({
      queueId: `q-${Date.now().toString(36)}`,
      jobId: selectedJob.id,
      jobTitle: selectedJob.title,
      activeIndex: 0,
      items: queueItems,
    });

    await launchSingleBoardRun(selectedJob, boardIds[0], mode, allowDuplicate);
    setPostModalOpen(false);
    setPreselectedBoardId(null);
  };

  const handleAdvanceQueue = async () => {
    if (!postingQueue || !selectedJob) return;
    const nextIdx = postingQueue.activeIndex + 1;
    if (nextIdx >= postingQueue.items.length) return;

    const nextItem = postingQueue.items[nextIdx];
    setPostingQueue((prev) =>
      prev
        ? {
            ...prev,
            activeIndex: nextIdx,
            items: prev.items.map((item, idx) =>
              idx === nextIdx ? { ...item, state: 'active' } : item
            ),
          }
        : null
    );

    const jobForQueue = jobs.find((j) => j.id === postingQueue.jobId) ?? selectedJob;
    try {
      await launchSingleBoardRun(jobForQueue, nextItem.boardId, connectionMode, true);
    } catch (err) {
      setWorkspaceNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Could not advance to next queued board.',
      });
    }
  };

  const handleSkipCurrentBoard = async () => {
    if (!postingQueue) return;
    const currentIdx = postingQueue.activeIndex;
    const nextIdx = currentIdx + 1;
    if (nextIdx >= postingQueue.items.length) return;

    coordinatorRef.current.stop();

    const nextItem = postingQueue.items[nextIdx];
    setPostingQueue((prev) =>
      prev
        ? {
            ...prev,
            activeIndex: nextIdx,
            items: prev.items.map((item, idx) => {
              if (idx === currentIdx) return { ...item, state: 'skipped' };
              if (idx === nextIdx) return { ...item, state: 'active' };
              return item;
            }),
          }
        : null
    );

    const jobForQueue = jobs.find((j) => j.id === postingQueue.jobId) ?? selectedJob;
    if (jobForQueue) {
      try {
        await launchSingleBoardRun(jobForQueue, nextItem.boardId, connectionMode, true);
      } catch (err) {
        setWorkspaceNotice({
          tone: 'error',
          message: err instanceof Error ? err.message : 'Could not launch next board.',
        });
      }
    }
  };

  const handleResumeAfterLogin = async () => {
    if (!activeRunCtx) return;
    if (activeRunCtx.mode === 'chrome_extension') {
      window.postMessage(
        {
          source: 'TALONBRIDGE_ATS',
          type: 'ATS_RESUME_AFTER_LOGIN',
          payload: {
            type: 'ATS_RESUME_AFTER_LOGIN',
            requestId: `resume-${Date.now()}`,
            runId: activeRunCtx.run.runId,
          },
        },
        window.location.origin
      );
      return;
    }

    setActiveSandboxBoardId(activeRunCtx.run.boardId);
    navigateToTab('mock_board');
    setTimeout(() => {
      void coordinatorRef.current.executeOnDocument(document, activeRunCtx, handleRunUpdated);
    }, 80);
  };

  const handleRetryFill = async () => {
    if (!activeRunCtx) return;
    try {
      if (activeRunCtx.mode === 'sandbox_bridge') {
        await executeSandboxRun(activeRunCtx);
      } else if (selectedJob) {
        await launchSingleBoardRun(selectedJob, activeRunCtx.run.boardId, activeRunCtx.mode, true);
      }
    } catch (err) {
      setWorkspaceNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to retry posting run.',
      });
    }
  };

  const handleSwitchToSandbox = async () => {
    if (!activeRunCtx) return;
    setConnectionMode('sandbox_bridge');
    const switchedCtx: ActiveRunContext = { ...activeRunCtx, mode: 'sandbox_bridge' };
    setActiveRunCtx(switchedCtx);
    try {
      await executeSandboxRun(switchedCtx);
    } catch (err) {
      setWorkspaceNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to switch to Sandbox Bridge.',
      });
    }
  };

  const handleConfirmManualPublish = async (publishedUrl?: string) => {
    if (!activeRunCtx) return;
    const updated = await coordinatorRef.current.syncStatus(activeRunCtx, 'published', {
      publishedUrl: publishedUrl || null,
      errorMessage: null,
    });
    handleRunUpdated(updated);
  };

  const handleResumeExistingRun = (existing: PostingRun) => {
    setActiveSandboxBoardId(existing.boardId);
    setSandboxPublishedQueryId(null);
    navigateToTab('mock_board');
    setWorkspaceNotice({
      tone: 'info',
      message: `Navigated to ${existing.boardName} for active run ${existing.runId}.`,
    });
  };

  const handleOpenPublishedUrl = (url: string) => {
    const boardMatch = url.match(/\/mock-board\/([^/?]+)/);
    const idMatch = url.match(/publishedJobId=([^&]+)/);
    if (boardMatch?.[1]) {
      setActiveSandboxBoardId(boardMatch[1]);
    }
    setSandboxPublishedQueryId(idMatch ? idMatch[1] : null);
    navigateToTab('mock_board');
  };

  const nextQueuedBoardName =
    postingQueue && postingQueue.activeIndex < postingQueue.items.length - 1
      ? postingQueue.items[postingQueue.activeIndex + 1].boardName
      : null;

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    group: 'Recruiting' | 'Job Boards';
    icon: typeof Briefcase;
  }> = [
    { id: 'requisitions', label: 'Job Requisitions', group: 'Recruiting', icon: Briefcase },
    { id: 'candidates', label: 'Candidates', group: 'Recruiting', icon: Users },
    { id: 'history', label: 'Posting History', group: 'Recruiting', icon: History },
    { id: 'mock_board', label: 'Mock Boards', group: 'Job Boards', icon: MonitorPlay },
    { id: 'adapters', label: 'Board Adapters', group: 'Job Boards', icon: Layers },
  ];

  const navGroups: Array<'Recruiting' | 'Job Boards'> = ['Recruiting', 'Job Boards'];

  if (isStandaloneMockRoute && currentSandboxBoard) {
    return (
      <div className="min-h-screen bg-[#F4F6FB] p-4 sm:p-6">
        <div className="mx-auto max-w-4xl">
          <MockNaukriBoard
            board={currentSandboxBoard}
            allBoards={sandboxAdapters}
            sessions={boardSessions}
            publishedJobIdFromQuery={queryPublishedId}
            onSelectBoard={setActiveSandboxBoardId}
            onUpdateBoardSession={handleUpdateBoardSession}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#F4F6FB] text-slate-900">
      <ConfirmDialog
        isOpen={logoutConfirmOpen}
        title="Log out and clear sessions?"
        message="This will sign out of connected job board sessions and stop any active posting tracker."
        confirmLabel="Log Out"
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          void handleLogOut();
        }}
      />

      {/* AiQod Fixed Collapsible Desktop Sidebar (256px expanded <-> 72px compact icon rail) */}
      <aside
        className={`hidden lg:flex lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:flex-col bg-[#0B1120] text-slate-100 border-r border-slate-800/80 transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'lg:w-[72px]' : 'lg:w-64'
        }`}
      >
        <div
          className={`flex h-16 items-center border-b border-slate-800/80 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-5'
          }`}
        >
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="flex h-10 w-10 items-center justify-center rounded-md hover:bg-slate-800/80 focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <AiQodMark />
            </button>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <AiQodMark />
                <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
                  AiQod Recruit
                </span>
              </div>
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
        </div>

        <nav
          className={`flex-1 space-y-4 ${sidebarCollapsed ? 'p-2.5' : 'p-4'}`}
          aria-label="Primary navigation"
        >
          {sidebarCollapsed && (
            <div className="group relative mb-2">
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                aria-label="Expand navigation rail"
                className="flex w-full items-center justify-center rounded-md py-2 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              </button>
              <div
                role="tooltip"
                className="pointer-events-none absolute left-full top-1/2 z-50 ml-2.5 -translate-y-1/2 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg border border-slate-700 transition-opacity duration-150 group-hover:opacity-100 whitespace-nowrap"
              >
                Expand Sidebar
              </div>
            </div>
          )}

          {navGroups.map((group) => (
            <div key={group} className="space-y-1">
              {!sidebarCollapsed && (
                <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400">
                  {group}
                </div>
              )}
              {navItems
                .filter((item) => item.group === group)
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <div key={item.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => navigateToTab(item.id)}
                        aria-label={item.label}
                        className={`flex w-full min-h-[40px] items-center rounded-lg py-2.5 text-sm font-medium tracking-[0.01em] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-sky-400 ${
                          sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3'
                        } ${
                          active
                            ? 'bg-[#3B5BDB] text-white'
                            : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {!sidebarCollapsed && <span>{item.label}</span>}
                      </button>

                      {sidebarCollapsed && (
                        <div
                          role="tooltip"
                          className="pointer-events-none absolute left-full top-1/2 z-50 ml-2.5 -translate-y-1/2 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg border border-slate-700 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 whitespace-nowrap"
                        >
                          {item.label}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          ))}
        </nav>

        <div className={`border-t border-slate-800/80 ${sidebarCollapsed ? 'p-2.5' : 'p-4'}`}>
          {sidebarCollapsed ? (
            <div className="group relative">
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(true)}
                aria-label="Log Out"
                className="flex w-full min-h-[40px] items-center justify-center rounded-lg border border-slate-700 bg-[#111A2E] py-2 text-slate-200 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
              <div
                role="tooltip"
                className="pointer-events-none absolute left-full top-1/2 z-50 ml-2.5 -translate-y-1/2 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg border border-slate-700 transition-opacity duration-150 group-hover:opacity-100 whitespace-nowrap"
              >
                Log Out
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#111A2E] px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Log Out</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile & Tablet Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-72 max-w-[85vw] flex-col bg-[#0B1120] text-slate-100 border-r border-slate-800">
            <div className="flex h-14 sm:h-16 items-center justify-between border-b border-slate-800 px-5">
              <div className="flex items-center gap-2.5">
                <AiQodMark />
                <span className="font-display text-base font-bold text-white">AiQod Recruit</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="flex h-10 w-10 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 space-y-4 p-4" aria-label="Mobile navigation">
              {navGroups.map((group) => (
                <div key={group} className="space-y-1">
                  <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400">{group}</div>
                  {navItems
                    .filter((item) => item.group === group)
                    .map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            navigateToTab(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`flex w-full min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                            active
                              ? 'bg-[#3B5BDB] text-white'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                </div>
              ))}
            </nav>

            <div className="border-t border-slate-800 p-4">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setLogoutConfirmOpen(true);
                }}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#111A2E] px-3 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Log Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb on left + 1 Primary CTA on right (<=15% mobile height) */}
        <header className="sticky top-0 z-20 flex h-14 sm:h-16 items-center justify-between gap-4 sm:gap-8 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="flex h-10 w-10 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-1.5 sm:gap-2 truncate text-xs sm:text-sm text-slate-600">
              <span className="font-semibold text-slate-900 hidden sm:inline">AiQod</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-medium text-slate-800 sm:font-normal sm:text-slate-600">
                {navItems.find((n) => n.id === activeTab)?.label}
              </span>
              {activeTab === 'requisitions' && selectedJob && (
                <>
                  <span aria-hidden="true" className="hidden md:inline">/</span>
                  <span className="hidden md:inline font-mono text-xs text-slate-500 tabular-nums">
                    {selectedJob.code}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={!selectedJob}
            onClick={() => {
              setPreselectedBoardId(null);
              setPostModalOpen(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#3B5BDB] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#2F4BC4] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="sm:hidden">Post Job</span>
            <span className="hidden sm:inline">Post to Job Boards</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">
            {initialError && (
              <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {initialError}
              </div>
            )}

            {workspaceNotice && (
              <div
                role="status"
                className={`flex items-center justify-between gap-3 rounded-md border px-4 py-3 text-sm ${
                  workspaceNotice.tone === 'error'
                    ? 'border-red-200 bg-red-50 text-red-800'
                    : workspaceNotice.tone === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-indigo-200 bg-[#EEF2FF] text-slate-900'
                }`}
              >
                <span>{workspaceNotice.message}</span>
                <button
                  type="button"
                  onClick={() => setWorkspaceNotice(null)}
                  aria-label="Dismiss notification"
                  className="rounded p-1 hover:bg-black/5"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {activeRunCtx && (
              <PostingProgressPanel
                run={activeRunCtx.run}
                queue={postingQueue}
                runMode={activeRunCtx.mode}
                compact={!trackerExpanded}
                onToggleCompact={() => setTrackerExpanded((prev) => !prev)}
                onResumeAfterLogin={() => void handleResumeAfterLogin()}
                onRetryFill={() => void handleRetryFill()}
                onSwitchToSandbox={() => void handleSwitchToSandbox()}
                onConfirmManualPublish={handleConfirmManualPublish}
                onOpenBoardView={() => {
                  setActiveSandboxBoardId(activeRunCtx.run.boardId);
                  navigateToTab('mock_board');
                }}
                onAdvanceQueue={() => void handleAdvanceQueue()}
                onSkipCurrentBoard={() => void handleSkipCurrentBoard()}
                onDismiss={() => {
                  coordinatorRef.current.stop();
                  setActiveRunCtx(null);
                  setPostingQueue(null);
                }}
              />
            )}

            {activeTab === 'requisitions' && (
              <JobDetailsView
                jobs={jobs}
                selectedJobId={selectedJobId}
                externalEditTrigger={editFieldsTrigger}
                runs={runs}
                adapters={adapters}
                sessions={boardSessions}
                onSelectJob={setSelectedJobId}
                onOpenPostModal={() => {
                  setPreselectedBoardId(null);
                  setPostModalOpen(true);
                }}
                onUpdateJob={handleUpdateJob}
                onNavigateTab={navigateToTab}
              />
            )}

            {activeTab === 'candidates' && (
              <CandidatesPipelineView
                candidates={candidates}
                jobs={jobs}
                emailImports={emailImports}
                loading={loadingCandidates}
                onRefresh={() => void refreshCandidates()}
                onCandidateUpdated={(updated) => {
                  setCandidates((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
                }}
                onEmailImported={() => void refreshCandidates()}
                onOpenSandboxCapture={() => {
                  setSandboxPortalMode('candidate_capture');
                  navigateToTab('mock_board');
                }}
              />
            )}

            {activeTab === 'history' && (
              <PostingHistoryView
                runs={runs}
                loading={loadingHistory}
                onRefresh={() => void refreshHistory()}
                onOpenPublishedUrl={handleOpenPublishedUrl}
                onRetryJob={(jobId, boardId) => {
                  setSelectedJobId(jobId);
                  setPreselectedBoardId(boardId ?? null);
                  setPostModalOpen(true);
                }}
              />
            )}

            {activeTab === 'mock_board' && currentSandboxBoard && (
              <MockNaukriBoard
                board={currentSandboxBoard}
                allBoards={sandboxAdapters}
                sessions={boardSessions}
                jobs={jobs}
                initialPortalMode={sandboxPortalMode}
                activeRunId={activeRunCtx?.run.runId ?? null}
                publishedJobIdFromQuery={sandboxPublishedQueryId}
                nextQueuedBoardName={nextQueuedBoardName}
                onSelectBoard={(boardId) => {
                  setActiveSandboxBoardId(boardId);
                  setSandboxPublishedQueryId(null);
                }}
                onUpdateBoardSession={handleUpdateBoardSession}
                onAuthenticated={() => {
                  if (activeRunCtx?.run.status === 'waiting_for_login') {
                    void handleResumeAfterLogin();
                  }
                }}
                onAdvanceQueue={() => void handleAdvanceQueue()}
                onReturnToAts={() => {
                  setSandboxPublishedQueryId(null);
                  navigateToTab('history');
                  void refreshHistory();
                }}
                onCandidateCaptured={(candidate, action) => {
                  setCandidates((prev) => {
                    const idx = prev.findIndex((c) => c.id === candidate.id);
                    if (idx === -1) return [candidate, ...prev];
                    const next = [...prev];
                    next[idx] = candidate;
                    return next;
                  });
                  setWorkspaceNotice({
                    tone: 'success',
                    message:
                      action === 'updated'
                        ? `Merged captured profile into existing candidate ${candidate.fullName}.`
                        : `Saved candidate ${candidate.fullName} to ATS pipeline.`,
                  });
                }}
              />
            )}

            {activeTab === 'adapters' && (
              <AdapterRegistryView
                adapters={adapters}
                sessions={boardSessions}
                onConnectOnBoard={(boardId) => {
                  setActiveSandboxBoardId(boardId);
                  setSandboxPortalMode('posting');
                  setSandboxPublishedQueryId(null);
                  navigateToTab('mock_board');
                }}
                onToggleSession={(boardId, targetAuth) =>
                  handleUpdateBoardSession(boardId, targetAuth)
                }
              />
            )}
          </div>
        </main>
      </div>

      {selectedJob && (
        <PostToBoardsModal
          isOpen={postModalOpen}
          job={selectedJob}
          adapters={adapters}
          sessions={boardSessions}
          activeRuns={runs}
          preselectedBoardId={preselectedBoardId}
          extensionDetected={extensionDetected}
          connectionMode={connectionMode}
          onChangeMode={setConnectionMode}
          onRecheckExtension={handleRecheckExtension}
          onOpenBoardAdapters={() => navigateToTab('adapters')}
          onFixMissingFields={() => {
            navigateToTab('requisitions');
            setEditFieldsTrigger((c) => c + 1);
          }}
          onResumeExistingRun={handleResumeExistingRun}
          onClose={() => {
            setPostModalOpen(false);
            setPreselectedBoardId(null);
          }}
          onStartPostingQueue={handleStartPostingQueue}
        />
      )}
    </div>
  );
}
