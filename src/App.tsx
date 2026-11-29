import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthScreen } from './components/AuthScreen';
import { CustomerDashboard } from './components/CustomerDashboard';
import { apiFetch, getAuthToken, setAuthToken } from './lib/api';
import { auth } from './lib/firebase';
import type { AuthSessionData } from './types/nootaayo';

export default function App() {
  const [session, setSession] = useState<AuthSessionData | null>(null);
  const [initializing, setInitializing] = useState(true);

  const loadSession = useCallback(async () => {
    if (!getAuthToken()) {
      setSession(null);
      return;
    }
    try {
      const me = await apiFetch<AuthSessionData>('/api/auth/me');
      setSession(me);
    } catch {
      setAuthToken(null);
      setSession(null);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user && !getAuthToken()) {
        try {
          const token = await user.getIdToken();
          setAuthToken(token);
          await loadSession();
        } catch {
          setAuthToken(null);
          setSession(null);
        }
      } else if (getAuthToken()) {
        await loadSession();
      }
      setInitializing(false);
    });
    return () => unsubscribe();
  }, [loadSession]);

  async function handleLogout() {
    setAuthToken(null);
    setSession(null);
    try {
      await signOut(auth);
    } catch {
      // ignore if signed in via credential token
    }
  }

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-medium text-[#0B192C]">
          <div className="w-8 h-8 rounded-lg bg-[#0B192C] text-[#C59B38] flex items-center justify-center font-bold font-display">
            N
          </div>
          <span>Loading NOOTAAYO workspace...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return <AuthScreen onAuthenticated={loadSession} />;
  }

  if (session.profile.role === 'super_admin') {
    return (
      <AdminDashboard
        session={session}
        onLogout={handleLogout}
        onRefreshSession={loadSession}
      />
    );
  }

  return (
    <CustomerDashboard
      session={session}
      onLogout={handleLogout}
      onRefreshSession={loadSession}
    />
  );
}
