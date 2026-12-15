import type {
  ChangelogEntry,
  DocsContentPayload,
  DocsSection,
  PitchSlide,
  TeamConfig,
} from './types';

export const DEFAULT_TEAM_CONFIG: TeamConfig = {
  teamName: 'Team Aparajeyo Bangla',
  tagline: 'Civic intelligence, geospatial engineering, and resilient AI systems for Bangladesh.',
  members: [
    {
      id: 'member-1',
      fullName: 'Meheraj Hossain',
      role: 'Founder & Lead Full-Stack Architect',
      email: 'meheraj@aparajeyobangla.live',
      avatarUrl: '',
      bio: 'System architecture, MapLibre HUD, Hono services, and AI grounding.',
      order: 0,
    },
    {
      id: 'member-2',
      fullName: 'Nusrat Jahan',
      role: 'Geospatial & Data Pipeline Engineer',
      email: 'nusrat@aparajeyobangla.live',
      avatarUrl: '',
      bio: 'HDX COD-AB v03 boundaries, Open-Meteo workers, and ODbL data isolation.',
      order: 1,
    },
    {
      id: 'member-3',
      fullName: 'Tariqul Islam',
      role: 'AI / RAG Systems Engineer',
      email: 'tariq@aparajeyobangla.live',
      avatarUrl: '',
      bio: 'Bilingual Bangla-English RAG pipeline, citation guards, and evaluation harness.',
      order: 2,
    },
    {
      id: 'member-4',
      fullName: 'Farhana Rahman',
      role: 'Product Design & Civic UX Lead',
      email: 'farhana@aparajeyobangla.live',
      avatarUrl: '',
      bio: 'Bengal Editorial design system, bilingual typography, and WCAG accessibility.',
      order: 3,
    },
  ],
};

