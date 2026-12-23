export type StateOfChargeSource = 'bmsPackSOCDsp' | 'extendedData1' | 'unavailable';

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

/** Do not treat cached status or a lack of polling as newly measured SoC. */
export const SOC_MAX_AGE_MS = 15 * 60_000;

/** Last accepted observation and its provenance. */
export interface StateOfChargeReading {
	/** Valid percentage between zero and one hundred. */
	value: number;
	/** API field providing the reading. */
	source: Exclude<StateOfChargeSource, 'unavailable'>;
	/** Source timestamp, or receipt time when the source has none, in milliseconds. */
	updatedAt: number;
}

/**
 * Only the evidenced European MG4 (EH32) family uses this fallback.
 *
 * @param region Account region.
 * @param series Vehicle series returned by SAIC.
 */
export function supportsStatusSoc(region: string | undefined, series: string | undefined): boolean {
	return region?.trim() === 'EU' && /^EH32(?:[A-Z0-9]|\s|$)/i.test(series?.trim() ?? '');
}

/**
 * Resolve a timestamped ordinary-status reading, not the charging response's extended field.
 *
 * @param value Raw ordinary-status percentage.
 * @param statusTime Vehicle status timestamp in seconds.
 * @param region Account region.
 * @param series Vehicle model series.
 * @param now Current epoch time in milliseconds.
 */
export function resolveStatusSoc(
	value: unknown,
	statusTime: number | undefined,
	region: string | undefined,
	series: string | undefined,
	now: number,
): StateOfChargeReading | undefined {
	if (
		!supportsStatusSoc(region, series) ||
		typeof value !== 'number' ||
		!Number.isInteger(value) ||
		value < 0 ||
		value > 100 ||
		typeof statusTime !== 'number'
	) {
		return undefined;
	}
	const updatedAt = statusTime * 1000;
	if (!Number.isFinite(updatedAt) || updatedAt > now || now - updatedAt > SOC_MAX_AGE_MS) {
		return undefined;
	}
	return { value, source: 'extendedData1', updatedAt };
}

/**
 * Validate an acknowledged persisted value before restoring it as stale.
 *
 * @param value Previously recorded percentage.
 * @param source Previously recorded API field.
 * @param updatedAt Previously recorded timestamp in milliseconds.
 * @param now Current epoch time in milliseconds.
 */
export function restoreSocReading(
	value: unknown,
	source: unknown,
	updatedAt: unknown,
	now: number,
): StateOfChargeReading | undefined {
	if (
		typeof value !== 'number' ||
		!Number.isFinite(value) ||
		value < 0 ||
		value > 100 ||
		(source !== 'bmsPackSOCDsp' && source !== 'extendedData1') ||
		typeof updatedAt !== 'number' ||
		!Number.isFinite(updatedAt) ||
		updatedAt <= 0 ||
		updatedAt > now
	) {
		return undefined;
	}
	return { value, source, updatedAt };
}
