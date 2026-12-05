"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.forecastEpic = forecastEpic;
/**
 * Extension point for the v2 forecasting feature. Deliberately returns null so
 * callers can feature-detect the capability.
 */
function forecastEpic(_input) {
    // TODO (v2): compute a Monte-Carlo completion window from activity history.
    return null;
}
//# sourceMappingURL=forecast.js.map