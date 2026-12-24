import type { Language, NewsCategory, SeverityLevel } from '@/types';

export interface BilingualCopy {
  readonly en: string;
  readonly bn: string;
}

/**
 * Typed EN / BN dictionary for the Map HUD, controls, legend, search, tooltips,
 * filter bar, ranked list, and district / place drawers (SPEC.md §2.6).
 */
export const MAP_COPY = {
  // Lenses & Overlays (SPEC.md §2.6)
  'lens.map': { en: 'Map', bn: 'মানচিত্র' },
  'lens.food': { en: 'Food', bn: 'খাবার' },
  'lens.news': { en: 'News', bn: 'খবর' },
  'lens.travel': { en: 'Travel', bn: 'ভ্রমণ' },
  'lens.weather': { en: 'Weather', bn: 'আবহাওয়া' },
  'overlay.alerts': { en: 'Alerts', bn: 'সতর্কতা' },
  'overlay.labels': { en: 'Place names', bn: 'স্থানের নাম' },
  'hud.layers': { en: 'Layers', bn: 'স্তর' },
  'hud.lensSwitcher': { en: 'Map view', bn: 'মানচিত্রের ধরন' },
  'hud.clearFilters': { en: 'Clear', bn: 'মুছুন' },
  'hud.turnOffLens': { en: 'Turn off {lens}', bn: '{lens} বন্ধ করুন' },
  'hud.filtersActive': { en: '{n} filters active', bn: '{n}টি ফিল্টার চালু' },
  'hud.legend': { en: 'Map key', bn: 'প্রতীক' },
  'hud.foldLegend': { en: 'Collapse map key', bn: 'মানচিত্রের নির্দেশিকা ভাঁজ করুন' },
  'hud.expandLegend': { en: 'Expand map key', bn: 'মানচিত্রের নির্দেশিকা খুলুন' },
  'hud.homeLink': { en: 'Aparajeyo Bangla — Home', bn: 'অপরাজেয় বাংলা — হোম' },
  'hud.switchLanguageTitle': { en: 'Switch language', bn: 'ভাষা পরিবর্তন করুন' },
  'hud.languageButton': { en: 'বাংলা', bn: 'EN' },
  'hud.moreOptions': { en: 'More options', bn: 'আরও অপশন' },
  'hud.languageLabel': { en: 'Language', bn: 'ভাষা' },
  'hud.themeLabel': { en: 'Theme', bn: 'থিম' },
  'hud.themeLight': { en: 'Light', bn: 'লাইট' },
  'hud.themeDark': { en: 'Dark', bn: 'ডার্ক' },
  'hud.firstRunHint': {
    en: 'Tap any district to learn about it',
    bn: 'যেকোনো জেলায় ট্যাপ করে বিস্তারিত দেখুন',
  },
  'hud.dismissHint': { en: 'Dismiss hint', bn: 'ইঙ্গিত সরান' },
  'hud.sampleData': { en: 'Sample data', bn: 'নমুনা তথ্য' },

  // Map Controls (aria-labels)
  'controls.zoomIn': { en: 'Zoom in', bn: 'জুম ইন' },
  'controls.zoomOut': { en: 'Zoom out', bn: 'জুম আউট' },
  'controls.resetView': { en: 'Reset map view', bn: 'মানচিত্র রিসেট করুন' },
  'controls.currentLocation': { en: 'Current location', bn: 'বর্তমান অবস্থান' },
  'controls.switchToLight': { en: 'Switch to light theme', bn: 'লাইট থিম চালু করুন' },
  'controls.switchToDark': { en: 'Switch to dark theme', bn: 'ডার্ক থিম চালু করুন' },

  // Alerts, Bell & Severity (SPEC.md §2.6)
  'alerts.bellLabel': { en: 'Alerts, {n} active', bn: 'সতর্কতা, {n}টি চলমান' },
  'alerts.countPill': { en: '{n} Alerts', bn: '{n}টি সতর্কতা' },
  'alerts.listHeader': { en: 'Active alerts', bn: 'চলমান সতর্কতা' },
  'alerts.activeCount': { en: '{n} active', bn: '{n}টি চলমান' },
  'alerts.criticalBanner': {
    en: '{title} · {n} districts · View',
    bn: '{title} · {n}টি জেলা · দেখুন',
  },
  'alerts.bannerDistricts': {
    en: '{n} districts',
    bn: '{n}টি জেলা',
  },
  'alerts.bannerDistrictSingular': {
    en: '{n} district',
    bn: '{n}টি জেলা',
  },
  'alerts.bannerView': { en: 'View', bn: 'দেখুন' },
  'alerts.dismissBanner': {
    en: 'Dismiss alert banner',
    bn: 'সতর্কতা ব্যানার সরান',
  },
  'severity.critical': { en: 'Critical', bn: 'জরুরি' },
  'severity.high': { en: 'High', bn: 'উচ্চ' },
  'severity.advisory': { en: 'Advisory', bn: 'পরামর্শ' },
  'severity.normal': { en: 'Normal', bn: 'স্বাভাবিক' },

  // Search (SPEC.md §2.6)
  'search.placeholder.map': {
    en: 'Search districts or places',
    bn: 'জেলা বা জায়গা খুঁজুন',
  },
  'search.placeholder.food': {
    en: 'Search food spots or districts',
    bn: 'খাবারের জায়গা বা জেলা খুঁজুন',
  },
  'search.placeholder.news': {
    en: 'Search news or districts',
    bn: 'খবর বা জেলা খুঁজুন',
  },
  'search.placeholder.travel': {
    en: 'Search destinations or districts',
    bn: 'ভ্রমণস্থান বা জেলা খুঁজুন',
  },
  'search.clear': { en: 'Clear search', bn: 'খোঁজ মুছুন' },
  'search.group.districts': { en: 'Districts', bn: 'জেলা' },
  'search.group.news': { en: 'News', bn: 'খবর' },
  'search.group.food': { en: 'Food spots', bn: 'খাবারের জায়গা' },
  'search.group.travel': { en: 'Destinations', bn: 'ভ্রমণস্থান' },
  'search.inputLabel': { en: 'Search the map', bn: 'মানচিত্রে খুঁজুন' },
  'search.listLabel': { en: 'Search results', bn: 'খোঁজের ফলাফল' },
  'search.resultsOne': { en: '1 result', bn: '১টি ফলাফল' },
  'search.resultsMany': { en: '{count} results', bn: '{count}টি ফলাফল' },
  'search.noResults': {
    en: 'No matches for “{query}”. Try a district name.',
    bn: '“{query}” এর সাথে কিছু মেলেনি। জেলার নাম লিখে দেখুন।',
  },
  'search.foodUnavailable': {
    en: 'Food spots couldn’t load, so they aren’t in these results.',
    bn: 'খাবারের জায়গা লোড হয়নি, তাই এই ফলাফলে নেই।',
  },
  'search.travelUnavailable': {
    en: 'Travel destinations couldn’t load, so they aren’t in these results.',
    bn: 'ভ্রমণস্থান লোড হয়নি, তাই এই ফলাফলে নেই।',
  },

  // Food Groups, Filters & Ranked List (SPEC.md §2.6 + v0.4)
  'food.group.all': { en: 'All', bn: 'সব' },
  'food.group.restaurants': { en: 'Restaurants', bn: 'রেস্তোরাঁ' },
  'food.group.streetTea': { en: 'Street food & tea', bn: 'স্ট্রিট ফুড ও চা' },
  'food.group.sweets': { en: 'Sweets & desserts', bn: 'মিষ্টি ও ডেজার্ট' },
  'food.group.cafeFast': { en: 'Cafés & fast food', bn: 'ক্যাফে ও ফাস্ট ফুড' },
  'food.group.other': { en: 'Other', bn: 'অন্যান্য' },
  'food.group.more': { en: 'More', bn: 'আরও' },
  'food.moreCategoriesHeading': { en: 'Categories', bn: 'ধরনসমূহ' },
  'food.key.pin': { en: 'Food spot', bn: 'খাবারের জায়গা' },
  'food.key.cluster': { en: 'Cluster of places', bn: 'একাধিক জায়গা' },
  'food.key.videoBadge': { en: 'Has video review', bn: 'ভিডিও রিভিউ আছে' },
  'food.key.credits': {
    en: 'Data: OpenStreetMap, Overture Maps, Wikimedia Commons',
    bn: 'তথ্যসূত্র: OpenStreetMap, Overture Maps, Wikimedia Commons',
  },
  'food.videoFilter': { en: 'Video reviews', bn: 'ভিডিও রিভিউ' },
  'food.listToggle': { en: 'List', bn: 'তালিকা' },
  'food.sortGroupLabel': { en: 'Sort food places', bn: 'সাজানোর ধরন' },
  'food.clearDistrict': { en: 'Clear district filter', bn: 'জেলা ফিল্টার সরান' },
  'food.stale': { en: 'Showing earlier results', bn: 'আগের তথ্য দেখানো হচ্ছে' },
  'food.staleWithRetry': {
    en: 'Showing earlier results · Retry',
    bn: 'আগের তথ্য দেখানো হচ্ছে · আবার চেষ্টা করুন',
  },
  'food.retry': { en: 'Retry', bn: 'আবার চেষ্টা করুন' },
  'food.truncatedCount': {
    en: 'Showing {shown} of {total} · Zoom in for more',
    bn: '{total}টির মধ্যে {shown}টি দেখানো হচ্ছে · আরও দেখতে জুম করুন',
  },
  'food.truncated': {
    en: 'Showing {shown} places · Zoom in for more',
    bn: '{shown}টি জায়গা দেখানো হচ্ছে · আরও দেখতে জুম করুন',
  },
  'food.empty': {
    en: 'No food spots match. Zoom out or clear filters.',
    bn: 'মিলছে এমন কোনো খাবারের জায়গা নেই। জুম আউট করুন বা ফিল্টার সরান।',
  },
  'food.listAriaLabel': { en: 'Food places list', bn: 'খাবারের জায়গার তালিকা' },
  'food.closeList': { en: 'Close list', bn: 'তালিকা বন্ধ করুন' },
  'food.placesCount': { en: '{n} places', bn: '{n}টি জায়গা' },
  'food.loadingPlaces': { en: 'Loading food places…', bn: 'খাবারের জায়গা লোড হচ্ছে…' },
  'food.showMoreRemaining': {
    en: 'Show more ({n} remaining)',
    bn: 'আরও দেখুন ({n}টি বাকি)',
  },
  'food.viewsUnit': { en: 'views', bn: 'ভিউ' },
  'food.videoBadge': { en: 'Video', bn: 'ভিডিও' },
  'food.hasVideoBadge': { en: 'Video review', bn: 'ভিডিও রিভিউ' },
  'food.toast.invalidDistrict': {
    en: 'Invalid district filter cleared',
    bn: 'জেলা ফিল্টারটি সঠিক নয়, সরানো হয়েছে',
  },
  'food.toast.invalidCategory': {
    en: 'Category filter reset',
    bn: 'ধরন ফিল্টার রিসেট করা হয়েছে',
  },
  'food.error.unavailable': {
    en: 'Food spots temporarily unavailable',
    bn: 'খাবারের তথ্য এই মুহূর্তে লোড করা যাচ্ছে না',
  },
  'food.attributionFallback': {
    en: '© OpenStreetMap contributors, Overture Maps Foundation',
    bn: '© OpenStreetMap contributors, Overture Maps Foundation',
  },

  // Map Tooltips
  'tooltip.foodSpotSingular': { en: '{n} food spot', bn: '{n}টি খাবারের জায়গা' },
  'tooltip.foodSpots': { en: '{n} food spots', bn: '{n}টি খাবারের জায়গা' },
  'tooltip.travelSpotSingular': { en: '{n} destination', bn: '{n}টি ভ্রমণস্থান' },
  'tooltip.travelSpots': { en: '{n} destinations', bn: '{n}টি ভ্রমণস্থান' },
  'tooltip.alertClusterSingular': { en: '{n} active alert', bn: '{n}টি চলমান সতর্কতা' },
  'tooltip.alertClusterPlural': { en: '{n} active alerts', bn: '{n}টি চলমান সতর্কতা' },
  'tooltip.alertClusterSevere': {
    en: 'Includes extreme/severe alert',
    bn: 'জরুরি/গুরুতর সতর্কতা রয়েছে',
  },
  'tooltip.expandCluster': {
    en: 'Click to expand cluster',
    bn: 'বিস্তারিত দেখতে ক্লিক করুন',
  },
  'tooltip.colocatedStories': {
    en: 'Click to view stories at this location',
    bn: 'এই স্থানের সংবাদগুলো দেখতে ক্লিক করুন',
  },
  'tooltip.streetStackHint': {
    en: 'Click to fan stories',
    bn: 'সংবাদ দেখতে ক্লিক করুন',
  },
  'tooltip.dcOfficeHint': {
    en: 'Click to bloom district beats',
    bn: 'বিভাগীয় সংবাদ খুলতে ক্লিক করুন',
  },
  'tooltip.miniOrbitHint': {
    en: 'Click to bloom local beats',
    bn: 'এই এলাকার বিভাগীয় সংবাদ খুলতে ক্লিক করুন',
  },
  'tooltip.orbitBeatHint': {
    en: 'Click to view this beat',
    bn: 'এই ক্যাটাগরির সংবাদ দেখতে ক্লিক করুন',
  },
  'tooltip.overlayStreetStackHint.food': {
    en: 'Click to fan food spots',
    bn: 'খাবারের জায়গা দেখতে ক্লিক করুন',
  },
  'tooltip.overlayMiniOrbitHint.food': {
    en: 'Click to bloom food categories',
    bn: 'খাবারের ধরন খুলতে ক্লিক করুন',
  },
  'tooltip.overlayStreetStackHint.travel': {
    en: 'Click to fan destinations',
    bn: 'ভ্রমণস্থান দেখতে ক্লিক করুন',
  },
  'tooltip.overlayMiniOrbitHint.travel': {
    en: 'Click to bloom destination categories',
    bn: 'ভ্রমণস্থানের ধরন খুলতে ক্লিক করুন',
  },
  'tooltip.overlayStreetStackHint.alerts': {
    en: 'Click to fan active alerts',
    bn: 'চলমান সতর্কতা দেখতে ক্লিক করুন',
  },
  'tooltip.overlayMiniOrbitHint.alerts': {
    en: 'Click to bloom alert categories',
    bn: 'সতর্কতার ধরন খুলতে ক্লিক করুন',
  },
  'tooltip.alertSingular': { en: '{n} alert', bn: '{n}টি সতর্কতা' },
  'tooltip.alertPlural': { en: '{n} alerts', bn: '{n}টি সতর্কতা' },
  'tooltip.newsCount': { en: '{n} news', bn: '{n}টি খবর' },

  // District Panel / Drawer (SPEC.md §2.6)
  'panel.section.overview': { en: 'Overview', bn: 'একনজরে' },
  'panel.section.weather': { en: 'Weather', bn: 'আবহাওয়া' },
  'panel.section.alerts': { en: 'Alerts', bn: 'সতর্কতা' },
  'panel.section.news': { en: 'News', bn: 'খবর' },
  'panel.section.food': { en: 'Food', bn: 'খাবার' },
  'panel.section.travel': { en: 'Travel', bn: 'ভ্রমণ' },
  'panel.loading': { en: 'Loading…', bn: 'লোড হচ্ছে…' },
  'panel.loadingDistrict': { en: 'Loading {district}…', bn: '{district} লোড হচ্ছে…' },
  'panel.divisionLine': { en: '{division} Division · Bangladesh', bn: '{division} বিভাগ · বাংলাদেশ' },
  'panel.close': { en: 'Close panel', bn: 'প্যানেল বন্ধ করুন' },
  'panel.sheet.expand': { en: 'Expand', bn: 'বড় করুন' },
  'panel.sheet.collapse': { en: 'Collapse', bn: 'ছোট করুন' },
  'panel.showFoodInDistrict': {
    en: 'Show food in {district}',
    bn: '{district} — খাবার দেখুন',
  },
  'panel.showTravelInDistrict': {
    en: 'Show destinations in {district}',
    bn: '{district} — ভ্রমণস্থান দেখুন',
  },
  'panel.summary.alerts': { en: '{n} alerts', bn: '{n}টি সতর্কতা' },
  'panel.summary.news': { en: '{n} news', bn: '{n}টি খবর' },
  'panel.summary.food': { en: '{n} food', bn: '{n}টি খাবার' },
  'panel.summary.travel': { en: '{n} places', bn: '{n}টি ভ্রমণস্থান' },
  'panel.food.topCategories': { en: 'Popular categories', bn: 'জনপ্রিয় ধরন' },
  'panel.food.empty': {
    en: 'No food spots listed for this district yet.',
    bn: 'এই জেলায় এখনো কোনো খাবারের জায়গা তালিকাভুক্ত নেই।',
  },
  'panel.travel.topCategories': { en: 'Destination types', bn: 'ভ্রমণস্থানের ধরন' },
  'panel.travel.empty': {
    en: 'No travel destinations listed for this district yet.',
    bn: 'এই জেলায় এখনো কোনো ভ্রমণস্থান তালিকাভুক্ত নেই।',
  },
  'place.detailsAccordion': { en: 'Hours & contact', bn: 'সময় ও যোগাযোগ' },
  'place.coordsCopied': { en: 'Coordinates copied', bn: 'স্থানাঙ্ক কপি হয়েছে' },
  'place.linkCopied': { en: 'Link copied', bn: 'লিংক কপি হয়েছে' },

  // Alerts Tab
  'alertsTab.emptyTitle': { en: 'No active alerts', bn: 'কোনো চলমান সতর্কতা নেই' },
  'alertsTab.emptyBody': {
    en: 'There are currently no active alerts for this district.',
    bn: 'এই জেলায় বর্তমানে কোনো চলমান সতর্কতা নেই।',
  },

  // News Tab
  'news.category.All': { en: 'All', bn: 'সব' },
  'news.category.Disaster': { en: 'Disaster', bn: 'দুর্যোগ' },
  'news.category.Infrastructure': { en: 'Infrastructure', bn: 'অবকাঠামো' },
  'news.category.Politics': { en: 'Politics', bn: 'রাজনীতি' },
  'news.category.Economy': { en: 'Economy', bn: 'অর্থনীতি' },
  'news.category.Crime': { en: 'Crime', bn: 'অপরাধ' },
  'news.category.Local': { en: 'Local', bn: 'স্থানীয়' },
  'news.filterOutlet': { en: 'Outlet:', bn: 'গণমাধ্যম:' },
  'news.allOutlets': { en: 'All outlets', bn: 'সব গণমাধ্যম' },
  'news.loading': { en: 'Loading news', bn: 'খবর আসছে' },
  'news.loadFailed': {
    en: "News didn't load. Check your connection and open this again.",
    bn: 'খবর আনা যায়নি। ইন্টারনেট সংযোগ দেখে আবার খুলুন।',
  },
  'news.emptyTitle': { en: 'No news in this view', bn: 'কোনো খবর পাওয়া যায়নি' },
  'news.emptyBody': {
    en: 'No reports match the selected category or outlet.',
    bn: 'নির্বাচিত ধরন বা গণমাধ্যমে কোনো প্রতিবেদন নেই।',
  },
  'news.coveredByOne': { en: 'Covered by {n} outlet', bn: '{n}টি গণমাধ্যমে প্রকাশিত' },
  'news.coveredByMany': { en: 'Covered by {n} outlets', bn: '{n}টি গণমাধ্যমে প্রকাশিত' },
  'news.readOutlets': { en: 'Read source', bn: 'মূল প্রতিবেদন পড়ুন' },
  'news.outletTitle': { en: 'Read {outlet}', bn: '{outlet} প্রতিবেদন দেখুন' },
  'news.key.exact': { en: 'Exact location', bn: 'সুনির্দিষ্ট স্থান' },
  'news.key.upazila': { en: 'Upazila area', bn: 'উপজেলা এলাকা' },
  'news.key.district': { en: 'District-wide', bn: 'জেলা-ব্যাপী' },
  'news.key.dcOffice': {
    en: 'DC Office (district-wide)',
    bn: 'জেলা প্রশাসকের কার্যালয় (জেলা-ব্যাপী)',
  },
  'news.key.orbitBeat': {
    en: 'Beat count in orbit',
    bn: 'অরবিটে ক্যাটাগরিভিত্তিক সংখ্যা',
  },
  'news.key.cluster': { en: 'Cluster of stories', bn: 'একাধিক সংবাদ' },
  'news.key.travelAlert': { en: 'Live travel disruption', bn: 'চলমান ভ্রমণ সতর্কতা' },

  // Overview / Civic Info Tab
  'overview.districtOverview': { en: 'District overview', bn: 'জেলা পরিচিতি' },
  'overview.emergencyHotlines': { en: 'Emergency helplines', bn: 'জরুরি যোগাযোগ নম্বর' },
  'overview.civicNotices': { en: 'Public notices', bn: 'প্রশাসনিক নোটিশ' },
  'overview.adminDetails': { en: 'Administrative details', bn: 'প্রশাসনিক তথ্য' },

  // Relative Time
  'time.justNow': { en: 'Just now', bn: 'এইমাত্র' },
  'time.minutesAgo': { en: '{n}m ago', bn: '{n} মি. আগে' },
  'time.hoursAgo': { en: '{n}h ago', bn: '{n} ঘণ্টা আগে' },
  'time.daysAgo': { en: '{n}d ago', bn: '{n} দিন আগে' },

  // Place Panel (SPEC.md §2.6)
  'place.ariaLabel': { en: 'Food place details', bn: 'খাবারের জায়গার বিস্তারিত' },
  'place.loadingTitle': { en: 'Loading place…', bn: 'জায়গার তথ্য লোড হচ্ছে…' },
  'place.loadingBody': { en: 'Loading place details…', bn: 'খাবারের জায়গার তথ্য লোড হচ্ছে…' },
  'place.notFoundTitle': { en: 'Place not found', bn: 'জায়গাটি পাওয়া যায়নি' },
  'place.notFoundBody': {
    en: 'This place is no longer available.',
    bn: 'এই জায়গাটি আর পাওয়া যাচ্ছে না।',
  },
  'place.unavailableTitle': { en: 'Food service unavailable', bn: 'খাবার সেবা অনুপলব্ধ' },
  'place.unavailableBody': {
    en: "Can't reach the food service.",
    bn: 'খাবার সেবায় পৌঁছানো যাচ্ছে না।',
  },
  'place.action.share': { en: 'Share', bn: 'শেয়ার' },
  'place.action.copied': { en: 'Copied', bn: 'কপি হয়েছে' },
  'place.action.directions': { en: 'Directions', bn: 'দিকনির্দেশ' },
  'place.action.copyCoords': { en: 'Copy coordinates', bn: 'স্থানাঙ্ক কপি' },
  'place.action.moreNearby': { en: 'More nearby', bn: 'আশেপাশে আরও' },
  'place.photoExpand': { en: 'Toggle full photo', bn: 'বড় করে দেখুন' },
  'place.photoUnavailable': { en: 'Photo unavailable', bn: 'ছবিটি দেখানো যাচ্ছে না' },
  'place.videosHeading': { en: 'Video reviews ({n})', bn: 'ভিডিও রিভিউ ({n})' },
  'place.videoStarts': { en: 'Starts', bn: 'শুরু' },
  'place.sourceLabel': { en: 'Source: ', bn: 'উৎস: ' },
  'place.close': { en: 'Close place panel', bn: 'জায়গার প্যানেল বন্ধ করুন' },

  // Guest Reviews (FoodReviewsSection)
  'reviews.heading': { en: 'Reviews', bn: 'রিভিউ' },
  'reviews.noRatings': { en: 'No ratings yet', bn: 'এখনো কোনো রেটিং নেই' },
  'reviews.ratingAria': {
    en: 'Rated {rating} from {count} reviews',
    bn: 'রেটিং {rating}, {count}টি রিভিউ',
  },
  'reviews.edited': { en: 'edited', bn: 'সম্পাদিত' },
  'reviews.yourRating': { en: 'Your rating', bn: 'আপনার রেটিং' },
  'reviews.chooseRating': { en: 'Choose a rating', bn: 'রেটিং দিন' },
  'reviews.starOne': { en: '{n} star', bn: '{n} তারা' },
  'reviews.starMany': { en: '{n} stars', bn: '{n} তারা' },
  'reviews.namePlaceholder': { en: 'Your name (optional)', bn: 'আপনার নাম (ঐচ্ছিক)' },
  'reviews.nameLabel': { en: 'Your name', bn: 'আপনার নাম' },
  'reviews.commentPlaceholder': {
    en: 'Share your experience (optional)',
    bn: 'আপনার অভিজ্ঞতা লিখুন (ঐচ্ছিক)',
  },
  'reviews.commentLabel': { en: 'Comment', bn: 'মন্তব্য' },
  'reviews.sending': { en: 'Sending…', bn: 'পাঠানো হচ্ছে…' },
  'reviews.submit': { en: 'Submit review', bn: 'রিভিউ জমা দিন' },
  'reviews.loading': { en: 'Loading reviews…', bn: 'রিভিউ লোড হচ্ছে…' },
  'reviews.loadFailed': { en: "Couldn't load reviews.", bn: 'রিভিউ লোড করা যায়নি।' },
  'reviews.empty': {
    en: 'Be the first to review this place.',
    bn: 'প্রথম রিভিউটি আপনিই লিখুন।',
  },
  'reviews.showMore': { en: 'Show more', bn: 'আরও দেখুন' },
  'reviews.noticePending': {
    en: 'Thanks! Your review was submitted and is awaiting moderation before appearing publicly.',
    bn: 'ধন্যবাদ! আপনার রিভিউ জমা হয়েছে। যাচাইয়ের পরে এটি সবার জন্য দেখানো হবে।',
  },
  'reviews.noticePosted': {
    en: 'Thanks! Your review was posted.',
    bn: 'ধন্যবাদ! আপনার রিভিউ যোগ হয়েছে।',
  },
  'reviews.noticeUpdated': {
    en: 'Your review was updated.',
    bn: 'আপনার রিভিউ আপডেট হয়েছে।',
  },
  'reviews.errorGeneric': {
    en: 'Something went wrong. Please try again.',
    bn: 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।',
  },
  'reviews.errorInappropriate': {
    en: 'Please remove offensive words, links or phone numbers.',
    bn: 'অনুগ্রহ করে আপত্তিকর শব্দ, লিংক বা ফোন নম্বর সরিয়ে দিন।',
  },
  'reviews.errorRateLimitedOne': {
    en: 'Too many reviews. Try again in {n} minute.',
    bn: 'অনেক বেশি রিভিউ। {n} মিনিট পরে আবার চেষ্টা করুন।',
  },
  'reviews.errorRateLimitedMany': {
    en: 'Too many reviews. Try again in {n} minutes.',
    bn: 'অনেক বেশি রিভিউ। {n} মিনিট পরে আবার চেষ্টা করুন।',
  },
  'reviews.errorOffline': {
    en: 'Could not send. Check your connection and try again.',
    bn: 'পাঠানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
  },
  'reviews.errorInvalid': {
    en: 'Could not submit your review. Please try again.',
    bn: 'রিভিউ পাঠানো যায়নি। আবার চেষ্টা করুন।',
  },

  // Weather Overlay, Filter Strip, Time-Bar, Legend & District Tab (Phase 3)
  'weather.metric.rain': { en: 'Rain', bn: 'বৃষ্টিপাত' },
  'weather.metric.temp': { en: 'Feels Like', bn: 'অনুভূত তাপমাত্রা' },
  'weather.metricGroupLabel': { en: 'Weather metric', bn: 'আবহাওয়ার সূচক' },
  'weather.turnOff': { en: 'Turn off Weather overlay', bn: 'আবহাওয়া স্তর বন্ধ করুন' },
  'time.live': { en: 'Live', bn: 'লাইভ' },
  'time.openScrubber': { en: 'Open time scrubber', bn: 'সময় স্লাইডার খুলুন' },
  'time.hideScrubber': { en: 'Hide time scrubber', bn: 'সময় স্লাইডার লুকান' },
  'weather.now': { en: 'Now', bn: 'এখন' },
  'weather.timeScrubberAria': {
    en: '24-hour BST weather forecast scrubber',
    bn: '২৪ ঘণ্টার আবহাওয়া সময় স্লাইডার (BST)',
  },
  'weather.rainOutlook': { en: 'Rain Outlook', bn: 'বৃষ্টিপাতের পূর্বাভাস' },
  'weather.feelsLikeComfort': {
    en: 'Feels-Like Comfort',
    bn: 'অনুভূত তাপমাত্রা ও স্বস্তি',
  },
  'weather.hourly24h': { en: '24-Hour Forecast (BST)', bn: '২৪ ঘণ্টার পূর্বাভাস (BST)' },
  'weather.activeAlerts': { en: 'Active Official Alerts', bn: 'চলমান সরকারি সতর্কতা' },
  'weather.rain24hTotal': { en: '24h Total', bn: '২৪ ঘণ্টায় মোট' },
  'weather.maxChance': { en: 'Max Chance', bn: 'সর্বোচ্চ সম্ভাবনা' },
  'weather.nextRain': { en: 'Next Rain', bn: 'পরবর্তী বৃষ্টি' },
  'weather.nextRainNow': { en: 'Likely now', bn: 'এখনই সম্ভাবনা' },
  'weather.nextRainNowSlight': { en: 'Slight chance now', bn: 'সামান্য সম্ভাবনা' },
  'weather.nextRainNowExpected': { en: 'Expected now', bn: 'এখনই প্রবল সম্ভাবনা' },
  'weather.nextRainUnlikely': { en: 'Unlikely', bn: 'সম্ভাবনা কম' },
  'weather.dryNotice': {
    en: 'No rain expected in the next 24h',
    bn: 'আগামী ২৪ ঘণ্টায় বৃষ্টির সম্ভাবনা নেই',
  },
  'weather.seeTemperature': { en: 'See temperature', bn: 'তাপমাত্রা দেখুন' },
  'weather.nextRainHours': { en: 'In {h}h', bn: '{h} ঘণ্টায়' },
  'weather.nextRainNone': { en: 'None in 48h', bn: '৪৮ ঘণ্টায় নেই' },
  'weather.actualTemp': { en: 'Actual', bn: 'প্রকৃত' },
  'weather.feelsLike': { en: 'Feels like', bn: 'অনুভূত' },
  'weather.humidity': { en: 'Humidity', bn: 'আর্দ্রতা' },
  'weather.uvIndex': { en: 'UV Index', bn: 'ইউভি সূচক' },
  'weather.issuedAt': { en: 'Updated {time} BST', bn: 'হালনাগাদ {time} BST' },
  'weather.offlineDemo': {
    en: 'Offline Demo Data',
    bn: 'অফলাইন ডেমো ডেটা',
  },
  'weather.unavailable': {
    en: 'District weather forecast could not be loaded.',
    bn: 'এই জেলার আবহাওয়ার পূর্বাভাস লোড করা যায়নি।',
  },
  'weather.retry': { en: 'Retry', bn: 'আবার চেষ্টা করুন' },
  'weather.forecastUnavailable': {
    en: 'Forecast unavailable right now.',
    bn: 'পূর্বাভাস এখন পাওয়া যাচ্ছে না।',
  },
  'weather.bmdReference': {
    en: 'For official forecasts, check the Bangladesh Meteorological Department (BMD).',
    bn: 'আনুষ্ঠানিক পূর্বাভাসের জন্য বাংলাদেশ আবহাওয়া অধিদপ্তর (বিএমডি) দেখুন।',
  },
  'weather.legendRainTitle': {
    en: 'Hourly Rain (mm/h)',
    bn: 'ঘণ্টাপ্রতি বৃষ্টিপাত (মিমি/ঘণ্টা)',
  },
  'weather.legendTempTitle': {
    en: 'Feels Like (°C)',
    bn: 'অনুভূত তাপমাত্রা (°সে)',
  },
  'weather.credits': {
    en: 'Forecast: Open-Meteo · Tiers: BMD thresholds (BST)',
    bn: 'পূর্বাভাস: Open-Meteo · শ্রেণিবিন্যাস: বিএমডি মানদণ্ড (BST)',
  },

  // Travel Overlay, Filter Strip, Ranked List, Map Key & Place Panel (v0.1)
  'travel.group.all': { en: 'All', bn: 'সব' },
  'travel.group.more': { en: 'Filters', bn: 'ফিল্টার' },
  'travel.categoriesHeading': { en: 'Categories', bn: 'ধরনসমূহ' },
  'travel.seasonsHeading': { en: 'Best season', bn: 'সেরা ঋতু' },
  'travel.videoFilter': { en: 'Travel vlogs', bn: 'ভ্রমণ ভিডিও' },
  'travel.newsAlertsToggle': { en: 'Travel alerts', bn: 'ভ্রমণ সতর্কতা' },
  'travel.listToggle': { en: 'List', bn: 'তালিকা' },
  'travel.sortGroupLabel': { en: 'Sort destinations', bn: 'সাজানোর ধরন' },
  'travel.clearDistrict': { en: 'Clear district filter', bn: 'জেলা ফিল্টার সরান' },
  'travel.stale': { en: 'Showing earlier results', bn: 'আগের তথ্য দেখানো হচ্ছে' },
  'travel.retry': { en: 'Retry', bn: 'আবার চেষ্টা করুন' },
  'travel.truncated': {
    en: 'Showing {shown} destinations · Zoom in for more',
    bn: '{shown}টি ভ্রমণস্থান দেখানো হচ্ছে · আরও দেখতে জুম করুন',
  },
  'travel.empty': {
    en: 'No destinations match. Zoom out or clear filters.',
    bn: 'মিলছে এমন কোনো ভ্রমণস্থান নেই। জুম আউট করুন বা ফিল্টার সরান।',
  },
  'travel.listAriaLabel': { en: 'Travel destinations list', bn: 'ভ্রমণস্থানের তালিকা' },
  'travel.closeList': { en: 'Close list', bn: 'তালিকা বন্ধ করুন' },
  'travel.placesCount': { en: '{n} destinations', bn: '{n}টি ভ্রমণস্থান' },
  'travel.loadingPlaces': { en: 'Loading destinations…', bn: 'ভ্রমণস্থান লোড হচ্ছে…' },
  'travel.showMoreRemaining': {
    en: 'Show more ({n} remaining)',
    bn: 'আরও দেখুন ({n}টি বাকি)',
  },
  'travel.viewsUnit': { en: 'views', bn: 'ভিউ' },
  'travel.videoBadge': { en: 'Vlog', bn: 'ভিডিও' },
  'travel.hasVideoBadge': { en: 'Travel vlog', bn: 'ভ্রমণ ভিডিও' },
  'travel.toast.invalidDistrict': {
    en: 'Invalid district filter cleared',
    bn: 'জেলা ফিল্টারটি সঠিক নয়, সরানো হয়েছে',
  },
  'travel.toast.invalidCategory': {
    en: 'Category filter reset',
    bn: 'ধরন ফিল্টার রিসেট করা হয়েছে',
  },
  'travel.toast.invalidSeason': {
    en: 'Season filter reset',
    bn: 'ঋতু ফিল্টার রিসেট করা হয়েছে',
  },
  'travel.error.unavailable': {
    en: 'Travel destinations temporarily unavailable',
    bn: 'ভ্রমণস্থানের তথ্য এই মুহূর্তে লোড করা যাচ্ছে না',
  },
  'travel.key.pin': { en: 'Destination', bn: 'ভ্রমণস্থান' },
  'travel.key.cluster': { en: 'Cluster of destinations', bn: 'একাধিক ভ্রমণস্থান' },
  'travel.key.videoBadge': { en: 'Has travel vlog', bn: 'ভ্রমণ ভিডিও আছে' },
  'travel.key.newsAlert': { en: 'Live travel disruption', bn: 'চলমান ভ্রমণ সতর্কতা' },
  'travel.key.glyph.coast_water': { en: 'Coast, rivers & islands', bn: 'সৈকত, নদী ও দ্বীপ' },
  'travel.key.glyph.nature_hills': { en: 'Hills, forests & wildlife', bn: 'পাহাড় ও বনভূমি' },
  'travel.key.glyph.heritage_landmark': { en: 'Heritage & museums', bn: 'ঐতিহ্য ও জাদুঘর' },
  'travel.key.glyph.cultural_park': { en: 'Cultural, parks & resorts', bn: 'সাংস্কৃতিক ও পার্ক' },
  'travel.key.glyph.other': { en: 'Other destinations', bn: 'অন্যান্য স্থান' },
  'travel.key.credits': {
    en: 'Data: OpenStreetMap (ODbL), Overture Maps (CDLA-Permissive-2.0), Wikimedia Commons',
    bn: 'তথ্যসূত্র: OpenStreetMap (ODbL), Overture Maps (CDLA-Permissive-2.0), Wikimedia Commons',
  },
  'travel.place.ariaLabel': { en: 'Travel destination details', bn: 'ভ্রমণস্থানের বিস্তারিত' },
  'travel.place.loadingTitle': { en: 'Loading destination…', bn: 'ভ্রমণস্থান লোড হচ্ছে…' },
  'travel.place.loadingBody': {
    en: 'Loading destination details…',
    bn: 'ভ্রমণস্থানের তথ্য লোড হচ্ছে…',
  },
  'travel.place.notFoundTitle': { en: 'Destination not found', bn: 'ভ্রমণস্থান পাওয়া যায়নি' },
  'travel.place.notFoundBody': {
    en: 'This destination is no longer available.',
    bn: 'এই ভ্রমণস্থানটি আর পাওয়া যাচ্ছে না।',
  },
  'travel.place.unavailableTitle': {
    en: 'Travel service unavailable',
    bn: 'ভ্রমণ সেবা অনুপলব্ধ',
  },
  'travel.place.unavailableBody': {
    en: "Can't reach the travel service.",
    bn: 'ভ্রমণ সেবায় পৌঁছানো যাচ্ছে না।',
  },
  'travel.place.bestSeasons': { en: 'Best time to visit', bn: 'ভ্রমণের সেরা সময়' },
  'travel.place.entryFee': { en: 'Entry / ticket', bn: 'প্রবেশ / টিকিট' },
  'travel.place.videosHeading': { en: 'Travel vlogs ({n})', bn: 'ভ্রমণ ভিডিও ({n})' },

  // Onboarding, Ora Guide, 64-District Passport & Daily Quests
  'onboarding.greeting': {
    en: "Welcome! I'm Ora — let's explore Aparajeyo Bangla together!",
    bn: 'স্বাগতম! আমি অরা — চলুন একসাথে অপরাজেয় বাংলা ঘুরে দেখি!',
  },
  'onboarding.subtitle': {
    en: 'No sign-up needed — follow me around the map.',
    bn: 'লগইন লাগবে না। চাইলে আমি পথ দেখাব।',
  },
  'onboarding.goal.food': { en: 'Food & hangouts', bn: 'খাবার ও আড্ডা' },
  'onboarding.goal.foodSub': { en: '840+ local spots & vlogs', bn: '৮৪০+ খাবারের জায়গা ও ভিডিও' },
  'onboarding.goal.weather': { en: 'Live weather', bn: 'আবহাওয়া পূর্বাভাস' },
  'onboarding.goal.weatherSub': { en: '24h rain & feels-like map', bn: '২৪ ঘণ্টার বৃষ্টি ও তাপমাত্রা' },
  'onboarding.goal.news': { en: 'Live news', bn: 'আজকের খবর' },
  'onboarding.goal.newsSub': { en: 'District headlines & timeline', bn: 'জেলাভিত্তিক খবর ও সময়রেখা' },
  'onboarding.goal.explore': { en: 'Explore 64 districts', bn: '৬৪ জেলা ঘুরে দেখুন' },
  'onboarding.goal.exploreSub': { en: '6-step interactive tour', bn: '৬ ধাপের সহজ গাইড' },
  'onboarding.skip': { en: 'Skip for now', bn: 'এখন না' },
  'onboarding.starterHeading': {
    en: 'Tour · {done}/{total}',
    bn: 'ট্যুর · {done}/{total}',
  },
  'onboarding.step.district': {
    en: 'Tap any district on the map to stamp it',
    bn: 'যেকোনো জেলায় ট্যাপ করে স্ট্যাম্প নিন',
  },
  'onboarding.step.food': {
    en: 'Try the Food lens for 840+ spots & reviews',
    bn: '৮৪০+ খাবারের জায়গা ও রিভিউ দেখতে খাবার লেন্সে ট্যাপ করুন',
  },
  'onboarding.step.news': {
    en: 'Try the News lens for live district headlines',
    bn: 'জেলাভিত্তিক আজকের খবর দেখতে খবর লেন্সে ট্যাপ করুন',
  },
  'onboarding.step.travel': {
    en: 'Try the Travel lens for destinations & vlogs',
    bn: 'দর্শনীয় স্থান ও ভ্লগ দেখতে ভ্রমণ লেন্সে ট্যাপ করুন',
  },
  'onboarding.step.weather': {
    en: 'Turn on Weather for 24h rain & feels-like forecasts',
    bn: '২৪ ঘণ্টার বৃষ্টি ও তাপমাত্রা দেখতে আবহাওয়া চালু করুন',
  },
  'onboarding.step.passport': {
    en: 'Open your 64-District Passport or ask Ora anything',
    bn: 'আপনার ৬৪ জেলার পাসপোর্ট খুলুন বা অরাকে প্রশ্ন করুন',
  },
  'onboarding.openPassport': { en: 'Open Passport', bn: 'পাসপোর্ট দেখুন' },
  'onboarding.replayTour': { en: 'Replay guided tour', bn: 'গাইড ট্যুর আবার দেখুন' },
  'onboarding.startTourCta': {
    en: "Let's explore together",
    bn: 'ঘুরে দেখা শুরু করুন',
  },
  'onboarding.cta.district': { en: 'Try Dhaka', bn: 'ঢাকা দেখুন' },
  'onboarding.cta.food': { en: 'Open Food', bn: 'খাবার দেখুন' },
  'onboarding.cta.news': { en: 'Open News', bn: 'খবর দেখুন' },
  'onboarding.cta.travel': { en: 'Open Travel', bn: 'ভ্রমণ দেখুন' },
  'onboarding.cta.weather': { en: 'Turn on Weather', bn: 'আবহাওয়া চালু করুন' },
  'onboarding.cta.passport': { en: 'Open Passport', bn: 'পাসপোর্ট খুলুন' },
  'onboarding.cta.askOra': { en: 'Ask Ora', bn: 'অরাকে জিজ্ঞাসা করুন' },
  'onboarding.tourTip.district': {
    en: 'First, tap any district on the map to see its live overview and collect your first stamp!',
    bn: 'প্রথমে মানচিত্রে যেকোনো জেলায় ট্যাপ করুন। আপনার প্রথম স্ট্যাম্প জমা হবে।',
  },
  'onboarding.tourTip.food': {
    en: 'Hungry? Tap Food down here to explore 840+ local spots, dish reviews, and food vlogs!',
    bn: 'খাবারের খোঁজে? নিচের খাবার লেন্সে ট্যাপ করে ৮৪০+ রেস্তোরাঁ, রিভিউ ও ভিডিও দেখুন!',
  },
  'onboarding.tourTip.news': {
    en: 'Tap News to follow live district headlines across Bangladesh with the 24-hour timeline!',
    bn: 'কোন জেলায় কী ঘটছে, "খবর" চাপলে দেখতে পাবেন।',
  },
  'onboarding.tourTip.travel': {
    en: 'Planning a trip? Tap Travel to discover scenic destinations, best seasons, and vlogs!',
    bn: 'ঘুরতে যাওয়ার জায়গা দেখতে "ভ্রমণ" চাপুন।',
  },
  'onboarding.tourTip.weather': {
    en: 'Tap Weather to check live 24-hour rain probability and feels-like temperature for all 64 districts!',
    bn: 'কোথায় বৃষ্টি হতে পারে, "আবহাওয়া" চালু করে দেখুন।',
  },
  'onboarding.tourTip.passport': {
    en: 'Last stop! Every district you visit stamps here in your 64-District Passport — open it or ask me anything!',
    bn: 'আপনার দেখা জেলাগুলো এই পাসপোর্টে জমা থাকবে।',
  },
  'onboarding.completeTitle': {
    en: 'First Explorer Unlocked!',
    bn: 'প্রথম অভিযাত্রী ব্যাজ অর্জিত!',
  },
  'onboarding.completeBody': {
    en: 'You now know every lens on Aparajeyo Bangla. Keep exploring to stamp all 64 districts!',
    bn: 'অপরাজেয় বাংলার সব ফিচার এখন আপনার জানা। ৬৪ জেলা ঘুরে পাসপোর্ট পূর্ণ করুন!',
  },
  'onboarding.doneBtn': { en: 'Start exploring', bn: 'ঘোরা শুরু করুন' },

  // Passport Pill & Modal
  'passport.pillLabel': {
    en: 'Bangladesh Passport, {n} of {total} districts explored',
    bn: 'বাংলাদেশ পাসপোর্ট, {total}টির মধ্যে {n}টি জেলা দেখা হয়েছে',
  },
  'passport.title': { en: '64-District Passport', bn: '৬৪ জেলার পাসপোর্ট' },
  'passport.close': { en: 'Close passport', bn: 'পাসপোর্ট বন্ধ করুন' },
  'passport.tab.passport': { en: 'Passport', bn: 'পাসপোর্ট' },
  'passport.tab.quests': { en: 'Daily Quests', bn: 'আজকের মিশন' },
  'passport.tab.card': { en: 'My Card', bn: 'আমার কার্ড' },
  'passport.progressLine': {
    en: '{n} of {total} districts stamped',
    bn: '{total}টির মধ্যে {n}টি জেলা স্ট্যাম্পড',
  },
  'passport.tapToFly': {
    en: 'Tap any district below to fly there on the map.',
    bn: 'নিচের যেকোনো জেলায় ট্যাপ করলে মানচিত্র সরাসরি সেখানে চলে যাবে।',
  },
  'passport.divisionComplete': { en: 'Stamped', bn: 'সম্পন্ন' },
  'passport.homeBadge': { en: 'Home', bn: 'নিজ জেলা' },
  'passport.soundOn': { en: 'Sound effects on', bn: 'সাউন্ড চালু' },
  'passport.soundOff': { en: 'Sound effects off', bn: 'সাউন্ড বন্ধ' },
  'passport.streakDays': { en: '{n}-day streak', bn: '{n} দিনের ধারাবাহিকতা' },
  'passport.streakStart': { en: 'Start your streak today', bn: 'আজ থেকেই ধারাবাহিকতা শুরু করুন' },
  'passport.freezesLeft': {
    en: '{n} streak freezes left this week',
    bn: 'এই সপ্তাহে {n}টি স্ট্রিক ফ্রিজ বাকি',
  },
  'passport.nextRank': {
    en: '{n} more districts to reach {rank}',
    bn: '{rank} হতে আরও {n}টি জেলা বাকি',
  },
  'passport.maxRank': {
    en: 'All 64 districts explored — Ambassador achieved!',
    bn: 'সব ৬৪টি জেলা দেখা সম্পন্ন — অপরাজেয় দূত অর্জিত!',
  },

  // Daily Quests & Live Pulse
  'quests.heading': { en: "Today's 3 Missions", bn: 'আজকের ৩টি মিশন' },
  'quests.exploreOutside': {
    en: 'Explore 1 district outside your home division',
    bn: 'নিজের বিভাগের বাইরে ১টি জেলা ঘুরে দেখুন',
  },
  'quests.weatherCheck': {
    en: 'Check the 24h weather forecast on the map',
    bn: 'মানচিত্রে ২৪ ঘণ্টার আবহাওয়া পূর্বাভাস দেখুন',
  },
  'quests.spotDiscovery': {
    en: 'View 2 food or travel spots (or leave 1 review)',
    bn: '২টি খাবার বা ভ্রমণস্থান দেখুন (অথবা ১টি রিভিউ দিন)',
  },
  'quests.done': { en: 'Done', bn: 'সম্পন্ন' },
  'quests.foodScoutCount': {
    en: 'Food Scout · {n} reviews contributed',
    bn: 'খাদ্য অনুসন্ধানী · {n}টি রিভিউ দিয়েছেন',
  },
  'pulse.heading': { en: 'Daily Live Pulse', bn: 'আজকের লাইভ কুইজ' },
  'pulse.rainQuestion': {
    en: 'Which of these districts has the highest rain chance right now?',
    bn: 'এই মুহূর্তে নিচের কোন জেলায় বৃষ্টির সম্ভাবনা সবচেয়ে বেশি?',
  },
  'pulse.tempQuestion': {
    en: 'Which of these districts feels warmest right now?',
    bn: 'এই মুহূর্তে নিচের কোন জেলায় সবচেয়ে বেশি গরম অনুভূত হচ্ছে?',
  },
  'pulse.geoQuestion': {
    en: 'Which division is {district} located in?',
    bn: '{district} জেলাটি কোন বিভাগে অবস্থিত?',
  },
  'pulse.correct': {
    en: 'Spot on! Flying there on the map…',
    bn: 'একদম সঠিক! মানচিত্রে জেলাটি দেখানো হচ্ছে…',
  },
  'pulse.wrong': {
    en: 'Close! The answer is {answer}.',
    bn: 'কাছাকাছি ছিলেন! সঠিক উত্তর: {answer}।',
  },
  'pulse.completedToday': {
    en: 'Completed today — come back tomorrow for a fresh pulse!',
    bn: 'আজকের কুইজ সম্পন্ন — আগামীকাল নতুন প্রশ্ন আসবে!',
  },

  // Share Card & Zero-Login Transfer Code
  'share.heading': { en: 'Share Your Bangladesh Map', bn: 'আপনার বাংলাদেশের মানচিত্র শেয়ার করুন' },
  'share.downloadPng': { en: 'Download PNG Card', bn: 'কার্ড ডাউনলোড করুন' },
  'share.copiedCard': { en: 'Card saved!', bn: 'কার্ড সেভ হয়েছে!' },
  'transfer.heading': { en: 'Move Progress (No Login Needed)', bn: 'অন্য ডিভাইসে নিন (লগইন ছাড়াই)' },
  'transfer.copyCode': { en: 'Copy Backup Code', bn: 'ব্যাকআপ কোড কপি করুন' },
  'transfer.codeCopied': { en: 'Backup code copied', bn: 'ব্যাকআপ কোড কপি হয়েছে' },
  'transfer.restorePlaceholder': { en: 'Paste AB-PASS-1:... code', bn: 'AB-PASS-1:... কোড পেস্ট করুন' },
  'transfer.restoreBtn': { en: 'Restore', bn: 'ফিরিয়ে আনুন' },
  'transfer.restoreSuccess': { en: 'Progress merged cleanly!', bn: 'আপনার তথ্য সফলভাবে যুক্ত হয়েছে!' },
  'transfer.restoreError': {
    en: 'That code looks invalid. Double-check and try again.',
    bn: 'কোডটি সঠিক নয়। আবার যাচাই করে চেষ্টা করুন।',
  },

  // Explored Districts Map Layer
  'overlay.explored': { en: 'Explored districts', bn: 'ঘোরা জেলাসমূহ' },
} as const satisfies Record<string, BilingualCopy>;

