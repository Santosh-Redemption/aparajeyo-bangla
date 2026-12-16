// What the views of one district share.
import type { FoodService } from "../foodService";
import type { LngLat } from "../types";
import type { Language } from "./i18n";
import type { CommunityClient } from "./useFeed";

export interface CommunityAccess {
  client: CommunityClient;
  service: FoodService;
  districtId: string;
  language: Language;
  /** Whether this browser can prove which items are its own. */
  isAuthor: boolean;
  /** `isAuthor`, and the community takes new text and votes. */
  canWrite: boolean;
  onOpenPlace: (id: string, coordinates: LngLat) => void;
  /** Call when the API says that the community is off or read-only: the feed then learns the new mode. */
  onUnavailable: () => void;
  /** Call when a view's content is there, so that the reader gets back to where they were. */
  onReady: () => void;
}
