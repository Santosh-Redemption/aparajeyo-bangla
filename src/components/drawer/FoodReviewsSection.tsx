'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, MessageSquare, Star } from 'lucide-react';
import {
  FoodApiError,
  type FoodReview,
  type FoodReviewRating,
  type SubmitFoodReviewInput,
} from '@/features/food';
import { getFoodService } from '@/services/foodClient';
import { getReviewerToken } from '@/lib/reviewerToken';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;
const MAX_NAME = 50;
const MAX_COMMENT = 500;
const RATINGS: FoodReviewRating[] = [1, 2, 3, 4, 5];

/** Read-only star row. `value` may be fractional (e.g. an average of 4.3). */
export function StarRow({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {RATINGS.map((n) => (
        <Star
          key={n}
          size={size}
          className={cn(
            'shrink-0',
            value >= n - 0.25
              ? 'fill-amber-400 text-amber-400'
              : 'fill-transparent text-slate-300 dark:text-slate-600'
          )}
        />
      ))}
    </span>
  );
}

/** "4.3 (12)" or "No ratings yet". Values come straight from the API; never computed here. */
export function RatingSummary({
  rating,
  reviewCount,
  isBangla,
}: {
  rating: number | null;
  reviewCount: number | null;
  isBangla: boolean;
}) {
  if (rating === null) {
    return (
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
        {isBangla ? 'এখনো কোনো রেটিং নেই' : 'No ratings yet'}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
      aria-label={
        isBangla
          ? `রেটিং ${rating.toFixed(1)}, ${reviewCount ?? 0}টি রিভিউ`
          : `Rated ${rating.toFixed(1)} from ${reviewCount ?? 0} reviews`
      }
    >
      <StarRow value={rating} size={13} />
      <span className="tabular-nums">{rating.toFixed(1)}</span>
      <span className="font-normal text-slate-500 dark:text-slate-400 tabular-nums">
        ({reviewCount ?? 0})
      </span>
    </span>
  );
}

function formatReviewDate(iso: string, isBangla: boolean): string {
  try {
    return new Intl.DateTimeFormat(isBangla ? 'bn-BD' : 'en-GB', {
      dateStyle: 'medium',
      timeZone: 'Asia/Dhaka',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function ReviewItem({ review, isBangla }: { review: FoodReview; isBangla: boolean }) {
  const edited = review.updated_at !== review.created_at;
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
          {review.author_name}
        </span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          {formatReviewDate(review.created_at, isBangla)}
          {edited && ` · ${isBangla ? 'সম্পাদিত' : 'edited'}`}
        </span>
      </div>
      <div className="mt-1">
        <StarRow value={review.rating} size={12} />
      </div>
      {review.comment !== null && (
        // Plain text only: comments are never rendered as HTML
        <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line break-words">
          {review.comment}
        </p>
      )}
    </li>
  );
}

interface ListState {
  seq: number;
  reviews: FoodReview[];
  total: number;
  failed: boolean;
}

/** `pending`: saved, but held for moderation, so it is not in the public list yet. */
interface FormNotice {
  message: string;
  tone: 'posted' | 'pending';
}

interface FormError {
  message: string;
}

interface FoodReviewsSectionProps {
  placeId: string;
  isBangla: boolean;
  /** Called with the aggregates from the submit response so the card can update. */
  onAggregatesChange: (rating: number | null, reviewCount: number | null) => void;
}

/**
 * Guest ratings & reviews for the Food Rich Pin Card (REVIEW_FRONTEND_HANDOFF.md).
 * Mount with `key={placeId}` so all state resets when the place changes.
 */
export function FoodReviewsSection({ placeId, isBangla, onAggregatesChange }: FoodReviewsSectionProps) {
  // ── List ──────────────────────────────────────────────────────────────
  const [reloadSeq, setReloadSeq] = useState(0);
  const [list, setList] = useState<ListState | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const listLoading = list === null || list.seq !== reloadSeq;

  useEffect(() => {
    let cancelled = false;
    const seq = reloadSeq;
    getFoodService()
      .getFoodPinReviews(placeId, { limit: PAGE_SIZE })
      .then((page) => {
        if (cancelled) return;
        setList({ seq, reviews: page.reviews, total: page.total_count, failed: false });
      })
      .catch(() => {
        if (cancelled) return;
        setList((prev) => ({
          seq,
          reviews: prev?.reviews ?? [],
          total: prev?.total ?? 0,
          failed: true,
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [placeId, reloadSeq]);

  const handleShowMore = async () => {
    if (!list || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await getFoodService().getFoodPinReviews(placeId, {
        limit: PAGE_SIZE,
        offset: list.reviews.length,
      });
      setList((prev) =>
        prev
          ? {
              ...prev,
              reviews: [
                ...prev.reviews,
                ...page.reviews.filter((r) => !prev.reviews.some((p) => p.id === r.id)),
              ],
              total: page.total_count,
            }
          : prev
      );
    } catch {
      // Keep what is shown; the guest can press "Show more" again
    } finally {
      setLoadingMore(false);
    }
  };

  // ── Form ──────────────────────────────────────────────────────────────
  const [rating, setRating] = useState<FoodReviewRating | 0>(0);
  const [hoverRating, setHoverRating] = useState<FoodReviewRating | 0>(0);
  const [authorName, setAuthorName] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<FormError | null>(null);
  const [notice, setNotice] = useState<FormNotice | null>(null);
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null);
  const [placeGone, setPlaceGone] = useState(false);

  useEffect(() => {
    if (rateLimitedUntil === null) return;
    const remaining = rateLimitedUntil - Date.now();
    const timer = setTimeout(() => setRateLimitedUntil(null), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [rateLimitedUntil]);

  const rateLimited = rateLimitedUntil !== null;
  const canSubmit = rating !== 0 && !submitting && !rateLimited;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setFormError(null);
    setNotice(null);

    const trimmedName = authorName.trim();
    const trimmedComment = comment.trim();
    const reviewerToken = getReviewerToken();
    const input: SubmitFoodReviewInput = {
      rating,
      ...(trimmedName ? { author_name: trimmedName } : {}),
      ...(trimmedComment ? { comment: trimmedComment } : {}),
      ...(reviewerToken ? { reviewer_token: reviewerToken } : {}),
    };

    try {
      const result = await getFoodService().submitFoodPinReview(placeId, input);
      // The aggregates count approved reviews only, so they are right for a pending review too
      onAggregatesChange(result.rating, result.review_count);
      // A server without moderation sends no status: its reviews are public at once
      if (result.status === 'pending') {
        setNotice({
          tone: 'pending',
          message: isBangla
            ? 'ধন্যবাদ! আপনার রিভিউ জমা হয়েছে। যাচাইয়ের পরে এটি সবার জন্য দেখানো হবে।'
            : 'Thanks! Your review was submitted and is awaiting moderation before appearing publicly.',
        });
      } else {
        setNotice({
          tone: 'posted',
          message: result.created
            ? isBangla
              ? 'ধন্যবাদ! আপনার রিভিউ যোগ হয়েছে।'
              : 'Thanks! Your review was posted.'
            : isBangla
            ? 'আপনার রিভিউ আপডেট হয়েছে।'
            : 'Your review was updated.',
        });
      }
      setRating(0);
      setComment('');
      // Never add the review to the list here: re-fetch the approved list instead. A pending review
      // stays out, and an approved review that an edit made pending drops out.
      setReloadSeq((n) => n + 1);
    } catch (err) {
      // Keep the guest's text so they can fix it
      if (!(err instanceof FoodApiError)) {
        console.error('[FoodReviews] Unexpected submit error', err);
        setFormError({
          message: isBangla ? 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।' : 'Something went wrong. Please try again.',
        });
        return;
      }
      switch (err.code) {
        case 'REVIEW_INAPPROPRIATE_CONTENT':
          setFormError({
            message: isBangla
              ? 'অনুগ্রহ করে আপত্তিকর শব্দ, লিংক বা ফোন নম্বর সরিয়ে দিন।'
              : 'Please remove offensive words, links or phone numbers.',
          });
          break;
        case 'RATE_LIMITED': {
          const seconds = Math.max(1, err.retryAfterSeconds ?? 60);
          const minutes = Math.max(1, Math.ceil(seconds / 60));
          setRateLimitedUntil(Date.now() + seconds * 1000);
          setFormError({
            message: isBangla
              ? `অনেক বেশি রিভিউ। ${minutes} মিনিট পরে আবার চেষ্টা করুন।`
              : `Too many reviews. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
          });
          break;
        }
        case 'FOOD_PLACE_NOT_FOUND':
        case 'INVALID_ID':
          setPlaceGone(true);
          break;
        case 'UPSTREAM_UNAVAILABLE':
          setFormError({
            message: isBangla
              ? 'পাঠানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
              : 'Could not send. Check your connection and try again.',
          });
          break;
        case 'INVALID_REVIEW':
          console.error('[FoodReviews] INVALID_REVIEW', err.message);
          setFormError({
            message: isBangla ? 'রিভিউ পাঠানো যায়নি। আবার চেষ্টা করুন।' : 'Could not submit your review. Please try again.',
          });
          break;
        default:
          setFormError({
            message: isBangla ? 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।' : 'Something went wrong. Please try again.',
          });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const shownRating = hoverRating || rating;
  const hasMore = list !== null && list.reviews.length < list.total;

  return (
    <section className="space-y-3" aria-labelledby={`reviews-heading-${placeId}`}>
      <div
        id={`reviews-heading-${placeId}`}
        className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
      >
        <MessageSquare size={14} className="text-amber-500" />
        <span>
          {isBangla ? 'রিভিউ' : 'Reviews'}
          {list && list.total > 0 ? ` (${list.total})` : ''}
        </span>
      </div>

      {/* Write a review */}
      {placeGone ? (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-700 dark:text-amber-300">
          {isBangla ? 'এই স্থানটি আর পাওয়া যাচ্ছে না।' : 'This place is no longer available.'}
        </p>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {isBangla ? 'আপনার রেটিং' : 'Your rating'}
            </span>
            <div
              role="radiogroup"
              aria-label={isBangla ? 'রেটিং দিন' : 'Choose a rating'}
              className="flex items-center gap-0.5"
              onMouseLeave={() => setHoverRating(0)}
            >
              {RATINGS.map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={isBangla ? `${n} তারা` : `${n} star${n === 1 ? '' : 's'}`}
                  onClick={() => setRating(n)}
                  onMouseEnter={() => setHoverRating(n)}
                  className="p-0.5 rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <Star
                    size={20}
                    className={cn(
                      'transition-colors',
                      shownRating >= n
                        ? 'fill-amber-400 text-amber-400'
                        : 'fill-transparent text-slate-300 dark:text-slate-600'
                    )}
                  />
                </button>
              ))}
            </div>
          </div>

          <div>
            <input
              type="text"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value.slice(0, MAX_NAME))}
              maxLength={MAX_NAME}
              placeholder={isBangla ? 'আপনার নাম (ঐচ্ছিক)' : 'Your name (optional)'}
              aria-label={isBangla ? 'আপনার নাম' : 'Your name'}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <div className="mt-0.5 text-right text-[10px] tabular-nums text-slate-400">
              {authorName.length}/{MAX_NAME}
            </div>
          </div>

          <div>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value.slice(0, MAX_COMMENT))}
              maxLength={MAX_COMMENT}
              rows={3}
              placeholder={isBangla ? 'আপনার অভিজ্ঞতা লিখুন (ঐচ্ছিক)' : 'Share your experience (optional)'}
              aria-label={isBangla ? 'মন্তব্য' : 'Comment'}
              className="w-full resize-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/60 px-2.5 py-1.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <div className="mt-0.5 text-right text-[10px] tabular-nums text-slate-400">
              {comment.length}/{MAX_COMMENT}
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {formError.message}
            </p>
          )}
          {notice && !formError && (
            <p
              role="status"
              className={cn(
                'text-xs font-medium',
                notice.tone === 'pending'
                  ? 'rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/60 px-2.5 py-1.5 leading-relaxed break-words text-slate-600 dark:text-slate-300'
                  : 'text-emerald-600 dark:text-emerald-400'
              )}
            >
              {notice.message}
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className={cn(
              'inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors',
              canSubmit
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                : 'bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-500 cursor-not-allowed'
            )}
          >
            {submitting && <Loader2 size={13} className="animate-spin" />}
            <span>
              {submitting
                ? isBangla
                  ? 'পাঠানো হচ্ছে…'
                  : 'Sending…'
                : isBangla
                ? 'রিভিউ জমা দিন'
                : 'Submit review'}
            </span>
          </button>
        </form>
      )}

      {/* Approved reviews, newest first */}
      {listLoading && !list && (
        <div className="flex items-center gap-2 py-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 size={13} className="animate-spin" />
          <span>{isBangla ? 'রিভিউ লোড হচ্ছে…' : 'Loading reviews…'}</span>
        </div>
      )}

      {list?.failed && list.reviews.length === 0 && (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>{isBangla ? 'রিভিউ লোড করা যায়নি।' : "Couldn't load reviews."}</span>
          <button
            type="button"
            onClick={() => setReloadSeq((n) => n + 1)}
            className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            {isBangla ? 'আবার চেষ্টা' : 'Retry'}
          </button>
        </div>
      )}

      {list && !list.failed && list.reviews.length === 0 && !listLoading && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isBangla ? 'প্রথম রিভিউটি আপনিই লিখুন।' : 'Be the first to review this place.'}
        </p>
      )}

      {list && list.reviews.length > 0 && (
        <>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800/80">
            {list.reviews.map((review) => (
              <ReviewItem key={review.id} review={review} isBangla={isBangla} />
            ))}
          </ul>
          {hasMore && (
            <button
              type="button"
              onClick={handleShowMore}
              disabled={loadingMore}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer disabled:cursor-wait"
            >
              {loadingMore && <Loader2 size={12} className="animate-spin" />}
              <span>{isBangla ? 'আরও দেখুন' : 'Show more'}</span>
            </button>
          )}
        </>
      )}
    </section>
  );
}
