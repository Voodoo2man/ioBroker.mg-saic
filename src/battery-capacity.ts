import { resolveBatteryProfile, type BatteryProfile } from './battery-profiles';
import type { SaicChargingStatus, SaicVehicle } from './saic-client';

export type BatteryCapacitySource = 'manual' | 'profile' | 'api' | 'unknown';

/**
 * Read the capacity field wherever the SAIC charging response places it.
 *
 * @param status Parsed SAIC charging response.
 */
export function getRawBatteryCapacity(status: SaicChargingStatus): unknown {
	const read = (fields: Record<string, number | string | undefined>): number | string | undefined =>
		Object.entries(fields).find(([key]) => key.toLowerCase() === 'totalbatterycapacity')?.[1];
	return read(status.rvsChargeStatus) ?? read(status.chrgMgmtData);
}
/** Effective capacity and its authority and usable-energy eligibility. */
export interface BatteryCapacityResolution {
	/** Selected capacity in kWh, or null when unresolved. */
	capacityKwh: number | null;
	/** Source of the selected capacity. */
	source: BatteryCapacitySource;
	/** Explicit usable capacity, when supported by the evidence. */
	usableCapacityKwh?: number;
	/** Evidence declaration selected by the profile resolver. */
	profile?: BatteryProfile;
}

/**
 * Check whether a value is a finite positive capacity.
 *
 * @param value Candidate capacity value.
 */
export function validPositiveCapacity(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Convert a valid SAIC raw field to kWh.
 *
 * @param value Raw API capacity value.
 */
export function scaleRawCapacityForDisplay(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? Number((value * 0.1).toFixed(1)) : null;
}

/**
 * Validate a raw API value for use as an effective capacity.
 *
 * @param value Raw API capacity value.
 */
export function normalizeRawCapacity(value: unknown): number | undefined {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value === -128) {
		return undefined;
	}
	const capacity = value * 0.1;
	return Number.isFinite(capacity) && capacity > 0 ? Number(capacity.toFixed(1)) : undefined;
}

/**
 * Resolve a vehicle's effective capacity by override, profile, then API priority.
 *
 * @param vehicle Vehicle identity and available model configuration.
 * @param override Persisted per-vehicle manual value; zero selects automatic mode.
 * @param rawApiValue Current raw SAIC capacity value.
 * @param region Adapter backend region, when available.
 */
export function resolveBatteryCapacity(
	vehicle: SaicVehicle,
	override: unknown,
	rawApiValue: unknown,
	region?: string,
): BatteryCapacityResolution {
	if (validPositiveCapacity(override)) {
		return { capacityKwh: override, source: 'manual', usableCapacityKwh: override };
	}
	const profile = resolveBatteryProfile(vehicle, undefined, region);
	if (profile) {
		return {
			capacityKwh: profile.capacityKwh,
			source: 'profile',
			...(profile.usableCapacityKwh === undefined ? {} : { usableCapacityKwh: profile.usableCapacityKwh }),
			profile,
		};
	}
	const apiCapacity = normalizeRawCapacity(rawApiValue);
	if (apiCapacity !== undefined && apiCapacity !== 72.5) {
		return { capacityKwh: apiCapacity, source: 'api' };
	}
	return { capacityKwh: null, source: 'unknown' };
}

/**
 * Calculate available energy from an explicitly usable capacity and valid SoC.
 *
 * @param usableCapacityKwh Verified net capacity in kWh.
 * @param socPercent State of charge from 0 to 100.
 */
export function calculateUsableEnergy(usableCapacityKwh: unknown, socPercent: unknown): number | undefined {
	if (
		!validPositiveCapacity(usableCapacityKwh) ||
		typeof socPercent !== 'number' ||
		!Number.isFinite(socPercent) ||
		socPercent < 0 ||
		socPercent > 100
	) {
		return undefined;
	}
	return Number(((usableCapacityKwh * socPercent) / 100).toFixed(2));
}
