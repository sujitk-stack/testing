import { useEffect, useState } from 'react';
import { loadActiveSession, loadLastAtsBaseUrl } from '../../lib/storage';
import type { ActivePostingSession } from '../../lib/types';

export default function PopupApp() {
  const [session, setSession] = useState<ActivePostingSession | null>(null);
  const [atsReachable, setAtsReachable] = useState<boolean | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshState = async () => {
    try {
      const [current, lastUrl] = await Promise.all([loadActiveSession(), loadLastAtsBaseUrl()]);
      setSession(current);

      const baseUrl = current?.atsBaseUrl || lastUrl || 'http://localhost:3000';
      const health = await fetch(`${baseUrl}/api/health`);
      setAtsReachable(health.ok);
    } catch {
      setAtsReachable(false);
    }
  };

  useEffect(() => {
    void refreshState();
  }, []);

  const handleRetryFill = async () => {
    setStatusMessage('Retrying form fill...');
    try {
      const res = (await chrome.runtime.sendMessage({ type: 'POPUP_RETRY_FILL' })) as {
        ok?: boolean;
        error?: string;
      };
      setStatusMessage(res?.ok ? 'Retry dispatched to active board tab.' : res?.error || 'Retry failed.');
      await refreshState();
    } catch {
      setStatusMessage('Could not reach extension service worker.');
    }
  };

  const handleCaptureCandidate = async () => {
    setStatusMessage('Opening candidate capture preview on active tab...');
    try {
      const res = (await chrome.runtime.sendMessage({ type: 'POPUP_TRIGGER_CAPTURE' })) as {
        ok?: boolean;
        error?: string;
      };
      setStatusMessage(
        res?.ok
          ? 'Candidate preview opened on active tab.'
          : res?.error || 'Could not extract candidate on active tab.'
      );
    } catch {
      setStatusMessage('Could not reach extension service worker.');
    }
  };

  return (
    <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: '10px' }}>
        <div style={{ fontSize: '15px', fontWeight: 700, color: '#0b1120' }}>AiQod Recruit Extension</div>
        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
          Manifest V3 · Posting &amp; One-Click Candidate Capture
        </div>
      </div>

      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px', fontSize: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
          <span style={{ color: '#475569' }}>Extension Worker</span>
          <strong style={{ color: '#16a34a' }}>Connected</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
          <span style={{ color: '#475569' }}>ATS API Connection</span>
          <strong style={{ color: atsReachable ? '#16a34a' : '#dc2626' }}>
            {atsReachable === null ? 'Checking...' : atsReachable ? 'Online' : 'Offline'}
          </strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#475569' }}>Supported Boards</span>
          <strong>6 Adapters · 5 Capture</strong>
        </div>
      </div>

      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px', fontSize: '12px' }}>
        <div style={{ fontWeight: 600, marginBottom: '6px' }}>Current Posting Run</div>
        {!session ? (
          <div style={{ color: '#64748b' }}>
            No active posting run. Start from a job requisition inside AiQod Recruit.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div>
              <strong>{session.jobTitle}</strong>
            </div>
            <div style={{ color: '#475569' }}>
              {session.boardName} · Status: <strong>{session.status}</strong>
            </div>
            <div style={{ color: '#475569' }}>
              Filled: {session.filledFields.length} · Manual review: {session.unfilledFields.length}
            </div>
            {session.errorMessage && (
              <div style={{ color: '#dc2626', background: '#fef2f2', padding: '6px 8px', borderRadius: '6px', marginTop: '4px' }}>
                {session.errorMessage}
              </div>
            )}
          </div>
        )}
      </div>

      {statusMessage && (
        <div style={{ fontSize: '12px', color: '#3b5bdb', background: '#eef2ff', padding: '8px', borderRadius: '6px' }}>
          {statusMessage}
        </div>
      )}

      <button
        onClick={() => void handleCaptureCandidate()}
        style={{
          width: '100%',
          padding: '9px 12px',
          borderRadius: '6px',
          border: 'none',
          background: '#0b1120',
          color: '#ffffff',
          fontSize: '12px',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        Save Candidate on Active Tab
      </button>

      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          onClick={() => void refreshState()}
          style={{
            flex: 1,
            padding: '8px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Reconnect
        </button>
        <button
          onClick={() => void handleRetryFill()}
          disabled={!session}
          style={{
            flex: 1,
            padding: '8px 10px',
            borderRadius: '6px',
            border: 'none',
            background: session ? '#3b5bdb' : '#cbd5e1',
            color: '#ffffff',
            fontSize: '12px',
            fontWeight: 600,
            cursor: session ? 'pointer' : 'not-allowed',
          }}
        >
          Retry Fill
        </button>
      </div>
    </div>
  );
}
