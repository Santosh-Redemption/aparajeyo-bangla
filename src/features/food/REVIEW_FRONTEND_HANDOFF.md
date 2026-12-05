# Guest Ratings & Reviews: Frontend Handoff

For the Map/drawer developer adding star ratings and reviews to the Food Rich Pin Card.
Contract: `contracts/food_map/food_map_integration_contract.md` §2.3 and §8 (v0.3, **Proposed**; `status` is v0.3.1, R7).

## Rules

1. Import only from `@/features/food`. Do not call the API with your own `fetch`, and never touch the database.
2. Use the one `foodService` instance you already have (see `FRONTEND_HANDOFF.md`). Reviews need no new setup.
3. Show the numbers the API gives you. Never compute an average in the browser, and never update it optimistically.

## What you get

| Export | Kind | Use |
| :--- | :--- | :--- |
| `foodService.getFoodPinReviews(placeId, { limit?, offset? })` | method | Approved reviews, newest first. `limit` 1–50 (default 20) |
| `foodService.submitFoodPinReview(placeId, input)` | method | Create or update this guest's review |
| `FoodReview`, `FoodReviewsResponse`, `FoodReviewRating` | types | List data. `FoodReviewRating` is `1 \| 2 \| 3 \| 4 \| 5` |
| `SubmitFoodReviewInput`, `SubmitFoodReviewResult` | types | Form input, and the response plus `created: boolean` |
| `FoodReviewStatus` | type | `'approved' \| 'pending' \| 'rejected'`: `SubmitFoodReviewResult.status` (optional; absent means `'approved'`) |
| `FoodApiError` | class | `code`, `status`, and `retryAfterSeconds` for `RATE_LIMITED` |

`FoodPinDetail.rating` and `FoodPinDetail.review_count` are now real values. Both are `null` when a place has no reviews; `review_count` is never `0`.

## 1. Keep one reviewer token per device

The token makes a second submission from the same browser **update** the first review instead of adding another. Create it once and keep it:

```ts
const KEY = "food.reviewer_token";

export function getReviewerToken(): string {
  let token = localStorage.getItem(KEY);
  if (!token) {
    token = crypto.randomUUID(); // 36 characters of hex and "-": a valid token
    localStorage.setItem(KEY, token);
  }
  return token;
}
```

If `localStorage` is unavailable (private mode, blocked storage), leave `reviewer_token` out. The server then uses the client's IP instead.

## 2. Show the rating and the list

```ts
import { type FoodPinDetail, type FoodReviewsResponse } from "@/features/food";

// On the card: detail.rating === null means "No ratings yet".
const label = detail.rating === null ? "No ratings yet" : `${detail.rating.toFixed(1)} (${detail.review_count})`;

// In the drawer: first page, then "Show more" with offset.
const page: FoodReviewsResponse = await foodService.getFoodPinReviews(detail.id, { limit: 20 });
const more = page.reviews.length < page.total_count;
const next = await foodService.getFoodPinReviews(detail.id, { limit: 20, offset: page.reviews.length });
```

Each `FoodReview` has `author_name` (`"Anonymous"` when none was given), `rating`, `comment` (`null` for a rating-only review: show the stars only), and `created_at`/`updated_at` in `+06:00`. Show "edited" when `updated_at !== created_at`. Comments may be in Bangla, English or Banglish: render them as plain text, never as HTML.

## 3. Submit

```ts
import { FoodApiError, type SubmitFoodReviewInput } from "@/features/food";

const input: SubmitFoodReviewInput = {
  rating,                              // 1-5, required
  author_name: name || undefined,      // max 50 characters
  comment: comment || undefined,       // max 500 characters
  reviewer_token: getReviewerToken(),
};

try {
  const result = await foodService.submitFoodPinReview(placeId, input);
  // result.status === "pending": held for moderation (see "Moderation outcomes" below).
  // Otherwise, result.created: false means "Your review was updated".
  // Either way: update the card from result.rating and result.review_count, then reload page 1 of the list.
} catch (error) {
  if (!(error instanceof FoodApiError)) throw error;
  // See the table below.
}
```

The form:
- Shows character counters (50 and 500) and caps input there. The server trims spaces and rejects longer text.
- Disables the button while a submission is in flight. The client never retries a submission, so a lost answer is reported, not repeated.
- Keeps the guest's text after an error so they can fix it.

| `error.code` | Status | Show the guest |
| :--- | :--- | :--- |
| `REVIEW_INAPPROPRIATE_CONTENT` | 400 | "Please remove offensive words, links or phone numbers." Keep the text editable |
| `RATE_LIMITED` | 429 | "Too many reviews. Try again in N minutes", from `error.retryAfterSeconds`; disable the button until then |
| `INVALID_REVIEW` | 400 | A form bug (rating missing, text too long). Log it; show a generic error |
| `FOOD_PLACE_NOT_FOUND` | 404 | "This place is no longer available." Close the form |
| `UPSTREAM_UNAVAILABLE` | 0 | "Could not send. Check your connection and try again" (a manual retry) |
| `INTERNAL_ERROR` | 500 | Generic error, manual retry |

Your exhaustive `switch` over `FoodErrorCode` needs cases for `INVALID_REVIEW`, `REVIEW_INAPPROPRIATE_CONTENT` and `RATE_LIMITED`.

### Moderation outcomes

The server moderates the name and comment before saving: rules first, then, when configured, an AI moderator for text the rules find doubtful. Every submission ends in one of three outcomes:

| Outcome | What the server did | Show the guest |
| :--- | :--- | :--- |
| `status: 'approved'` (or no `status`) | Saved and published at once | "Thanks! Your review was posted." / "Your review was updated." |
| `status: 'pending'` (`201` or `200`) | Saved, but held for a moderator. Not in the list or the numbers until approved | A calm notice, not an error: "Thanks! Your review was submitted and is awaiting moderation before appearing publicly." |
| `400 REVIEW_INAPPROPRIATE_CONTENT` | Nothing saved | The generic message from the table above. Keep the text editable |

- Never add a pending review to the list yourself. Reload page 1 after every successful submission: when an edit makes an approved review pending, the reload removes it.
- `result.rating` and `result.review_count` count approved reviews only, so they are right for a pending review too.
- The server never says why a review was held or rejected. Do not guess in the UI.
- `'rejected'` is set by a moderator later. A submission never returns it.

## Freshness

After a successful submission, the next `getFoodPinDetail` and `getFoodPinReviews` calls return the new numbers. If you run more than one API instance, another instance may lag by up to 5 seconds, so use the numbers in the submit response for the card.

## Try it locally

The mocks `contracts/food_map/mocks/food_pin_reviews.json` and `food_review_submit.json` show real response shapes.

Local development needs no Gemini or Groq key. Without one, the rules decide alone and nothing is ever `pending`. You need only `bun install` (for `thamen-bhai` 0.2) and migration `0020` applied (`dbmate up`, as after `bun run dev:up`). To try `pending` itself, set `GEMINI_API_KEY` or `GROQ_API_KEY` in `.env.local` (see `.env.example`).

Against the dev API (`bun run dev:up`):

```bash
curl -s -X POST http://127.0.0.1:8002/api/v1/pins/food/<place-id>/reviews \
  -H 'Content-Type: application/json' -d '{"rating":5,"comment":"Darun kacchi"}'
curl -s http://127.0.0.1:8002/api/v1/pins/food/<place-id>/reviews
```
