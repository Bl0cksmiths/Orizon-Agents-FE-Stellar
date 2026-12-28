/**
 * Stars on the receipt against ReputationLedger v3's 0–100 (OD-E12): the
 * buyer picks 1–5 stars, sent as 20, 40, 60, 80 or 100, and a stored rating
 * is drawn back as whole stars. Kept apart from the signing flow
 * (lib/ratings.ts) so a receipt can draw ratings without loading it.
 */

/** The ledger's 0–100 for 1–5 stars. */
export const STAR_TO_RATING = [20, 40, 60, 80, 100] as const;

export type Stars = 1 | 2 | 3 | 4 | 5;

export const ratingForStars = (stars: Stars): number =>
  STAR_TO_RATING[stars - 1];

/** A stored 0–100 rating drawn as whole stars, rounded: 82 is ★★★★☆. */
export const starsForRating = (rating: number): number =>
  Math.min(5, Math.max(0, Math.round(rating / 20)));
