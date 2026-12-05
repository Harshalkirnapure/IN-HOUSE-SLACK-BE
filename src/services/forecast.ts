// TODO (v2): epic completion forecasting from historical cycle time.
export interface ForecastInput {
  projectId: string;
  epicId: string;
  now?: Date;
}

export interface ForecastResult {
  epicId: string;
  /** ISO date the epic is expected to finish. */
  expectedCompletion: string;
  confidence: number;
}

/**
 * Extension point for the v2 forecasting feature. Deliberately returns null so
 * callers can feature-detect the capability.
 */
export function forecastEpic(_input: ForecastInput): ForecastResult | null {
  // TODO (v2): compute a Monte-Carlo completion window from activity history.
  return null;
}
