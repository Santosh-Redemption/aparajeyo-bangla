import type {
  DistrictSummary, DistrictDetail, PriorityIssue, NewsCluster, NewsCategory, DivisionOverview, HeroFeaturedSignal, HeroSignalId,
} from '@/types';
import {
  districts, priorityIssues, newsClusters, getCivicInfo,
} from '@/data/mockData';

// Simulate async network delay
const delay = (ms = 80) => new Promise<void>((r) => setTimeout(r, ms));

// ─── Public API ───────────────────────────────────────────────

export async function getAllDistrictSummaries(): Promise<DistrictSummary[]> {
  await delay();
  return districts.map((d) => {
    const priorities = priorityIssues.filter((p) => p.districtCode === d.districtCode && p.isActive);
    const news = newsClusters.filter((n) => n.districtCode === d.districtCode);
    const severityOrder: Record<string, number> = { Critical: 3, High: 2, Advisory: 1 };
    const highest = priorities.reduce<string | null>((acc, p) => {
      if (!acc || severityOrder[p.severity] > severityOrder[acc]) return p.severity;
      return acc;
    }, null);
    return {
      districtCode: d.districtCode,
      nameEn: d.nameEn,
      nameBn: d.nameBn,
      division: d.division,
      activePriorityCount: priorities.length,
      newsCount: news.length,
      highestSeverity: highest as DistrictSummary['highestSeverity'],
    };
  });
}

export async function getDistrictDetails(districtCode: string): Promise<DistrictDetail | null> {
  await delay();
  const district = districts.find((d) => d.districtCode === districtCode);
  if (!district) return null;
  return {
    district,
    priorities: priorityIssues.filter((p) => p.districtCode === districtCode),
    news: newsClusters.filter((n) => n.districtCode === districtCode),
    civic: getCivicInfo(districtCode),
  };
}

export async function getNationalPriorityIssues(): Promise<PriorityIssue[]> {
  await delay();
  return priorityIssues.filter((p) => p.isActive);
}

export async function searchDistrictsAndNews(
  query: string
): Promise<{ districts: DistrictSummary[]; news: NewsCluster[] }> {
  await delay();
  const q = query.toLowerCase().trim();
  if (!q) return { districts: [], news: [] };

  const matchedDistricts = districts
    .filter(
      (d) =>
        d.nameEn.toLowerCase().includes(q) ||
        d.nameBn.includes(q) ||
        d.division.toLowerCase().includes(q) ||
        d.districtCode.includes(q)
    )
    .map((d) => {
      const priorities = priorityIssues.filter((p) => p.districtCode === d.districtCode && p.isActive);
      const news = newsClusters.filter((n) => n.districtCode === d.districtCode);
      const severityOrder: Record<string, number> = { Critical: 3, High: 2, Advisory: 1 };
      const highest = priorities.reduce<string | null>((acc, p) => {
        if (!acc || severityOrder[p.severity] > severityOrder[acc]) return p.severity;
        return acc;
      }, null);
      return {
        districtCode: d.districtCode,
        nameEn: d.nameEn,
        nameBn: d.nameBn,
        division: d.division,
        activePriorityCount: priorities.length,
        newsCount: news.length,
        highestSeverity: highest as DistrictSummary['highestSeverity'],
      };
    });

  const matchedNews = newsClusters.filter(
    (n) =>
      n.headline.toLowerCase().includes(q) ||
      n.headlineBn.includes(q) ||
      n.summary.toLowerCase().includes(q)
  );

  return { districts: matchedDistricts, news: matchedNews };
}

/** Current headlines available to the v2 unified search (synchronous, already in memory). */
export function getSearchableNews(): readonly NewsCluster[] {
  return newsClusters;
}

export async function getNewsByCategory(
  districtCode: string,
  category: NewsCategory
): Promise<NewsCluster[]> {
  await delay();
  const all = newsClusters.filter((n) => n.districtCode === districtCode);
  if (category === 'All') return all;
  return all.filter((n) => n.category === category);
}

