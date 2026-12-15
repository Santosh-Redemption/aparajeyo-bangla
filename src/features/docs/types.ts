import { z } from 'zod';

export type DocsAdminRole = 'admin' | 'super_admin';

export interface DocsAdminSession {
  username: string;
  role: DocsAdminRole;
  expiresAt: string;
}

export type DocsVisibilityMode = 'scheduled' | 'force_on' | 'force_off';

export interface DocsAccessConfig {
  /** Master visibility toggle. When false, public access is blocked unless overridden. */
  enabled: boolean;
  /** Scheduling mode: 'scheduled' checks start/end window; 'force_on' / 'force_off' are instant overrides. */
  visibilityMode: DocsVisibilityMode;
  /** ISO 8601 start timestamp (default: June 10, 00:00 +06:00). */
  scheduleStart: string;
  /** ISO 8601 end timestamp (default: June 14, 23:59 +06:00). */
  scheduleEnd: string;
  /** Optional duration in hours when using duration-based publishing. */
  durationHours: number | null;
  /** Display timezone label. */
  timezone: string;
  /** Custom title shown on the restricted / 403 view. */
  restrictedTitle: string;
  /** Custom message shown on the restricted / 403 view. */
  restrictedMessage: string;
  updatedAt: string;
  updatedBy: string;
}

export type DocsAccessReason =
  | 'force_on'
  | 'force_off'
  | 'disabled'
  | 'within_schedule'
  | 'before_schedule'
  | 'after_schedule'
  | 'invalid_schedule';

export interface DocsAccessEvaluation {
  allowed: boolean;
  reason: DocsAccessReason;
  isScheduledWindow: boolean;
  windowStart: string;
  windowEnd: string;
  nextChangeAt: string | null;
}

export interface TeamMember {
  id: string;
  fullName: string;
  role: string;
  email: string;
  avatarUrl: string;
  bio?: string;
  order: number;
}

export interface TeamConfig {
  teamName: string;
  tagline: string;
  members: TeamMember[];
}

export type PitchSlideKey =
  | 'problem'
  | 'solution'
  | 'why_now'
  | 'product_demo'
  | 'market_opportunity'
  | 'business_model'
  | 'traction'
  | 'competition'
  | 'unique_advantage'
  | 'go_to_market'
  | 'team'
  | 'vision';

export interface PitchSlide {
  id: string;
  key: PitchSlideKey;
  title: string;
  headline: string;
  body: string;
  metrics?: Array<{ label: string; value: string }>;
  order: number;
}

export type DocsSectionCategory = 'pitch' | 'product' | 'engineering' | 'operations';

export type DocsSectionKind =
  | 'pitch_deck'
  | 'overview'
  | 'feature_matrix'
  | 'architecture_diagram'
  | 'data_flow_diagram'
  | 'tech_stack'
  | 'api_docs'
  | 'data_layer'
  | 'ai_layer'
  | 'roadmap'
  | 'performance'
  | 'security'
  | 'analytics'
  | 'team'
  | 'changelog'
  | 'custom';

export interface DocsSection {
  id: string;
  slug: string;
  code: string;
  title: string;
  subtitle: string;
  category: DocsSectionCategory;
  kind: DocsSectionKind;
  order: number;
  visible: boolean;
  /** Rich Markdown / prose body for the section. */
  content: string;
  /** Optional Mermaid flowchart/diagram source for diagram sections. */
  mermaidCode?: string;
  /** Optional structured metadata (e.g., roadmap, endpoints, stack items). */
  structuredData?: Record<string, unknown>;
}

export interface ChangelogEntry {
  id: string;
  version: string;
  date: string;
  title: string;
  highlights: string[];
  author: string;
}

export interface DocsContentPayload {
  title: string;
  subtitle: string;
  version: string;
  badgeText: string;
  pitchSlides: PitchSlide[];
  team: TeamConfig;
  sections: DocsSection[];
  changelog: ChangelogEntry[];
  updatedAt: string;
  updatedBy: string;
}

export interface DocsVersionSnapshot {
  id: string;
  version: string;
  publishedAt: string;
  publishedBy: string;
  note: string;
  content: DocsContentPayload;
}

