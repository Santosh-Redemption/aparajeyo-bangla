// Credits and licenses per source (ADR-F09, contract §11 M6-M8).
import { PLACE_SOURCES } from "../contract/enums";
import type { Attribution, FoodLicensesResponse, PlaceSource } from "../types";
import { APACHE_2_0_TEXT } from "./apache_license";

const ODBL = "ODbL-1.0";

interface Credit {
  text: string;
  url: string;
}

const CREDITS: Record<PlaceSource, Credit> = {
  osm: { text: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" },
  overture: { text: "© Overture Maps Foundation", url: "https://overturemaps.org/" },
  foursquare: { text: "© Foursquare Labs, Inc.", url: "https://opensource.foursquare.com/os-places/" },
  alltheplaces: { text: "Data from All the Places", url: "https://www.alltheplaces.xyz/" },
  // B-6 credits each chain by name ("Branch data: <Chain> website"); this is the credit for them all.
  chain_scraper: { text: "Branch data: chain websites", url: "https://aparajeyo.com/" },
};

/** Whose credit a row carries: an ODbL row is OpenStreetMap's, whatever its source (ADR-F02). */
export function creditedSource(source: PlaceSource, license: string): PlaceSource {
  return license === ODBL ? "osm" : source;
}

export function toAttribution(source: PlaceSource, license: string): Attribution {
  const credit = CREDITS[creditedSource(source, license)];
  return { source, text: credit.text, url: credit.url, license };
}

/**
 * The credit of a collection: one per source present, in PLACE_SOURCES order. Never empty: with no
 * source present it credits every source.
 */
export function attributionText(credited: Iterable<PlaceSource>): string {
  const present = new Set(credited);
  const sources = PLACE_SOURCES.filter((source) => present.size === 0 || present.has(source));
  return sources.map((source) => CREDITS[source].text).join(", ");
}

/**
 * GET /api/v1/food/licenses without the Foursquare NOTICE. Foursquare OS Places ships a NOTICE.txt with
 * the dataset; the importer records the release's text and `licensesWith` serves it (v0.6 B-4).
 */
export const LICENSES: FoodLicensesResponse = {
  licenses: [
    {
      source: "osm",
      name: "Open Database License 1.0",
      spdx_id: ODBL,
      url: "https://opendatacommons.org/licenses/odbl/1-0/",
      credit: CREDITS.osm.text,
      license_text: null,
      notice_text: null,
    },
    {
      source: "overture",
      name: "Community Data License Agreement – Permissive 2.0",
      spdx_id: "CDLA-Permissive-2.0",
      url: "https://cdla.dev/permissive-2-0/",
      credit: CREDITS.overture.text,
      license_text: null,
      notice_text: null,
    },
    {
      source: "foursquare",
      name: "Apache License 2.0",
      spdx_id: "Apache-2.0",
      url: "https://www.apache.org/licenses/LICENSE-2.0",
      credit: CREDITS.foursquare.text,
      license_text: APACHE_2_0_TEXT,
      notice_text: null,
    },
    {
      source: "alltheplaces",
      name: "Creative Commons Zero 1.0 Universal",
      spdx_id: "CC0-1.0",
      url: "https://creativecommons.org/publicdomain/zero/1.0/",
      credit: CREDITS.alltheplaces.text,
      license_text: null,
      notice_text: null,
    },
    {
      source: "chain_scraper",
      name: "First-party facts from each chain's own website",
      spdx_id: null,
      url: CREDITS.chain_scraper.url,
      credit: CREDITS.chain_scraper.text,
      license_text: null,
      notice_text: null,
    },
  ],
};

/** LICENSES with the NOTICE text of the Foursquare release the data came from, when an import recorded one. */
export function licensesWith(foursquareNotice: string | null): FoodLicensesResponse {
  return {
    licenses: LICENSES.licenses.map((license) =>
      license.source === "foursquare" ? { ...license, notice_text: foursquareNotice } : license,
    ),
  };
}
