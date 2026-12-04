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
	/** Inclusive model-year range; a missing vehicle model year does not match. */
	modelYearFrom?: number;
	/** Inclusive model-year range; a missing vehicle model year does not match. */
	modelYearTo?: number;
}

/** Source-backed profile data shown for explicit user selection. */
export interface BatteryProfileCandidate {
	/** Stable identifier for the selectable profile. */
	id: string;
	/** Human-readable model family documented by the evidence source. */
	model: string | null;
	/** Battery/trim variant documented by the evidence source. */
	variant: string | null;
	/** Sales market named by the evidence source. */
	market: string | null;
	/** Model year range documented by the evidence source. */
	modelYear: string | null;
	/** Gross capacity available for an explicit user selection. */
	grossCapacityKwh: number | null;
	/** Net capacity available for an explicit user selection. */
	netCapacityKwh: number | null;
	/** Public source URL for capacity semantics and values. */
	sourceUrl: string;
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
	/** Net capacity available only for explicit user selection; never used automatically. */
	userSelectableUsableCapacityKwh?: number;
	/** Documented nominal counterpart that an API may report instead. */
	nominalCapacityKwh?: number;
	/** Human-readable model family documented by the evidence source. */
	model?: string;
	/** Battery/trim variant documented by the evidence source. */
	variant?: string;
	/** Sales market named by the evidence source, not inferred from API region. */
	market?: string;
	/** Model year range documented by the evidence source. */
	modelYear?: string;
	/** Public source URL for capacity semantics and values. */
	sourceUrl?: string;
	/** Evidence source, including the SAIC series-to-variant mapping where needed. */
	source: string;
}

const normalized = (value: string | undefined): string =>
	value?.trim().replace(/\s+/g, ' ').toLocaleUpperCase('en-US') ?? '';
const configValue = (vehicle: SaicVehicle, item: string): string | undefined =>
	vehicle.vehicleModelConfiguration?.find(entry => normalized(entry.itemCode) === item)?.itemValue;
const bType = (vehicle: SaicVehicle): string => normalized(configValue(vehicle, 'BTYPE') ?? vehicle.bType);
const positiveCapacity = (value: number | undefined): number | null =>
	typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
const modelYear = (vehicle: SaicVehicle): number | undefined => {
	const yearMatch = /\b(20\d{2})\b|\bMY\s?(\d{2})\b/i.exec(vehicle.modelYear ?? '');
	return yearMatch ? Number(yearMatch[1] ?? `20${yearMatch[2]}`) : undefined;
};

/**
 * Check all declared profile identity fields without inferring missing values.
 *
 * @param vehicle Vehicle identity and available model configuration.
 * @param match Declarative criteria that must all match.
 * @param region Adapter backend region, when available.
 */
function matches(vehicle: SaicVehicle, match: BatteryProfileMatch, region?: string): boolean {
	const year = modelYear(vehicle);
	const hasYearRange = match.modelYearFrom !== undefined || match.modelYearTo !== undefined;
	return (
		(match.seriesExact === undefined || normalized(vehicle.series) === normalized(match.seriesExact)) &&
		(match.seriesStartsWith === undefined ||
			normalized(vehicle.series).startsWith(normalized(match.seriesStartsWith))) &&
		(match.modelNameStartsWith === undefined ||
			normalized(vehicle.modelName).startsWith(normalized(match.modelNameStartsWith))) &&
		(match.bType === undefined || bType(vehicle) === normalized(match.bType)) &&
		(match.region === undefined || normalized(region) === normalized(match.region)) &&
		(!hasYearRange ||
			(year !== undefined &&
				(match.modelYearFrom === undefined || year >= match.modelYearFrom) &&
				(match.modelYearTo === undefined || year <= match.modelYearTo)))
	);
}

/**
 * Match known vehicle identity fields while allowing missing variant and model-year evidence.
 *
 * @param vehicle Vehicle identity and available model configuration.
 * @param match Declarative criteria that known vehicle data must not contradict.
 * @param region Adapter backend region, when available.
 */
function couldMatchCandidate(vehicle: SaicVehicle, match: BatteryProfileMatch, region?: string): boolean {
	const series = normalized(vehicle.series);
	if (
		!series ||
		(match.seriesExact === undefined && match.seriesStartsWith === undefined) ||
		(match.seriesExact !== undefined && series !== normalized(match.seriesExact)) ||
		(match.seriesStartsWith !== undefined && !series.startsWith(normalized(match.seriesStartsWith)))
	) {
		return false;
	}

	const knownModelName = normalized(vehicle.modelName);
	if (
		match.modelNameStartsWith !== undefined &&
		knownModelName &&
		!knownModelName.startsWith(normalized(match.modelNameStartsWith))
	) {
		return false;
	}

	const knownBType = bType(vehicle);
	if (match.bType !== undefined && knownBType && knownBType !== normalized(match.bType)) {
		return false;
	}

	const knownRegion = normalized(region);
	if (match.region !== undefined && knownRegion && knownRegion !== normalized(match.region)) {
		return false;
	}

	const knownYear = modelYear(vehicle);
	return (
		knownYear === undefined ||
		((match.modelYearFrom === undefined || knownYear >= match.modelYearFrom) &&
			(match.modelYearTo === undefined || knownYear <= match.modelYearTo))
	);
}

