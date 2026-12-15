'use client';

import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  FileEdit,
  GripVertical,
  History,
  LogOut,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  DocsAccessConfig,
  DocsAdminSession,
  DocsContentPayload,
  DocsSection,
  DocsVersionSnapshot,
  DocsVisibilityMode,
  TeamMember,
} from '@/features/docs/types';
import MarkdownProse from './MarkdownProse';
import MermaidDiagram from './MermaidDiagram';

interface AdminDocsDrawerProps {
  open: boolean;
  onClose: () => void;
  session: DocsAdminSession;
  access: DocsAccessConfig;
  draft: DocsContentPayload;
  versions: DocsVersionSnapshot[];
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
}

function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

async function resizeAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export default function AdminDocsDrawer({
  open,
  onClose,
  session,
  access,
  draft,
  versions,
  onRefresh,
  onLogout,
}: AdminDocsDrawerProps) {
  const [tab, setTab] = useState<'access' | 'sections' | 'pitch' | 'team' | 'publish'>('access');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Access state
  const [visibilityMode, setVisibilityMode] = useState<DocsVisibilityMode>(access.visibilityMode);
  const [enabled, setEnabled] = useState(access.enabled);
  const [startLocal, setStartLocal] = useState(toLocalInputValue(access.scheduleStart));
  const [endLocal, setEndLocal] = useState(toLocalInputValue(access.scheduleEnd));
  const [restrictedTitle, setRestrictedTitle] = useState(access.restrictedTitle);
  const [restrictedMessage, setRestrictedMessage] = useState(access.restrictedMessage);
  const [customHours, setCustomHours] = useState('24');

  // Draft state
  const [localDraft, setLocalDraft] = useState<DocsContentPayload>(draft);
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    draft.sections[0]?.id ?? ''
  );
  const [previewSection, setPreviewSection] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Publish state
  const [pubVersion, setPubVersion] = useState(draft.version);
  const [pubNote, setPubNote] = useState('');

  if (!open) return null;

  const notify = (msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 3500);
  };

  const handleSaveAccess = async (patch: Record<string, unknown>) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/docs/access', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErrorMsg(d.error || 'Failed to update access settings.');
        return;
      }
      const data = await res.json();
      setVisibilityMode(data.access.visibilityMode);
      setEnabled(data.access.enabled);
      setStartLocal(toLocalInputValue(data.access.scheduleStart));
      setEndLocal(toLocalInputValue(data.access.scheduleEnd));
      await onRefresh();
      notify('Access control & schedule updated.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDraft = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/docs/content', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localDraft),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErrorMsg(d.error || 'Failed to save draft.');
        return;
      }
      await onRefresh();
      notify('Draft saved.');
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      // Save latest draft first
      await fetch('/api/docs/content', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localDraft),
      });
      const res = await fetch('/api/docs/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'publish',
          version: pubVersion,
          note: pubNote || `Published ${pubVersion}`,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErrorMsg(d.error || 'Publish failed.');
        return;
      }
      setPubNote('');
      await onRefresh();
      notify(`Published ${pubVersion} live!`);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (versionId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/docs/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore', versionId }),
      });
      if (!res.ok) {
        setErrorMsg('Failed to restore version.');
        return;
      }
      const data = await res.json();
      setLocalDraft(data.draft);
      await onRefresh();
      notify('Version restored to draft.');
    } finally {
      setBusy(false);
    }
  };

  const orderedSections = [...localDraft.sections].sort((a, b) => a.order - b.order);
  const activeSection =
    orderedSections.find((s) => s.id === selectedSectionId) ?? orderedSections[0];

  const updateSection = (id: string, patch: Partial<DocsSection>) => {
    setLocalDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const reorderSections = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= orderedSections.length || fromIdx === toIdx) return;
    const copy = [...orderedSections];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    const reindexed = copy.map((s, idx) => ({ ...s, order: idx }));
    setLocalDraft((prev) => ({ ...prev, sections: reindexed }));
  };

  const addCustomSection = () => {
    const id = `sec-custom-${Date.now()}`;
    const newSec: DocsSection = {
      id,
      slug: `custom-${orderedSections.length + 1}`,
      code: String.fromCharCode(65 + Math.min(25, orderedSections.length)),
      title: 'New Custom Section',
      subtitle: 'Modular documentation block',
      category: 'product',
      kind: 'custom',
      order: orderedSections.length,
      visible: true,
      content: '### Overview\nAdd your Markdown content here.',
    };
    setLocalDraft((prev) => ({ ...prev, sections: [...prev.sections, newSec] }));
    setSelectedSectionId(id);
  };

  const updateMember = (id: string, patch: Partial<TeamMember>) => {
    setLocalDraft((prev) => ({
      ...prev,
      team: {
        ...prev.team,
        members: prev.team.members.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      },
    }));
  };

  const addMember = () => {
    const newMember: TeamMember = {
      id: `member-${Date.now()}`,
      fullName: 'New Team Member',
      role: 'Core Contributor',
      email: 'member@aparajeyobangla.live',
      avatarUrl: '',
      bio: '',
      order: localDraft.team.members.length,
    };
    setLocalDraft((prev) => ({
      ...prev,
      team: { ...prev.team, members: [...prev.team.members, newMember] },
    }));
  };

  const removeMember = (id: string) => {
    setLocalDraft((prev) => ({
      ...prev,
      team: {
        ...prev.team,
        members: prev.team.members.filter((m) => m.id !== id),
      },
    }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-4xl bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                /docs Admin Control Center
              </h2>
              <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                {session.role === 'super_admin' ? 'SUPER ADMIN' : 'ADMIN'} · {session.username}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close admin panel"
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-1 px-5 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
          {[
            { id: 'access', label: 'Access & Schedule', icon: CalendarClock },
            { id: 'sections', label: 'Sections & Diagrams', icon: FileEdit },
            { id: 'pitch', label: 'Pitch Deck', icon: Eye },
            { id: 'team', label: 'Team Showcase', icon: Users },
            { id: 'publish', label: 'Publish & Versions', icon: History },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  tab === item.id
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Status / Error Bar */}
        {(statusMsg || errorMsg) && (
          <div
            className={`px-5 py-2 text-xs font-medium flex items-center gap-2 border-b ${
              errorMsg
                ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{errorMsg || statusMsg}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {tab === 'access' && (
            <div className="space-y-6">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold">Instant Visibility Override</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Turn /docs ON or OFF immediately, or follow the scheduled publishing window.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'force_on', label: 'Force ON (Public)' },
                        { id: 'scheduled', label: 'Scheduled Window' },
                        { id: 'force_off', label: 'Force OFF (403)' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setVisibilityMode(mode.id);
                          handleSaveAccess({
                            visibilityMode: mode.id,
                            enabled: mode.id !== 'force_off',
                          });
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                          visibilityMode === mode.id
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => {
                      setEnabled(e.target.checked);
                      handleSaveAccess({ enabled: e.target.checked });
                    }}
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  Master Visibility Enabled (required when using Scheduled Window)
                </label>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Scheduled Availability Window</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Default window: June 10 (00:00) → June 14 (23:59).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSaveAccess({ resetDefaultJune: true })}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset June 10–14 Default
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Start Date & Time
                    </label>
                    <input
                      type="datetime-local"
                      value={startLocal}
                      onChange={(e) => setStartLocal(e.target.value)}
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      End Date & Time
                    </label>
                    <input
                      type="datetime-local"
                      value={endLocal}
                      onChange={(e) => setEndLocal(e.target.value)}
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Duration-based publish from now:
                  </span>
                  {[2, 24, 72, 168].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      disabled={busy}
                      onClick={() => handleSaveAccess({ durationHours: hrs })}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-mono hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {hrs}h
                    </button>
                  ))}
                  <div className="inline-flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      max={8760}
                      value={customHours}
                      onChange={(e) => setCustomHours(e.target.value)}
                      className="w-16 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleSaveAccess({ durationHours: Number(customHours) || 24 })
                      }
                      className="px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium cursor-pointer"
                    >
                      Apply hrs
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Restricted Page Title
                    </label>
                    <input
                      type="text"
                      value={restrictedTitle}
                      onChange={(e) => setRestrictedTitle(e.target.value)}
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Restricted Page Message
                    </label>
                    <textarea
                      rows={2}
                      value={restrictedMessage}
                      onChange={(e) => setRestrictedMessage(e.target.value)}
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    handleSaveAccess({
                      visibilityMode,
                      enabled,
                      scheduleStart: startLocal ? new Date(startLocal).toISOString() : undefined,
                      scheduleEnd: endLocal ? new Date(endLocal).toISOString() : undefined,
                      durationHours: null,
                      restrictedTitle,
                      restrictedMessage,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Schedule & Gate Copy
                </button>
              </div>
            </div>
          )}

          {tab === 'sections' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Left list: drag/drop reorder */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Sections (Drag to Reorder)
                  </h3>
                  <button
                    type="button"
                    onClick={addCustomSection}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-emerald-700 text-white cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add
                  </button>
                </div>

                <div className="space-y-1.5">
                  {orderedSections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      draggable
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIdx !== null) reorderSections(dragIdx, idx);
                        setDragIdx(null);
                      }}
                      className={`flex items-center gap-1.5 p-2 rounded-md border text-xs transition-colors ${
                        activeSection?.id === sec.id
                          ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                      }`}
                    >
                      <GripVertical className="w-3.5 h-3.5 text-slate-400 cursor-grab shrink-0" />
                      <button
                        type="button"
                        onClick={() => setSelectedSectionId(sec.id)}
                        className="flex-1 text-left truncate font-medium cursor-pointer"
                      >
                        <span className="font-mono text-emerald-700 dark:text-emerald-400 mr-1.5">
                          {sec.code}
                        </span>
                        {sec.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSection(sec.id, { visible: !sec.visible })}
                        title={sec.visible ? 'Hide section' : 'Show section'}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {sec.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => reorderSections(idx, idx - 1)}
                        disabled={idx === 0}
                        className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => reorderSections(idx, idx + 1)}
                        disabled={idx === orderedSections.length - 1}
                        className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right editor */}
              {activeSection && (
                <div className="md:col-span-2 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">
                      Editing Section {activeSection.code}: {activeSection.title}
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewSection((v) => !v)}
                        className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                      >
                        {previewSection ? 'Edit Markdown' : 'Live Preview'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSaveDraft}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Save Draft
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium">Section Title</label>
                      <input
                        type="text"
                        value={activeSection.title}
                        onChange={(e) =>
                          updateSection(activeSection.id, { title: e.target.value })
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium">Subtitle</label>
                      <input
                        type="text"
                        value={activeSection.subtitle}
                        onChange={(e) =>
                          updateSection(activeSection.id, { subtitle: e.target.value })
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                      />
                    </div>
                  </div>

                  {previewSection ? (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                      <MarkdownProse content={activeSection.content} />
                      {activeSection.mermaidCode && (
                        <MermaidDiagram
                          code={activeSection.mermaidCode}
                          title={activeSection.title}
                        />
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium">
                          Content (Markdown Supported)
                        </label>
                        <textarea
                          rows={10}
                          value={activeSection.content}
                          onChange={(e) =>
                            updateSection(activeSection.id, { content: e.target.value })
                          }
                          className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono leading-relaxed"
                        />
                      </div>

                      {(activeSection.kind === 'architecture_diagram' ||
                        activeSection.kind === 'data_flow_diagram' ||
                        activeSection.mermaidCode !== undefined) && (
                        <div className="space-y-1">
                          <label className="block text-xs font-medium">
                            Mermaid Diagram Source
                          </label>
                          <textarea
                            rows={7}
                            value={activeSection.mermaidCode || ''}
                            onChange={(e) =>
                              updateSection(activeSection.id, {
                                mermaidCode: e.target.value,
                              })
                            }
                            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono leading-relaxed"
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'pitch' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">YC-Style Pitch Deck Slides</h3>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveDraft}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Pitch Deck
                </button>
              </div>
              <div className="space-y-3">
                {localDraft.pitchSlides.map((slide, idx) => (
                  <div
                    key={slide.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
                  >
                    <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                      {slide.title}
                    </div>
                    <input
                      type="text"
                      value={slide.headline}
                      onChange={(e) => {
                        const next = [...localDraft.pitchSlides];
                        next[idx] = { ...slide, headline: e.target.value };
                        setLocalDraft((prev) => ({ ...prev, pitchSlides: next }));
                      }}
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-medium"
                    />
                    <textarea
                      rows={3}
                      value={slide.body}
                      onChange={(e) => {
                        const next = [...localDraft.pitchSlides];
                        next[idx] = { ...slide, body: e.target.value };
                        setLocalDraft((prev) => ({ ...prev, pitchSlides: next }));
                      }}
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'team' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Team Showcase Manager</h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addMember}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Member
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveDraft}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Team
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Team Name (optional)</label>
                  <input
                    type="text"
                    value={localDraft.team.teamName}
                    onChange={(e) =>
                      setLocalDraft((prev) => ({
                        ...prev,
                        team: { ...prev.team, teamName: e.target.value },
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Team Tagline</label>
                  <input
                    type="text"
                    value={localDraft.team.tagline}
                    onChange={(e) =>
                      setLocalDraft((prev) => ({
                        ...prev,
                        team: { ...prev.team, tagline: e.target.value },
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-3">
                {localDraft.team.members.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                          {m.avatarUrl ? (
                            <img
                              src={m.avatarUrl}
                              alt={m.fullName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xs font-semibold text-emerald-700">
                              {m.fullName.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900">
                          <Upload className="w-3.5 h-3.5" />
                          Upload & Auto-Resize (256×256)
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const resized = await resizeAvatarFile(file);
                              updateMember(m.id, { avatarUrl: resized });
                            }}
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeMember(m.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="Full Name"
                        value={m.fullName}
                        onChange={(e) => updateMember(m.id, { fullName: e.target.value })}
                        className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                      />
                      <input
                        type="text"
                        placeholder="Role in Application"
                        value={m.role}
                        onChange={(e) => updateMember(m.id, { role: e.target.value })}
                        className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                      />
                      <input
                        type="email"
                        placeholder="Email Address"
                        value={m.email}
                        onChange={(e) => updateMember(m.id, { email: e.target.value })}
                        className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                      />
                      <input
                        type="text"
                        placeholder="Avatar Image URL (optional)"
                        value={m.avatarUrl.startsWith('data:') ? '(uploaded 256×256 image)' : m.avatarUrl}
                        onChange={(e) => updateMember(m.id, { avatarUrl: e.target.value })}
                        className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'publish' && (
            <div className="space-y-6">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h3 className="text-sm font-semibold">Publish Draft to Live /docs</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Version Tag</label>
                    <input
                      type="text"
                      value={pubVersion}
                      onChange={(e) => setPubVersion(e.target.value)}
                      placeholder="v2.4.1"
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <label className="block text-xs font-medium">Release / Audit Note</label>
                    <input
                      type="text"
                      value={pubNote}
                      onChange={(e) => setPubNote(e.target.value)}
                      placeholder="Updated traction metrics & architecture diagram"
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveDraft}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Draft Only
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePublish}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Publish Live Snapshot
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Version History ({versions.length})
                </h3>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                  {versions.map((v) => (
                    <div
                      key={v.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                    >
                      <div>
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mr-2">
                          {v.version}
                        </span>
                        <span className="text-slate-800 dark:text-slate-200">{v.note}</span>
                        <div className="text-slate-500 mt-0.5">
                          {new Date(v.publishedAt).toLocaleString()} · by {v.publishedBy}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRestore(v.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Restore to Draft
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
