import { isVehicleStatusTimestampValid } from './saic-client';

export type VehiclePollingState =
	| 'unknown'
	| 'active'
	| 'driving'
	| 'charging'
	| 'afterShutdown'
	| 'parked'
	| 'unreachable';

export type VehiclePollingSource = 'live' | 'cache' | 'event' | 'unknown';

export interface VehicleActivityEvidence {
	now: number;
	statusTime?: number;
	previousStatusTime?: number;
	powerMode?: number;
	speed?: number;
	previousState: VehiclePollingState;
	previousActivityAt?: number;
	previousAfterShutdownUntil?: number;
	activeIntervalSeconds: number;
	afterShutdownGraceSeconds: number;
}

export interface VehicleActivityResult {
	state: VehiclePollingState;
	lastActivity?: number;
	afterShutdownUntil?: number;
	statusTimeAdvanced: boolean;
}

const MAX_ACTIVITY_EVIDENCE_MS = 15 * 60_000;
const MIN_ACTIVITY_EVIDENCE_MS = 60_000;
const ACTIVE_POWER_MODES = new Set([2, 3]);

/**
 * Reject unstamped or invalid snapshots once a timestamped baseline exists.
 *
 * @param statusTime
 * @param previousStatusTime
 * @param now
 */
export function isPowerSavingStatusNotOlder(
	statusTime: number | undefined,
	previousStatusTime: number | undefined,
	now: number,
): boolean {
	if (statusTime === undefined) {
		return previousStatusTime === undefined;
	}
	return (
		Number.isFinite(statusTime) &&
		isVehicleStatusTimestampValid(statusTime, now) &&
		(previousStatusTime === undefined || statusTime >= previousStatusTime)
	);
}

/**
 * Derive a conservative polling state only from a new, recent vehicle timestamp.
 * Cached HTTP success or the SAIC online flag alone is not activity evidence.
 *
 * @param evidence Timestamped status fields and the previous in-memory state.
 */
export function deriveVehicleActivity(evidence: VehicleActivityEvidence): VehicleActivityResult {
	const previousActivityAt = evidence.previousActivityAt;
	const previousAfterShutdownUntil = evidence.previousAfterShutdownUntil;
	const statusTimeMs =
		typeof evidence.statusTime === 'number' && Number.isFinite(evidence.statusTime)
			? evidence.statusTime * 1000
			: undefined;
	const maxEvidenceAgeMs = Math.min(
		MAX_ACTIVITY_EVIDENCE_MS,
		Math.max(MIN_ACTIVITY_EVIDENCE_MS, evidence.activeIntervalSeconds * 2_000),
	);
	const timestampIsRecent =
		statusTimeMs !== undefined &&
		statusTimeMs <= evidence.now &&
		isVehicleStatusTimestampValid(evidence.statusTime, evidence.now) &&
		evidence.now - statusTimeMs <= maxEvidenceAgeMs;
	const statusTimeAdvanced =
		timestampIsRecent &&
		evidence.previousStatusTime !== undefined &&
		evidence.statusTime! > evidence.previousStatusTime;

	if (!statusTimeAdvanced) {
		if (
			(evidence.previousState === 'active' ||
				evidence.previousState === 'driving' ||
				evidence.previousState === 'charging') &&
			previousActivityAt !== undefined &&
			evidence.now - previousActivityAt <= maxEvidenceAgeMs
		) {
			return {
				state: evidence.previousState,
				lastActivity: previousActivityAt,
				afterShutdownUntil: previousAfterShutdownUntil,
				statusTimeAdvanced: false,
			};
		}
		if (evidence.previousState === 'afterShutdown' && previousAfterShutdownUntil !== undefined) {
			if (evidence.now <= previousAfterShutdownUntil) {
				return {
					state: 'afterShutdown',
					lastActivity: previousActivityAt,
					afterShutdownUntil: previousAfterShutdownUntil,
					statusTimeAdvanced: false,
				};
			}
			return {
				state: 'parked',
				lastActivity: previousActivityAt,
				statusTimeAdvanced: false,
			};
		}
		return {
			state:
				evidence.previousState === 'parked'
					? 'parked'
					: evidence.previousState === 'unreachable'
						? 'unreachable'
						: 'unknown',
			lastActivity: previousActivityAt,
			statusTimeAdvanced: false,
		};
	}

	const lastActivity = statusTimeMs;
	if (typeof evidence.powerMode !== 'number' || !Number.isInteger(evidence.powerMode)) {
		return { state: 'unknown', lastActivity: previousActivityAt, statusTimeAdvanced: true };
	}
	if (ACTIVE_POWER_MODES.has(evidence.powerMode)) {
		return {
			state:
				typeof evidence.speed === 'number' && Number.isFinite(evidence.speed) && evidence.speed > 0
					? 'driving'
					: 'active',
			lastActivity,
			statusTimeAdvanced: true,
		};
	}
	if (evidence.powerMode !== 0) {
		return { state: 'unknown', lastActivity: previousActivityAt, statusTimeAdvanced: true };
	}

	const wasActive =
		evidence.previousState === 'active' ||
		evidence.previousState === 'driving' ||
		evidence.previousState === 'charging';
	const afterShutdownUntil = statusTimeMs + evidence.afterShutdownGraceSeconds * 1000;
	if (wasActive && evidence.afterShutdownGraceSeconds > 0 && afterShutdownUntil > evidence.now) {
		return {
			state: 'afterShutdown',
			lastActivity: previousActivityAt,
			afterShutdownUntil,
			statusTimeAdvanced: true,
		};
	}
	return { state: 'parked', lastActivity: previousActivityAt, statusTimeAdvanced: true };
}

