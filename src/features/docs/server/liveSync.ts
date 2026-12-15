import { getDataStatus } from '@/config/dataStatus';
import {
  districts,
  MOCK_DEVELOPING_EVENTS_LIST,
  newsClusters,
  priorityIssues,
} from '@/data/mockData';
import type {
  DocsLiveSnapshot,
  LiveApiEndpointStatus,
  LiveFeatureStatus,
} from '../types';

export function buildLiveSystemSnapshot(): DocsLiveSnapshot {
  const foodStatus = getDataStatus('food');
  const weatherStatus = getDataStatus('weather');
  const newsStatus = getDataStatus('news');
  const alertsStatus = getDataStatus('alerts');
  const travelStatus = getDataStatus('travel');
  const districtFactsStatus = getDataStatus('districtFacts');

  const uniqueDivisions = new Set(districts.map((d) => d.division));
  const activePriorities = priorityIssues.filter((p) => p.isActive).length;
  const developingCount =
    (MOCK_DEVELOPING_EVENTS_LIST.spotlight_event ? 1 : 0) +
    MOCK_DEVELOPING_EVENTS_LIST.other_active_events.length +
    MOCK_DEVELOPING_EVENTS_LIST.recent_events.length;

  const newsApiUrl = process.env.NEXT_PUBLIC_NEWS_API_BASE_URL || '';
  const foodApiUrl = process.env.NEXT_PUBLIC_FOOD_API_BASE_URL || 'http://127.0.0.1:8002';
  const travelApiUrl = process.env.NEXT_PUBLIC_TRAVEL_API_BASE_URL || 'http://localhost:8004';
  const weatherApiUrl = process.env.NEXT_PUBLIC_WEATHER_API_BASE_URL || 'http://127.0.0.1:8004';
  const chatApiUrl = process.env.NEXT_PUBLIC_CHAT_API_BASE_URL || 'http://localhost:8003';

  const features: LiveFeatureStatus[] = [
    {
      key: 'map',
      name: '64-District Interactive Civic Map',
      status: 'live',
      endpoint: '/',
      description: 'MapLibre GL spatial canvas with ADM2 district boundaries and multi-lens HUD.',
    },
    {
      key: 'food',
      name: 'Hyper-Local Food & Dining Discovery',
      status: foodStatus,
      endpoint: foodApiUrl,
      description: 'PostgreSQL + PostGIS spatial search with token-deduplicated community reviews.',
    },
    {
      key: 'weather',
      name: 'Weather Comfort & Rain Forecast',
      status: weatherStatus,
      endpoint: weatherApiUrl,
      description: 'Open-Meteo 3-hour Hatchet worker sync backed by Valkey and Hono.',
    },
    {
      key: 'chatbot',
      name: 'Aparajeyo Bilingual RAG Assistant',
      status: process.env.NEXT_PUBLIC_CHAT_API_BASE_URL ? 'live' : 'beta',
      endpoint: chatApiUrl,
      description: 'Streaming Bangla/English RAG with strict citation grounding and refusal guards.',
    },
    {
      key: 'news',
      name: 'Clustered Civic News Intelligence',
      status: newsStatus,
      endpoint: newsApiUrl || null,
      description: 'Multi-source Bangla & English news clustering tagged by district P-code.',
    },
    {
      key: 'alerts',
      name: 'Official Public-Safety Alerts',
      status: alertsStatus,
      endpoint: newsApiUrl || null,
      description: 'Contract v2.2 severity escalation gate (never escalates sample feeds).',
    },
    {
      key: 'travel',
      name: 'Travel Destinations & Co-Rendered Alerts',
      status: travelStatus,
      endpoint: travelApiUrl,
      description:
        'PostGIS + OSM/Overture POIs, Wikimedia Commons media, curated YouTube vlogs, and live News travel disruptions.',
    },
    {
      key: 'docs',
      name: 'Live /docs & Pitch Portal',
      status: 'live',
      endpoint: '/api/docs',
      description: 'Scheduled public docs, YC pitch deck, team showcase, and admin CMS.',
    },
  ];

  const apis: LiveApiEndpointStatus[] = [
    {
      name: 'Food Discovery API',
      baseUrl: foodApiUrl,
      configured: true,
      status: foodStatus === 'live' ? 'online' : 'sample',
      authModel: 'Public Read + Ephemeral Reviewer Token',
    },
    {
      name: 'Travel Destinations API (Hono)',
      baseUrl: travelApiUrl,
      configured: true,
      status: travelStatus === 'live' ? 'online' : 'sample',
      authModel: 'Public Read + HMAC View Deduplication',
    },
    {
      name: 'Weather Comfort API (Hono)',
      baseUrl: weatherApiUrl,
      configured: true,
      status: weatherStatus === 'live' ? 'online' : 'sample',
      authModel: 'Public Read / Server-Only Open-Meteo Ingestion',
    },
    {
      name: 'Aparajeyo RAG Chatbot API',
      baseUrl: chatApiUrl,
      configured: Boolean(process.env.NEXT_PUBLIC_CHAT_API_BASE_URL),
      status: process.env.NEXT_PUBLIC_CHAT_API_BASE_URL ? 'online' : 'standby',
      authModel: 'Visitor Rate-Limit (Valkey chat:rl:*)',
    },
    {
      name: 'News & Alerts API (Product A)',
      baseUrl: newsApiUrl || 'Not configured (sample fallback active)',
      configured: Boolean(newsApiUrl),
      status: newsApiUrl ? 'online' : 'sample',
      authModel: 'Contract v2.2 Public Feed',
    },
    {
      name: 'Live Docs & Access Control API',
      baseUrl: '/api/docs',
      configured: true,
      status: 'online',
      authModel: 'Public Schedule Gate + Signed Admin/Super-Admin RBAC Cookie',
      docsPath: '/docs',
    },
  ];

  return {
    generatedAt: new Date().toISOString(),
    appVersion: '0.1.0',
    framework: 'Next.js 16.4.6 · React 19.3 · Hono 4.13 · Bun',
    districtsCovered: districts.length,
    divisionsCovered: uniqueDivisions.size,
    activePriorityIssues: activePriorities,
    newsClustersCount: newsClusters.length,
    developingEventsCount: developingCount,
    features,
    apis,
    dataSources: {
      food: foodStatus,
      weather: weatherStatus,
      news: newsStatus,
      alerts: alertsStatus,
      travel: travelStatus,
      districtFacts: districtFactsStatus,
    },
  };
}
