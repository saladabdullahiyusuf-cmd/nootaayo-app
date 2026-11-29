import { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  FolderLock,
  KeyRound,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch, setAuthToken } from '../lib/api';

interface BootstrapStatus {
  hasClaimedAdminPassword: boolean;
  ownerEmailHint: string;
  isDev: boolean;
  demoOffices: Array<{
    officeName: string;
    username: string;
    email: string;
    status: string;
  }>;
}

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'login' | 'claim' | 'invite' | 'reset'>('login');
  const [bootstrap, setBootstrap] = useState<BootstrapStatus | null>(null);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-run Super Admin claim
  const [claimName, setClaimName] = useState('NOOTAAYO Platform Owner');
  const [claimPassword, setClaimPassword] = useState('');

  // Invite acceptance
  const [inviteToken, setInviteToken] = useState('');
  const [inviteInfo, setInviteInfo] = useState<{
    email: string;
    username: string;
    fullName: string;
    officeName: string;
  } | null>(null);
  const [invitePassword, setInvitePassword] = useState('');

  // Password reset
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [resetStage, setResetStage] = useState<'request' | 'confirm'>('request');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<BootstrapStatus>('/api/auth/bootstrap-status')
      .then((data) => setBootstrap(data))
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const inv = params.get('invite');
    if (inv) {
      setInviteToken(inv);
      setMode('invite');
      apiFetch<{ email: string; username: string; fullName: string; officeName: string }>(
        `/api/auth/invite/${encodeURIComponent(inv)}`,
      )
        .then((info) => setInviteInfo(info))
        .catch((err) => setError(err.message));
    }
  }, []);

  async function handleGoogleLogin() {
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      setAuthToken(idToken);
      await onAuthenticated();
    } catch (err: unknown) {
      setAuthToken(null);
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleCredentialLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setAuthToken(res.token);
      await onAuthenticated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimAdmin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify({ fullName: claimName, password: claimPassword }),
      });
      setAuthToken(res.token);
      await onAuthenticated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to configure Super Admin password.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/accept-invite', {
        method: 'POST',
        body: JSON.stringify({ token: inviteToken, password: invitePassword }),
      });
      setAuthToken(res.token);
      window.history.replaceState({}, '', '/');
      await onAuthenticated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to activate invited account.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string; devResetToken?: string }>(
        '/api/auth/request-reset',
        {
          method: 'POST',
          body: JSON.stringify({ email: resetEmail }),
        },
      );
      setNotice(
        res.devResetToken
          ? `${res.message} Development reset code: ${res.devResetToken}`
          : res.message,
      );
      if (res.devResetToken) setResetToken(res.devResetToken);
      setResetStage('confirm');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to request password reset.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, newPassword: newResetPassword }),
      });
      setNotice(res.message);
      setMode('login');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F4F6F9]">
      {/* Left Institutional Navy Brand Panel */}
      <div className="lg:col-span-5 bg-[#0B192C] text-white p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#C59B38] flex items-center justify-center text-[#0B192C] font-bold text-lg font-display">
              N
            </div>
            <span className="text-xl font-bold tracking-tight font-display">NOOTAAYO</span>
          </div>

          <div className="mt-14 max-w-md">
            <p className="text-xs font-medium tracking-wider uppercase text-[#C59B38]">
              Legal Document Archive SaaS
            </p>
            <h1 className="mt-3 text-3xl lg:text-4xl font-bold leading-tight text-balance">
              Private cloud storage built for Nootaayo offices.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              Upload existing PDFs, deeds, contracts, and scanned archives. Organize by folder and
              Nootaayo category, track work status from Not Started to Completed, and retrieve files
              securely with expiring signed URLs.
            </p>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-white/10 space-y-4">
          <div className="flex items-start gap-3">
            <FolderLock className="w-4 h-4 text-[#C59B38] mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-medium text-white">Strict Tenant Isolation</div>
              <div className="text-xs text-slate-400">
                Each office operates inside a dedicated private archive with isolated storage quotas.
              </div>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-[#C59B38] mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-medium text-white">Original File Integrity</div>
              <div className="text-xs text-slate-400">
                Documents are stored unmodified with SHA-256 verification and status audit trails.
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Form */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-[#0B192C]">
              {mode === 'login' && 'Sign in to NOOTAAYO'}
              {mode === 'claim' && 'Initialize Super Admin Access'}
              {mode === 'invite' && 'Activate Invited Office'}
              {mode === 'reset' && 'Reset Account Password'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {mode === 'login' &&
                'Access your Super Admin console or private Nootaayo office workspace.'}
              {mode === 'claim' &&
                'Set your initial Super Admin password for direct credential login.'}
              {mode === 'invite' &&
                'Complete your office setup by choosing a secure account password.'}
              {mode === 'reset' && 'Recover access using your registered office email address.'}
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {notice && (
            <div className="mb-5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              {notice}
            </div>
          )}

          {mode === 'login' && (
            <>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-[#0B192C] bg-white hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="my-5 flex items-center gap-3">
                <div className="flex-1 h-px bg-slate-200" />
                <span className="text-xs text-slate-400">or sign in with office credentials</span>
                <div className="flex-1 h-px bg-slate-200" />
              </div>

              <form onSubmit={handleCredentialLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Email or Username
                  </label>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="office@example.com or banaadir_office"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B192C]/20 focus:border-[#0B192C]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-700">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        setMode('reset');
                      }}
                      className="text-xs text-[#0B192C] hover:underline font-medium cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B192C]/20 focus:border-[#0B192C]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-[#132844] transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Lock className="w-4 h-4" />
                  <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                </button>
              </form>

              <div className="mt-6 pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                {bootstrap && !bootstrap.hasClaimedAdminPassword && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('claim');
                    }}
                    className="inline-flex items-center gap-1.5 text-[#0B192C] font-medium hover:underline cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#C59B38]" />
                    <span>First-run Super Admin setup</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('invite');
                  }}
                  className="inline-flex items-center gap-1.5 text-slate-600 hover:text-[#0B192C] font-medium cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Have an invite code?</span>
                </button>
              </div>
            </>
          )}

          {mode === 'claim' && (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Platform Owner Name
                </label>
                <input
                  type="text"
                  required
                  value={claimName}
                  onChange={(e) => setClaimName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B192C]/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Super Admin Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B192C]/20"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-[#132844] cursor-pointer"
              >
                <span>{loading ? 'Activating...' : 'Set Password & Enter Super Admin'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-xs text-slate-600 hover:text-[#0B192C] py-1 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {mode === 'invite' && (
            <form onSubmit={handleAcceptInvite} className="space-y-4">
              {inviteInfo && (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="font-semibold text-[#0B192C]">{inviteInfo.officeName}</div>
                  <div className="text-slate-600">
                    {inviteInfo.fullName} · {inviteInfo.email}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Invitation Token
                </label>
                <input
                  type="text"
                  required
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Paste your invitation code"
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Choose Office Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={invitePassword}
                  onChange={(e) => setInvitePassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-[#132844] cursor-pointer"
              >
                {loading ? 'Activating...' : 'Activate Office Workspace'}
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-xs text-slate-600 hover:text-[#0B192C] py-1 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <div className="space-y-4">
              {resetStage === 'request' ? (
                <form onSubmit={handleRequestReset} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Registered Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="owner@office.com"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-[#132844] cursor-pointer"
                  >
                    {loading ? 'Sending...' : 'Request Password Reset'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmReset} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Reset Code
                    </label>
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      New Password (min. 8 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newResetPassword}
                      onChange={(e) => setNewResetPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full px-4 py-2.5 bg-[#0B192C] text-white text-sm font-medium rounded-lg hover:bg-[#132844] cursor-pointer"
                  >
                    {loading ? 'Updating...' : 'Update Password'}
                  </button>
                </form>
              )}
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setResetStage('request');
                }}
                className="w-full text-xs text-slate-600 hover:text-[#0B192C] py-1 cursor-pointer"
              >
                Back to Sign In
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