export type MapCopyKey = keyof typeof MAP_COPY;

const EN_INT_FMT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const BN_INT_FMT = new Intl.NumberFormat('bn-BD', { maximumFractionDigits: 0 });

/** Formats an integer using Bengali digits (`bn-BD`) or Western digits (`en-US`). */
export function formatNumber(n: number, lang: Language): string {
  const safe = Number.isFinite(n) ? n : 0;
  return (lang === 'bn' ? BN_INT_FMT : EN_INT_FMT).format(safe);
}

/** Formats a decimal number (e.g. ratings) with localized digits. */
export function formatDecimal(n: number, lang: Language, digits = 1): string {
  const safe = Number.isFinite(n) ? n : 0;
  return new Intl.NumberFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(safe);
}

const COMPACT_UNITS: Readonly<Record<Language, readonly (readonly [number, string])[]>> = {
  en: [
    [1_000_000_000, 'B'],
    [1_000_000, 'M'],
    [1_000, 'K'],
  ],
  bn: [
    [10_000_000, ' কোটি'],
    [100_000, ' লাখ'],
    [1_000, ' হাজার'],
  ],
};

/** Formats a compact count (e.g. 1.2K / ১.২ হাজার, 3.8M / ৩৮ লাখ) with localized numerals. */
export function formatCompactNumber(count: number, lang: Language): string {
  const safe = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  if (safe < 1_000) return formatNumber(safe, lang);

  const units = COMPACT_UNITS[lang];

  for (let i = 0; i < units.length; i++) {
    const [threshold, suffix] = units[i];
    if (safe >= threshold) {
      const scaled = Math.round((safe / threshold) * 10) / 10;
      const [nextThreshold, nextSuffix] = units[i - 1] ?? [Infinity, ''];
      if (scaled * threshold >= nextThreshold) {
        return `${formatNumber(1, lang)}${nextSuffix}`;
      }
      const digits = Number.isInteger(scaled) ? 0 : 1;
      return `${formatDecimal(scaled, lang, digits)}${suffix}`;
    }
  }

  return formatNumber(safe, lang);
}

