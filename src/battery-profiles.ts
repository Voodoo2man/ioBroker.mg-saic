import type { SaicVehicle } from './saic-client';

export type CapacityBasis = 'gross' | 'usable' | 'unknown';

/** Declarative criteria for reliable battery variant identification. */
export interface BatteryProfileMatch {
	/** Exact vehicle series value, ignoring case and repeated whitespace. */
	seriesExact?: string;
	/** Required series prefix, ignoring case and repeated whitespace. */
	seriesStartsWith?: string;
	/** Required model-name prefix, ignoring case and repeated whitespace. */
	modelNameStartsWith?: string;
	/** Required battery type from vehicle configuration or the direct field. */
	bType?: string;
	/** Required adapter backend region, ignoring case and surrounding whitespace. */
	region?: string;
}

/** Internal battery capacity implementation detail. */
export interface BatteryProfile {
	/** Stable identifier for this profile. */
	id: string;
	/** All specified identity fields must match. */
	match: BatteryProfileMatch;
	/** Higher values take precedence over generic matching rules. */
	priority?: number;
	/** Profile capacity in kWh. */
	capacityKwh: number;
	/** Proven capacity basis; unknown is not presumed usable. */
	basis: CapacityBasis;
	/** Explicit net capacity when the source provides it. */
	usableCapacityKwh?: number;
	/** Documented nominal counterpart that an API may report instead. */
	nominalCapacityKwh?: number;
	/** Evidence source and commit context. */
	source: string;
}

const normalized = (value: string | undefined): string =>
	value?.trim().replace(/\s+/g, ' ').toLocaleUpperCase('en-US') ?? '';
const configValue = (vehicle: SaicVehicle, item: string): string | undefined =>
	vehicle.vehicleModelConfiguration?.find(entry => normalized(entry.itemCode) === item)?.itemValue;
const bType = (vehicle: SaicVehicle): string => normalized(configValue(vehicle, 'BTYPE') ?? vehicle.bType);

/**
 * Check all declared profile identity fields without inferring missing values.
 *
 * @param vehicle Vehicle identity and available model configuration.
 * @param match Declarative criteria that must all match.
 * @param region Adapter backend region, when available.
 */
function matches(vehicle: SaicVehicle, match: BatteryProfileMatch, region?: string): boolean {
	return (
		(match.seriesExact === undefined || normalized(vehicle.series) === normalized(match.seriesExact)) &&
		(match.seriesStartsWith === undefined ||
			normalized(vehicle.series).startsWith(normalized(match.seriesStartsWith))) &&
		(match.modelNameStartsWith === undefined ||
			normalized(vehicle.modelName).startsWith(normalized(match.modelNameStartsWith))) &&
		(match.bType === undefined || bType(vehicle) === normalized(match.bType)) &&
		(match.region === undefined || normalized(region) === normalized(match.region))
	);
}

/**
 * Evidence-backed automatic profiles. Gateway values are not labeled gross/net;
 * HA values are explicitly usable where recorded as such.
 * Sources: https://github.com/SAIC-iSmart-API/saic-python-mqtt-gateway/blob/444b370a6b0eba4ed578535ac789d1d06a6b0c88/src/vehicle_info.py
 * and https://github.com/townsmcp/mg-saic-ha/blob/ac4ac56c25a45cfb106f9df2d9d306f225a4cbbf/custom_components/mg_saic/const.py
 * (with matching model logic in https://github.com/townsmcp/mg-saic-ha/blob/ac4ac56c25a45cfb106f9df2d9d306f225a4cbbf/custom_components/mg_saic/logic.py).
 */