export const DEFAULT_PITCH_SLIDES: PitchSlide[] = [
  {
    id: 'slide-problem',
    key: 'problem',
    title: '01 · Problem',
    headline: 'Critical civic signals across 64 districts are fragmented, slow, and unverified.',
    body: 'Citizens, journalists, and emergency responders in Bangladesh face scattered updates across social feeds, static PDFs, and siloed portals. During floods, heatwaves, transit disruptions, or local supply shocks, there is no single, district-calibrated, bilingual source of truth.',
    metrics: [
      { label: 'Districts', value: '64' },
      { label: 'Upazilas', value: '495+' },
      { label: 'Fragmented Feeds', value: '100+' },
    ],
    order: 0,
  },
  {
    id: 'slide-solution',
    key: 'solution',
    title: '02 · Solution',
    headline: 'A real-time geospatial civic intelligence map with grounded bilingual AI.',
    body: 'Aparajeyo Bangla unifies live weather & flood risk, clustered news intelligence, hyper-local food & amenity discovery, travel corridors, and a strictly grounded Bangla/English RAG assistant into one fast, map-first interface.',
    metrics: [
      { label: 'Core Lenses', value: '5 Verticals' },
      { label: 'Languages', value: 'EN + বাংলা' },
      { label: 'P-Code Precision', value: 'ADM2 / ADM3' },
    ],
    order: 1,
  },
  {
    id: 'slide-why-now',
    key: 'why_now',
    title: '03 · Why Now',
    headline: 'Mobile broadband ubiquity meets open geospatial standards and reliable small-model RAG.',
    body: 'Bangladesh now has 130M+ mobile internet subscribers, open administrative boundary standards (HDX COD-AB v03), and sub-second vector + edge caching. Civic resilience demands real-time situational awareness rather than yesterday’s newspaper.',
    metrics: [
      { label: 'Mobile Internet', value: '130M+' },
      { label: 'Worker Cadence', value: '3h Sync' },
    ],
    order: 2,
  },
  {
    id: 'slide-product-demo',
    key: 'product_demo',
    title: '04 · Product Demo',
    headline: 'Map-first HUD with instant lens switching, district drill-down, and citation-locked AI.',
    body: 'Users land on an interactive MapLibre GL canvas calibrated to all 64 districts. Switching between News, Food, Weather, and Travel lenses updates spatial overlays in under 150ms, while the Aparajeyo Assistant answers district queries with clickable source citations.',
    metrics: [
      { label: 'Live Map Route', value: '/' },
      { label: 'Editorial Landing', value: '/home' },
      { label: 'Live Docs', value: '/docs' },
    ],
    order: 3,
  },
  {
    id: 'slide-market',
    key: 'market_opportunity',
    title: '05 · Market Opportunity',
    headline: 'Serving 170M+ citizens, civic institutions, media rooms, and logistics operators.',
    body: 'Starting in Bangladesh (170M population) with a civic-first wedge, the multi-vertical spatial intelligence engine expands naturally to municipal SaaS, disaster-risk APIs for insurers/NGOs, and hyper-local commerce discovery across South Asia.',
    metrics: [
      { label: 'TAM (South Asia Civic/Geo)', value: '$1.8B+' },
      { label: 'SAM (Bangladesh Digital Civic)', value: '$140M' },
      { label: 'SOM (3-Yr Enterprise/API)', value: '$12M' },
    ],
    order: 4,
  },
  {
    id: 'slide-business-model',
    key: 'business_model',
    title: '06 · Business Model',
    headline: 'Open civic access for citizens; B2B APIs, institutional dashboards, and verified listings.',
    body: '1. Civic Intelligence APIs (Weather, District Risk, News Clustering) licensed to newsrooms, logistics fleets, and NGOs.\n2. Verified Local Commerce & Food Discovery sponsorships with strict review integrity.\n3. Enterprise / Municipal Command Dashboards with custom alert routing and SLA.',
    metrics: [
      { label: 'Citizen Tier', value: 'Free Forever' },
      { label: 'API / Enterprise', value: 'SaaS + Usage' },
    ],
    order: 5,
  },
  {
    id: 'slide-traction',
    key: 'traction',
    title: '07 · Traction',
    headline: 'Production-grade multi-service architecture live across 6 feature verticals.',
    body: 'Full 64-district GeoJSON & P-code mapping, live Open-Meteo weather worker pipeline with Hatchet orchestration, live Food API with PostgreSQL + Valkey caching, RAG Chatbot with golden evaluation suite, and automated Playwright E2E verification.',
    metrics: [
      { label: 'Feature Verticals', value: '6 Built' },
      { label: 'District Coverage', value: '64 / 64' },
      { label: 'Test Suites', value: 'Unit + E2E' },
    ],
    order: 6,
  },
  {
    id: 'slide-competition',
    key: 'competition',
    title: '08 · Competition',
    headline: 'Legacy news portals lack spatial context; global maps lack Bangla civic depth.',
    body: 'Global map apps optimize for turn-by-turn driving, not district-level flood advisories, verified local food reviews, or Bangla civic news clusters. Local news sites lack geospatial indexing and real-time telemetry.',
    metrics: [
      { label: 'vs. Global Maps', value: 'Civic + Bangla Depth' },
      { label: 'vs. News Portals', value: 'Spatial + Real-Time' },
    ],
    order: 7,
  },
  {
    id: 'slide-unique-advantage',
    key: 'unique_advantage',
    title: '09 · Unique Advantage',
    headline: 'Strict truthfulness contracts, ODbL data isolation, and bilingual grounding.',
    body: 'Every data source carries an explicit truthfulness tag (`live`, `sample`, `hidden`) so sample data never escalates as an emergency. Our chatbot enforces strict citation grounding and refusal guards, preventing hallucinated civic advice.',
    metrics: [
      { label: 'Truthfulness', value: 'Contract-Enforced' },
      { label: 'Data Isolation', value: 'ODbL Compliant' },
    ],
    order: 8,
  },
  {
    id: 'slide-gtm',
    key: 'go_to_market',
    title: '10 · Go-To-Market',
    headline: 'Campus & hyper-local food/weather utility -> newsroom embeds -> institutional APIs.',
    body: 'Phase 1: Launch daily utility loops (rain/feels-like comfort + verified local food discovery) in Dhaka & Chattogram.\nPhase 2: Embed interactive district maps in partner Bangla newsrooms.\nPhase 3: Onboard NGOs, logistics, and municipal responders onto the Alerts & Weather API.',
    metrics: [
      { label: 'Wedge', value: 'Weather + Food' },
      { label: 'Expansion', value: '64 Districts' },
    ],
    order: 9,
  },
  {
    id: 'slide-team',
    key: 'team',
    title: '11 · Team',
    headline: 'Builders combining full-stack systems, geospatial data engineering, and bilingual AI.',
    body: 'Our team is dedicated to building reliable, transparent civic infrastructure for Bangladesh. (Synced live with the Team Directory below.)',
    order: 10,
  },
  {
    id: 'slide-vision',
    key: 'vision',
    title: '12 · Vision',
    headline: 'The civic operating system for climate-resilient communities across the Global South.',
    body: 'When every citizen can see what is happening in their upazila in real time — verified, in their own language, and actionable — communities respond faster, markets stay resilient, and public trust compounds.',
    metrics: [
      { label: 'Horizon', value: '170M+ Citizens' },
      { label: 'Mission', value: 'Open Civic Truth' },
    ],
    order: 11,
  },
];

