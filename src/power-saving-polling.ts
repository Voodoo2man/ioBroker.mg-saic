import {
	calculateLiveBackoffMs,
	decideAutomaticLivePolling,
	deriveVehicleActivity,
	type VehiclePollingSource,
	type VehiclePollingState,
} from './vehicle-polling-policy';
import { SaicHttpError, type SaicApiClient, type SaicLoginOptions, type SaicVehicleStatus } from './saic-client';

const AFTER_SHUTDOWN_SCHEDULING_CUSHION_MS = 1_000;

export interface PowerSavingPollingSettings {
	cacheIntervalSeconds: number;
	activeIntervalSeconds: number;
	afterShutdownIntervalSeconds: number;
	afterShutdownGraceSeconds: number;
	parkedIntervalMinutes: number;
}

export interface VehiclePollingProgress {
	vin: string;
	state: VehiclePollingState;
	source: VehiclePollingSource;
	stateSince: number;
	statusTime?: number;
	lastActivity?: number;
	afterShutdownUntil?: number;
	nextCacheAt: number;
	nextLiveAt?: number;
	lastLiveAttempt?: number;
	lastLiveUpdate?: number;
	lastCacheUpdate?: number;
	lastChargingUpdate?: number;
	lastLiveReason?: string;
	lastSkipReason?: string;
	liveRequestsToday: number;
	chargingRequestsToday: number;
	cacheRequestsToday: number;
	consecutiveFailures: number;
	backoffUntil?: number;
	counterDate?: string;
}

export interface PowerSavingRequestPlan {
	manualRefresh: boolean;
	commandRefresh: boolean;
	liveAllowed: boolean;
	liveReason: string;
}

export interface PowerSavingRequestCallbacks<TStatus> {
	beforeRequests?: () => void | Promise<void>;
	requestCharging?: () => void | Promise<void>;
	onChargingError?: (error: unknown) => void | Promise<void>;
	requestLive: () => TStatus | Promise<TStatus>;
}

export interface PowerSavingRequestResult<TStatus> {
	liveStarted: boolean;
	chargingStarted: boolean;
	status?: TStatus;
}

/** Run only the live and charging requests allowed by one vehicle's power-saving decision. */
export async function executePowerSavingRequestCycle<TStatus>(
	plan: PowerSavingRequestPlan,
	callbacks: PowerSavingRequestCallbacks<TStatus>,
): Promise<PowerSavingRequestResult<TStatus>> {
	if (!plan.manualRefresh && !plan.commandRefresh && !plan.liveAllowed) {
		return { liveStarted: false, chargingStarted: false };
	}

	await callbacks.beforeRequests?.();
	const chargingStarted =
		(plan.manualRefresh ||
			(!plan.commandRefresh && (plan.liveReason === 'active' || plan.liveReason === 'charging'))) &&
		callbacks.requestCharging !== undefined;
	if (chargingStarted && callbacks.requestCharging) {
		try {
			await callbacks.requestCharging();
		} catch (error) {
			await callbacks.onChargingError?.(error);
		}
	}
	return { liveStarted: true, chargingStarted, status: await callbacks.requestLive() };
}

export interface PowerSavingLiveStatusRequest {
	client: Pick<SaicApiClient, 'getVehicleStatus'>;
	loginOptions: SaicLoginOptions;
	accessToken: () => string;
	vin: string;
	signal: AbortSignal;
	maxAttempts: number;
	canStartAttempt: () => boolean;
	authenticate: () => Promise<void>;
	onAttempt?: (attempt: number) => void | Promise<void>;
	onAttemptStarted?: (attempt: number) => void;
}

/** Run a bounded live-status request and recover at most once from an authorization failure. */
export async function requestPowerSavingLiveStatus(options: PowerSavingLiveStatusRequest): Promise<SaicVehicleStatus> {
	let attemptsStarted = 0;
	const requestOptions = {
		maxAttempts: options.maxAttempts,
		canStartAttempt: options.canStartAttempt,
		onAttempt: options.onAttempt,
		onAttemptStarted: (attempt: number) => {
			attemptsStarted += 1;
			options.onAttemptStarted?.(attempt);
		},
	};
	try {
		return await options.client.getVehicleStatus(
			options.loginOptions,
			options.accessToken(),
			options.vin,
			options.signal,
			requestOptions,
		);
	} catch (error) {
		if (
			error instanceof SaicHttpError &&
			(error.status === 401 || error.status === 403) &&
			options.canStartAttempt()
		) {
			await options.authenticate();
			const remainingAttempts = Math.max(0, options.maxAttempts - attemptsStarted);
			if (remainingAttempts > 0) {
				return options.client.getVehicleStatus(
					options.loginOptions,
					options.accessToken(),
					options.vin,
					options.signal,
					{ ...requestOptions, maxAttempts: remainingAttempts },
				);
			}
		}
		throw error;
	}
}