export interface LivePollingDecision {
	allowed: boolean;
	reason: 'active' | 'charging' | 'afterShutdown' | 'parkedInterval' | 'backoff' | 'parkedDisabled' | 'staleEvidence';
	intervalSeconds: number;
}

/**
 * Decide whether an automatic live cycle is permitted. Call this gate before
 * both live-status and charging-management requests.
 *
 * @param state Current per-vehicle state.
 * @param now Current epoch time in milliseconds.
 * @param dueAt Scheduled time for the next live cycle, if any.
 * @param backoffUntil Earliest time allowed after consecutive request failures.
 * @param settings Effective mode-specific intervals.
 * @param settings.activeIntervalSeconds
 * @param settings.afterShutdownIntervalSeconds
 * @param settings.afterShutdownUntil
 * @param settings.parkedIntervalMinutes
 */
export function decideAutomaticLivePolling(
	state: VehiclePollingState,
	now: number,
	dueAt: number | undefined,
	backoffUntil: number | undefined,
	settings: {
		activeIntervalSeconds: number;
		afterShutdownIntervalSeconds: number;
		afterShutdownUntil?: number;
		parkedIntervalMinutes: number;
	},
): LivePollingDecision {
	if (backoffUntil !== undefined && now < backoffUntil) {
		return { allowed: false, reason: 'backoff', intervalSeconds: 0 };
	}
	if (dueAt === undefined || now < dueAt) {
		if (
			(state === 'unknown' || state === 'parked' || state === 'unreachable') &&
			settings.parkedIntervalMinutes === 0
		) {
			return { allowed: false, reason: 'parkedDisabled', intervalSeconds: 0 };
		}
		return { allowed: false, reason: 'staleEvidence', intervalSeconds: 0 };
	}
	if (state === 'active' || state === 'driving' || state === 'charging') {
		return {
			allowed: true,
			reason: state === 'charging' ? 'charging' : 'active',
			intervalSeconds: settings.activeIntervalSeconds,
		};
	}
	if (state === 'afterShutdown') {
		if (settings.afterShutdownUntil !== undefined && now <= settings.afterShutdownUntil) {
			return { allowed: true, reason: 'afterShutdown', intervalSeconds: settings.afterShutdownIntervalSeconds };
		}
		return { allowed: false, reason: 'staleEvidence', intervalSeconds: 0 };
	}
	if (settings.parkedIntervalMinutes > 0) {
		return { allowed: true, reason: 'parkedInterval', intervalSeconds: settings.parkedIntervalMinutes * 60 };
	}
	return { allowed: false, reason: 'parkedDisabled', intervalSeconds: 0 };
}

/**
 * Return a bounded per-vehicle live-request backoff in milliseconds.
 *
 * @param consecutiveFailures
 */
export function calculateLiveBackoffMs(consecutiveFailures: number): number {
	if (!Number.isInteger(consecutiveFailures) || consecutiveFailures <= 0) {
		return 0;
	}
	return Math.min(60 * 60_000, 5 * 60_000 * 2 ** (consecutiveFailures - 1));
}