export const DEFAULT_ARCHITECTURE_MERMAID = `flowchart TD
  UI["Next.js 16 App Router + MapLibre HUD"] -->|"REST / SSE"| GW["Feature Clients & BFF Routes"]
  GW -->|"Port 8002"| FOOD["Food Hono API"]
  GW -->|"Port 8004"| WEATHER["Weather Hono API"]
  GW -->|"Port 8003"| CHAT["RAG Chatbot Hono API"]
  GW -->|"Port 8000"| NEWS["News & Alerts API"]
  GW -->|"/api/docs/*"| DOCS["Docs & Access Control Engine"]
  WEATHER -->|"Cache Hit"| VALKEY["Valkey / Redis"]
  FOOD -->|"Spatial Query"| PG["PostgreSQL + PostGIS"]
  CHAT -->|"Vector + Grounding"| PG
  PY["Python Hatchet Workers"] -->|"Open-Meteo 3h Sync"| PG
  PY -->|"Warm Keys"| VALKEY`;

export const DEFAULT_DATA_FLOW_MERMAID = `flowchart LR
  IN["Raw Signals: Open-Meteo, News RSS, OSM, UGC"] -->|"Normalize & P-Code Tag"| PROC["ETL & Python Workers"]
  PROC -->|"ODbL Isolation"| STORE["PostgreSQL + Valkey Cache"]
  STORE -->|"Vector + Context Retrieval"| AI["Bilingual RAG + Grounding Guards"]
  AI -->|"Cited JSON / SSE"| OUT["MapLibre Overlays & Chat UI"]
  OUT -->|"Reviewer Tokens & Eval Harness"| FB["Truthfulness & Quality Feedback"]`;