/** Owns per-vehicle cache/live scheduling for the optional power-saving mode. */
export class PowerSavingPollingCoordinator {
	private readonly vehicles = new Map<string, VehiclePollingProgress>();

	/**
	 * Get current per-vehicle scheduling and diagnostic state.
	 *
	 * @param vin
	 */
	public get(vin: string): VehiclePollingProgress | undefined {
		return this.vehicles.get(vin);
	}

	/**
	 * Initialize a vehicle without restoring an old active state across adapter restarts.
	 *
	 * @param vin
	 * @param now
	 * @param settings
	 * @param previousStatusTime
	 */
	public initialize(
		vin: string,
		now: number,
		settings: PowerSavingPollingSettings,
		previousStatusTime?: number,
	): VehiclePollingProgress {
		const progress: VehiclePollingProgress = {
			vin,
			state: 'unknown',
			source: 'unknown',
			stateSince: now,
			statusTime: previousStatusTime,
			nextCacheAt: now,
			nextLiveAt: settings.parkedIntervalMinutes > 0 ? now + settings.parkedIntervalMinutes * 60_000 : undefined,
			liveRequestsToday: 0,
			chargingRequestsToday: 0,
			cacheRequestsToday: 0,
			consecutiveFailures: 0,
		};
		this.vehicles.set(vin, progress);
		return progress;
	}

	/**
	 * Mark the start of one logical cache request.
	 *
	 * @param vin
	 */
	public markCacheAttempt(vin: string): void {
		this.require(vin).cacheRequestsToday += 1;
	}

	/**
	 * Restore request counts only when their persisted UTC date is still today.
	 *
	 * @param vin
	 * @param date
	 * @param values
	 * @param values.live
	 * @param values.charging
	 * @param values.cache
	 * @param today
	 */
	public restoreDailyCounters(
		vin: string,
		date: string,
		values: { live: number; charging: number; cache: number },
		today: string,
	): void {
		const progress = this.require(vin);
		progress.counterDate = today;
		if (date !== today) {
			return;
		}
		progress.liveRequestsToday = values.live;
		progress.chargingRequestsToday = values.charging;
		progress.cacheRequestsToday = values.cache;
	}

	/**
	 * Reset UTC request counters after a date boundary.
	 *
	 * @param vin
	 * @param today
	 */
	public resetDailyCounters(vin: string, today: string): void {
		const progress = this.require(vin);
		if (progress.counterDate === today) {
			return;
		}
		progress.counterDate = today;
		progress.liveRequestsToday = 0;
		progress.chargingRequestsToday = 0;
		progress.cacheRequestsToday = 0;
	}

	/**
	 * Expire old positive activity evidence even when a cache request fails.
	 *
	 * @param vin
	 * @param now
	 * @param settings
	 */
	public expireEvidence(vin: string, now: number, settings: PowerSavingPollingSettings): void {
		const progress = this.require(vin);
		const result = deriveVehicleActivity({
			now,
			statusTime: progress.statusTime,
			previousStatusTime: progress.statusTime,
			previousState: progress.state,
			previousActivityAt: progress.lastActivity,
			previousAfterShutdownUntil: progress.afterShutdownUntil,
			activeIntervalSeconds: settings.activeIntervalSeconds,
			afterShutdownGraceSeconds: settings.afterShutdownGraceSeconds,
		});
		if (result.state !== progress.state) {
			this.setState(progress, result.state, 'unknown', now);
			progress.afterShutdownUntil = result.afterShutdownUntil;
			const intervalSeconds = this.intervalFor(progress, settings);
			progress.nextLiveAt = this.scheduleNextLiveAt(progress, now, intervalSeconds);
		}
	}

	/**
	 * Record the successful completion time of a cache request.
	 *
	 * @param vin
	 * @param now
	 */
	public recordCacheFetchSuccess(vin: string, now: number): void {
		this.require(vin).lastCacheUpdate = now;
	}

	/**
	 * Record a successful cache response and derive activity only from fresh advancing timestamps.
	 *
	 * @param vin
	 * @param status
	 * @param now
	 * @param settings
	 */
	public recordCacheStatus(
		vin: string,
		status: SaicVehicleStatus,
		now: number,
		settings: PowerSavingPollingSettings,
	): VehiclePollingProgress {
		return this.recordStatus(vin, status, 'cache', now, settings);
	}

