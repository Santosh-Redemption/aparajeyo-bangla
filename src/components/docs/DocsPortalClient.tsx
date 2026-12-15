'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Activity,
  Check,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Menu,
  Moon,
  Printer,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import type {
  DocsAccessConfig,
  DocsAccessEvaluation,
  DocsAdminSession,
  DocsContentPayload,
  DocsLiveSnapshot,
  DocsVersionSnapshot,
} from '@/features/docs/types';
import { buildDocsMarkdownExport } from './exportMarkdown';
import MarkdownProse from './MarkdownProse';
import MermaidDiagram from './MermaidDiagram';
import PitchDeckSection from './PitchDeckSection';
import RestrictedGateView from './RestrictedGateView';
import TeamGrid from './TeamGrid';

const AdminDocsDrawer = dynamic(() => import('./AdminDocsDrawer'), {
  ssr: false,
});

interface DocsApiResponse {
  allowed: boolean;
  isAdminPreview: boolean;
  session: DocsAdminSession | null;
  evaluation: DocsAccessEvaluation;
  restrictedTitle?: string;
  restrictedMessage?: string;
  access?: DocsAccessConfig;
  content?: DocsContentPayload;
  draft?: DocsContentPayload;
  versions?: DocsVersionSnapshot[];
  live?: DocsLiveSnapshot;
}