export const DEFAULT_SECTIONS: DocsSection[] = [
  {
    id: 'sec-pitch',
    slug: 'pitch-deck',
    code: 'A',
    title: 'YC-Style Pitch Deck',
    subtitle: '12-slide investor & judging narrative from Problem to Vision, including Team.',
    category: 'pitch',
    kind: 'pitch_deck',
    order: 0,
    visible: true,
    content:
      'Interactive 12-slide Y Combinator pitch deck covering Problem, Solution, Why Now, Product Demo, Market Opportunity, Business Model, Traction, Competition, Unique Advantage, Go-To-Market, Team, and Vision.',
  },
  {
    id: 'sec-overview',
    slug: 'product-overview',
    code: 'B',
    title: 'Product Overview',
    subtitle: 'What Aparajeyo Bangla does, target users, and core civic use cases.',
    category: 'product',
    kind: 'overview',
    order: 1,
    visible: true,
    content: `### What It Does
**Aparajeyo Bangla (অপরাজেয় বাংলা)** is a real-time civic intelligence, news aggregation, weather comfort, and hyper-local discovery platform mapped across all **64 districts** and **8 divisions** of Bangladesh.

### Target Users
- **Everyday Citizens & Commuters:** Check district rain forecasts, feels-like comfort advisories, verified local food spots, and civic alerts in Bangla or English.
- **Journalists & Civic Researchers:** Track clustered news developments by ADM2/ADM3 P-code, compare historical signals, and verify primary sources.
- **Disaster Responders & NGOs:** Monitor high-severity priority issues and weather anomalies without noise from unverified social feeds.

### Core Use Cases
1. **Live Situational Map (\`/\`):** Multi-lens spatial HUD (Food, News, Weather, Travel, Alerts) with district selection and URL state sync.
2. **Editorial Signal Briefing (\`/home\`):** High-contrast narrative overview, division explorer, and live signal continuity scrubber.
3. **Grounded Civic Assistant:** Bilingual RAG chatbot that answers queries with strict source citations and refusal guards.`,
  },
  {
    id: 'sec-features',
    slug: 'feature-matrix',
    code: 'C',
    title: 'Feature Matrix',
    subtitle: 'Live-synced capability status across current, upcoming, and planned modules.',
    category: 'product',
    kind: 'feature_matrix',
    order: 2,
    visible: true,
    content:
      'This matrix is **live-synced** with `src/config/dataStatus.ts` and active service adapters so judges and engineers can immediately distinguish live production backends from sample/sandboxed feeds.',
  },
  {
    id: 'sec-architecture',
    slug: 'architecture-diagram',
    code: 'D',
    title: 'Architecture Diagram',
    subtitle: 'UI → API → Services → Database topology (editable Mermaid diagram).',
    category: 'engineering',
    kind: 'architecture_diagram',
    order: 3,
    visible: true,
    content:
      'Aparajeyo Bangla uses a modular vertical-slice architecture. The Next.js 16 App Router frontend communicates with specialized Hono microservices (`food`, `weather`, `chatbot`) and Python Hatchet workers backed by PostgreSQL and Valkey.',
    mermaidCode: DEFAULT_ARCHITECTURE_MERMAID,
  },
  {
    id: 'sec-dataflow',
    slug: 'data-flow-diagram',
    code: 'E',
    title: 'Data Flow Diagram',
    subtitle: 'Input → Processing → AI → Output → Feedback lifecycle.',
    category: 'engineering',
    kind: 'data_flow_diagram',
    order: 4,
    visible: true,
    content:
      'Every external signal passes through strict normalization, HDX COD-AB v03 P-code tagging, and ODbL isolation before reaching Valkey caches, the RAG grounding layer, or the MapLibre HUD.',
    mermaidCode: DEFAULT_DATA_FLOW_MERMAID,
  },
  {
    id: 'sec-stack',
    slug: 'technology-stack',
    code: 'F',
    title: 'Technology Stack',
    subtitle: 'Frontend, Backend, Database, AI, and Infrastructure layers.',
    category: 'engineering',
    kind: 'tech_stack',
    order: 5,
    visible: true,
    content: `| Layer | Technologies | Purpose |
| --- | --- | --- |
| **Frontend** | Next.js 16.4.6 (App Router, Cache Components), React 19.3, Tailwind CSS v4, MapLibre GL 6.19, Three.js, Zustand 5, Motion | Spatial HUD, editorial landing, and live /docs portal |
| **Backend APIs** | Hono 4.13, Bun 1.4.4, Zod 4.6, Next.js Route Handlers | Typed, low-latency REST & SSE endpoints per feature vertical |
| **Workers & Jobs** | Python 3.12+, Hatchet Orchestrator, Open-Meteo Sync | Scheduled 3-hour weather ingestion and background ETL |
| **Database & Cache** | PostgreSQL (PostGIS / SQL migrations), Valkey / ioredis 5.10 | Durable geospatial storage + sub-10ms KV/rate-limit caching |
| **AI & Grounding** | Custom RAG Pipeline, Citation Grounding, Golden Eval Harness | Bilingual Bangla/English Q&A with strict hallucination guards |
| **Observability & QA** | OpenTelemetry, Sentry (\`@sentry/bun\`), Playwright, Bun Test | End-to-end tracing, accessibility audits (\`axe-core\`), and CI gates |`,
  },
  {
    id: 'sec-api',
    slug: 'api-documentation',
    code: 'G',
    title: 'API Documentation',
    subtitle: 'APIs used, APIs exposed, endpoint contracts, and auth models.',
    category: 'engineering',
    kind: 'api_docs',
    order: 6,
    visible: true,
    content: `### Exposed Service Endpoints
- **Docs & Access Control (\`/api/docs/*\`):**
  - \`GET /api/docs\` — Evaluates public visibility + schedule window and returns published docs + live system snapshot (or \`403\` when restricted).
  - \`GET /api/docs/live\` — Real-time feature status, district counts, and API readiness.
  - \`POST /api/docs/auth\` — Admin / Super Admin sign-in & signed \`HttpOnly\` session cookie.
  - \`PATCH /api/docs/access\` — Toggle visibility, set Start/End schedule, or apply duration-based publishing.
  - \`PUT /api/docs/content\` & \`POST /api/docs/publish\` — Save draft, reorder sections, update team, and publish immutable versions.
- **Food Discovery API (\`:8002\`):** Spatial food/restaurant discovery, district filtering, and token-deduplicated reviews.
- **Weather Comfort API (\`:8004\`):** Hono API serving 64-district Open-Meteo forecasts, rain windows, and feels-like comfort indices from Valkey/Postgres.
- **Aparajeyo RAG Chatbot (\`:8003\`):** Streaming SSE chat endpoint with district context, gazetteer lookup, and citation verification.
- **News & Official Alerts (\`:8000\`):** Clustered civic news and public-safety alerts (Contract v2.2).

### External APIs Consumed
- **Open-Meteo Forecast API** (server-side Python workers only; never exposed to client).
- **HDX COD-AB v03** administrative boundary geometries (\`ADM2_PCODE\`, \`ADM3_PCODE\`).`,
  },
  {
    id: 'sec-data-layer',
    slug: 'data-layer',
    code: 'H',
    title: 'Data Layer',
    subtitle: 'Data sources, parsing, ODbL isolation, storage, and privacy handling.',
    category: 'engineering',
    kind: 'data_layer',
    order: 7,
    visible: true,
    content: `### Data Sources & Parsing
- **Geospatial Boundaries:** Official HDX COD-AB v03 P-codes (\`ADM2_PCODE\` for 64 districts, \`ADM3_PCODE\` for upazilas).
- **Weather Telemetry:** Open-Meteo forecasts ingested via Python Hatchet workers on a 3-hour cadence with SQLite/Valkey caching.
- **News & Priority Signals:** Clustered civic feeds tagged with district codes and severity (\`Critical\`, \`High\`, \`Advisory\`).

### Storage & ODbL Isolation
- Strict separation between open map/OSM/Overture base tables and user-generated content (UGC) or derived AI embeddings via one-way foreign keys.
- **Truthfulness Contract (\`src/config/dataStatus.ts\`):** Sources tagged \`sample\` are visually badged and **never** allowed to escalate as critical alerts.

### Privacy Handling
- Zero Google Places scraping or invasive tracking.
- Device-local ephemeral \`reviewerToken\` (\`crypto.randomUUID()\`) for review deduplication without requiring personal accounts.`,
  },
  {
    id: 'sec-ai-layer',
    slug: 'ai-layer',
    code: 'I',
    title: 'AI Layer',
    subtitle: 'Models, RAG / GraphRAG retrieval, personalization, and explainability.',
    category: 'engineering',
    kind: 'ai_layer',
    order: 8,
    visible: true,
    content: `### Bilingual RAG Architecture (\`src/features/chatbot\`)
- **Retrieval & Gazetteer:** Combines semantic vector retrieval with deterministic Bangladesh gazetteer lookup (\`ADM2\`/\`ADM3\`) and live Valkey alert/weather caches.
- **Grounding & Refusal Guards:** Every factual claim is checked against retrieved context. If evidence is missing or out-of-scope, the assistant triggers a structured refusal rather than hallucinating.
- **Explainability:** Responses emit inline numbered citations linked directly to source clusters, district summaries, or deep-link map coordinates (\`useChatDeepLink\`).
- **Evaluation Harness:** Golden dataset (\`eval/golden.jsonl\`) scored continuously for citation accuracy, Bangla/English fluency, and refusal precision.`,
  },
  {
    id: 'sec-roadmap',
    slug: 'product-roadmap',
    code: 'J',
    title: 'Product Roadmap',
    subtitle: 'Short, Mid, and Long-term engineering and product milestones.',
    category: 'product',
    kind: 'roadmap',
    order: 9,
    visible: true,
    content: `- **Short-Term (Q1–Q2):** Complete live Product A news/alerts integration across all 64 districts, expand Bangla voice/query support in RAG Chatbot, and launch public judge/investor \`/docs\` portal.
- **Mid-Term (Q3–Q4):** GraphRAG cross-district event correlation, municipal & NGO webhook alert subscriptions, and offline-first PWA district caching for low-bandwidth regions.
- **Long-Term (Year 2+):** Predictive flood/heatwave impact modeling, multi-country South Asia civic telemetry federation, and open developer SDK for local civic apps.`,
  },
  {
    id: 'sec-performance',
    slug: 'performance-scalability',
    code: 'K',
    title: 'Performance & Scalability',
    subtitle: 'Load expectations, caching layers, and rendering optimization.',
    category: 'operations',
    kind: 'performance',
    order: 10,
    visible: true,
    content: `### Optimization Strategy
- **Next.js 16 Cache Components:** Partial prefetching and component-level caching minimize TTFB for editorial and documentation shells.
- **Valkey Edge Caching:** Hot district weather, alerts, and rate-limit counters (\`chat:rl:*\`) are served from Valkey in <5ms, shielding PostgreSQL from traffic spikes.
- **Lazy Loading & Dynamic Imports:** Heavy visualization modules (MapLibre GL, Three.js, Admin WYSIWYG editor) are code-split via \`next/dynamic\` so initial route payloads stay lean.
- **Worker Isolation:** External API polling (Open-Meteo) runs asynchronously in Hatchet-orchestrated Python workers, never on the user request path.`,
  },
  {
    id: 'sec-security',
    slug: 'security',
    code: 'L',
    title: 'Security & Access Control',
    subtitle: 'Authentication, RBAC, session signing, and data protection.',
    category: 'operations',
    kind: 'security',
    order: 11,
    visible: true,
    content: `### Authentication & RBAC
- **Role-Based Access Control:** Supports \`Super Admin\` (full access control, team management, publishing, and version rollback) and \`Admin\` (content editing, draft saving, and visibility scheduling).
- **Signed Sessions:** Admin sessions use \`HttpOnly\`, \`SameSite=Lax\` cookies signed with HMAC-SHA256.
- **Scheduled Visibility Gate:** \`/docs\` enforces server-side schedule evaluation (default **June 10, 00:00 → June 14, 23:59 UTC+06:00**) and returns \`403 Forbidden\` for unauthorized API reads when restricted.
- **Input Validation:** All payloads are validated with strict **Zod** schemas before persistence.`,
  },
  {
    id: 'sec-analytics',
    slug: 'analytics',
    code: 'M',
    title: 'Analytics & KPIs',
    subtitle: 'System health, coverage metrics, and civic engagement KPIs.',
    category: 'operations',
    kind: 'analytics',
    order: 12,
    visible: true,
    content:
      'Live telemetry below is pulled directly from the application’s active feature registries, district datasets, and service adapters.',
  },
  {
    id: 'sec-team',
    slug: 'team-contributors',
    code: 'N',
    title: 'Team & Contributors',
    subtitle: 'Core builders behind Aparajeyo Bangla (synced with Pitch Deck Team).',
    category: 'product',
    kind: 'team',
    order: 13,
    visible: true,
    content:
      'Meet the engineering and product team building Aparajeyo Bangla. Profiles, roles, and uniform avatars are managed centrally in the Admin Team Manager.',
  },
  {
    id: 'sec-changelog',
    slug: 'changelog',
    code: 'O',
    title: 'Changelog',
    subtitle: 'Version history and published documentation snapshots.',
    category: 'operations',
    kind: 'changelog',
    order: 14,
    visible: true,
    content:
      'Every published update to the `/docs` portal records an immutable version snapshot with author attribution and release notes.',
  },
];

