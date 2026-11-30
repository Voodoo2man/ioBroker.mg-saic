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
var vehicle_polling_policy_exports = {};
__export(vehicle_polling_policy_exports, {
  calculateLiveBackoffMs: () => calculateLiveBackoffMs,
  decideAutomaticLivePolling: () => decideAutomaticLivePolling,
  deriveVehicleActivity: () => deriveVehicleActivity,
  isPowerSavingStatusNotOlder: () => isPowerSavingStatusNotOlder
});
module.exports = __toCommonJS(vehicle_polling_policy_exports);
var import_saic_client = require("./saic-client");
const MAX_ACTIVITY_EVIDENCE_MS = 15 * 6e4;
const MIN_ACTIVITY_EVIDENCE_MS = 6e4;
const ACTIVE_POWER_MODES = /* @__PURE__ */ new Set([2, 3]);
function isPowerSavingStatusNotOlder(statusTime, previousStatusTime, now) {
  if (statusTime === void 0) {
    return previousStatusTime === void 0;
  }
  return Number.isFinite(statusTime) && (0, import_saic_client.isVehicleStatusTimestampValid)(statusTime, now) && (previousStatusTime === void 0 || statusTime >= previousStatusTime);
}
function deriveVehicleActivity(evidence) {
  const previousActivityAt = evidence.previousActivityAt;
  const previousAfterShutdownUntil = evidence.previousAfterShutdownUntil;
  const statusTimeMs = typeof evidence.statusTime === "number" && Number.isFinite(evidence.statusTime) ? evidence.statusTime * 1e3 : void 0;
  const maxEvidenceAgeMs = Math.min(
    MAX_ACTIVITY_EVIDENCE_MS,
    Math.max(MIN_ACTIVITY_EVIDENCE_MS, evidence.activeIntervalSeconds * 2e3)
  );
  const timestampIsRecent = statusTimeMs !== void 0 && statusTimeMs <= evidence.now && (0, import_saic_client.isVehicleStatusTimestampValid)(evidence.statusTime, evidence.now) && evidence.now - statusTimeMs <= maxEvidenceAgeMs;
  const statusTimeAdvanced = timestampIsRecent && evidence.previousStatusTime !== void 0 && evidence.statusTime > evidence.previousStatusTime;
  if (!statusTimeAdvanced) {
    if ((evidence.previousState === "active" || evidence.previousState === "driving" || evidence.previousState === "charging") && previousActivityAt !== void 0 && evidence.now - previousActivityAt <= maxEvidenceAgeMs) {
      return {
        state: evidence.previousState,
        lastActivity: previousActivityAt,
        afterShutdownUntil: previousAfterShutdownUntil,
        statusTimeAdvanced: false
      };
    }
    if (evidence.previousState === "afterShutdown" && previousAfterShutdownUntil !== void 0) {
      if (evidence.now <= previousAfterShutdownUntil) {
        return {
          state: "afterShutdown",
          lastActivity: previousActivityAt,
          afterShutdownUntil: previousAfterShutdownUntil,
          statusTimeAdvanced: false
        };
      }
      return {
        state: "parked",
        lastActivity: previousActivityAt,
        statusTimeAdvanced: false
      };
    }
    return {
      state: evidence.previousState === "parked" ? "parked" : evidence.previousState === "unreachable" ? "unreachable" : "unknown",
      lastActivity: previousActivityAt,
      statusTimeAdvanced: false
    };
  }
  const lastActivity = statusTimeMs;
  if (typeof evidence.powerMode !== "number" || !Number.isInteger(evidence.powerMode)) {
    return { state: "unknown", lastActivity: previousActivityAt, statusTimeAdvanced: true };
  }
  if (ACTIVE_POWER_MODES.has(evidence.powerMode)) {
    return {
      state: typeof evidence.speed === "number" && Number.isFinite(evidence.speed) && evidence.speed > 0 ? "driving" : "active",
      lastActivity,
      statusTimeAdvanced: true
    };
  }
  if (evidence.powerMode !== 0) {
    return { state: "unknown", lastActivity: previousActivityAt, statusTimeAdvanced: true };
  }
  const wasActive = evidence.previousState === "active" || evidence.previousState === "driving" || evidence.previousState === "charging";
  const afterShutdownUntil = statusTimeMs + evidence.afterShutdownGraceSeconds * 1e3;
  if (wasActive && evidence.afterShutdownGraceSeconds > 0 && afterShutdownUntil > evidence.now) {
    return {
      state: "afterShutdown",
      lastActivity: previousActivityAt,
      afterShutdownUntil,
      statusTimeAdvanced: true
    };
  }
  return { state: "parked", lastActivity: previousActivityAt, statusTimeAdvanced: true };
}
function decideAutomaticLivePolling(state, now, dueAt, backoffUntil, settings) {
  if (backoffUntil !== void 0 && now < backoffUntil) {
    return { allowed: false, reason: "backoff", intervalSeconds: 0 };
  }
  if (dueAt === void 0 || now < dueAt) {
    if ((state === "unknown" || state === "parked" || state === "unreachable") && settings.parkedIntervalMinutes === 0) {
      return { allowed: false, reason: "parkedDisabled", intervalSeconds: 0 };
    }
    return { allowed: false, reason: "staleEvidence", intervalSeconds: 0 };
  }
  if (state === "active" || state === "driving" || state === "charging") {
    return {
      allowed: true,
      reason: state === "charging" ? "charging" : "active",
      intervalSeconds: settings.activeIntervalSeconds
    };
  }
  if (state === "afterShutdown") {
    if (settings.afterShutdownUntil !== void 0 && now <= settings.afterShutdownUntil) {
      return { allowed: true, reason: "afterShutdown", intervalSeconds: settings.afterShutdownIntervalSeconds };
    }
    return { allowed: false, reason: "staleEvidence", intervalSeconds: 0 };
  }
  if (settings.parkedIntervalMinutes > 0) {
    return { allowed: true, reason: "parkedInterval", intervalSeconds: settings.parkedIntervalMinutes * 60 };
  }
  return { allowed: false, reason: "parkedDisabled", intervalSeconds: 0 };
}
function calculateLiveBackoffMs(consecutiveFailures) {
  if (!Number.isInteger(consecutiveFailures) || consecutiveFailures <= 0) {
    return 0;
  }
  return Math.min(60 * 6e4, 5 * 6e4 * 2 ** (consecutiveFailures - 1));
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  calculateLiveBackoffMs,
  decideAutomaticLivePolling,
  deriveVehicleActivity,
  isPowerSavingStatusNotOlder
});
//# sourceMappingURL=vehicle-polling-policy.js.map