export const batteryProfiles: readonly BatteryProfile[] = [
	{
		id: 'mg4-eh32mce-s',
		match: { seriesExact: 'EH32MCE S' },
		priority: 20,
		capacityKwh: 64,
		basis: 'gross',
		usableCapacityKwh: 59.5,
		nominalCapacityKwh: 64,
		source: 'User-confirmed: 64 kWh gross/nominal, 59.5 kWh usable',
	},
	{
		id: 'ep21-eu',
		match: { seriesExact: 'EP21', region: 'EU' },
		capacityKwh: 69.9,
		basis: 'usable',
		usableCapacityKwh: 69.9,
		source: 'HA const.py; townsmcp/mg-saic-ha#374; EU owner report',
	},
	{
		id: 'mg4-eh32-x3',
		match: { seriesStartsWith: 'EH32', modelNameStartsWith: 'EH32 X3' },
		priority: 10,
		capacityKwh: 77,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'mg4-eh32-btype-1',
		match: { seriesStartsWith: 'EH32', bType: '1' },
		capacityKwh: 64,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'mg4-eh32-btype-0',
		match: { seriesStartsWith: 'EH32', bType: '0' },
		capacityKwh: 51,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'mg4-urban-ah4em-l',
		match: { seriesExact: 'AH4EM L' },
		capacityKwh: 43,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'mg4-urban-ah4em-s',
		match: { seriesExact: 'AH4EM S' },
		capacityKwh: 54,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'mgs5-mzs3e-btype-0',
		match: { seriesStartsWith: 'MZS3E', bType: '0' },
		capacityKwh: 49,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'mgs5-mzs3e-btype-1',
		match: { seriesStartsWith: 'MZS3E', bType: '1' },
		capacityKwh: 64,
		basis: 'gross',
		usableCapacityKwh: 62.1,
		source: 'HA const.py/logic.py, ac4ac56',
	},
	{
		id: 'mg5-ep2cp3',
		match: { seriesStartsWith: 'EP2CP3' },
		capacityKwh: 50.3,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'mg5-ep2dp3',
		match: { seriesStartsWith: 'EP2DP3' },
		capacityKwh: 61.1,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'zs-ev-btype-0',
		match: { seriesExact: 'ZS EV', bType: '0' },
		capacityKwh: 49,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'zs-ev-btype-1',
		match: { seriesExact: 'ZS EV', bType: '1' },
		capacityKwh: 68.3,
		basis: 'unknown',
		source: 'SAIC gateway vehicle_info.py, 444b370',
	},
	{
		id: 'cyberster-ec32',
		match: { seriesExact: 'EC32' },
		capacityKwh: 72.5,
		basis: 'usable',
		usableCapacityKwh: 72.5,
		nominalCapacityKwh: 77,
		source: 'HA const.py/logic.py, ac4ac56 (77 kWh nominal noted)',
	},
	{
		id: 'mgs6-mis3e',
		match: { seriesStartsWith: 'MIS3E' },
		capacityKwh: 74.3,
		basis: 'usable',
		usableCapacityKwh: 74.3,
		source: 'HA const.py/logic.py, ac4ac56 (LR/Dual Motor profile)',
	},
	{
		id: 'hs-phev-as33p',
		match: { seriesStartsWith: 'AS33P' },
		capacityKwh: 23.2,
		basis: 'usable',
		usableCapacityKwh: 23.2,
		nominalCapacityKwh: 24.7,
		source: 'HA const.py/logic.py, ac4ac56 (24.7 kWh nominal noted)',
	},
];

/**
 * Select the highest-priority unambiguous profile for a vehicle.
 *
 * @param vehicle Vehicle identity and available model configuration.
 * @param profiles Candidate profile declarations.
 * @param region Adapter backend region, when available.
 */
export function resolveBatteryProfile(
	vehicle: SaicVehicle,
	profiles: readonly BatteryProfile[] = batteryProfiles,
	region?: string,
): BatteryProfile | undefined {
	const candidates = profiles.filter(profile => matches(vehicle, profile.match, region));
	if (!candidates.length) {
		return undefined;
	}
	const highestPriority = Math.max(...candidates.map(profile => profile.priority ?? 0));
	const selected = candidates.filter(profile => (profile.priority ?? 0) === highestPriority);
	const distinct = new Set(
		selected.map(
			profile =>
				`${profile.capacityKwh}:${profile.basis}:${profile.usableCapacityKwh ?? ''}:${profile.nominalCapacityKwh ?? ''}`,
		),
	);
	return distinct.size === 1 ? selected[0] : undefined;
}
