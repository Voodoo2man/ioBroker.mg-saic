import type { SaicVehicleStatus } from './saic-client';

// Model mappings verified against townsmcp/mg-saic-ha a7a76a8, const.py and climate.py.
export type ClimateMode = 'off' | 'cool' | 'heat' | 'heat_cool' | 'fan_only' | 'defrost' | 'on_local' | 'unknown';
export type ClimateControl =
	| 'climateMode'
	| 'airConditioning'
	| 'frontDefrostSwitch'
	| 'rearDefrostSwitch'
	| 'steeringHeatSwitch'
	| 'frontLeftSeatSwitch'
	| 'frontRightSeatSwitch'
	| 'rearLeftSeatSwitch'
	| 'rearRightSeatSwitch';
export type ClimateWireAction =
	| { kind: 'climate'; mode: number; temperatureIndex: number; ac: boolean }
	| { kind: 'climateStop' }
	| { kind: 'rearDefrost'; enabled: boolean }
	| { kind: 'steering'; enabled: boolean }
	| { kind: 'frontSeats'; left: number; right: number }
	| { kind: 'frontSeat'; side: 'left' | 'right'; level: number }
	| { kind: 'rearSeat'; side: 'left' | 'right'; enabled: boolean };

/** Verified model family (EU only for new remote commands). */
export function climateProfile(series?: string): string | undefined {
	return ['P12L', 'ZP22', 'ZS32', 'EH32', 'AH4EM', 'MIS3E', 'MZS3E', 'EC32', 'IS31P', 'AS33P', 'S12L', 'EP21'].find(
		prefix => series?.trim().toUpperCase().startsWith(prefix),
	);
}

/** Decode only evidenced modes. An ambiguous heat/cool byte is not interpreted as a known direction. */
export function decodeClimateMode(raw: unknown, series?: string): ClimateMode | null {
	if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > 254) {
		return null;
	}
	if (raw === 0) {
		return 'off';
	}
	if (raw === 6) {
		return 'on_local';
	}
	const profile = climateProfile(series);
	if (profile && !['ZP22', 'ZS32'].includes(profile) && raw === 5) {
		return 'defrost';
	}
	if (['EH32', 'EC32'].includes(profile ?? '')) {
		// HA labels 4 fan-only by elimination; its source explicitly says it is unconfirmed.
		return raw === 2 ? 'heat' : raw === 3 ? 'cool' : 'unknown';
	}
	if (['P12L', 'AH4EM', 'MIS3E', 'EP21'].includes(profile ?? '')) {
		return raw === 1
			? 'fan_only'
			: raw === 2
				? 'heat_cool'
				: raw === 3
					? 'cool'
					: raw === 4 && profile === 'MIS3E'
						? 'heat'
						: 'unknown';
	}
	if (['MZS3E', 'IS31P'].includes(profile ?? '')) {
		return raw === 1 ? 'fan_only' : raw === 2 || raw === 3 ? 'cool' : raw === 4 ? 'heat' : 'unknown';
	}
	if (['ZP22', 'ZS32', 'AS33P'].includes(profile ?? '') && raw === 2) {
		return 'heat_cool';
	}
	if (profile === 'S12L') {
		return raw === 2 ? 'fan_only' : raw === 3 ? 'cool' : 'unknown';
	}
	return 'unknown';
}

/** Valid seat telemetry, not a feature bit; zero cannot prove rear seat hardware exists. */
export function seatLevel(raw: unknown): number | null {
	return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 3 ? raw : null;
}

function bool(raw: unknown): boolean | null {
	return raw === 0 ? false : raw === 1 ? true : null;
}

export function batteryHeatingStatus(raw: unknown): boolean | null {
	return raw === 1 ? true : raw === 0 || raw === 2 ? false : null;
}

export const climateControlKeys: readonly ClimateControl[] = [
	'climateMode',
	'airConditioning',
	'frontDefrostSwitch',
	'rearDefrostSwitch',
	'steeringHeatSwitch',
	'frontLeftSeatSwitch',
	'frontRightSeatSwitch',
	'rearLeftSeatSwitch',
	'rearRightSeatSwitch',
];

export function climateControlFeedback(
	key: ClimateControl,
	status: SaicVehicleStatus,
	series?: string,
): ClimateMode | boolean | null {
	const raw = status.basicVehicleStatus;
	const mode = decodeClimateMode(raw.remoteClimateStatus, series);
	if (key === 'climateMode') {
		return mode;
	}
	if (key === 'airConditioning') {
		return mode === null || mode === 'unknown' || mode === 'on_local'
			? null
			: mode !== 'off' && mode !== 'fan_only' && mode !== 'defrost';
	}
	if (key === 'frontDefrostSwitch') {
		return mode === null || mode === 'unknown' || mode === 'on_local' ? null : mode === 'defrost';
	}
	if (key === 'rearDefrostSwitch') {
		return bool(raw.rmtHtdRrWndSt);
	}
	const field =
		key === 'steeringHeatSwitch'
			? 'steeringHeatLevel'
			: key === 'frontLeftSeatSwitch'
				? 'frontLeftSeatHeatLevel'
				: key === 'frontRightSeatSwitch'
					? 'frontRightSeatHeatLevel'
					: key === 'rearLeftSeatSwitch'
						? 'secondRowLeftSeatHeatLevel'
						: 'secondRowRightSeatHeatLevel';
	const level = seatLevel(raw[field]);
	return level === null ? null : level > 0;
}