/**
 * Evidence-backed automatic profiles. EV Database supplies variant/year and capacity values;
 * pinned gateway/HA sources are used only for protocol-to-variant mappings. Unresolved basis
 * or conflicting evidence stays descriptive and is never used for effective gross/net values.
 * Sources: https://github.com/SAIC-iSmart-API/saic-python-mqtt-gateway/blob/444b370a6b0eba4ed578535ac789d1d06a6b0c88/src/vehicle_info.py
 * and https://github.com/townsmcp/mg-saic-ha/blob/ac4ac56c25a45cfb106f9df2d9d306f225a4cbbf/custom_components/mg_saic/const.py
 * (with matching model logic in https://github.com/townsmcp/mg-saic-ha/blob/ac4ac56c25a45cfb106f9df2d9d306f225a4cbbf/custom_components/mg_saic/logic.py).
 */
export const batteryProfiles: readonly BatteryProfile[] = [
	{
		id: 'mg4-eh32mce-s-64',
		match: { seriesExact: 'EH32MCE S', modelYearFrom: 2022, modelYearTo: 2025 },
		priority: 20,
		capacityKwh: 64,
		basis: 'unknown',
		nominalCapacityKwh: 64,
		userSelectableUsableCapacityKwh: 61.7,
		model: 'MG4 Electric',
		variant: '64 kWh',
		market: 'UK source record',
		modelYear: 'MY22–25',
		sourceUrl: 'https://ev-database.org/car/1708/MG-MG4-Electric-64-kWh',
		source: 'The vehicle owner confirmed that the detected EH32MCE S is the MG4 Electric 64 kWh variant; it is available only for explicit Admin selection in this preview. EV Database lists 64.0 kWh nominal / 61.7 kWh usable for the UK MY22–25 variant.',
	},
	{
		id: 'mg4-eh32-x3',
		match: { seriesStartsWith: 'EH32', modelNameStartsWith: 'EH32 X3', modelYearFrom: 2023, modelYearTo: 2025 },
		priority: 10,
		capacityKwh: 77,
		basis: 'gross',
		usableCapacityKwh: 74.4,
		nominalCapacityKwh: 77,
		model: 'MG4 Electric',
		variant: '77 kWh',
		market: 'UK source record',
		modelYear: 'MY23–25',
		sourceUrl: 'https://ev-database.org/car/1973/MG-MG4-Electric-77-kWh',
		source: 'SAIC gateway series/model mapping at commit 444b370; EV Database lists 77.0 kWh nominal / 74.4 kWh usable for the UK MY23–25 77 kWh variant.',
	},
	{
		id: 'mg4-eh32-btype-1',
		match: { seriesStartsWith: 'EH32', bType: '1', modelYearFrom: 2022, modelYearTo: 2025 },
		capacityKwh: 64,
		basis: 'gross',
		usableCapacityKwh: 61.7,
		nominalCapacityKwh: 64,
		model: 'MG4 Electric',
		variant: '64 kWh',
		market: 'UK source record',
		modelYear: 'MY22–25',
		sourceUrl: 'https://ev-database.org/car/1708/MG-MG4-Electric-64-kWh',
		source: 'SAIC gateway series/BType mapping at commit 444b370; EV Database lists 64.0 kWh nominal / 61.7 kWh usable for the UK MY22–25 64 kWh variant.',
	},
	{
		id: 'mg4-eh32-btype-0',
		match: { seriesStartsWith: 'EH32', bType: '0', modelYearFrom: 2022, modelYearTo: 2025 },
		capacityKwh: 51,
		basis: 'gross',
		usableCapacityKwh: 50.8,
		nominalCapacityKwh: 51,
		model: 'MG4 Electric',
		variant: '51 kWh',
		market: 'UK source record',
		modelYear: 'MY22–25',
		sourceUrl: 'https://ev-database.org/car/1707/MG-MG4-Electric-51-kWh',
		source: 'SAIC gateway series/BType mapping at commit 444b370; EV Database lists 51.0 kWh nominal / 50.8 kWh usable for the UK MY22–25 51 kWh variant.',
	},
	{
		id: 'mg4-urban-ah4em-l',
		match: { seriesExact: 'AH4EM L', modelYearFrom: 2026, modelYearTo: 2026 },
		capacityKwh: 42.8,
		basis: 'gross',
		usableCapacityKwh: 41.9,
		nominalCapacityKwh: 42.8,
		model: 'MG4 Urban',
		variant: 'Standard Range',
		market: 'UK source record',
		modelYear: 'MY26',
		sourceUrl: 'https://ev-database.org/car/3470/MG-MG4-Urban-Standard-Range',
		source: 'SAIC gateway series mapping at commit 444b370; EV Database lists 42.8 kWh nominal / 41.9 kWh usable for the UK MY26 Standard Range variant.',
	},
	{
		id: 'mg4-urban-ah4em-s',
		match: { seriesExact: 'AH4EM S', modelYearFrom: 2026, modelYearTo: 2026 },
		capacityKwh: 53.9,
		basis: 'gross',
		usableCapacityKwh: 52.8,
		nominalCapacityKwh: 53.9,
		model: 'MG4 Urban',
		variant: 'Comfort/Premium Long Range',
		market: 'UK source record',
		modelYear: 'MY26',
		sourceUrl: 'https://ev-database.org/car/3471/MG-MG4-Urban-Comfort-Long-Range',
		source: 'SAIC gateway series mapping at commit 444b370; EV Database lists 53.9 kWh nominal / 52.8 kWh usable for UK MY26 Comfort and Premium Long Range variants.',
	},
	{
		id: 'mgs5-mzs3e-btype-0',
		match: { seriesStartsWith: 'MZS3E', bType: '0', modelYearFrom: 2025 },
		capacityKwh: 49,
		basis: 'gross',
		usableCapacityKwh: 47.1,
		nominalCapacityKwh: 49,
		model: 'MGS5 EV',
		variant: '49 kWh',
		market: 'UK source record',
		modelYear: 'MY25+',
		sourceUrl: 'https://ev-database.org/car/3146/MG-MGS5-EV-49-kWh',
		source: 'SAIC gateway series/BType mapping at commit 444b370; EV Database lists 49.0 kWh nominal / 47.1 kWh usable for the UK MGS5 EV 49 kWh variant.',
	},
	{
		id: 'mgs5-mzs3e-btype-1',
		match: { seriesStartsWith: 'MZS3E', bType: '1', modelYearFrom: 2025 },
		capacityKwh: 64,
		basis: 'gross',
		usableCapacityKwh: 62.1,
		nominalCapacityKwh: 64,
		model: 'MGS5 EV',
		variant: '64 kWh',
		market: 'UK source record',
		modelYear: 'MY25+',
		sourceUrl: 'https://ev-database.org/car/3147/MG-MGS5-EV-64-kWh',
		source: 'SAIC gateway series/BType mapping at commit 444b370; EV Database values agree with the MGS5 64 kWh profile in HA const.py/logic.py at commit ac4ac56.',
	},
	{
		id: 'mg5-ep2cp3',
		match: { seriesStartsWith: 'EP2CP3', modelYearFrom: 2022, modelYearTo: 2025 },
		capacityKwh: 50.3,
		basis: 'gross',
		nominalCapacityKwh: 50.3,
		model: 'MG5 Electric',
		variant: 'Standard Range',
		market: 'Netherlands/Germany source records',
		modelYear: 'MY22–25',
		sourceUrl: 'https://ev-database.org/car/1646/MG-MG5-Electric-Standard-Range',
		source: 'SAIC gateway series mapping at commit 444b370; EV Database lists 50.3 kWh nominal. Its 46.0 kWh usable value is estimated and is deliberately not used.',
	},
	{
		id: 'mg5-ep2dp3',
		match: { seriesStartsWith: 'EP2DP3', modelYearFrom: 2022, modelYearTo: 2025 },
		capacityKwh: 61.1,
		basis: 'gross',
		usableCapacityKwh: 57.4,
		nominalCapacityKwh: 61.1,
		model: 'MG5 Electric',
		variant: 'Long Range',
		market: 'UK source record',
		modelYear: '2022–25',
		sourceUrl: 'https://ev-database.org/car/1474/MG-MG5-Electric-Long-Range',
		source: 'SAIC gateway series mapping at commit 444b370; EV Database lists 61.1 kWh nominal / 57.4 kWh usable for the UK Long Range variant.',
	},
	{
		id: 'zs-ev-btype-0',
		match: { seriesExact: 'ZS EV', bType: '0', modelYearFrom: 2022, modelYearTo: 2025 },
		capacityKwh: 51.1,
		basis: 'gross',
		usableCapacityKwh: 49,
		nominalCapacityKwh: 51.1,
		model: 'MG ZS EV',
		variant: 'Standard Range',
		market: 'UK source record',
		modelYear: '2022–25',
		sourceUrl: 'https://ev-database.org/car/1540/MG-ZS-EV-Standard-Range',
		source: 'SAIC gateway series/BType mapping at commit 444b370; EV Database lists 51.1 kWh nominal / 49.0 kWh usable for the revised UK Standard Range model.',
	},
	{
		id: 'zs-ev-btype-1',
		match: { seriesExact: 'ZS EV', bType: '1', modelYearFrom: 2022, modelYearTo: 2025 },
		capacityKwh: 72.6,
		basis: 'gross',
		usableCapacityKwh: 68.3,
		nominalCapacityKwh: 72.6,
		model: 'MG ZS EV',
		variant: 'Long Range',
		market: 'UK source record',
		modelYear: 'MY22–25',
		sourceUrl: 'https://ev-database.org/car/1541/MG-ZS-EV-Long-Range',
		source: 'SAIC gateway series/BType mapping at commit 444b370; EV Database lists 72.6 kWh nominal / 68.3 kWh usable for the revised UK Long Range model.',
	},
	{
		id: 'cyberster-ec32-unresolved',
		match: { seriesExact: 'EC32', modelYearFrom: 2024 },
		capacityKwh: 77,
		basis: 'unknown',
		nominalCapacityKwh: 77,
		userSelectableUsableCapacityKwh: 74.4,
		model: 'MG Cyberster',
		variant: 'Trophy / GT',
		market: 'UK source records',
		modelYear: '2024 onward',
		sourceUrl: 'https://ev-database.org/car/2202/MG-Cyberster-Trophy',
		source: 'EV Database lists 77.0 kWh nominal / 74.4 kWh usable for both UK Trophy and GT variants. SAIC gateway and HA implementations report 72.5 kWh without settled capacity semantics; conflicting evidence keeps this profile out of effective gross/net resolution.',
	},
	{
		id: 'mgs6-mis3e',
		match: { seriesStartsWith: 'MIS3E', modelYearFrom: 2025 },
		capacityKwh: 77,
		basis: 'gross',
		usableCapacityKwh: 74.3,
		nominalCapacityKwh: 77,
		model: 'MGS6 EV',
		variant: 'RWD / Dual Motor',
		market: 'UK source records',
		modelYear: '2025 onward',
		sourceUrl: 'https://ev-database.org/car/3418/MG-MGS6-EV-RWD-77-kWh',
		source: 'EV Database lists 77.0 kWh nominal / 74.3 kWh usable for both UK RWD and Dual Motor variants; the MGS6 profile mapping is cross-checked against HA const.py/logic.py at commit ac4ac56.',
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

/**
 * Return locally bundled, source-linked profiles that remain plausible with known vehicle data.
 *
 * @param vehicle Vehicle identity and available model configuration.
 * @param region Adapter backend region, when available.
 */
export function getBatteryProfileCandidates(vehicle: SaicVehicle, region?: string): BatteryProfileCandidate[] {
	const resolvedProfile = resolveBatteryProfile(vehicle, batteryProfiles, region);
	const hasValidAutomaticProfile =
		resolvedProfile !== undefined &&
		resolvedProfile.basis !== 'unknown' &&
		positiveCapacity(resolvedProfile.capacityKwh) !== null;
	if (hasValidAutomaticProfile) {
		return [];
	}

	const series = normalized(vehicle.series);
	const hasExactSeriesProfile = batteryProfiles.some(
		profile => profile.match.seriesExact !== undefined && normalized(profile.match.seriesExact) === series,
	);
	return batteryProfiles
		.filter((profile): profile is BatteryProfile & { sourceUrl: string } => {
			const broadSeriesMatch =
				profile.match.seriesExact === undefined &&
				profile.match.seriesStartsWith !== undefined &&
				normalized(profile.match.seriesStartsWith) !== series;
			return (
				Boolean(profile.sourceUrl) &&
				!(hasExactSeriesProfile && broadSeriesMatch) &&
				couldMatchCandidate(vehicle, profile.match, region)
			);
		})
		.map(profile => ({
			id: profile.id,
			model: profile.model ?? null,
			variant: profile.variant ?? null,
			market: profile.market ?? null,
			modelYear: profile.modelYear ?? null,
			grossCapacityKwh:
				(profile.basis === 'gross' ? positiveCapacity(profile.capacityKwh) : null) ??
				positiveCapacity(profile.nominalCapacityKwh),
			netCapacityKwh:
				positiveCapacity(profile.usableCapacityKwh) ??
				(profile.basis === 'usable' ? positiveCapacity(profile.capacityKwh) : null) ??
				positiveCapacity(profile.userSelectableUsableCapacityKwh),
			sourceUrl: profile.sourceUrl,
		}));
}
