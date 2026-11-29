import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthScreen } from './components/AuthScreen';
import { CustomerDashboard } from './components/CustomerDashboard';
import {
  apiFetch,
  registerUnauthorizedHandler,
  setAuthToken,
} from './lib/api';
import type { AuthSessionData } from './types/nootaayo';

export default function App() {
  const [session, setSession] = useState<AuthSessionData | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const lastHeartbeatRef = useRef<number>(Date.now());
  const heartbeatInFlightRef = useRef<boolean>(false);

  const loadSession = useCallback(async () => {
    try {
      const me = await apiFetch<AuthSessionData>('/api/auth/me');
      if (!me || !me.profile || typeof me.profile.id !== 'number') {
        setAuthToken(null);
        setSession(null);
        return;
      }
      setSession(me);
      setSessionNotice(null);
      lastActivityRef.current = Date.now();
      lastHeartbeatRef.current = Date.now();
    } catch {
      setAuthToken(null);
      setSession(null);
    }
  }, []);

  const performLogout = useCallback(async (reason?: string) => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setSession(null);
    setRemainingSeconds(null);
    if (reason) {
      setSessionNotice(reason);
    } else {
      setSessionNotice(null);
    }
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  useEffect(() => {
    loadSession().finally(() => setInitializing(false));
  }, [loadSession]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setSession(null);
      setRemainingSeconds(null);
      setSessionNotice('Your session expired or timed out. Please sign in again.');
    });
    return () => registerUnauthorizedHandler(null);
  }, []);

  const sendHeartbeat = useCallback(async () => {
    if (heartbeatInFlightRef.current) return;
    heartbeatInFlightRef.current = true;
    try {
      const res = await apiFetch<{ token?: string }>('/api/auth/heartbeat', { method: 'POST' });
      if (res.token) setAuthToken(res.token);
      lastHeartbeatRef.current = Date.now();
    } catch {
      // unauthorized handler handles 401
    } finally {
      heartbeatInFlightRef.current = false;
    }
  }, []);

  // Per-user idle timeout tracker + sliding session heartbeat
  const timeoutSeconds = session?.profile?.sessionTimeoutSeconds ?? 1800;
  const sessionProfileId = session?.profile?.id ?? null;

  useEffect(() => {
    if (!sessionProfileId) {
      setRemainingSeconds(null);
      return;
    }

    lastActivityRef.current = Date.now();
    lastHeartbeatRef.current = Date.now();
    setRemainingSeconds(timeoutSeconds > 0 ? timeoutSeconds : null);

    const markActive = () => {
      const now = Date.now();
      lastActivityRef.current = now;

      const heartbeatIntervalMs =
        timeoutSeconds > 0
          ? Math.max(5000, Math.min(20000, Math.floor((timeoutSeconds * 1000) / 3)))
          : 10 * 60 * 1000;

      if (now - lastHeartbeatRef.current >= heartbeatIntervalMs) {
        void sendHeartbeat();
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'click',
    ];
    for (const evt of events) {
      window.addEventListener(evt, markActive, { passive: true });
    }

    const checkIdle = () => {
      if (timeoutSeconds <= 0) {
        setRemainingSeconds(null);
        return;
      }
      const elapsedMs = Date.now() - lastActivityRef.current;
      const rem = Math.max(0, Math.ceil((timeoutSeconds * 1000 - elapsedMs) / 1000));
      if (rem <= 0) {
        void performLogout('Your session timed out due to inactivity. Please sign in again.');
        return;
      }
      // Show live per-second updates during final 60s (or full duration when <= 60s)
      if (rem <= 60 || timeoutSeconds <= 60) {
        setRemainingSeconds(rem);
      } else {
        setRemainingSeconds(Math.ceil(rem / 60) * 60);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkIdle();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const timer = window.setInterval(checkIdle, 1000);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, markActive);
      }
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timer);
    };
  }, [sessionProfileId, timeoutSeconds, performLogout, sendHeartbeat]);

  async function handleLogout() {
    await performLogout();
  }

  function handleStaySignedIn() {
    lastActivityRef.current = Date.now();
    setRemainingSeconds(timeoutSeconds > 0 ? timeoutSeconds : null);
    void sendHeartbeat();
  }

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#08111E] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-medium text-[#0B192C] dark:text-slate-100">
          <div className="w-8 h-8 rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-[#C59B38] dark:text-[#0B192C] flex items-center justify-center font-bold font-display">
            N
          </div>
          <span>Loading NOOTAAYO workspace...</span>
        </div>
      </div>
    );
  }

  if (!session || !session.profile) {
    return <AuthScreen onAuthenticated={loadSession} sessionNotice={sessionNotice} />;
  }

  const warningThreshold = Math.min(15, Math.max(5, Math.floor(timeoutSeconds / 2)));
  const showExpiryWarning =
    timeoutSeconds > 0 && remainingSeconds !== null && remainingSeconds <= warningThreshold;

  return (
    <>
      {session.profile.role === 'super_admin' ? (
        <AdminDashboard
          session={session}
          onLogout={handleLogout}
          onRefreshSession={loadSession}
          remainingSeconds={remainingSeconds}
        />
      ) : (
        <CustomerDashboard
          session={session}
          onLogout={handleLogout}
          onRefreshSession={loadSession}
          remainingSeconds={remainingSeconds}
        />
      )}

      {showExpiryWarning && (
        <div className="fixed bottom-4 right-4 z-[60] max-w-sm bg-[#0B192C] text-white border border-[#C59B38]/60 rounded-xl shadow-2xl p-4 flex items-center gap-3">
          <Clock className="w-5 h-5 text-[#C59B38] shrink-0" />
          <div className="text-xs flex-1">
            <div className="font-semibold">Session timing out in {remainingSeconds}s</div>
            <div className="text-slate-300 mt-0.5">Move mouse or tap Stay Signed In.</div>
          </div>
          <button
            type="button"
            onClick={handleStaySignedIn}
            className="shrink-0 px-3 py-1.5 rounded-lg bg-[#C59B38] text-[#0B192C] text-xs font-bold hover:brightness-105 cursor-pointer"
          >
            Stay Signed In
          </button>
        </div>
      )}
    </>
  );
}