/** Translates a typed copy key and interpolates `{placeholder}` tokens. */
export function t(
  key: MapCopyKey,
  lang: Language,
  vars?: Record<string, string | number>
): string {
  let text: string = MAP_COPY[key][lang];
  if (!vars) return text;
  for (const [k, raw] of Object.entries(vars)) {
    const replacement = typeof raw === 'number' ? formatNumber(raw, lang) : raw;
    text = text.replaceAll(`{${k}}`, replacement);
  }
  return text;
}

export function severityLabel(severity: SeverityLevel, lang: Language): string {
  switch (severity) {
    case 'Critical':
      return t('severity.critical', lang);
    case 'High':
      return t('severity.high', lang);
    case 'Advisory':
      return t('severity.advisory', lang);
  }
}

export function newsCategoryLabel(category: NewsCategory, lang: Language): string {
  return t(`news.category.${category}` as MapCopyKey, lang);
}

export function formatRelativeTime(timestamp: string, lang: Language): string {
  const diff = Date.now() - new Date(timestamp).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return t('time.justNow', lang);
  if (mins < 60) return t('time.minutesAgo', lang, { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t('time.hoursAgo', lang, { n: hours });
  const days = Math.floor(hours / 24);
  return t('time.daysAgo', lang, { n: days });
}

/**
 * Returns Latin uppercase/letter-spacing utilities only for English.
 * Never applies `uppercase` or `tracking-*` to Bangla text (SPEC.md §2.5).
 */
export function latinCaps(lang: Language, classes = 'uppercase tracking-wider'): string {
  return lang === 'bn' ? '' : classes;
}
