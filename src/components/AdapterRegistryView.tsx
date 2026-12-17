import { useState } from 'react';
import { CheckCircle2, Lock, LogIn, LogOut, Settings2, ShieldCheck } from 'lucide-react';
import type { BoardAdapterConfig, BoardSessionStatus } from '../shared/types';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { InfoTooltip } from './ui/InfoTooltip';

interface AdapterRegistryViewProps {
  adapters: BoardAdapterConfig[];
  sessions: Record<string, BoardSessionStatus>;
  onConnectOnBoard: (boardId: string) => void;
  onToggleSession: (boardId: string, isAuthenticated: boolean) => Promise<void>;
}

export function AdapterRegistryView({
  adapters,
  sessions,
  onConnectOnBoard,
  onToggleSession,
}: AdapterRegistryViewProps) {
  const sandboxAdapters = adapters.filter((a) => a.enabled);
  const livePlaceholders = adapters.filter((a) => !a.enabled);

  const [activeTab, setActiveTab] = useState<'connections' | 'mappings'>('connections');
  const [inspectedBoardId, setInspectedBoardId] = useState<string>(
    sandboxAdapters[0]?.boardId ?? 'naukri-sandbox'
  );
  const [busyBoardId, setBusyBoardId] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<BoardAdapterConfig | null>(null);

  const inspectedAdapter =
    sandboxAdapters.find((a) => a.boardId === inspectedBoardId) ?? sandboxAdapters[0];

  const connectedCount = sandboxAdapters.filter(
    (a) => sessions[a.boardId]?.isAuthenticated
  ).length;

  const formatVerified = (iso: string | null | undefined) => {
    if (!iso) return 'Not signed in';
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

  const handleToggle = async (boardId: string, targetAuth: boolean) => {
    setBusyBoardId(boardId);
    try {
      await onToggleSession(boardId, targetAuth);
    } finally {
      setBusyBoardId(null);
      setDisconnectTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <ConfirmDialog
        isOpen={Boolean(disconnectTarget)}
        title={`Disconnect ${disconnectTarget?.shortName ?? 'board'}?`}
        message="You will need to sign in again before posting new jobs to this board."
        confirmLabel="Disconnect"
        busy={Boolean(disconnectTarget && busyBoardId === disconnectTarget.boardId)}
        onCancel={() => setDisconnectTarget(null)}
        onConfirm={() => {
          if (disconnectTarget) {
            void handleToggle(disconnectTarget.boardId, false);
          }
        }}
      />

      <section className="rounded-xl border border-slate-200 bg-white">
        {/* Clean Header + Tab Switcher */}
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-lg font-bold text-slate-900">Board Adapters</h1>
              <InfoTooltip
                label="Session privacy policy"
                text="AiQod checks board sign-in readiness without ever storing your job board passwords or browser cookies."
              />
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {connectedCount} of {sandboxAdapters.length} job boards connected
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setActiveTab('connections')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'connections'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Connected Boards
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mappings')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'mappings'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Field Mappings</span>
            </button>
          </div>
        </div>

        {activeTab === 'connections' ? (
          <div className="p-4 sm:p-5 space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {sandboxAdapters.map((adapter) => {
                const session = sessions[adapter.boardId];
                const isConnected = Boolean(session?.isAuthenticated);
                const busy = busyBoardId === adapter.boardId;

                return (
                  <div
                    key={adapter.boardId}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="text-sm font-bold text-slate-900">{adapter.shortName}</h2>
                          <div className="mt-0.5 text-xs text-slate-500 truncate">
                            {adapter.fieldMappings.length} mapped fields · v{adapter.version}
                          </div>
                        </div>

                        {isConnected ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Connected</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 whitespace-nowrap shrink-0">
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Login Needed</span>
                          </span>
                        )}
                      </div>

                      <div className="mt-3 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                        <div className="truncate font-medium text-slate-700">
                          {isConnected ? session?.accountLabel || 'Employer Session' : 'No active session'}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums">
                          {formatVerified(session?.verifiedAt)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onConnectOnBoard(adapter.boardId)}
                        className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#3B5BDB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2F4BC4] whitespace-nowrap"
                      >
                        <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isConnected ? 'Open Board' : 'Sign In'}</span>
                      </button>

                      {isConnected ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDisconnectTarget(adapter)}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Disconnect</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggle(adapter.boardId, true)}
                          className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          Quick Verify
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {livePlaceholders.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                  <span>
                    External domains ({livePlaceholders.map((p) => p.shortName).join(', ')}) are locked until partner API authorization.
                  </span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-4">
            {inspectedAdapter && (
              <>
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="text-xs text-slate-600 break-all">
                    Route: <code className="font-mono text-slate-900">{inspectedAdapter.postUrl}</code> · Timeout:{' '}
                    <span className="font-mono tabular-nums">
                      {inspectedAdapter.readinessDetection.timeoutMs}ms
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                    {sandboxAdapters.map((a) => (
                      <button
                        key={a.boardId}
                        type="button"
                        onClick={() => setInspectedBoardId(a.boardId)}
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                          a.boardId === inspectedAdapter.boardId
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {a.shortName}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto border-t border-slate-200 pt-2">
                  <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-4 font-semibold">Board Field</th>
                        <th className="py-2 px-4 font-semibold">ATS Source</th>
                        <th className="py-2 px-4 font-semibold">Control</th>
                        <th className="py-2 px-4 font-semibold">DOM Selector</th>
                        <th className="py-2 pl-4 font-semibold">Required</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {inspectedAdapter.fieldMappings.map((rule) => (
                        <tr key={rule.boardFieldId}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900">{rule.boardFieldLabel}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-700">{rule.atsField}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-600">{rule.type}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-600">{rule.selector}</td>
                          <td className="py-2.5 pl-4 text-slate-700">
                            {rule.required ? 'Yes' : 'Optional'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