export interface DocsStoreState {
  access: DocsAccessConfig;
  published: DocsContentPayload;
  draft: DocsContentPayload;
  versions: DocsVersionSnapshot[];
}

export interface LiveFeatureStatus {
  key: string;
  name: string;
  status: 'live' | 'sample' | 'hidden' | 'beta' | 'planned';
  endpoint: string | null;
  description: string;
}

export interface LiveApiEndpointStatus {
  name: string;
  baseUrl: string;
  configured: boolean;
  status: 'online' | 'standby' | 'sample';
  authModel: string;
  docsPath?: string;
}

export interface DocsLiveSnapshot {
  generatedAt: string;
  appVersion: string;
  framework: string;
  districtsCovered: number;
  divisionsCovered: number;
  activePriorityIssues: number;
  newsClustersCount: number;
  developingEventsCount: number;
  features: LiveFeatureStatus[];
  apis: LiveApiEndpointStatus[];
  dataSources: Record<string, 'live' | 'sample' | 'hidden'>;
}

// ─── Zod Validation Schemas ───────────────────────────────────────────────

export const docsAccessUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  visibilityMode: z.enum(['scheduled', 'force_on', 'force_off']).optional(),
  scheduleStart: z.string().min(1).optional(),
  scheduleEnd: z.string().min(1).optional(),
  durationHours: z.number().min(0.5).max(8760).nullable().optional(),
  timezone: z.string().min(1).max(64).optional(),
  restrictedTitle: z.string().min(1).max(160).optional(),
  restrictedMessage: z.string().min(1).max(1000).optional(),
});

export const teamMemberSchema = z.object({
  id: z.string().min(1),
  fullName: z.string().min(1).max(120),
  role: z.string().min(1).max(120),
  email: z.string().email().max(180),
  avatarUrl: z.string().max(500_000).default(''),
  bio: z.string().max(400).optional(),
  order: z.number().int().min(0),
});

export const teamConfigSchema = z.object({
  teamName: z.string().max(120),
  tagline: z.string().max(240),
  members: z.array(teamMemberSchema),
});

export const pitchSlideSchema = z.object({
  id: z.string().min(1),
  key: z.enum([
    'problem',
    'solution',
    'why_now',
    'product_demo',
    'market_opportunity',
    'business_model',
    'traction',
    'competition',
    'unique_advantage',
    'go_to_market',
    'team',
    'vision',
  ]),
  title: z.string().min(1).max(120),
  headline: z.string().min(1).max(240),
  body: z.string().max(10000),
  metrics: z
    .array(z.object({ label: z.string().max(80), value: z.string().max(80) }))
    .optional(),
  order: z.number().int().min(0),
});

export const docsSectionSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1).max(80),
  code: z.string().min(1).max(12),
  title: z.string().min(1).max(140),
  subtitle: z.string().max(240),
  category: z.enum(['pitch', 'product', 'engineering', 'operations']),
  kind: z.enum([
    'pitch_deck',
    'overview',
    'feature_matrix',
    'architecture_diagram',
    'data_flow_diagram',
    'tech_stack',
    'api_docs',
    'data_layer',
    'ai_layer',
    'roadmap',
    'performance',
    'security',
    'analytics',
    'team',
    'changelog',
    'custom',
  ]),
  order: z.number().int().min(0),
  visible: z.boolean(),
  content: z.string().max(50000),
  mermaidCode: z.string().max(15000).optional(),
  structuredData: z.record(z.string(), z.unknown()).optional(),
});

export const docsContentUpdateSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  subtitle: z.string().max(320).optional(),
  version: z.string().min(1).max(40).optional(),
  badgeText: z.string().max(80).optional(),
  pitchSlides: z.array(pitchSlideSchema).optional(),
  team: teamConfigSchema.optional(),
  sections: z.array(docsSectionSchema).optional(),
  changelog: z
    .array(
      z.object({
        id: z.string().min(1),
        version: z.string().min(1).max(40),
        date: z.string().min(1).max(40),
        title: z.string().min(1).max(160),
        highlights: z.array(z.string().max(300)),
        author: z.string().min(1).max(100),
      })
    )
    .optional(),
});
