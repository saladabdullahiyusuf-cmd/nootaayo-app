import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, ShieldCheck } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';

export function formatTimeoutLabel(totalSeconds: number): string {
  if (totalSeconds === 0) return 'No idle timeout (Stay signed in)';
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins > 0 && secs > 0) return `${mins}m ${secs}s`;
  if (mins > 0) return mins === 60 ? '1 hour' : `${mins} min`;
  return `${secs} sec`;
}

const PRESETS: Array<{ label: string; seconds: number }> = [
  { label: '30 sec', seconds: 30 },
  { label: '1 min', seconds: 60 },
  { label: '5 min', seconds: 300 },
  { label: '15 min', seconds: 900 },
  { label: '30 min', seconds: 1800 },
  { label: '1 hour', seconds: 3600 },
  { label: 'Stay signed in', seconds: 0 },
];

export function SessionTimeoutSettings({
  currentTimeoutSeconds,
  onUpdated,
  onNotify,
}: {
  currentTimeoutSeconds: number;
  onUpdated: () => Promise<void>;
  onNotify?: (type: 'success' | 'error', text: string) => void;
}) {
  const [minutes, setMinutes] = useState<number>(Math.floor((currentTimeoutSeconds ?? 1800) / 60));
  const [seconds, setSeconds] = useState<number>((currentTimeoutSeconds ?? 1800) % 60);
  const [saving, setSaving] = useState(false);
  const [localMsg, setLocalMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const val = currentTimeoutSeconds ?? 1800;
    setMinutes(Math.floor(val / 60));
    setSeconds(val % 60);
  }, [currentTimeoutSeconds]);

  const totalSelectedSeconds = Math.max(0, Math.floor(minutes) * 60 + Math.floor(seconds));

  async function saveTimeout(targetSeconds: number) {
    setLocalMsg(null);
    if (targetSeconds !== 0 && (targetSeconds < 15 || targetSeconds > 86400)) {
      const msg =
        'Timeout must be 0 (Stay signed in) or between 15 seconds and 1440 minutes (24 hours).';
      setLocalMsg({ type: 'error', text: msg });
      onNotify?.('error', msg);
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{
        token?: string;
        profile: { sessionTimeoutSeconds: number };
      }>('/api/auth/timeout', {
        method: 'PATCH',
        body: JSON.stringify({ sessionTimeoutSeconds: targetSeconds }),
      });
      if (res.token) {
        setAuthToken(res.token);
      }
      await onUpdated();
      const label = formatTimeoutLabel(res.profile.sessionTimeoutSeconds);
      const okMsg = `Session timeout updated: ${label}.`;
      setLocalMsg({ type: 'success', text: okMsg });
      onNotify?.('success', okMsg);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save session timeout.';
      setLocalMsg({ type: 'error', text: msg });
      onNotify?.('error', msg);
    } finally {
      setSaving(false);
    }
  }

  function handlePresetClick(presetSeconds: number) {
    setMinutes(Math.floor(presetSeconds / 60));
    setSeconds(presetSeconds % 60);
    saveTimeout(presetSeconds);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    saveTimeout(totalSelectedSeconds);
  }

  return (
    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#C59B38]" />
            <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
              Session & Inactivity Timeout
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Your workspace stays signed in when you refresh the page. Choose how long your session
            stays active while idle — in minutes, seconds, or stay signed in.
          </p>
        </div>
        <span className="shrink-0 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[#0B192C] dark:text-slate-200 text-xs font-mono font-medium">
          {formatTimeoutLabel(currentTimeoutSeconds ?? 1800)}
        </span>
      </div>

      {localMsg && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
            localMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-800 dark:text-red-300'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{localMsg.text}</span>
        </div>
      )}

      <div>
        <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
          Quick Presets
        </div>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => {
            const active = (currentTimeoutSeconds ?? 1800) === preset.seconds;
            return (
              <button
                key={preset.seconds}
                type="button"
                disabled={saving}
                onClick={() => handlePresetClick(preset.seconds)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] border-[#0B192C] dark:border-[#C59B38]'
                    : 'bg-slate-50 dark:bg-[#0B1524] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4"
      >
        <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
          Custom Duration (Minutes & Seconds)
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Minutes (0 – 1440)
            </label>
            <input
              type="number"
              min={0}
              max={1440}
              value={minutes}
              onChange={(e) => {
                const v = Math.max(0, Math.min(1440, parseInt(e.target.value || '0', 10) || 0));
                setMinutes(v);
              }}
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B192C]/20 dark:focus:ring-[#C59B38]/30"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Seconds (0 – 59)
            </label>
            <input
              type="number"
              min={0}
              max={59}
              value={seconds}
              onChange={(e) => {
                const v = Math.max(0, Math.min(59, parseInt(e.target.value || '0', 10) || 0));
                setSeconds(v);
              }}
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B192C]/20 dark:focus:ring-[#C59B38]/30"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0B192C] dark:text-[#C59B38]" />
            <span>
              {totalSelectedSeconds === 0
                ? 'Setting to 0m 0s keeps you signed in across refreshes (up to 7 days).'
                : `Auto-logout after ${formatTimeoutLabel(totalSelectedSeconds)} of inactivity (min. 15s).`}
            </span>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] text-xs font-semibold rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Custom Timeout'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
