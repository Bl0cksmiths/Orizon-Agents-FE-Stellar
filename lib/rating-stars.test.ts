import { describe, expect, it } from "vitest";

import {
  STAR_TO_RATING,
  ratingForStars,
  starsForRating,
  type Stars,
} from "./rating-stars";

describe("stars and ratings", () => {
  it("maps 1–5 stars to 20..100 (OD-E12)", () => {
    expect(STAR_TO_RATING).toEqual([20, 40, 60, 80, 100]);
    expect(([1, 2, 3, 4, 5] as Stars[]).map(ratingForStars)).toEqual([
      20, 40, 60, 80, 100,
    ]);
  });

  it("draws a stored 0–100 rating as whole stars, rounded", () => {
    expect(starsForRating(80)).toBe(4);
    expect(starsForRating(82)).toBe(4);
    expect(starsForRating(90)).toBe(5);
    expect(starsForRating(0)).toBe(0);
    expect(starsForRating(100)).toBe(5);
  });

  it("never draws more than five stars or fewer than none", () => {
    expect(starsForRating(140)).toBe(5);
    expect(starsForRating(-20)).toBe(0);
  });
});