export default function DocsPortalClient() {
  const homeTheme = useMapStore((s) => s.homeTheme);
  const toggleHomeTheme = useMapStore((s) => s.toggleHomeTheme);
  const isDark = homeTheme === 'dark';

  const [data, setData] = useState<DocsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingLive, setRefreshingLive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'pitch' | 'product' | 'engineering' | 'operations'
  >('all');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [adminDrawerOpen, setAdminDrawerOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginUser, setLoginUser] = useState('Super Admin');
  const [loginPasscode, setLoginPasscode] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.setAttribute('data-theme', homeTheme);
  }, [isDark, homeTheme]);

  const fetchDocs = useCallback(async () => {
    try {
      const res = await fetch('/api/docs', { cache: 'no-store' });
      const json = (await res.json()) as DocsApiResponse;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDocs();
  }, [fetchDocs]);

  const handleRefreshLive = async () => {
    setRefreshingLive(true);
    try {
      const res = await fetch('/api/docs/live', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        setData((prev) => (prev ? { ...prev, live: json.live } : prev));
      }
    } finally {
      setRefreshingLive(false);
    }
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleExportMarkdown = () => {
    if (!data?.content) return;
    const md = buildDocsMarkdownExport(data.content, data.live ?? null);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aparajeyo-bangla-docs-${data.content.version}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const res = await fetch('/api/docs/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: loginUser, passcode: loginPasscode }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setLoginError(d.error || 'Invalid credentials');
      return;
    }
    setLoginPasscode('');
    setLoginModalOpen(false);
    await fetchDocs();
    setAdminDrawerOpen(true);
  };

  const handleAdminLogout = async () => {
    await fetch('/api/docs/auth', { method: 'DELETE' });
    setAdminDrawerOpen(false);
    await fetchDocs();
  };

  const filteredSections = useMemo(() => {
    if (!data?.content) return [];
    const q = searchQuery.trim().toLowerCase();
    return [...data.content.sections]
      .filter((s) => s.visible)
      .filter((s) => (categoryFilter === 'all' ? true : s.category === categoryFilter))
      .filter((s) => {
        if (!q) return true;
        return (
          s.title.toLowerCase().includes(q) ||
          s.subtitle.toLowerCase().includes(q) ||
          s.content.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.order - b.order);
  }, [data, searchQuery, categoryFilter]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
          <span>Loading live documentation…</span>
        </div>
      </div>
    );
  }

  if (!data || (!data.allowed && !data.session)) {
    return (
      <RestrictedGateView
        title={data?.restrictedTitle || 'Documentation Unavailable'}
        message={
          data?.restrictedMessage ||
          'This documentation portal is currently restricted by administrator schedule.'
        }
        evaluation={
          data?.evaluation || {
            allowed: false,
            reason: 'disabled',
            isScheduledWindow: false,
            windowStart: new Date().toISOString(),
            windowEnd: new Date().toISOString(),
            nextChangeAt: null,
          }
        }
        onAdminAuthenticated={fetchDocs}
      />
    );
  }

  const content = data.content!;
  const live = data.live ?? null;

  return (
    <div className="min-h-screen bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm print:hidden">
        <div className="max-w-[1440px] mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle navigation"
              className="lg:hidden p-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <Link
              href="/home"
              className="font-semibold text-sm tracking-tight text-slate-900 dark:text-slate-100 truncate"
            >
              Aparajeyo Bangla
            </Link>
            <span className="text-slate-300 dark:text-slate-700">/</span>
            <span className="text-sm font-mono text-emerald-700 dark:text-emerald-400">docs</span>
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded text-[11px] font-mono bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
              {content.version}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRefreshLive}
              title="Sync live system telemetry"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingLive ? 'animate-spin' : ''}`} />
              Live Sync
            </button>

            <button
              type="button"
              onClick={handleExportMarkdown}
              title="Export Markdown (.md)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">.md</span>
            </button>

            <button
              type="button"
              onClick={handlePrintPdf}
              title="Export PDF / Print"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden md:inline">PDF</span>
            </button>

            <button
              type="button"
              onClick={handleCopyShareLink}
              title="Copy shareable link"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">{copiedLink ? 'Copied' : 'Share'}</span>
            </button>

            <button
              type="button"
              onClick={toggleHomeTheme}
              aria-label="Toggle theme"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (data.session) {
                  setAdminDrawerOpen(true);
                } else {
                  setLoginModalOpen(true);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium cursor-pointer"
            >
              {data.session ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              <span>{data.session ? 'Admin Panel' : 'Admin'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Admin Preview Warning */}
      {data.isAdminPreview && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-xs text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-center gap-2 print:hidden">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>
            <strong>Admin Preview Mode:</strong> Public access is currently{' '}
            {data.evaluation.reason.replace(/_/g, ' ')}. Visitors see a 403 Restricted screen until
            you enable visibility or the scheduled window opens.
          </span>
        </div>
      )}

      {/* Main Layout */}
      <div className="max-w-[1440px] w-full mx-auto flex-1 flex">
        {/* Left Sidebar */}
        <aside
          className={`${
            mobileNavOpen ? 'fixed inset-y-14 left-0 z-20 block' : 'hidden'
          } lg:block lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-y-auto p-4 space-y-5 print:hidden`}
        >
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search docs & pitch…"
              className="w-full rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {/* Category Filter */}
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pitch', label: 'Pitch Deck' },
                { id: 'product', label: 'Product' },
                { id: 'engineering', label: 'Engineering' },
                { id: 'operations', label: 'Ops & Sec' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium text-left transition-colors cursor-pointer ${
                  categoryFilter === cat.id
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Section Links */}
          <nav aria-label="Documentation sections" className="space-y-0.5">
            {filteredSections.map((sec) => (
              <a
                key={sec.id}
                href={`#${sec.slug}`}
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors"
              >
                <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 w-4 shrink-0">
                  {sec.code}
                </span>
                <span className="truncate">{sec.title}</span>
              </a>
            ))}
          </nav>

          {/* Live System Sync Box */}
          {live && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-emerald-600" />
                  Live System
                </span>
                <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                  SYNCED
                </span>
              </div>
              <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                <div className="flex justify-between">
                  <span>Districts:</span>
                  <span>{live.districtsCovered}</span>
                </div>
                <div className="flex justify-between">
                  <span>Active Alerts:</span>
                  <span>{live.activePriorityIssues}</span>
                </div>
                <div className="flex justify-between">
                  <span>News Clusters:</span>
                  <span>{live.newsClustersCount}</span>
                </div>
              </div>
              <Link
                href="/"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline pt-1"
              >
                Open Live Map <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          )}
        </aside>

        {/* Document Content */}
        <main className="flex-1 min-w-0 px-4 sm:px-8 lg:px-12 py-8 sm:py-10 max-w-5xl space-y-12">
          {/* Document Header */}
          <header className="space-y-3 pb-8 border-b border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-emerald-700 dark:text-emerald-400">
              <FileText className="w-3.5 h-3.5" />
              <span>{content.badgeText}</span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                Updated {new Date(content.updatedAt).toLocaleDateString()}
              </span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              {content.title}
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
              {content.subtitle}
            </p>
          </header>

          {/* Sections */}
          {filteredSections.length === 0 ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
              No sections match “{searchQuery}”.
            </div>
          ) : (
            filteredSections.map((sec) => (
              <section
                key={sec.id}
                id={sec.slug}
                className="scroll-mt-20 space-y-5 pb-10 border-b border-slate-200/80 dark:border-slate-800/80 last:border-b-0"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-mono text-emerald-700 dark:text-emerald-400">
                    <span>SECTION {sec.code}</span>
                    <span className="text-slate-400">·</span>
                    <span className="uppercase">{sec.category}</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    {sec.title}
                  </h2>
                  {sec.subtitle && (
                    <p className="text-sm text-slate-500 dark:text-slate-400">{sec.subtitle}</p>
                  )}
                </div>

                {sec.kind === 'pitch_deck' ? (
                  <PitchDeckSection slides={content.pitchSlides} team={content.team} />
                ) : (
                  <>
                    {sec.content && <MarkdownProse content={sec.content} />}

                    {sec.mermaidCode && (
                      <MermaidDiagram code={sec.mermaidCode} title={sec.title} />
                    )}

                    {sec.kind === 'feature_matrix' && live && (
                      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left border-collapse text-sm">
                          <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800">
                            <tr>
                              <th className="px-4 py-2.5 font-semibold">Module</th>
                              <th className="px-4 py-2.5 font-semibold">Live Status</th>
                              <th className="px-4 py-2.5 font-semibold">Endpoint</th>
                              <th className="px-4 py-2.5 font-semibold">Capabilities</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {live.features.map((f) => (
                              <tr key={f.key}>
                                <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                  {f.name}
                                </td>
                                <td className="px-4 py-2.5">
                                  <span
                                    className={`inline-flex px-2 py-0.5 rounded text-xs font-mono uppercase ${
                                      f.status === 'live'
                                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20'
                                        : f.status === 'sample' || f.status === 'beta'
                                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                    }`}
                                  >
                                    {f.status}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                                  {f.endpoint || '—'}
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                                  {f.description}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {sec.kind === 'api_docs' && live && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                        {live.apis.map((api) => (
                          <div
                            key={api.name}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-sm">{api.name}</span>
                              <span className="px-2 py-0.5 rounded text-[11px] font-mono uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                {api.status}
                              </span>
                            </div>
                            <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400 break-all">
                              {api.baseUrl}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              Auth: {api.authModel}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {sec.kind === 'analytics' && live && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {[
                          { label: 'Districts Mapped', value: live.districtsCovered },
                          { label: 'Divisions Covered', value: live.divisionsCovered },
                          { label: 'Active Priority Issues', value: live.activePriorityIssues },
                          { label: 'News Clusters', value: live.newsClustersCount },
                        ].map((kpi) => (
                          <div
                            key={kpi.label}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4"
                          >
                            <div className="text-2xl font-semibold font-mono text-slate-900 dark:text-slate-100">
                              {kpi.value}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              {kpi.label}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {sec.kind === 'team' && <TeamGrid team={content.team} />}

                    {sec.kind === 'changelog' && (
                      <div className="space-y-4">
                        {content.changelog.map((ch) => (
                          <div
                            key={ch.id}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded text-xs font-mono bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                                  {ch.version}
                                </span>
                                <h3 className="font-semibold text-sm">{ch.title}</h3>
                              </div>
                              <span className="text-xs font-mono text-slate-500">
                                {ch.date} · {ch.author}
                              </span>
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-sm text-slate-600 dark:text-slate-300">
                              {ch.highlights.map((h, i) => (
                                <li key={i}>{h}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </section>
            ))
          )}
        </main>
      </div>

      {/* Admin Sign-In Modal */}
      {loginModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleAdminLogin}
            className="w-full max-w-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Admin / Super Admin Sign-In</h2>
              <button
                type="button"
                onClick={() => setLoginModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium">Name</label>
              <input
                type="text"
                value={loginUser}
                onChange={(e) => setLoginUser(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium">Passcode</label>
              <input
                type="password"
                value={loginPasscode}
                onChange={(e) => setLoginPasscode(e.target.value)}
                placeholder="Enter admin passcode"
                required
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            {loginError && <p className="text-xs text-red-600">{loginError}</p>}
            <button
              type="submit"
              className="w-full py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium cursor-pointer"
            >
              Sign In
            </button>
          </form>
        </div>
      )}

      {/* Lazy-loaded Admin Drawer */}
      {data.session && data.access && data.draft && (
        <AdminDocsDrawer
          open={adminDrawerOpen}
          onClose={() => setAdminDrawerOpen(false)}
          session={data.session}
          access={data.access}
          draft={data.draft}
          versions={data.versions || []}
          onRefresh={fetchDocs}
          onLogout={handleAdminLogout}
        />
      )}
    </div>
  );
}
