import { generateKeyBetween } from 'fractional-indexing';

/**
 * Generate a rank strictly between two existing ranks. `before` must sort
 * before `after`; omit either end to append or prepend.
 */
export function rankBetween(before?: string | null, after?: string | null): string {
  return generateKeyBetween(before ?? null, after ?? null);
}
