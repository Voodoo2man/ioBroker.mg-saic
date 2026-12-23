import type { SaicVehicleCommand } from './saic-client';

export const accessCommands = ['ventilateWindows', 'openWindows', 'closeWindows', 'closeBoot'] as const;
export type AccessCommand = (typeof accessCommands)[number];
export const derivedAccessFieldNames = [
	'ventilationRequested',
	'tyrePressureLowThreshold',
	'tyrePressureLow',
	'tyrePressureLowWheels',
] as const;

/**
 * Identify the added commands without affecting legacy controls.
 *
 * @param command Remote command identifier.
 */
export function isAccessCommand(command: SaicVehicleCommand): command is AccessCommand {
	return (accessCommands as readonly string[]).includes(command);
}

/**
 * These wire commands were confirmed on European MIS3E (MGS6 EV) only.
 *
 * @param region Account region.
 * @param series Vehicle series.
 */
export function supportsAccessCommands(region: string | undefined, series: string | undefined): boolean {
	return region === 'EU' && /^MIS3E(?:\b|[A-Z0-9])/i.test(series?.trim() ?? '');
}

export const defaultTyreThreshold = 2.34;
const tyreFields = [
	'frontLeftTyrePressure',
	'frontRightTyrePressure',
	'rearLeftTyrePressure',
	'rearRightTyrePressure',
] as const;
export type TyreField = (typeof tyreFields)[number];

/**
 * Accept a finite, reasonable user threshold in bar; do not silently coerce input.
 *
 * @param value Candidate threshold.
 */
export function validTyreThreshold(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0.1 && value <= 8;
}

/**
 * Calculate the warning from raw values in 0.04 bar steps, not rounded status strings.
 *
 * @param fields Raw status values.
 * @param threshold Threshold in bar.
 * @param series Vehicle series.
 */
export function tyrePressureWarning(
	fields: Record<string, number | undefined>,
	threshold: number,
	series?: string,
): { low: boolean | null; wheels: TyreField[] | null } {
	const readings = tyreFields.flatMap(field => {
		const raw = fields[field];
		return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 200 ? [[field, raw] as const] : [];
	});
	if (
		!readings.length ||
		readings.every(([, value]) => value === 0) ||
		(/^EP21/i.test(series ?? '') && readings.length === 4 && readings.every(([, value]) => value === 55))
	) {
		return { low: null, wheels: null };
	}
	const wheels = readings
		.filter(([, pressure]) => Math.round(pressure * 4) / 100 < threshold)
		.map(([field]) => field);
	const low = wheels.length > 0 ? true : readings.length === 4 ? false : null;
	return { low, wheels: low === null ? null : wheels };
}

/** Tracks a locally accepted ventilation request, without asserting physical position. */
export interface VentilationObservation {
	/** Time of accepted ventilation request, epoch milliseconds. */
	requestedAt: number;
	/** Whether a newer status observed an open window. */
	sawOpen: boolean;
}

/**
 * Only after observing open windows after a command may a later all-closed reading clear the request.
 *
 * @param observation Last command-derived observation.
 * @param fields Raw vehicle status.
 * @param statusTime Vehicle status timestamp in seconds.
 */
export function observeVentilation(
	observation: VentilationObservation,
	fields: Record<string, number | undefined>,
	statusTime: number | undefined,
): VentilationObservation | null {
	if (statusTime === undefined || statusTime * 1000 <= observation.requestedAt) {
		return observation;
	}
	const windowValues = ['driverWindow', 'passengerWindow', 'rearLeftWindow', 'rearRightWindow'].map(
		field => fields[field],
	);
	if (windowValues.includes(1)) {
		return { ...observation, sawOpen: true };
	}
	return observation.sawOpen && windowValues.every(value => value === 0) ? null : observation;
}