export const DEFAULT_CHANGELOG: ChangelogEntry[] = [
  {
    id: 'chg-1',
    version: 'v2.4.0',
    date: '2026-12-15',
    title: 'Live /docs Module, YC Pitch Deck & Access Control Scheduler',
    highlights: [
      'Launched /docs combining 12-slide YC Pitch Deck, 15-section technical whitepaper, and live system telemetry.',
      'Added Admin/Super Admin RBAC, June 10–14 default availability window, duration publishing, and instant overrides.',
      'Added editable Mermaid architecture & data flow diagrams, PDF/Markdown export, and Team Showcase.',
    ],
    author: 'Meheraj Hossain',
  },
  {
    id: 'chg-2',
    version: 'v2.3.0',
    date: '2026-11-28',
    title: 'Weather Vertical & Hatchet 3-Hour Sync',
    highlights: [
      'Integrated Open-Meteo Python workers with Valkey caching and Hono :8004 API.',
      'Added district rain forecast and feels-like comfort overlays to MapLibre HUD.',
    ],
    author: 'Nusrat Jahan',
  },
  {
    id: 'chg-3',
    version: 'v2.2.0',
    date: '2026-10-14',
    title: 'Bilingual RAG Chatbot & Truthfulness Contract',
    highlights: [
      'Shipped Aparajeyo Assistant (:8003) with citation grounding and refusal guards.',
      'Enforced DATA_STATUS truthfulness tags across all 64 districts.',
    ],
    author: 'Tariqul Islam',
  },
];

export function createDefaultDocsContent(): DocsContentPayload {
  const now = new Date().toISOString();
  return {
    title: 'Aparajeyo Bangla — Live System & Pitch Deck',
    subtitle:
      'Real-time civic intelligence, geospatial news & weather telemetry, and grounded bilingual AI for Bangladesh.',
    version: 'v2.4.0',
    badgeText: 'YC Pitch + Technical Whitepaper',
    pitchSlides: DEFAULT_PITCH_SLIDES,
    team: DEFAULT_TEAM_CONFIG,
    sections: DEFAULT_SECTIONS,
    changelog: DEFAULT_CHANGELOG,
    updatedAt: now,
    updatedBy: 'system',
  };
}
