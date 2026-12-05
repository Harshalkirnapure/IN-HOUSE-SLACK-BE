"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rankBetween = rankBetween;
const fractional_indexing_1 = require("fractional-indexing");
/**
 * Generate a rank strictly between two existing ranks. `before` must sort
 * before `after`; omit either end to append or prepend.
 */
function rankBetween(before, after) {
    return (0, fractional_indexing_1.generateKeyBetween)(before ?? null, after ?? null);
}
//# sourceMappingURL=rank.js.map