/** New commands only on EU models with observed profile and telemetry. */
export function supportsClimateControl(
	key: ClimateControl,
	status: SaicVehicleStatus,
	series?: string,
	region?: string,
	previouslyProven = false,
): boolean {
	const profile = climateProfile(series);
	if (region !== 'EU' || !['EH32', 'MIS3E'].includes(profile ?? '')) {
		return false;
	}
	const feedback = climateControlFeedback(key, status, series);
	if (key === 'steeringHeatSwitch' || key === 'rearLeftSeatSwitch' || key === 'rearRightSeatSwitch') {
		// Independent commands captured on MGS6. Zero is also returned on cars without the option.
		return profile === 'MIS3E' && (feedback === true || previouslyProven);
	}
	if (key === 'frontLeftSeatSwitch' || key === 'frontRightSeatSwitch') {
		return profile === 'MIS3E'
			? feedback !== null
			: seatLevel(status.basicVehicleStatus.frontLeftSeatHeatLevel) !== null &&
					seatLevel(status.basicVehicleStatus.frontRightSeatHeatLevel) !== null;
	}
	return feedback !== null && feedback !== 'unknown';
}

/** Convert a setpoint using the explicitly observed per-model temperature scale. */
export function climateTargetIndex(series: string | undefined, target: unknown): number | undefined {
	if (typeof target !== 'number' || !Number.isInteger(target)) {
		return;
	}
	const profile = climateProfile(series);
	if (profile === 'EH32' && target >= 17 && target <= 31) {
		return target - 14;
	}
	if (profile === 'MIS3E') {
		if (target === 16) {
			return 1;
		}
		if (target >= 17 && target <= 28) {
			return target - 14;
		}
	}
}

export function climateModes(series?: string): Record<string, string> {
	return climateProfile(series) === 'MIS3E'
		? { off: 'Off', heat_cool: 'Automatic', fan_only: 'Ventilation' }
		: { off: 'Off', cool: 'Cooling', heat: 'Heating' };
}

/** Resolve a user request to the exact evidenced wire parameters, preserving other seats. */
export function resolveClimateAction(
	key: ClimateControl,
	requested: unknown,
	status: SaicVehicleStatus,
	series: string | undefined,
	temperatureIndex?: number,
): ClimateWireAction | undefined {
	const profile = climateProfile(series);
	if (!['EH32', 'MIS3E'].includes(profile ?? '')) {
		return;
	}
	const actual = decodeClimateMode(status.basicVehicleStatus.remoteClimateStatus, series);
	if (key === 'climateMode' || key === 'airConditioning' || key === 'frontDefrostSwitch') {
		// Don't override local dashboard control or send a defrost request when HVAC is running.
		if (actual === 'on_local' || actual === 'unknown' || actual === null) {
			return;
		}
		if (key !== 'climateMode' && typeof requested !== 'boolean') {
			return;
		}
		const mode =
			key === 'climateMode'
				? requested
				: key === 'frontDefrostSwitch'
					? requested
						? 'defrost'
						: 'off'
					: requested
						? profile === 'MIS3E'
							? 'heat_cool'
							: 'cool'
						: 'off';
		if (mode === 'off') {
			if (key === 'airConditioning' && climateControlFeedback(key, status, series) !== true) {
				return;
			}
			if (key === 'frontDefrostSwitch' && actual !== 'defrost') {
				return;
			}
			return { kind: 'climateStop' };
		}
		if (mode === 'defrost' && key === 'frontDefrostSwitch' && actual === 'off') {
			return { kind: 'climate', mode: 5, temperatureIndex: 8, ac: profile !== 'MIS3E' };
		}
		if (mode === 'heat' && profile === 'EH32') {
			return { kind: 'climate', mode: 2, temperatureIndex: 19, ac: false };
		}
		if (
			typeof temperatureIndex !== 'number' ||
			!Number.isInteger(temperatureIndex) ||
			temperatureIndex < 1 ||
			temperatureIndex > 19
		) {
			return;
		}
		if (profile === 'MIS3E') {
			if (mode === 'heat_cool') {
				return { kind: 'climate', mode: 2, temperatureIndex, ac: false };
			}
			if (mode === 'fan_only') {
				return { kind: 'climate', mode: 1, temperatureIndex, ac: true };
			}
		} else {
			if (mode === 'cool') {
				return { kind: 'climate', mode: 3, temperatureIndex, ac: true };
			}
		}
		return;
	}
	if (typeof requested !== 'boolean') {
		return;
	}
	if (key === 'rearDefrostSwitch') {
		return { kind: 'rearDefrost', enabled: requested };
	}
	if (key === 'steeringHeatSwitch' && profile === 'MIS3E') {
		return { kind: 'steering', enabled: requested };
	}
	if ((key === 'rearLeftSeatSwitch' || key === 'rearRightSeatSwitch') && profile === 'MIS3E') {
		return { kind: 'rearSeat', side: key === 'rearLeftSeatSwitch' ? 'left' : 'right', enabled: requested };
	}
	if (key === 'frontLeftSeatSwitch' || key === 'frontRightSeatSwitch') {
		const left = seatLevel(status.basicVehicleStatus.frontLeftSeatHeatLevel);
		const right = seatLevel(status.basicVehicleStatus.frontRightSeatHeatLevel);
		if (profile === 'MIS3E') {
			const level = key === 'frontLeftSeatSwitch' ? left : right;
			if (level === null) {
				return;
			}
			return {
				kind: 'frontSeat',
				side: key === 'frontLeftSeatSwitch' ? 'left' : 'right',
				level: requested ? Math.max(1, level) : 0,
			};
		}
		if (left === null || right === null) {
			return;
		}
		const selected = key === 'frontLeftSeatSwitch' ? left : right;
		const level = requested ? Math.max(1, selected) : 0;
		return {
			kind: 'frontSeats',
			left: key === 'frontLeftSeatSwitch' ? level : left,
			right: key === 'frontRightSeatSwitch' ? level : right,
		};
	}
}
