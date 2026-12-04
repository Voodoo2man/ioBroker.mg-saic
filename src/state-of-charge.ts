export type StateOfChargeSource = 'bmsPackSOCDsp' | 'unavailable';

/** Validated state-of-charge value and the signal used to produce it. */
export interface StateOfChargeResolution {
	/** User-facing state of charge, or null when the API signal is unusable. */
	stateOfCharge: number | null;
	/** Exact raw BMS value when it was numeric and finite. */
	rawValue: number | null;
	/** Proven signal source, or unavailable when no usable value was present. */
	source: StateOfChargeSource;
}

/**
 * Resolve the SAIC BMS state-of-charge signal without substituting another field.
 *
 * SAIC client implementations scale bmsPackSOCDsp by 0.1. The public API schema
 * does not document a sentinel, so the value is accepted only when the scaled
 * result is finite and within the physically meaningful 0–100 percent range.
 *
 * @param rawValue Raw bmsPackSOCDsp value from the charging response.
 */
export function resolveStateOfCharge(rawValue: unknown): StateOfChargeResolution {
	const raw = typeof rawValue === 'number' && Number.isFinite(rawValue) ? rawValue : null;
	if (raw === null) {
		return { stateOfCharge: null, rawValue: raw, source: 'unavailable' };
	}

	const stateOfCharge = raw * 0.1;
	if (!Number.isFinite(stateOfCharge) || stateOfCharge < 0 || stateOfCharge > 100) {
		return { stateOfCharge: null, rawValue: raw, source: 'unavailable' };
	}

	return { stateOfCharge: Number(stateOfCharge.toFixed(1)), rawValue: raw, source: 'bmsPackSOCDsp' };
}
