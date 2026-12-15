import fs from 'node:fs/promises';
import path from 'node:path';
import { computeDurationWindow, createDefaultAccessConfig } from '../accessControl';
import { createDefaultDocsContent } from '../defaultData';
import type {
  DocsAccessConfig,
  DocsContentPayload,
  DocsStoreState,
  DocsVersionSnapshot,
} from '../types';

function getStorePath(): string {
  return (
    process.env.DOCS_STORE_PATH ||
    path.join(process.cwd(), '.data', 'docs-store.json')
  );
}

let memoryStore: DocsStoreState | null = null;

function createInitialStore(): DocsStoreState {
  const access = createDefaultAccessConfig(2026);
  const initialContent = createDefaultDocsContent();
  const initialVersion: DocsVersionSnapshot = {
    id: 'ver-initial',
    version: initialContent.version,
    publishedAt: initialContent.updatedAt,
    publishedBy: 'system',
    note: 'Initial YC Pitch Deck & Technical Documentation baseline',
    content: initialContent,
  };
  return {
    access,
    published: initialContent,
    draft: structuredClone(initialContent),
    versions: [initialVersion],
  };
}

async function persistStore(state: DocsStoreState): Promise<void> {
  memoryStore = state;
  const storePath = getStorePath();
  try {
    await fs.mkdir(path.dirname(storePath), { recursive: true });
    const tmpPath = `${storePath}.tmp`;
    await fs.writeFile(/*turbopackIgnore: true*/ tmpPath, JSON.stringify(state, null, 2), 'utf8');
    await fs.rename(/*turbopackIgnore: true*/ tmpPath, storePath);
  } catch {
    // Fallback to in-memory store if filesystem is read-only
  }
}

export async function getDocsStore(): Promise<DocsStoreState> {
  if (memoryStore) return memoryStore;
  const storePath = getStorePath();
  try {
    const raw = await fs.readFile(/*turbopackIgnore: true*/ storePath, 'utf8');
    const parsed = JSON.parse(raw) as DocsStoreState;
    if (parsed && parsed.access && parsed.published && parsed.draft) {
      memoryStore = parsed;
      return parsed;
    }
  } catch {
    // Store does not exist yet — initialize
  }
  const initial = createInitialStore();
  await persistStore(initial);
  return initial;
}

export async function updateDocsAccess(
  patch: Partial<DocsAccessConfig>,
  actor: string
): Promise<DocsStoreState> {
  const store = await getDocsStore();
  let nextAccess: DocsAccessConfig = {
    ...store.access,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };

  if (patch.durationHours !== undefined && patch.durationHours !== null) {
    const window = computeDurationWindow(patch.durationHours, new Date());
    nextAccess = {
      ...nextAccess,
      enabled: true,
      visibilityMode: 'scheduled',
      scheduleStart: window.scheduleStart,
      scheduleEnd: window.scheduleEnd,
      durationHours: patch.durationHours,
    };
  }

  const nextState: DocsStoreState = {
    ...store,
    access: nextAccess,
  };
  await persistStore(nextState);
  return nextState;
}

export async function saveDocsDraft(
  patch: Partial<DocsContentPayload>,
  actor: string
): Promise<DocsStoreState> {
  const store = await getDocsStore();
  const nextDraft: DocsContentPayload = {
    ...store.draft,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };
  const nextState: DocsStoreState = {
    ...store,
    draft: nextDraft,
  };
  await persistStore(nextState);
  return nextState;
}

export async function publishDocsDraft(
  note: string,
  newVersion: string | undefined,
  actor: string
): Promise<DocsStoreState> {
  const store = await getDocsStore();
  const now = new Date().toISOString();
  const version = newVersion?.trim() || store.draft.version;
  const publishedContent: DocsContentPayload = {
    ...structuredClone(store.draft),
    version,
    updatedAt: now,
    updatedBy: actor,
  };

  const snapshot: DocsVersionSnapshot = {
    id: `ver-${Date.now()}`,
    version,
    publishedAt: now,
    publishedBy: actor,
    note: note.trim() || `Published ${version}`,
    content: structuredClone(publishedContent),
  };

  const nextState: DocsStoreState = {
    ...store,
    draft: structuredClone(publishedContent),
    published: publishedContent,
    versions: [snapshot, ...store.versions].slice(0, 30),
  };
  await persistStore(nextState);
  return nextState;
}

export async function restoreDocsVersion(
  versionId: string,
  actor: string
): Promise<DocsStoreState | null> {
  const store = await getDocsStore();
  const target = store.versions.find((v) => v.id === versionId);
  if (!target) return null;

  const now = new Date().toISOString();
  const restored: DocsContentPayload = {
    ...structuredClone(target.content),
    updatedAt: now,
    updatedBy: actor,
  };

  const nextState: DocsStoreState = {
    ...store,
    draft: restored,
  };
  await persistStore(nextState);
  return nextState;
}
