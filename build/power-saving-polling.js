"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var power_saving_polling_exports = {};
__export(power_saving_polling_exports, {
  PowerSavingPollingCoordinator: () => PowerSavingPollingCoordinator,
  executePowerSavingRequestCycle: () => executePowerSavingRequestCycle,
  requestPowerSavingLiveStatus: () => requestPowerSavingLiveStatus
});
module.exports = __toCommonJS(power_saving_polling_exports);
var import_vehicle_polling_policy = require("./vehicle-polling-policy");
var import_saic_client = require("./saic-client");
const AFTER_SHUTDOWN_SCHEDULING_CUSHION_MS = 1e3;
async function executePowerSavingRequestCycle(plan, callbacks) {
  var _a, _b;
  if (!plan.manualRefresh && !plan.commandRefresh && !plan.liveAllowed) {
    return { liveStarted: false, chargingStarted: false };
  }
  await ((_a = callbacks.beforeRequests) == null ? void 0 : _a.call(callbacks));
  const chargingStarted = (plan.manualRefresh || !plan.commandRefresh && (plan.liveReason === "active" || plan.liveReason === "charging")) && callbacks.requestCharging !== void 0;
  if (chargingStarted && callbacks.requestCharging) {
    try {
      await callbacks.requestCharging();
    } catch (error) {
      await ((_b = callbacks.onChargingError) == null ? void 0 : _b.call(callbacks, error));
    }
  }
  return { liveStarted: true, chargingStarted, status: await callbacks.requestLive() };
}
async function requestPowerSavingLiveStatus(options) {
  let attemptsStarted = 0;
  const requestOptions = {
    maxAttempts: options.maxAttempts,
    canStartAttempt: options.canStartAttempt,
    onAttempt: options.onAttempt,
    onAttemptStarted: (attempt) => {
      var _a;
      attemptsStarted += 1;
      (_a = options.onAttemptStarted) == null ? void 0 : _a.call(options, attempt);
    }
  };
  try {
    return await options.client.getVehicleStatus(
      options.loginOptions,
      options.accessToken(),
      options.vin,
      options.signal,
      requestOptions
    );
  } catch (error) {
    if (error instanceof import_saic_client.SaicHttpError && (error.status === 401 || error.status === 403) && options.canStartAttempt()) {
      await options.authenticate();
      const remainingAttempts = Math.max(0, options.maxAttempts - attemptsStarted);
      if (remainingAttempts > 0) {
        return options.client.getVehicleStatus(
          options.loginOptions,
          options.accessToken(),
          options.vin,
          options.signal,
          { ...requestOptions, maxAttempts: remainingAttempts }
        );
      }
    }
    throw error;
  }
}
class PowerSavingPollingCoordinator {
  vehicles = /* @__PURE__ */ new Map();
  /**
   * Get current per-vehicle scheduling and diagnostic state.
   *
   * @param vin
   */
  get(vin) {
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
  initialize(vin, now, settings, previousStatusTime) {
    const progress = {
      vin,
      state: "unknown",
      source: "unknown",
      stateSince: now,
      statusTime: previousStatusTime,
      nextCacheAt: now,
      nextLiveAt: settings.parkedIntervalMinutes > 0 ? now + settings.parkedIntervalMinutes * 6e4 : void 0,
      liveRequestsToday: 0,
      chargingRequestsToday: 0,
      cacheRequestsToday: 0,
      consecutiveFailures: 0
    };
    this.vehicles.set(vin, progress);
    return progress;
  }
  /**
   * Mark the start of one logical cache request.
   *
   * @param vin
   */
  markCacheAttempt(vin) {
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
  restoreDailyCounters(vin, date, values, today) {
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
  resetDailyCounters(vin, today) {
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
  expireEvidence(vin, now, settings) {
    const progress = this.require(vin);
    const result = (0, import_vehicle_polling_policy.deriveVehicleActivity)({
      now,
      statusTime: progress.statusTime,
      previousStatusTime: progress.statusTime,
      previousState: progress.state,
      previousActivityAt: progress.lastActivity,
      previousAfterShutdownUntil: progress.afterShutdownUntil,
      activeIntervalSeconds: settings.activeIntervalSeconds,
      afterShutdownGraceSeconds: settings.afterShutdownGraceSeconds
    });
    if (result.state !== progress.state) {
      this.setState(progress, result.state, "unknown", now);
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
  recordCacheFetchSuccess(vin, now) {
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
  recordCacheStatus(vin, status, now, settings) {
    return this.recordStatus(vin, status, "cache", now, settings);
  }
  /**
   * Mark a newly initiated live request and its reason.
   *
   * @param vin
   * @param now
   * @param reason
   */
  markLiveAttempt(vin, now, reason) {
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
  markChargingAttempt(vin) {
    this.require(vin).chargingRequestsToday += 1;
  }
  /**
   * Record successful charging data retrieval.
   *
   * @param vin
   * @param now
   */
  recordChargingSuccess(vin, now) {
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
  recordLiveStatus(vin, status, now, settings) {
    const progress = this.recordStatus(vin, status, "live", now, settings);
    progress.lastLiveUpdate = now;
    progress.consecutiveFailures = 0;
    progress.backoffUntil = void 0;
    return progress;
  }
  /**
   * Record a failed live cycle and exponential backoff.
   *
   * @param vin
   * @param now
   * @param settings
   */
  recordLiveFailure(vin, now, settings) {
    const progress = this.require(vin);
    progress.consecutiveFailures += 1;
    progress.backoffUntil = now + (0, import_vehicle_polling_policy.calculateLiveBackoffMs)(progress.consecutiveFailures);
    this.setState(progress, "unreachable", "unknown", now);
    const parkedIntervalMs = settings.parkedIntervalMinutes * 6e4;
    progress.nextLiveAt = parkedIntervalMs > 0 ? now + parkedIntervalMs : void 0;
    progress.lastSkipReason = "backoff";
    return progress;
  }
  /**
   * Check whether a scheduled automatic live request is currently allowed.
   *
   * @param vin
   * @param now
   * @param settings
   */
  decideLive(vin, now, settings) {
    const progress = this.require(vin);
    const decision = (0, import_vehicle_polling_policy.decideAutomaticLivePolling)(progress.state, now, progress.nextLiveAt, progress.backoffUntil, {
      activeIntervalSeconds: settings.activeIntervalSeconds,
      afterShutdownIntervalSeconds: settings.afterShutdownIntervalSeconds,
      afterShutdownUntil: progress.afterShutdownUntil,
      parkedIntervalMinutes: settings.parkedIntervalMinutes
    });
    progress.lastSkipReason = decision.allowed ? void 0 : decision.reason;
    return decision;
  }
  /**
   * Recalculate per-vehicle due times after runtime interval changes.
   *
   * @param vin
   * @param now
   * @param settings
   */
  reschedule(vin, now, settings) {
    const progress = this.require(vin);
    progress.nextCacheAt = now + settings.cacheIntervalSeconds * 1e3;
    const intervalSeconds = this.intervalFor(progress, settings);
    progress.nextLiveAt = this.scheduleNextLiveAt(progress, now, intervalSeconds);
  }
  /** Schedule cache and eligible live work after a completed cycle. */
  nextDueAt() {
    var _a;
    let nextDue;
    for (const progress of this.vehicles.values()) {
      const cacheDue = progress.nextCacheAt;
      const liveDue = progress.nextLiveAt;
      const effectiveLiveDue = liveDue === void 0 ? void 0 : Math.max(liveDue, (_a = progress.backoffUntil) != null ? _a : Number.NEGATIVE_INFINITY);
      const vehicleDue = [cacheDue, effectiveLiveDue].filter((value) => value !== void 0);
      for (const dueAt of vehicleDue) {
        if (nextDue === void 0 || dueAt < nextDue) {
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
  finishCacheCycle(vin, completedAt, settings) {
    this.require(vin).nextCacheAt = completedAt + settings.cacheIntervalSeconds * 1e3;
  }
  /**
   * Schedule the next eligible live cycle from the actual completion time.
   *
   * @param vin
   * @param completedAt
   * @param settings
   */
  finishLiveCycle(vin, completedAt, settings) {
    const progress = this.require(vin);
    if (progress.state === "afterShutdown" && progress.afterShutdownUntil !== void 0 && completedAt >= progress.afterShutdownUntil - AFTER_SHUTDOWN_SCHEDULING_CUSHION_MS) {
      progress.nextLiveAt = void 0;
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
  dataAgeSeconds(vin, now) {
    const statusTime = this.require(vin).statusTime;
    if (statusTime === void 0) {
      return void 0;
    }
    return Math.max(0, Math.floor((now - statusTime * 1e3) / 1e3));
  }
  recordStatus(vin, status, source, now, settings) {
    var _a;
    const progress = this.require(vin);
    const activity = (0, import_vehicle_polling_policy.deriveVehicleActivity)({
      now,
      statusTime: status.statusTime,
      previousStatusTime: progress.statusTime,
      powerMode: status.basicVehicleStatus.powerMode,
      speed: status.basicVehicleStatus.speed,
      previousState: progress.state,
      previousActivityAt: progress.lastActivity,
      previousAfterShutdownUntil: progress.afterShutdownUntil,
      activeIntervalSeconds: settings.activeIntervalSeconds,
      afterShutdownGraceSeconds: settings.afterShutdownGraceSeconds
    });
    if (typeof status.statusTime === "number" && Number.isFinite(status.statusTime)) {
      progress.statusTime = Math.max((_a = progress.statusTime) != null ? _a : Number.NEGATIVE_INFINITY, status.statusTime);
    }
    if (activity.statusTimeAdvanced) {
      const stateChanged = activity.state !== progress.state;
      this.setState(progress, activity.state, source, now);
      progress.lastActivity = activity.lastActivity;
      progress.afterShutdownUntil = activity.afterShutdownUntil;
      if (stateChanged || progress.nextLiveAt === void 0) {
        const intervalSeconds = this.intervalFor(progress, settings);
        progress.nextLiveAt = this.scheduleNextLiveAt(progress, now, intervalSeconds);
      }
    } else if (activity.state !== progress.state) {
      this.setState(progress, activity.state, source, now);
      progress.afterShutdownUntil = activity.afterShutdownUntil;
      progress.nextLiveAt = this.scheduleNextLiveAt(progress, now, this.intervalFor(progress, settings));
    }
    progress.source = source;
    progress.lastCacheUpdate = source === "cache" ? now : progress.lastCacheUpdate;
    return progress;
  }
  scheduleNextLiveAt(progress, now, intervalSeconds) {
    if (intervalSeconds <= 0) {
      return void 0;
    }
    const intervalDueAt = now + intervalSeconds * 1e3;
    if (progress.state !== "afterShutdown" || progress.afterShutdownUntil === void 0) {
      return intervalDueAt;
    }
    const graceDueAt = Math.max(now, progress.afterShutdownUntil - AFTER_SHUTDOWN_SCHEDULING_CUSHION_MS);
    return Math.min(intervalDueAt, graceDueAt);
  }
  intervalFor(progress, settings) {
    if (progress.state === "active" || progress.state === "driving" || progress.state === "charging") {
      return settings.activeIntervalSeconds;
    }
    if (progress.state === "afterShutdown") {
      return settings.afterShutdownGraceSeconds > 0 ? settings.afterShutdownIntervalSeconds : 0;
    }
    return settings.parkedIntervalMinutes * 60;
  }
  setState(progress, state, source, now) {
    if (progress.state !== state) {
      progress.stateSince = now;
    }
    progress.state = state;
    progress.source = source;
  }
  require(vin) {
    const progress = this.vehicles.get(vin);
    if (!progress) {
      throw new Error(`Polling state was not initialized for vehicle ${vin}`);
    }
    return progress;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PowerSavingPollingCoordinator,
  executePowerSavingRequestCycle,
  requestPowerSavingLiveStatus
});
//# sourceMappingURL=power-saving-polling.js.map