/** Division preview for /home, built from the mock data above. */
export function buildDivisionOverviewsSync(): DivisionOverview[] {
  const divisionList = [
    { division: 'Dhaka', nameBn: 'ঢাকা', keyDistrictCode: 'dhaka' },
    { division: 'Chattogram', nameBn: 'চট্টগ্রাম', keyDistrictCode: 'chattogram' },
    { division: 'Sylhet', nameBn: 'সিলেট', keyDistrictCode: 'sylhet' },
    { division: 'Rajshahi', nameBn: 'রাজশাহী', keyDistrictCode: 'rajshahi' },
    { division: 'Khulna', nameBn: 'খুলনা', keyDistrictCode: 'khulna' },
    { division: 'Rangpur', nameBn: 'রংপুর', keyDistrictCode: 'rangpur' },
    { division: 'Barishal', nameBn: 'বরিশাল', keyDistrictCode: 'barishal' },
    { division: 'Mymensingh', nameBn: 'ময়মনসিংহ', keyDistrictCode: 'mymensingh' },
  ];

  return divisionList.map((div) => {
    const divDistricts = districts.filter(
      (d) => d.division.toLowerCase() === div.division.toLowerCase()
    );
    const divCodes = new Set(divDistricts.map((d) => d.districtCode));
    const activePriorities = priorityIssues.filter(
      (p) => divCodes.has(p.districtCode) && p.isActive
    );
    const divNews = newsClusters.filter((n) => divCodes.has(n.districtCode));

    return {
      division: div.division,
      nameBn: div.nameBn,
      keyDistrictCode: div.keyDistrictCode,
      districtCount: divDistricts.length,
      activePriorityCount: activePriorities.length,
      topPriority: activePriorities[0],
      latestNews: divNews[0],
    };
  });
}

const HERO_SIGNAL_PRESETS: Record<
  HeroSignalId,
  {
    pinLabel: 'A' | 'B' | 'C';
    topicEn: string;
    topicBn: string;
    statusEn: string;
    statusBn: string;
    metricValue: number;
    metricSuffix: string;
    metricLabelEn: string;
    metricLabelBn: string;
    baselineRatio: number;
    liveRatio: number;
    tone: 'crimson' | 'amber' | 'emerald';
  }
> = {
  dhaka: {
    pinLabel: 'A',
    topicEn: 'Food & Local Spots',
    topicBn: 'খাবার ও স্থানীয় স্থান',
    statusEn: 'Curated',
    statusBn: 'বাছাইকৃত',
    metricValue: 4.8,
    metricSuffix: '/5',
    metricLabelEn: 'Top-Rated Venues',
    metricLabelBn: 'শীর্ষ রেটিং স্থান',
    baselineRatio: 0.52,
    liveRatio: 0.86,
    tone: 'emerald',
  },
  sylhet: {
    pinLabel: 'B',
    topicEn: 'News & Safety Alerts',
    topicBn: 'সংবাদ ও নিরাপত্তা সতর্কতা',
    statusEn: 'Critical',
    statusBn: 'জরুরি',
    metricValue: 2.4,
    metricSuffix: '×',
    metricLabelEn: 'Corroborated Surge',
    metricLabelBn: 'যাচাইকৃত সংকেত',
    baselineRatio: 0.36,
    liveRatio: 0.91,
    tone: 'crimson',
  },
  chattogram: {
    pinLabel: 'C',
    topicEn: 'Rain & Comfort',
    topicBn: 'বৃষ্টি ও আবহাওয়া',
    statusEn: '48h Watch',
    statusBn: '৪৮ ঘণ্টা পূর্বাভাস',
    metricValue: 1.8,
    metricSuffix: '×',
    metricLabelEn: 'Coastal Rain Index',
    metricLabelBn: 'বৃষ্টিপাত সূচক',
    baselineRatio: 0.38,
    liveRatio: 0.68,
    tone: 'amber',
  },
};

export function buildFeaturedHeroSignalsSync(): HeroFeaturedSignal[] {
  const orderedIds: HeroSignalId[] = ['dhaka', 'sylhet', 'chattogram'];
  return orderedIds.map((id) => {
    const district = districts.find((d) => d.districtCode === id);
    const activePriorities = priorityIssues.filter(
      (p) => p.districtCode === id && p.isActive
    );
    const topIssue = activePriorities[0];
    const districtNews = newsClusters.filter((n) => n.districtCode === id);
    const storyCount = districtNews.reduce((sum, n) => sum + n.storyCount, 0);
    const preset = HERO_SIGNAL_PRESETS[id];

    return {
      id,
      pinLabel: preset.pinLabel,
      districtCode: id,
      nameEn: district?.nameEn ?? id,
      nameBn: district?.nameBn ?? id,
      lat: district?.lat ?? 23.8103,
      lng: district?.lng ?? 90.4125,
      topicEn: preset.topicEn,
      topicBn: preset.topicBn,
      severity: topIssue?.severity ?? 'Advisory',
      statusEn: preset.statusEn,
      statusBn: preset.statusBn,
      metricValue: preset.metricValue,
      metricSuffix: preset.metricSuffix,
      metricLabelEn: preset.metricLabelEn,
      metricLabelBn: preset.metricLabelBn,
      baselineRatio: preset.baselineRatio,
      liveRatio: preset.liveRatio,
      tone: preset.tone,
      storyCount,
      activePriorityCount: activePriorities.length,
    };
  });
}

export async function getFeaturedHeroSignals(): Promise<HeroFeaturedSignal[]> {
  await delay(30);
  return buildFeaturedHeroSignalsSync();
}