	/**
	 * Mark a newly initiated live request and its reason.
	 *
	 * @param vin
	 * @param now
	 * @param reason
	 */
	public markLiveAttempt(vin: string, now: number, reason: string): void {
		const progress = this.require(vin);
		progress.lastLiveAttempt = now;
		progress.lastLiveReason = reason;
		progress.liveRequestsToday += 1;
	}

	/**
	 * Mark a successful logical charging-management request.
	 *
	 * @param vin
	 */
	public markChargingAttempt(vin: string): void {
		this.require(vin).chargingRequestsToday += 1;
	}

	/**
	 * Record successful charging data retrieval.
	 *
	 * @param vin
	 * @param now
	 */
	public recordChargingSuccess(vin: string, now: number): void {
		this.require(vin).lastChargingUpdate = now;
	}

	/**
	 * Record a successful live response and clear its failure backoff.
	 *
	 * @param vin
	 * @param status
	 * @param now
	 * @param settings
	 */
	public recordLiveStatus(
		vin: string,
		status: SaicVehicleStatus,
		now: number,
		settings: PowerSavingPollingSettings,
	): VehiclePollingProgress {
		const progress = this.recordStatus(vin, status, 'live', now, settings);
		progress.lastLiveUpdate = now;
		progress.consecutiveFailures = 0;
		progress.backoffUntil = undefined;
		return progress;
	}

	/**
	 * Record a failed live cycle and exponential backoff.
	 *
	 * @param vin
	 * @param now
	 * @param settings
	 */
	public recordLiveFailure(vin: string, now: number, settings: PowerSavingPollingSettings): VehiclePollingProgress {
		const progress = this.require(vin);
		progress.consecutiveFailures += 1;
		progress.backoffUntil = now + calculateLiveBackoffMs(progress.consecutiveFailures);
		this.setState(progress, 'unreachable', 'unknown', now);
		const parkedIntervalMs = settings.parkedIntervalMinutes * 60_000;
		progress.nextLiveAt = parkedIntervalMs > 0 ? now + parkedIntervalMs : undefined;
		progress.lastSkipReason = 'backoff';
		return progress;
	}

	/**
	 * Check whether a scheduled automatic live request is currently allowed.
	 *
	 * @param vin
	 * @param now
	 * @param settings
	 */
	public decideLive(
		vin: string,
		now: number,
		settings: PowerSavingPollingSettings,
	): ReturnType<typeof decideAutomaticLivePolling> {
		const progress = this.require(vin);
		const decision = decideAutomaticLivePolling(progress.state, now, progress.nextLiveAt, progress.backoffUntil, {
			activeIntervalSeconds: settings.activeIntervalSeconds,
			afterShutdownIntervalSeconds: settings.afterShutdownIntervalSeconds,
			afterShutdownUntil: progress.afterShutdownUntil,
			parkedIntervalMinutes: settings.parkedIntervalMinutes,
		});
		progress.lastSkipReason = decision.allowed ? undefined : decision.reason;
		return decision;
	}

	/**
	 * Recalculate per-vehicle due times after runtime interval changes.
	 *
	 * @param vin
	 * @param now
	 * @param settings
	 */
	public reschedule(vin: string, now: number, settings: PowerSavingPollingSettings): void {
		const progress = this.require(vin);
		progress.nextCacheAt = now + settings.cacheIntervalSeconds * 1000;
		const intervalSeconds = this.intervalFor(progress, settings);
		progress.nextLiveAt = this.scheduleNextLiveAt(progress, now, intervalSeconds);
	}

	/** Schedule cache and eligible live work after a completed cycle. */
	public nextDueAt(): number | undefined {
		let nextDue: number | undefined;
		for (const progress of this.vehicles.values()) {
			const cacheDue = progress.nextCacheAt;
			const liveDue = progress.nextLiveAt;
			const effectiveLiveDue =
				liveDue === undefined
					? undefined
					: Math.max(liveDue, progress.backoffUntil ?? Number.NEGATIVE_INFINITY);
			const vehicleDue = [cacheDue, effectiveLiveDue].filter((value): value is number => value !== undefined);
			for (const dueAt of vehicleDue) {
				if (nextDue === undefined || dueAt < nextDue) {
					nextDue = dueAt;
				}
			}
		}
		return nextDue;
	}

	/**
	 * Mark cache work complete and schedule its next interval from actual completion.
	 *
	 * @param vin
	 * @param completedAt
	 * @param settings
	 */
	public finishCacheCycle(vin: string, completedAt: number, settings: PowerSavingPollingSettings): void {
		this.require(vin).nextCacheAt = completedAt + settings.cacheIntervalSeconds * 1000;
	}

