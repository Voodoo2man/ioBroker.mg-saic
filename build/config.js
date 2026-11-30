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
var config_exports = {};
__export(config_exports, {
  DEFAULT_POLL_INTERVAL_SECONDS: () => DEFAULT_POLL_INTERVAL_SECONDS,
  DEFAULT_POWER_SAVING_CONFIG: () => DEFAULT_POWER_SAVING_CONFIG,
  MAX_POLL_INTERVAL_SECONDS: () => MAX_POLL_INTERVAL_SECONDS,
  normalizeConfig: () => normalizeConfig,
  validateConfig: () => validateConfig
});
module.exports = __toCommonJS(config_exports);
var import_regions = require("./regions");
const DEFAULT_POLL_INTERVAL_SECONDS = 1800;
const MAX_POLL_INTERVAL_SECONDS = 2147483;
const DEFAULT_POWER_SAVING_CONFIG = {
  pollingMode: "standard",
  powerSavingCacheIntervalSeconds: 60,
  powerSavingActiveIntervalSeconds: 60,
  powerSavingAfterShutdownIntervalSeconds: 120,
  powerSavingAfterShutdownGraceSeconds: 0,
  powerSavingParkedIntervalMinutes: 0,
  powerSavingMaxLiveAttempts: 1,
  powerSavingEventsEnabled: true,
  powerSavingEventIntervalSeconds: 60,
  powerSavingRefreshAfterCommand: true
};
const POWER_SAVING_PROFILES = {
  powerSavingLevel1: {
    powerSavingCacheIntervalSeconds: 300,
    powerSavingActiveIntervalSeconds: 300,
    powerSavingAfterShutdownIntervalSeconds: 120,
    powerSavingAfterShutdownGraceSeconds: 0,
    powerSavingParkedIntervalMinutes: 0,
    powerSavingMaxLiveAttempts: 1,
    powerSavingEventsEnabled: false,
    powerSavingRefreshAfterCommand: false
  },
  powerSavingLevel2: {
    powerSavingCacheIntervalSeconds: 180,
    powerSavingActiveIntervalSeconds: 180,
    powerSavingAfterShutdownIntervalSeconds: 120,
    powerSavingAfterShutdownGraceSeconds: 120,
    powerSavingParkedIntervalMinutes: 0,
    powerSavingMaxLiveAttempts: 1,
    powerSavingEventsEnabled: false,
    powerSavingRefreshAfterCommand: false
  },
  powerSavingLevel3: {
    powerSavingCacheIntervalSeconds: 120,
    powerSavingActiveIntervalSeconds: 120,
    powerSavingAfterShutdownIntervalSeconds: 120,
    powerSavingAfterShutdownGraceSeconds: 300,
    powerSavingParkedIntervalMinutes: 0,
    powerSavingMaxLiveAttempts: 1,
    powerSavingEventsEnabled: false,
    powerSavingRefreshAfterCommand: true
  },
  powerSavingLevel4: {
    powerSavingCacheIntervalSeconds: 60,
    powerSavingActiveIntervalSeconds: 60,
    powerSavingAfterShutdownIntervalSeconds: 120,
    powerSavingAfterShutdownGraceSeconds: 300,
    powerSavingParkedIntervalMinutes: 1440,
    powerSavingMaxLiveAttempts: 1,
    powerSavingEventsEnabled: false,
    powerSavingRefreshAfterCommand: true
  },
  powerSavingLevel5: {
    powerSavingCacheIntervalSeconds: 60,
    powerSavingActiveIntervalSeconds: 60,
    powerSavingAfterShutdownIntervalSeconds: 60,
    powerSavingAfterShutdownGraceSeconds: 600,
    powerSavingParkedIntervalMinutes: 60,
    powerSavingMaxLiveAttempts: 2,
    powerSavingEventsEnabled: false,
    powerSavingRefreshAfterCommand: true
  }
};
function isPowerSavingProfile(mode) {
  return typeof mode === "string" && Object.prototype.hasOwnProperty.call(POWER_SAVING_PROFILES, mode);
}
function normalizeConfig(config) {
  const rawPollingMode = config.pollingMode;
  const effectivePollingMode = rawPollingMode === void 0 || rawPollingMode === "standard" ? "standard" : "powerSaving";
  const profile = isPowerSavingProfile(rawPollingMode) ? POWER_SAVING_PROFILES[rawPollingMode] : void 0;
  const normalized = {
    ...config,
    pollingMode: effectivePollingMode,
    powerSavingCacheIntervalSeconds: config.powerSavingCacheIntervalSeconds === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingCacheIntervalSeconds : config.powerSavingCacheIntervalSeconds,
    powerSavingActiveIntervalSeconds: config.powerSavingActiveIntervalSeconds === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingActiveIntervalSeconds : config.powerSavingActiveIntervalSeconds,
    powerSavingAfterShutdownIntervalSeconds: config.powerSavingAfterShutdownIntervalSeconds === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingAfterShutdownIntervalSeconds : config.powerSavingAfterShutdownIntervalSeconds,
    powerSavingAfterShutdownGraceSeconds: config.powerSavingAfterShutdownGraceSeconds === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingAfterShutdownGraceSeconds : config.powerSavingAfterShutdownGraceSeconds,
    powerSavingParkedIntervalMinutes: config.powerSavingParkedIntervalMinutes === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingParkedIntervalMinutes : config.powerSavingParkedIntervalMinutes,
    powerSavingMaxLiveAttempts: config.powerSavingMaxLiveAttempts === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingMaxLiveAttempts : config.powerSavingMaxLiveAttempts,
    powerSavingEventsEnabled: config.powerSavingEventsEnabled === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingEventsEnabled : config.powerSavingEventsEnabled,
    powerSavingEventIntervalSeconds: config.powerSavingEventIntervalSeconds === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingEventIntervalSeconds : config.powerSavingEventIntervalSeconds,
    powerSavingRefreshAfterCommand: config.powerSavingRefreshAfterCommand === void 0 ? DEFAULT_POWER_SAVING_CONFIG.powerSavingRefreshAfterCommand : config.powerSavingRefreshAfterCommand
  };
  return profile ? {
    ...normalized,
    ...profile,
    powerSavingEventIntervalSeconds: DEFAULT_POWER_SAVING_CONFIG.powerSavingEventIntervalSeconds
  } : normalized;
}
function validateConfig(config) {
  var _a, _b, _c;
  const errors = [];
  const rawPollingMode = config.pollingMode;
  const isPresetMode = isPowerSavingProfile(rawPollingMode);
  const isSupportedMode = rawPollingMode === void 0 || rawPollingMode === "standard" || rawPollingMode === "powerSaving" || isPresetMode;
  const normalizedConfig = normalizeConfig(config);
  if (!isSupportedMode) {
    errors.push("Polling mode must be standard, powerSaving, or powerSavingLevel1 through powerSavingLevel5");
  }
  if (config.pollIntervalSeconds !== void 0 && (!Number.isInteger(config.pollIntervalSeconds) || config.pollIntervalSeconds < 60 || config.pollIntervalSeconds > MAX_POLL_INTERVAL_SECONDS)) {
    errors.push(`Polling interval must be an integer between 60 and ${MAX_POLL_INTERVAL_SECONDS} seconds`);
  }
  if (rawPollingMode === "powerSaving") {
    const secondIntervals = [
      normalizedConfig.powerSavingCacheIntervalSeconds,
      normalizedConfig.powerSavingActiveIntervalSeconds,
      normalizedConfig.powerSavingAfterShutdownIntervalSeconds,
      normalizedConfig.powerSavingEventIntervalSeconds
    ];
    if (secondIntervals.some((value) => !Number.isInteger(value) || value < 60 || value > MAX_POLL_INTERVAL_SECONDS)) {
      errors.push(`Power-saving intervals must be integers between 60 and ${MAX_POLL_INTERVAL_SECONDS} seconds`);
    }
    const grace = normalizedConfig.powerSavingAfterShutdownGraceSeconds;
    if (!Number.isInteger(grace) || grace < 0 || grace > 3600) {
      errors.push("Power-saving after-shutdown grace must be an integer between 0 and 3600 seconds");
    }
    const parkedInterval = normalizedConfig.powerSavingParkedIntervalMinutes;
    if (!Number.isInteger(parkedInterval) || parkedInterval !== 0 && (parkedInterval < 60 || parkedInterval > 35791)) {
      errors.push("Power-saving parked interval must be 0 or an integer between 60 and 35791 minutes");
    }
    const maxAttempts = normalizedConfig.powerSavingMaxLiveAttempts;
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
      errors.push("Power-saving maximum live attempts must be an integer between 1 and 5");
    }
    if (typeof normalizedConfig.powerSavingEventsEnabled !== "boolean") {
      errors.push("Power-saving events enabled must be a boolean");
    }
    if (typeof normalizedConfig.powerSavingRefreshAfterCommand !== "boolean") {
      errors.push("Power-saving refresh after command must be a boolean");
    }
  }
  if (!((_a = config.region) == null ? void 0 : _a.trim())) {
    errors.push("Region/backend code is required");
  } else if ((0, import_regions.isIndiaRegion)(config.region)) {
    errors.push("India TAP connectivity is not implemented yet");
  } else if (!(0, import_regions.resolveSaicRegion)(config.region)) {
    errors.push("Unsupported SAIC region");
  }
  if (config.accountType !== "email" && config.accountType !== "phone") {
    errors.push("Login type must be email or phone");
  }
  if (!((_b = config.credentialId) == null ? void 0 : _b.trim())) {
    errors.push("An ioBroker Login/Password credential is required");
  }
  if (config.accountType === "phone" && !((_c = config.phoneCountryCode) == null ? void 0 : _c.trim())) {
    errors.push("Phone country calling code is required");
  }
  return errors;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_POLL_INTERVAL_SECONDS,
  DEFAULT_POWER_SAVING_CONFIG,
  MAX_POLL_INTERVAL_SECONDS,
  normalizeConfig,
  validateConfig
});
//# sourceMappingURL=config.js.map
