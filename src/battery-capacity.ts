import { resolveBatteryProfile, type BatteryProfile } from './battery-profiles';
import type { SaicChargingStatus, SaicVehicle } from './saic-client';

export type BatteryCapacitySource = 'manual' | 'profile' | 'api' | 'unknown' | 'conflict';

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
 * Validate one manual capacity override. Zero selects automatic resolution.
 *
 * @param value Candidate override in kWh.
 */
export function validBatteryCapacityOverride(value: unknown): value is number {
	return value === 0 || validPositiveCapacity(value);
}

/**
 * Validate the manual capacity overrides as a pair. A net/gross ordering check
 * applies only when both values are explicitly overridden.
 *
 * @param grossOverride Manual gross capacity in kWh.
 * @param netOverride Manual net capacity in kWh.
 */
export function validBatteryCapacityOverrides(grossOverride: unknown, netOverride: unknown): boolean {
	return (
		validBatteryCapacityOverride(grossOverride) &&
		validBatteryCapacityOverride(netOverride) &&
		!(validPositiveCapacity(grossOverride) && validPositiveCapacity(netOverride) && netOverride > grossOverride)
	);
}

/** An atomic pair of per-vehicle manual capacity overrides. */
export interface BatteryCapacityOverrides {
	/** Manual gross capacity in kWh. */
	gross: number;
	/** Manual net capacity in kWh. */
	net: number;
}

/**
 * Parse and validate the JSON envelope used to commit both overrides together.
 *
 * @param value Serialized override pair.
 */
export function parseBatteryCapacityOverridesCommit(value: unknown): BatteryCapacityOverrides | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	try {
		const parsed: unknown = JSON.parse(value);
		if (typeof parsed !== 'object' || parsed === null || !('gross' in parsed) || !('net' in parsed)) {
			return undefined;
		}
		const gross = parsed.gross;
		const net = parsed.net;
		if (
			!validBatteryCapacityOverride(gross) ||
			!validBatteryCapacityOverride(net) ||
			!validBatteryCapacityOverrides(gross, net)
		) {
			return undefined;
		}
		return { gross, net };
	} catch {
		return undefined;
	}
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
 * Resolve a legacy single-capacity view from an override or verified profile.
 *
 * @param vehicle Vehicle identity and available model configuration.
 * @param override Persisted per-vehicle manual value; zero selects automatic mode.
 * @param _rawApiValue Current raw SAIC capacity value; its capacity semantics are unverified.
 * @param region Adapter backend region, when available.
 */
export function resolveBatteryCapacity(
	vehicle: SaicVehicle,
	override: unknown,
	_rawApiValue: unknown,
	region?: string,
): BatteryCapacityResolution {
	if (validPositiveCapacity(override)) {
		return { capacityKwh: override, source: 'manual', usableCapacityKwh: override };
	}
	const profile = resolveBatteryProfile(vehicle, undefined, region);
	if (profile && profile.basis !== 'unknown' && validPositiveCapacity(profile.capacityKwh)) {
		return {
			capacityKwh: profile.capacityKwh,
			source: 'profile',
			...(profile.basis === 'usable'
				? { usableCapacityKwh: profile.capacityKwh }
				: validPositiveCapacity(profile.usableCapacityKwh)
					? { usableCapacityKwh: profile.usableCapacityKwh }
					: {}),
			profile,
		};
	}
	return { capacityKwh: null, source: 'unknown', ...(profile ? { profile } : {}) };
}

/** One independently resolved capacity and its evidence source. */
export interface ResolvedBatteryCapacity {
	/** Selected capacity in kWh, or null when unresolved or conflicted. */
	capacityKwh: number | null;
	/** Source of the selected capacity. */
	source: BatteryCapacitySource;
}

/** Gross and net capacities resolved independently for one vehicle. */
export interface BatteryCapacitiesResolution {
	/** Resolved gross/nominal battery capacity. */
	gross: ResolvedBatteryCapacity;
	/** Resolved usable/net battery capacity. */
	net: ResolvedBatteryCapacity;
	/** Selected evidence-backed profile, when one matched unambiguously. */
	profile?: BatteryProfile;
}

/**
 * Resolve gross and net capacities independently by manual override then profile evidence.
 * Raw API values deliberately do not participate: their gross/net semantics are unverified.
 *
 * @param vehicle Vehicle identity and available model configuration.
 * @param grossOverride Persisted manual gross value; zero selects automatic mode.
 * @param netOverride Persisted manual net value; zero selects automatic mode.
 * @param _rawApiValue Current raw SAIC capacity value; its capacity semantics are unverified.
 * @param region Adapter backend region, when available.
 */
export function resolveBatteryCapacities(
	vehicle: SaicVehicle,
	grossOverride: unknown,
	netOverride: unknown,
	_rawApiValue?: unknown,
	region?: string,
): BatteryCapacitiesResolution {
	const profile = resolveBatteryProfile(vehicle, undefined, region);
	const gross: ResolvedBatteryCapacity = validPositiveCapacity(grossOverride)
		? { capacityKwh: grossOverride, source: 'manual' }
		: profile?.basis === 'gross' && validPositiveCapacity(profile.capacityKwh)
			? { capacityKwh: profile.capacityKwh, source: 'profile' }
			: { capacityKwh: null, source: 'unknown' };
	const net: ResolvedBatteryCapacity = validPositiveCapacity(netOverride)
		? { capacityKwh: netOverride, source: 'manual' }
		: profile?.basis === 'usable' && validPositiveCapacity(profile.capacityKwh)
			? { capacityKwh: profile.capacityKwh, source: 'profile' }
			: validPositiveCapacity(profile?.usableCapacityKwh)
				? { capacityKwh: profile.usableCapacityKwh, source: 'profile' }
				: { capacityKwh: null, source: 'unknown' };

	if (gross.capacityKwh !== null && net.capacityKwh !== null && net.capacityKwh > gross.capacityKwh) {
		return {
			gross: { capacityKwh: null, source: 'conflict' },
			net: { capacityKwh: null, source: 'conflict' },
			...(profile ? { profile } : {}),
		};
	}

	return { gross, net, ...(profile ? { profile } : {}) };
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