	/**
	 * Schedule the next eligible live cycle from the actual completion time.
	 *
	 * @param vin
	 * @param completedAt
	 * @param settings
	 */
	public finishLiveCycle(vin: string, completedAt: number, settings: PowerSavingPollingSettings): void {
		const progress = this.require(vin);
		if (
			progress.state === 'afterShutdown' &&
			progress.afterShutdownUntil !== undefined &&
			completedAt >= progress.afterShutdownUntil - AFTER_SHUTDOWN_SCHEDULING_CUSHION_MS
		) {
			progress.nextLiveAt = undefined;
			return;
		}
		const intervalSeconds = this.intervalFor(progress, settings);
		progress.nextLiveAt = this.scheduleNextLiveAt(progress, completedAt, intervalSeconds);
	}

	/**
	 * Calculate the age of the last accepted vehicle snapshot, in seconds.
	 *
	 * @param vin
	 * @param now
	 */
	public dataAgeSeconds(vin: string, now: number): number | undefined {
		const statusTime = this.require(vin).statusTime;
		if (statusTime === undefined) {
			return undefined;
		}
		return Math.max(0, Math.floor((now - statusTime * 1000) / 1000));
	}

	private recordStatus(
		vin: string,
		status: SaicVehicleStatus,
		source: VehiclePollingSource,
		now: number,
		settings: PowerSavingPollingSettings,
	): VehiclePollingProgress {
		const progress = this.require(vin);
		const activity = deriveVehicleActivity({
			now,
			statusTime: status.statusTime,
			previousStatusTime: progress.statusTime,
			powerMode: status.basicVehicleStatus.powerMode,
			speed: status.basicVehicleStatus.speed,
			previousState: progress.state,
			previousActivityAt: progress.lastActivity,
			previousAfterShutdownUntil: progress.afterShutdownUntil,
			activeIntervalSeconds: settings.activeIntervalSeconds,
			afterShutdownGraceSeconds: settings.afterShutdownGraceSeconds,
		});
		if (typeof status.statusTime === 'number' && Number.isFinite(status.statusTime)) {
			progress.statusTime = Math.max(progress.statusTime ?? Number.NEGATIVE_INFINITY, status.statusTime);
		}
		if (activity.statusTimeAdvanced) {
			const stateChanged = activity.state !== progress.state;
			this.setState(progress, activity.state, source, now);
			progress.lastActivity = activity.lastActivity;
			progress.afterShutdownUntil = activity.afterShutdownUntil;
			if (stateChanged || progress.nextLiveAt === undefined) {
				const intervalSeconds = this.intervalFor(progress, settings);
				progress.nextLiveAt = this.scheduleNextLiveAt(progress, now, intervalSeconds);
			}
		} else if (activity.state !== progress.state) {
			this.setState(progress, activity.state, source, now);
			progress.afterShutdownUntil = activity.afterShutdownUntil;
			progress.nextLiveAt = this.scheduleNextLiveAt(progress, now, this.intervalFor(progress, settings));
		}
		progress.source = source;
		progress.lastCacheUpdate = source === 'cache' ? now : progress.lastCacheUpdate;
		return progress;
	}

	private scheduleNextLiveAt(
		progress: VehiclePollingProgress,
		now: number,
		intervalSeconds: number,
	): number | undefined {
		if (intervalSeconds <= 0) {
			return undefined;
		}
		const intervalDueAt = now + intervalSeconds * 1000;
		if (progress.state !== 'afterShutdown' || progress.afterShutdownUntil === undefined) {
			return intervalDueAt;
		}
		const graceDueAt = Math.max(now, progress.afterShutdownUntil - AFTER_SHUTDOWN_SCHEDULING_CUSHION_MS);
		return Math.min(intervalDueAt, graceDueAt);
	}

	private intervalFor(progress: VehiclePollingProgress, settings: PowerSavingPollingSettings): number {
		if (progress.state === 'active' || progress.state === 'driving' || progress.state === 'charging') {
			return settings.activeIntervalSeconds;
		}
		if (progress.state === 'afterShutdown') {
			return settings.afterShutdownGraceSeconds > 0 ? settings.afterShutdownIntervalSeconds : 0;
		}
		return settings.parkedIntervalMinutes * 60;
	}

	private setState(
		progress: VehiclePollingProgress,
		state: VehiclePollingState,
		source: VehiclePollingSource,
		now: number,
	): void {
		if (progress.state !== state) {
			progress.stateSince = now;
		}
		progress.state = state;
		progress.source = source;
	}

	private require(vin: string): VehiclePollingProgress {
		const progress = this.vehicles.get(vin);
		if (!progress) {
			throw new Error(`Polling state was not initialized for vehicle ${vin}`);
		}
		return progress;
	}
}
