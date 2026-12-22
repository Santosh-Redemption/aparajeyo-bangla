// Stored community prices for the read tests (contract v0.9 §2.9): a row as the write routes leave it, with
// the dates a test chooses. The write routes themselves are covered by the dish_prices.* tests.
import type postgres from "postgres";
import { insertDishPrice } from "./fixtures";

export interface StoredPrice {
  id?: string;
  name?: string;
  option?: string | null;
  servings?: number | null;
  category?: string;
  price: number;
  /** The day the guest saw the price, YYYY-MM-DD. */
  on: string;
  confirmations?: number;
  confirmedAt?: string;
  /** Default: a new author. */
  author?: string;
  status?: "approved" | "pending" | "rejected";
  /** Columns that have no shorthand, such as deleted_at or dish_name_roman. */
  columns?: Record<string, string | null>;
}

const BANGLA = /^\p{Script=Bengali}/u;
const key = (text: string) => text.normalize("NFC").trim().toLowerCase();

export function storePrice(sql: postgres.Sql, placeId: string, price: StoredPrice): Promise<string> {
  const name = price.name ?? "Tehari";
  const option = price.option ?? null;
  return insertDishPrice(sql, placeId, {
    ...(price.id === undefined ? {} : { id: price.id }),
    category: price.category ?? "biryani_polao",
    dish_name_en: BANGLA.test(name) ? null : name,
    dish_name_bn: BANGLA.test(name) ? name : null,
    dish_key: `${key(name)}|${key(option ?? "")}`,
    dish_name_norm: key(name),
    option,
    servings: price.servings ?? null,
    price_bdt: price.price,
    observed_on: price.on,
    created_at: `${price.on}T12:00:00+06:00`,
    confirmation_count: price.confirmations ?? 0,
    last_confirmed_at: price.confirmedAt ?? null,
    ...(price.author === undefined ? {} : { author_token_hash: price.author }),
    moderation_status: price.status ?? "approved",
    ...price.columns,
  });
}
