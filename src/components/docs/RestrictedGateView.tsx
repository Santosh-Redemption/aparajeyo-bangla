'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarClock, Lock, ShieldAlert, ArrowLeft } from 'lucide-react';
import type { DocsAccessEvaluation } from '@/features/docs/types';

interface RestrictedGateViewProps {
  title: string;
  message: string;
  evaluation: DocsAccessEvaluation;
  onAdminAuthenticated: () => void;
}

export default function RestrictedGateView({
  title,
  message,
  evaluation,
  onAdminAuthenticated,
}: RestrictedGateViewProps) {
  const [showLogin, setShowLogin] = useState(false);
  const [username, setUsername] = useState('Super Admin');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/docs/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, passcode }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Authentication failed.');
        return;
      }
      onAdminAuthenticated();
    } catch {
      setError('Network error while signing in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0 text-amber-600 dark:text-amber-400">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-700 dark:text-amber-400">
              <span>HTTP 403 · ACCESS RESTRICTED</span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          </div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{message}</p>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-4 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
            <CalendarClock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>Scheduled Availability Window</span>
          </div>
          <div className="font-mono text-slate-600 dark:text-slate-400 space-y-1">
            <div>Start: {new Date(evaluation.windowStart).toLocaleString()}</div>
            <div>End: {new Date(evaluation.windowEnd).toLocaleString()}</div>
            <div>Status: {evaluation.reason.replace(/_/g, ' ').toUpperCase()}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <Link
            href="/home"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Aparajeyo Bangla
          </Link>

          <button
            type="button"
            onClick={() => setShowLogin((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            Admin Sign-In
          </button>
        </div>

        {showLogin && (
          <form
            onSubmit={handleLogin}
            className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
          >
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Admin Name
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Admin / Super Admin Passcode
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter admin passcode"
                required
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            {error && (
              <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium py-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Verifying…' : 'Sign In & Preview /docs'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
