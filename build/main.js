"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var import_climate_controls = require("./climate-controls");
var utils = __toESM(require("@iobroker/adapter-core"));
var import_trip_statistics = require("./trip-statistics");
var import_promises = require("node:fs/promises");
var import_node_crypto = require("node:crypto");
var import_mg_device_management = require("./mg-device-management");
var import_node_path = require("node:path");
var import_config = require("./config");
var import_power_saving_polling = require("./power-saving-polling");
var import_vehicle_polling_policy = require("./vehicle-polling-policy");
var import_credentials = require("./credentials");
var import_initialization_retry = require("./initialization-retry");
var import_login_health = require("./login-health");
var import_saic_client = require("./saic-client");
var import_access_features = require("./access-features");
var import_regions = require("./regions");
var import_refresh_command = require("./refresh-command");
var import_refresh_poll_queue = require("./refresh-poll-queue");
var import_refresh_poll_timer = require("./refresh-poll-timer");
var import_pending_setting_edits = require("./pending-setting-edits");
var import_status_metadata = require("./status-metadata");
var import_runtime_translations = require("./runtime-translations");
var import_command_feedback = require("./command-feedback");
var import_vehicle_object_ids = require("./vehicle-object-ids");
var import_battery_capacity = require("./battery-capacity");
var import_state_of_charge = require("./state-of-charge");
var import_battery_profiles = require("./battery-profiles");
const chargingGroups = [
  { source: "chrgMgmtData", id: "session", name: "chargingManagement" },
  { source: "rvsChargeStatus", id: "statistics", name: "chargeStatus" }
];
const vehicleCommands = [
  { id: "lock" },
  { id: "unlock" },
  { id: "openBoot" },
  ...import_access_features.accessCommands.map((id) => ({ id })),
  { id: "climateStart" },
  { id: "climateStop" },
  { id: "frontDefrost" },
  { id: "rearWindowHeatStart" },
  { id: "rearWindowHeatStop" },
  { id: "batteryHeatStart" },
  { id: "batteryHeatStop" },
  { id: "chargingStart" },
  { id: "chargingStop" },
  { id: "chargingPortLock" },
  { id: "chargingPortUnlock" },
  { id: "findMyCar" }
];
const commandGroups = {
  lock: "access",
  unlock: "access",
  openBoot: "access",
  closeBoot: "access",
  ventilateWindows: "access",
  openWindows: "access",
  closeWindows: "access",
  climateStart: "climate",
  climateStop: "climate",
  frontDefrost: "climate",
  rearWindowHeatStart: "heating",
  rearWindowHeatStop: "heating",
  batteryHeatStart: "heating",
  batteryHeatStop: "heating",
  chargingStart: "charging",
  chargingStop: "charging",
  chargingPortLock: "charging",
  chargingPortUnlock: "charging",
  findMyCar: "vehicle"
};
const settingGroups = {
  driverSeatHeatLevel: "heating",
  passengerSeatHeatLevel: "heating",
  climateTemperature: "climate",
  chargeTargetSoc: "charging",
  chargingCurrentLimit: "charging",
  chargingScheduleStart: "charging",
  chargingScheduleEnd: "charging",
  chargingScheduleMode: "charging",
  batteryHeatingScheduleEnabled: "schedules",
  batteryHeatingScheduleStart: "schedules"
};
const actionGroups = {
  climateTemperatureApply: "climate",
  chargingSettingsApply: "charging",
  chargingScheduleApply: "charging",
  batteryHeatingScheduleApply: "schedules"
};
function vehicleCommandPath(vin, id) {
  const group = id in commandGroups ? commandGroups[id] : id in settingGroups ? settingGroups[id] : actionGroups[id];
  if (!group) {
    throw new Error(`Missing command group for ${id}`);
  }
  return `vehicles.${vin}.commands.${group}.${id}`;
}
const settingActions = [
  { id: "climateTemperatureApply" },
  { id: "chargingSettingsApply" },
  { id: "chargingScheduleApply" },
  { id: "batteryHeatingScheduleApply" }
];
const settingInputsByAction = {
  climateTemperatureApply: ["climateTemperature"],
  chargingSettingsApply: ["chargeTargetSoc", "chargingCurrentLimit"],
  chargingScheduleApply: ["chargingScheduleStart", "chargingScheduleEnd", "chargingScheduleMode"],
  batteryHeatingScheduleApply: ["batteryHeatingScheduleEnabled", "batteryHeatingScheduleStart"]
};
const commandFeedbackCommandIds = [
  ...import_climate_controls.climateControlKeys,
  ...vehicleCommands.map(({ id }) => id),
  ...settingActions.map(({ id }) => id),
  "driverSeatHeatLevel",
  "passengerSeatHeatLevel",
  ...["Off", "Low", "Medium", "High"].flatMap((level) => [
    `driverSeatHeat${level}`,
    `passengerSeatHeat${level}`
  ])
];
const EXPOSE_SOURCE_STATUS_DATAPOINTS = false;
const PENDING_SETTING_EDITS_FILE = "pending-setting-edits.json";
const POLLING_RUNTIME_OVERRIDES_STATE = "polling.internal.runtimeOverrides";
const POLLING_RUNTIME_OVERRIDE_VERSION = 2;
const VEHICLE_POLLING_TIMESTAMP_STATES_WITHOUT_UNIT = /* @__PURE__ */ new Set([
  "stateSince",
  "lastActivity",
  "lastCacheUpdate",
  "nextLiveUpdate",
  "nextCacheUpdate",
  "backoffUntil"
]);
const POLLING_MODES = [
  "standard",
  "powerSaving",
  "powerSavingLevel1",
  "powerSavingLevel2",
  "powerSavingLevel3",
  "powerSavingLevel4",
  "powerSavingLevel5"
];
const pollingRuntimeStateToField = {
  cacheInterval: "powerSavingCacheIntervalSeconds",
  activeInterval: "powerSavingActiveIntervalSeconds",
  parkedInterval: "powerSavingParkedIntervalMinutes",
  afterShutdownInterval: "powerSavingAfterShutdownIntervalSeconds",
  afterShutdownGrace: "powerSavingAfterShutdownGraceSeconds",
  maxLiveAttempts: "powerSavingMaxLiveAttempts",
  eventsEnabled: "powerSavingEventsEnabled",
  eventInterval: "powerSavingEventIntervalSeconds",
  refreshAfterCommand: "powerSavingRefreshAfterCommand"
};
const POWER_SAVING_NATIVE_FIELDS = [
  "pollingMode",
  "powerSavingCacheIntervalSeconds",
  "powerSavingActiveIntervalSeconds",
  "powerSavingAfterShutdownIntervalSeconds",
  "powerSavingAfterShutdownGraceSeconds",
  "powerSavingParkedIntervalMinutes",
  "powerSavingMaxLiveAttempts",
  "powerSavingEventsEnabled",
  "powerSavingEventIntervalSeconds",
  "powerSavingRefreshAfterCommand"
];
function isPollingMode(value) {
  return typeof value === "string" && POLLING_MODES.includes(value);
}
function formatUtcDateTime(value) {
  const timestamp = typeof value === "number" ? value : typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(timestamp)) {
    return "";
  }
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}
class MgSaic extends utils.Adapter {
  constructor(options = {}) {
    super({
      ...options,
      name: "mg-saic"
    });
    this.pollTimer = new import_refresh_poll_timer.RefreshPollTimer(
      (callback, milliseconds) => this.setTimeout(callback, milliseconds),
      (timer) => this.clearTimeout(timer)
    );
    this.on("ready", this.onReady.bind(this));
    this.on("stateChange", this.onStateChange.bind(this));
    this.on("message", this.onMessage.bind(this));
    new import_mg_device_management.MgDeviceManagement(
      this,
      () => this.vehicles.map((vehicle) => ({
        id: this.getVehicleObjectId(vehicle.vin),
        name: vehicle.name,
        modelName: vehicle.modelName,
        brandName: vehicle.brandName,
        series: vehicle.series,
        accessCommandsSupported: (0, import_access_features.supportsAccessCommands)(
          this.effectivePollingConfig?.region,
          vehicle.series
        )
      })),
      () => !this.stopping,
      () => this.runtimeLanguage
    );
    this.on("unload", this.onUnload.bind(this));
  }
  pollTimer;
  pollIntervalMilliseconds;
  initializationRetryCount = 0;
  initializationRetryTimer;
  refreshPollQueue = new import_refresh_poll_queue.RefreshPollQueue();
  loginHealth = new import_login_health.LoginHealth();
  stopping = false;
  unloadCallbackCalled = false;
  abortController = new AbortController();
  client;
  loginOptions;
  accessToken;
  accessTokenExpiresAt = 0;
  vehicles = [];
  vehicleObjectIds = /* @__PURE__ */ new Map();
  vehicleStatusFieldIds = /* @__PURE__ */ new Map();
  lastStatusTimes = /* @__PURE__ */ new Map();
  lastCanonicalStatusTimes = /* @__PURE__ */ new Map();
  ventilationObservations = /* @__PURE__ */ new Map();
  tyreWork = /* @__PURE__ */ new Map();
  tyreThresholds = /* @__PURE__ */ new Map();
  tyreStatusSnapshots = /* @__PURE__ */ new Map();
  vehicleCommandsInProgress = /* @__PURE__ */ new Set();
  batteryHeatingObservedAt = /* @__PURE__ */ new Map();
  pairedSeatCommandTimes = /* @__PURE__ */ new Map();
  lastClimateStatus;
  commandFeedbackSequence = new import_command_feedback.CommandFeedbackSequence();
  pendingSettingEdits = /* @__PURE__ */ new Map();
  pendingSettingEditsWrite = Promise.resolve();
  settingEditSequence = 0;
  runtimeLanguage = "en";
  nativePollingMode = "standard";
  nativePollingConfig;
  effectivePollingConfig;
  pollingOverrides = {};
  pollingCoordinator = new import_power_saving_polling.PowerSavingPollingCoordinator();
  pendingCommandRefreshVins = /* @__PURE__ */ new Set();
  batteryGrossCapacityOverrides = /* @__PURE__ */ new Map();
  batteryNetCapacityOverrides = /* @__PURE__ */ new Map();
  batteryRawValues = /* @__PURE__ */ new Map();
  batterySocValues = /* @__PURE__ */ new Map();
  lastSocReadings = /* @__PURE__ */ new Map();
  socReadThisCycle = /* @__PURE__ */ new Set();
  vehicleElectricRanges = /* @__PURE__ */ new Map();
  batteryWork = /* @__PURE__ */ new Map();
  batteryResolutionLogs = /* @__PURE__ */ new Map();
  batteryStateIds = /* @__PURE__ */ new Map();
  pollingGeneration = 0;
  pollingModeGeneration = 0;
  manualRefreshPending = false;
  async onReady() {
    if (this.stopping) {
      return;
    }
    await this.loadRuntimeLanguage();
    if (this.stopping) {
      return;
    }
    await this.recoverInterruptedCommandFeedback();
    if (this.stopping) {
      return;
    }
    const config = this.config;
    this.nativePollingMode = isPollingMode(config.pollingMode) ? config.pollingMode : "standard";
    this.nativePollingConfig = (0, import_config.normalizeConfig)(config);
    this.effectivePollingConfig = this.nativePollingConfig;
    await this.extendObjectAsync("info", { common: { name: (0, import_runtime_translations.getRuntimeName)("info") } });
    await this.extendObjectAsync("info.backend", { common: { name: (0, import_runtime_translations.getRuntimeName)("backend") } });
    await this.extendObjectAsync("info.connection", { common: { name: (0, import_runtime_translations.getRuntimeName)("connection") } });
    await this.extendObjectAsync("info.lastError", { common: { name: (0, import_runtime_translations.getRuntimeName)("initializationError") } });
    try {
      await this.migrateLegacyPendingSettingEdits();
    } catch (error) {
      const details = error instanceof Error ? error.message : "Unknown storage error";
      this.log.warn(`Could not migrate pending setting edits: ${details}`);
    }
    await this.setObjectNotExistsAsync("commands", {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("commands") },
      native: {}
    });
    await this.setObjectAsync("vehicles", {
      type: "folder",
      common: { name: "Vehicles" },
      native: {}
    });
    await this.setObjectNotExistsAsync("commands.refresh", {
      type: "state",
      common: {
        name: (0, import_runtime_translations.getRuntimeName)("refresh"),
        type: "boolean",
        role: "button",
        read: false,
        write: true
      },
      native: {}
    });
    await this.extendObjectAsync("commands.refresh", { common: { name: (0, import_runtime_translations.getRuntimeName)("refresh") } });
    if (this.stopping) {
      return;
    }
    await this.setStateAsync("commands.refresh", { val: false, ack: true });
    if (this.stopping) {
      return;
    }
    this.subscribeStates("commands.refresh");
    await this.initializePollingRuntime();
    if (this.stopping) {
      return;
    }
    await this.setState("info.connection", false, true);
    await this.markPersistedSocStale().catch(() => this.log.warn("Could not mark persisted SoC stale at startup."));
    await this.markPersistedClimateUnavailable().catch(
      () => this.log.warn("Could not mark persisted climate states unavailable.")
    );
    await this.setState("info.backend", config.region?.trim() || "not configured", true);
    if (!await this.clearDeprecatedCredentials()) {
      const message = "Could not clear deprecated iSmart login values from the adapter configuration";
      await this.setState("info.lastError", message, true);
      this.scheduleInitializationRetry();
      return;
    }
    const errors = (0, import_config.validateConfig)({ ...config, ...this.pollingOverrides });
    await this.setState("info.lastError", errors.join("; "), true);
    if (errors.length) {
      this.log.warn(`Configuration is incomplete: ${errors.join("; ")}`);
      return;
    }
    const region = (0, import_regions.resolveSaicRegion)(config.region ?? "");
    if (!region) {
      return;
    }
    try {
      this.client = new import_saic_client.SaicApiClient(
        void 0,
        Date.now,
        void 0,
        (message) => this.log.debug(message),
        void 0,
        {
          setTimeout: (callback, milliseconds) => {
            const timer = this.setTimeout(callback, milliseconds);
            return () => {
              if (timer !== void 0) {
                this.clearTimeout(timer);
              }
            };
          }
        }
      );
      this.loginOptions = {
        ...region,
        accountType: config.accountType,
        accountIdentifier: "",
        phoneCountryCode: config.phoneCountryCode,
        password: ""
      };
      await this.authenticate();
      if (this.stopping) {
        return;
      }
      this.vehicles = await this.client.listVehicles(
        this.loginOptions,
        this.accessToken,
        this.abortController.signal
      );
    } catch (error) {
      if (this.stopping) {
        return;
      }
      const details = error instanceof Error ? error.message : "Unknown initialization error";
      const message = `SAIC initialization failed: ${details}`;
      await this.setState("info.connection", false, true);
      await this.setState("info.lastError", message, true);
      this.log.warn(message);
      this.scheduleInitializationRetry();
      return;
    }
    try {
      await this.loadVehicleObjectIds();
      for (const vehicle of this.vehicles) {
        if (this.stopping) {
          return;
        }
        await this.createVehicleObjects(vehicle);
        const vehicleObjectId = this.getVehicleObjectId(vehicle.vin);
        if (!EXPOSE_SOURCE_STATUS_DATAPOINTS) {
          await this.delObjectAsync(`vehicles.${vehicleObjectId}.cachedStatus`, { recursive: true });
        }
        await this.delObjectAsync(`vehicles.${vehicleObjectId}.canonicalStatus`, { recursive: true });
      }
      this.subscribeStates("vehicles.*.status.charging.statistics.batteryCapacityGrossOverride");
      this.subscribeStates("vehicles.*.status.charging.statistics.batteryCapacityNetOverride");
      this.subscribeStates("vehicles.*.status.charging.statistics.batteryCapacityOverridesCommit");
      await this.initializePowerSavingVehicles();
      try {
        await this.restorePendingSettingEdits();
      } catch (error) {
        const details = error instanceof Error ? error.message : "Unknown storage error";
        this.log.warn(`Could not restore pending setting edits: ${details}`);
      }
      await this.setState("info.connection", true, true);
      this.initializationRetryCount = 0;
      this.log.info(`SAIC account authenticated; discovered ${this.vehicles.length} vehicle(s).`);
      if (this.vehicles.length === 0) {
        await this.setState("info.lastError", "No vehicles are linked to this SAIC account", true);
        this.log.warn("No vehicles are linked to this SAIC account.");
        return;
      }
      const intervalSeconds = config.pollIntervalSeconds ?? import_config.DEFAULT_POLL_INTERVAL_SECONDS;
      this.pollIntervalMilliseconds = intervalSeconds * 1e3;
      await this.refreshVehicleStatuses();
    } catch (error) {
      if (this.stopping) {
        return;
      }
      const details = error instanceof Error ? error.message : "Unknown local adapter error";
      await this.setState("info.lastError", `Could not initialize vehicle objects: ${details}`, true);
      this.log.error(`Could not initialize vehicle objects: ${details}`);
    }
  }
  scheduleInitializationRetry() {
    if (this.stopping) {
      return;
    }
    this.initializationRetryCount += 1;
    const retryDelayMs = (0, import_initialization_retry.calculateInitializationRetryDelayMs)(this.initializationRetryCount);
    if (this.initializationRetryTimer !== void 0) {
      this.clearTimeout(this.initializationRetryTimer);
    }
    this.log.info(
      `Retrying SAIC initialization in ${retryDelayMs / 1e3} seconds (${this.initializationRetryCount})`
    );
    this.initializationRetryTimer = this.setTimeout(() => {
      this.initializationRetryTimer = void 0;
      if (!this.stopping) {
        void this.onReady();
      }
    }, retryDelayMs);
  }
  async initializePollingRuntime() {
    const nativeConfig = this.nativePollingConfig;
    if (!nativeConfig) {
      return;
    }
    await this.delObjectAsync("polling.powerSavingMode");
    await this.setObjectNotExistsAsync("polling", {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("polling") },
      native: {}
    });
    await this.extendObjectAsync("polling", { common: { name: (0, import_runtime_translations.getRuntimeName)("polling") } });
    await this.setObjectNotExistsAsync("polling.internal", {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("polling") },
      native: {}
    });
    const numericStates = [
      { id: "cacheInterval", name: "cacheInterval", min: 60, max: import_config.MAX_POLL_INTERVAL_SECONDS, unit: "s" },
      { id: "activeInterval", name: "activeInterval", min: 60, max: import_config.MAX_POLL_INTERVAL_SECONDS, unit: "s" },
      { id: "parkedInterval", name: "parkedInterval", min: 0, max: 35791, unit: "min" },
      {
        id: "afterShutdownInterval",
        name: "afterShutdownInterval",
        min: 60,
        max: import_config.MAX_POLL_INTERVAL_SECONDS,
        unit: "s"
      },
      { id: "afterShutdownGrace", name: "afterShutdownGrace", min: 0, max: 3600, unit: "s" },
      { id: "maxLiveAttempts", name: "maxLiveAttempts", min: 1, max: 5, unit: "" },
      { id: "eventInterval", name: "eventInterval", min: 60, max: import_config.MAX_POLL_INTERVAL_SECONDS, unit: "s" }
    ];
    for (const state of numericStates) {
      await this.createPollingState(state.id, (0, import_runtime_translations.getRuntimeName)(state.name), {
        type: "number",
        role: state.id === "cacheInterval" || state.id === "activeInterval" || state.id === "parkedInterval" ? "level" : "level",
        read: true,
        write: true,
        min: state.min,
        max: state.max,
        ...state.unit ? { unit: state.unit } : {}
      });
    }
    for (const id of ["eventsEnabled", "refreshAfterCommand"]) {
      await this.createPollingState(id, (0, import_runtime_translations.getRuntimeName)(id), {
        type: "boolean",
        role: "switch",
        read: true,
        write: true
      });
    }
    await this.createPollingState("resetOverrides", (0, import_runtime_translations.getRuntimeName)("resetOverrides"), {
      type: "boolean",
      role: "button",
      read: false,
      write: true
    });
    await this.createPollingState("mode", (0, import_runtime_translations.getRuntimeName)("mode"), {
      type: "string",
      role: "text",
      read: true,
      write: true,
      states: (0, import_runtime_translations.getPollingModeStates)(this.runtimeLanguage)
    });
    for (const id of ["eventsStatus", "lastError"]) {
      await this.createPollingState(id, (0, import_runtime_translations.getRuntimeName)(id), {
        type: "string",
        role: "text",
        read: true,
        write: false
      });
    }
    await this.createPollingState("lastEventPoll", (0, import_runtime_translations.getRuntimeName)("lastEventPoll"), {
      type: "string",
      role: "text",
      read: true,
      write: false
    });
    await this.removeStateUnit("polling.lastEventPoll");
    await this.setObjectNotExistsAsync(POLLING_RUNTIME_OVERRIDES_STATE, {
      type: "state",
      common: { name: "Runtime polling overrides", type: "string", role: "json", read: true, write: false },
      native: {}
    });
    this.subscribeStates("polling.*");
    const overrideState = await this.getStateAsync(POLLING_RUNTIME_OVERRIDES_STATE);
    if (typeof overrideState?.val === "string") {
      try {
        const stored = JSON.parse(overrideState.val);
        const nativeSnapshot = this.nativePollingSnapshot();
        const supportedVersion = stored.version === 1 || stored.version === POLLING_RUNTIME_OVERRIDE_VERSION;
        const comparisonSnapshot = stored.version === 1 ? { ...nativeSnapshot, pollingMode: this.nativePollingConfig.pollingMode } : nativeSnapshot;
        if (supportedVersion && stored.nativeSnapshot && stored.overrides && typeof stored.overrides === "object") {
          for (const field of POWER_SAVING_NATIVE_FIELDS) {
            const value = stored.overrides[field];
            if (value !== void 0 && stored.nativeSnapshot[field] === comparisonSnapshot[field] && this.isValidPollingOverride(field, value)) {
              this.pollingOverrides[field] = value;
            }
          }
        }
      } catch {
        this.log.warn("Ignoring invalid persisted polling overrides");
      }
    }
    this.effectivePollingConfig = (0, import_config.normalizeConfig)({ ...nativeConfig, ...this.pollingOverrides });
    const validationErrors = (0, import_config.validateConfig)(this.effectivePollingConfig);
    if (validationErrors.length) {
      this.pollingOverrides = {};
      this.effectivePollingConfig = nativeConfig;
      this.log.warn(`Ignoring invalid persisted polling overrides: ${validationErrors.join("; ")}`);
    }
    const lastEventPoll = await this.getStateAsync("polling.lastEventPoll");
    await this.setStateAsync("polling.lastEventPoll", {
      val: formatUtcDateTime(lastEventPoll?.val),
      ack: true
    });
    await this.persistPollingOverrides();
    await this.updatePollingGlobalStates();
  }
  async createPollingState(id, name, common) {
    const stateId = `polling.${id}`;
    await this.setObjectNotExistsAsync(stateId, { type: "state", common: { name, ...common }, native: {} });
    await this.extendObjectAsync(stateId, { common: { name, ...common } });
  }
  async removeStateUnit(stateId) {
    const object = await this.getObjectAsync(stateId);
    if (!object || object.common.unit === void 0) {
      return;
    }
    const common = { ...object.common };
    delete common.unit;
    await this.setObjectAsync(stateId, { ...object, common });
  }
  nativePollingSnapshot() {
    const config = this.nativePollingConfig;
    return {
      ...Object.fromEntries(
        POWER_SAVING_NATIVE_FIELDS.filter((field) => field !== "pollingMode").map((field) => [
          field,
          config[field]
        ])
      ),
      pollingMode: this.nativePollingMode
    };
  }
  selectedPollingMode() {
    return this.pollingOverrides.pollingMode ?? this.nativePollingMode;
  }
  currentPollingSettingsOverrides() {
    const config = this.effectivePollingConfig;
    return {
      powerSavingCacheIntervalSeconds: config.powerSavingCacheIntervalSeconds,
      powerSavingActiveIntervalSeconds: config.powerSavingActiveIntervalSeconds,
      powerSavingAfterShutdownIntervalSeconds: config.powerSavingAfterShutdownIntervalSeconds,
      powerSavingAfterShutdownGraceSeconds: config.powerSavingAfterShutdownGraceSeconds,
      powerSavingParkedIntervalMinutes: config.powerSavingParkedIntervalMinutes,
      powerSavingMaxLiveAttempts: config.powerSavingMaxLiveAttempts,
      powerSavingEventsEnabled: config.powerSavingEventsEnabled,
      powerSavingEventIntervalSeconds: config.powerSavingEventIntervalSeconds,
      powerSavingRefreshAfterCommand: config.powerSavingRefreshAfterCommand
    };
  }
  isValidPollingOverride(field, value) {
    if (field === "pollingMode") {
      return isPollingMode(value);
    }
    if (field === "powerSavingEventsEnabled" || field === "powerSavingRefreshAfterCommand") {
      return typeof value === "boolean";
    }
    if (typeof value !== "number" || !Number.isInteger(value)) {
      return false;
    }
    if (field === "powerSavingAfterShutdownGraceSeconds") {
      return value >= 0 && value <= 3600;
    }
    if (field === "powerSavingParkedIntervalMinutes") {
      return value === 0 || value >= 60 && value <= 35791;
    }
    if (field === "powerSavingMaxLiveAttempts") {
      return value >= 1 && value <= 5;
    }
    return value >= 60 && value <= import_config.MAX_POLL_INTERVAL_SECONDS;
  }
  async persistPollingOverrides() {
    if (!this.nativePollingConfig) {
      return;
    }
    const stored = {
      version: POLLING_RUNTIME_OVERRIDE_VERSION,
      nativeSnapshot: this.nativePollingSnapshot(),
      overrides: this.pollingOverrides
    };
    await this.setStateAsync(POLLING_RUNTIME_OVERRIDES_STATE, { val: JSON.stringify(stored), ack: true });
  }
  async updatePollingGlobalStates() {
    const config = this.effectivePollingConfig;
    if (!config) {
      return;
    }
    const selectedMode = this.selectedPollingMode();
    const values = {
      cacheInterval: config.powerSavingCacheIntervalSeconds,
      activeInterval: config.powerSavingActiveIntervalSeconds,
      parkedInterval: config.powerSavingParkedIntervalMinutes,
      afterShutdownInterval: config.powerSavingAfterShutdownIntervalSeconds,
      afterShutdownGrace: config.powerSavingAfterShutdownGraceSeconds,
      maxLiveAttempts: config.powerSavingMaxLiveAttempts,
      eventsEnabled: config.powerSavingEventsEnabled,
      eventInterval: config.powerSavingEventIntervalSeconds,
      refreshAfterCommand: config.powerSavingRefreshAfterCommand,
      mode: selectedMode,
      eventsStatus: config.pollingMode !== "powerSaving" || !config.powerSavingEventsEnabled ? "disabled" : "unsupported",
      lastError: ""
    };
    for (const [id, value] of Object.entries(values)) {
      await this.setStateAsync(`polling.${id}`, { val: value, ack: true });
    }
  }
  pollingSettings() {
    const config = this.effectivePollingConfig;
    return {
      cacheIntervalSeconds: config.powerSavingCacheIntervalSeconds,
      activeIntervalSeconds: config.powerSavingActiveIntervalSeconds,
      afterShutdownIntervalSeconds: config.powerSavingAfterShutdownIntervalSeconds,
      afterShutdownGraceSeconds: config.powerSavingAfterShutdownGraceSeconds,
      parkedIntervalMinutes: config.powerSavingParkedIntervalMinutes
    };
  }
  isPowerSavingMode() {
    return this.effectivePollingConfig?.pollingMode === "powerSaving";
  }
  async applyPollingRuntimeState(id, value) {
    if (id === "resetOverrides") {
      if (value !== true) {
        await this.setStateAsync("polling.resetOverrides", { val: false, ack: true });
        return true;
      }
      const previousConfig2 = this.effectivePollingConfig;
      this.pollingOverrides = {};
      this.effectivePollingConfig = this.nativePollingConfig;
      await this.persistPollingOverrides();
      await this.setStateAsync("polling.resetOverrides", { val: false, ack: true });
      await this.updatePollingGlobalStates();
      this.pollingGeneration += 1;
      if (previousConfig2?.pollingMode !== this.effectivePollingConfig?.pollingMode) {
        this.pollingModeGeneration += 1;
        if (!this.isPowerSavingMode()) {
          this.pendingCommandRefreshVins.clear();
        }
      }
      this.pollTimer.clear();
      if (previousConfig2?.pollingMode !== this.effectivePollingConfig?.pollingMode) {
        if (this.isPowerSavingMode()) {
          await this.initializePowerSavingVehicles();
        }
      } else if (this.isPowerSavingMode()) {
        const now = Date.now();
        for (const vehicle of this.vehicles) {
          this.pollingCoordinator.reschedule(vehicle.vin, now, this.pollingSettings());
          await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
        }
      }
      this.scheduleNextPoll();
      return true;
    }
    let nextOverrides;
    if (id === "mode") {
      const mode = value;
      if (!isPollingMode(mode)) {
        return false;
      }
      nextOverrides = mode !== "standard" && mode !== "powerSaving" ? { pollingMode: mode } : { ...this.currentPollingSettingsOverrides(), pollingMode: mode };
    } else if (id in pollingRuntimeStateToField) {
      const field = pollingRuntimeStateToField[id];
      if (!this.isValidPollingOverride(field, value)) {
        return false;
      }
      const currentMode = this.selectedPollingMode();
      nextOverrides = currentMode !== "standard" && currentMode !== "powerSaving" ? { ...this.currentPollingSettingsOverrides(), pollingMode: "powerSaving" } : { ...this.pollingOverrides };
      nextOverrides[field] = value;
    } else {
      return false;
    }
    const candidate = (0, import_config.normalizeConfig)({ ...this.nativePollingConfig, ...nextOverrides });
    const errors = (0, import_config.validateConfig)(candidate);
    if (errors.length) {
      await this.setStateAsync("polling.lastError", errors.join("; "), true);
      return false;
    }
    const previousConfig = this.effectivePollingConfig;
    this.pollingOverrides = nextOverrides;
    this.effectivePollingConfig = candidate;
    await this.persistPollingOverrides();
    await this.updatePollingGlobalStates();
    this.pollingGeneration += 1;
    if (previousConfig?.pollingMode !== candidate.pollingMode) {
      this.pollingModeGeneration += 1;
      if (candidate.pollingMode !== "powerSaving") {
        this.pendingCommandRefreshVins.clear();
      }
    }
    this.pollTimer.clear();
    if (previousConfig?.pollingMode !== candidate.pollingMode && candidate.pollingMode === "powerSaving") {
      await this.initializePowerSavingVehicles();
    } else if (candidate.pollingMode === "powerSaving") {
      const now = Date.now();
      for (const vehicle of this.vehicles) {
        this.pollingCoordinator.reschedule(vehicle.vin, now, this.pollingSettings());
        await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
      }
    }
    this.scheduleNextPoll();
    return true;
  }
  async handlePollingStateChange(id, state) {
    const prefix = `${this.namespace}.polling.`;
    if (!id.startsWith(prefix)) {
      return false;
    }
    const relativeId = id.slice(prefix.length);
    if (relativeId === "resetOverrides" || relativeId === "mode" || relativeId in pollingRuntimeStateToField) {
      const accepted = await this.applyPollingRuntimeState(relativeId, state.val);
      if (!accepted) {
        await this.updatePollingGlobalStates();
        await this.setStateAsync("polling.lastError", `Invalid runtime polling value for ${relativeId}`, true);
        this.log.warn(`Ignored invalid runtime polling value for ${relativeId}`);
      }
      return true;
    }
    return false;
  }
  async clearDeprecatedCredentials() {
    const cleared = await (0, import_credentials.clearDeprecatedNativeCredentials)(
      this.config,
      (config) => this.updateConfig(config)
    );
    if (!cleared) {
      this.log.warn("Could not clear deprecated iSmart login values from the adapter configuration");
    }
    return cleared;
  }
  async resolveCentralCredential(credentialId) {
    let credential;
    try {
      credential = await utils.Credentials.getCredentials(
        this,
        credentialId
      );
    } catch {
      throw new Error("The selected central iSmart credential is unavailable");
    }
    try {
      return (0, import_credentials.getLoginPasswordCredential)(credential, (values) => utils.Credentials.getCredentialForm(values));
    } catch {
      throw new Error("Select a custom Login/Password credential for the iSmart account");
    }
  }
  async authenticate() {
    if (!this.client || !this.loginOptions || this.stopping) {
      throw new Error("Adapter is stopping or not initialized");
    }
    const attempt = this.loginHealth.begin();
    try {
      const credentialId = this.config.credentialId?.trim();
      if (!credentialId) {
        throw new Error("An ioBroker Login/Password credential is required");
      }
      const credential = await this.resolveCentralCredential(credentialId);
      if (this.stopping) {
        return;
      }
      this.loginOptions.accountIdentifier = credential.accountIdentifier;
      this.loginOptions.password = credential.password;
      const login = await this.client.login(this.loginOptions, this.abortController.signal);
      if (this.stopping) {
        return;
      }
      this.loginHealth.finish(attempt, Date.now());
      this.accessToken = login.accessToken;
      this.accessTokenExpiresAt = Date.now() + login.expiresIn * 1e3;
      await this.setState("info.connection", true, true);
    } catch (error) {
      if (!this.stopping) {
        this.loginHealth.finish(attempt, Date.now(), error);
        this.accessTokenExpiresAt = 0;
        await this.setState("info.connection", false, true).catch(
          () => this.log.warn("Could not update connection status after authentication failed.")
        );
      }
      throw error;
    }
  }
  onMessage(message) {
    if (message?.command === "getHealth" && message.callback) {
      this.sendTo(
        message.from,
        message.command,
        this.stopping ? [] : this.loginHealth.findings(),
        message.callback
      );
    }
  }
  triggerRefresh(manual = false) {
    if (manual) {
      this.manualRefreshPending = true;
    }
    this.pollTimer.clear();
    void this.refreshVehicleStatuses().catch((error) => {
      const details = error instanceof Error ? error.message : "Unknown refresh error";
      this.log.error(`Vehicle status refresh failed: ${details}`);
    });
  }
  triggerPostCommandRefresh(vin) {
    if (this.stopping || !this.isPowerSavingMode() || !this.effectivePollingConfig?.powerSavingRefreshAfterCommand) {
      return;
    }
    this.pendingCommandRefreshVins.add(vin);
    this.triggerRefresh();
  }
  scheduleNextPoll() {
    if (this.stopping) {
      return;
    }
    if (this.isPowerSavingMode()) {
      const nextDueAt = this.pollingCoordinator.nextDueAt();
      if (nextDueAt !== void 0) {
        this.pollTimer.schedule(() => this.triggerRefresh(), Math.max(0, nextDueAt - Date.now()));
      }
      return;
    }
    if (this.pollIntervalMilliseconds === void 0) {
      return;
    }
    this.pollTimer.schedule(() => this.triggerRefresh(), this.pollIntervalMilliseconds);
  }
  async refreshVehicleStatuses() {
    if (this.isPowerSavingMode()) {
      await this.refreshPowerSavingVehicleStatuses();
      return;
    }
    if (this.stopping || !this.client || !this.loginOptions || !this.accessToken) {
      return;
    }
    if (!this.refreshPollQueue.request()) {
      return;
    }
    const statusErrors = [];
    const modeGeneration = this.pollingModeGeneration;
    let followUpUsed = false;
    try {
      do {
        this.refreshPollQueue.clearQueuedRefresh();
        const manualRefresh = this.manualRefreshPending;
        this.manualRefreshPending = false;
        for (const vehicle of this.vehicles) {
          await this.beginSocCycle(vehicle.vin);
        }
        for (const vehicle of this.vehicles) {
          if (this.stopping || this.isPowerSavingMode() || modeGeneration !== this.pollingModeGeneration) {
            break;
          }
          if (Date.now() >= this.accessTokenExpiresAt - 6e4) {
            try {
              await this.authenticate();
            } catch (error) {
              if (this.stopping) {
                break;
              }
              const details = error instanceof Error ? error.message : "Unknown authentication error";
              statusErrors.push(`SAIC re-authentication failed: ${details}`);
              await this.setState("info.connection", false, true);
              for (const item of this.vehicles) {
                await this.markSocIfNoObservation(item.vin).catch(
                  () => this.log.debug("Could not mark stale SoC.")
                );
              }
              break;
            }
          }
          if (this.stopping || this.isPowerSavingMode() || modeGeneration !== this.pollingModeGeneration) {
            break;
          }
          try {
            await this.restorePollingCounters(vehicle.vin, Date.now());
            this.pollingCoordinator.markChargingAttempt(vehicle.vin);
            await this.updateVehiclePollingDiagnostics(vehicle.vin);
            const charging = await this.client.getVehicleChargingStatus(
              this.loginOptions,
              this.accessToken,
              vehicle.vin,
              this.abortController.signal
            );
            this.pollingCoordinator.recordChargingSuccess(vehicle.vin, Date.now());
            await this.createVehicleChargingObjects(vehicle.vin, charging, vehicle.series);
          } catch (error) {
            if (this.stopping) {
              break;
            }
            const details = error instanceof Error ? error.message : "Unknown charging data error";
            await this.markStateOfChargeUnavailable(vehicle.vin);
            statusErrors.push(`Charging data request failed for ${vehicle.vin}: ${details}`);
            this.log.warn(`Could not retrieve charging data for vehicle ${vehicle.vin}: ${details}`);
          }
          let status;
          if (this.stopping || this.isPowerSavingMode() || modeGeneration !== this.pollingModeGeneration) {
            break;
          }
          const requestOptions = {
            canStartAttempt: () => !this.stopping && !this.isPowerSavingMode() && modeGeneration === this.pollingModeGeneration,
            onAttempt: async () => {
              const attemptTime = Date.now();
              await this.restorePollingCounters(vehicle.vin, attemptTime);
              this.pollingCoordinator.markLiveAttempt(
                vehicle.vin,
                attemptTime,
                manualRefresh ? "manual" : "standard"
              );
              await this.updateVehiclePollingDiagnostics(vehicle.vin, attemptTime);
            }
          };
          try {
            this.log.debug(`Refreshing live status for ${vehicle.vin}`);
            status = await this.client.getVehicleStatus(
              this.loginOptions,
              this.accessToken,
              vehicle.vin,
              this.abortController.signal,
              requestOptions
            );
          } catch (error) {
            if (this.stopping || this.isPowerSavingMode() || modeGeneration !== this.pollingModeGeneration) {
              break;
            }
            if (error instanceof import_saic_client.SaicHttpError && (error.status === 401 || error.status === 403)) {
              try {
                await this.authenticate();
                status = await this.client.getVehicleStatus(
                  this.loginOptions,
                  this.accessToken,
                  vehicle.vin,
                  this.abortController.signal,
                  requestOptions
                );
              } catch (reauthError) {
                if (this.stopping) {
                  break;
                }
                const details = reauthError instanceof Error ? reauthError.message : "Unknown authentication error";
                statusErrors.push(`SAIC re-authentication failed for ${vehicle.vin}: ${details}`);
                await this.setState("info.connection", false, true);
                continue;
              }
            } else {
              const details = error instanceof Error ? error.message : "Unknown error";
              const diagnostic = error instanceof import_saic_client.SaicRemoteInstructionError ? `SAIC/MG returned remote instruction code 4 for ${vehicle.vin}; this is a response from the MG/SAIC service or vehicle, not an adapter parsing/processing error. Diagnostic: ${details}` : details;
              statusErrors.push(`Vehicle status request failed for ${vehicle.vin}: ${diagnostic}`);
              this.log.warn(
                `Could not retrieve current status for vehicle ${vehicle.vin}: ${diagnostic}`
              );
              let cachedStatus;
              try {
                this.log.debug(`Refreshing cached status as fallback for ${vehicle.vin}`);
                await this.restorePollingCounters(vehicle.vin, Date.now());
                this.pollingCoordinator.markCacheAttempt(vehicle.vin);
                await this.updateVehiclePollingDiagnostics(vehicle.vin);
                cachedStatus = await this.client.getCachedVehicleStatus(
                  this.loginOptions,
                  this.accessToken,
                  vehicle.vin,
                  this.abortController.signal
                );
                this.pollingCoordinator.recordCacheFetchSuccess(vehicle.vin, Date.now());
                await this.updateVehiclePollingDiagnostics(vehicle.vin);
              } catch (cacheError) {
                if (this.stopping) {
                  break;
                }
                const cacheDetails = cacheError instanceof Error ? cacheError.message : "Unknown error";
                statusErrors.push(
                  `Cached vehicle status request failed for ${vehicle.vin}: ${cacheDetails}`
                );
                this.log.warn(
                  `Could not retrieve cached status for vehicle ${vehicle.vin}: ${cacheDetails}`
                );
                continue;
              }
              try {
                if (EXPOSE_SOURCE_STATUS_DATAPOINTS) {
                  await this.createVehicleStatusObjects(
                    vehicle.vin,
                    cachedStatus,
                    "cachedStatus",
                    "cachedStatus"
                  );
                }
                await this.createCanonicalVehicleStatusObjects(vehicle.vin, cachedStatus, "cached");
              } catch (error2) {
                const writeDetails = error2 instanceof Error ? error2.message : "Unknown state write error";
                statusErrors.push(`Could not write cached status for ${vehicle.vin}: ${writeDetails}`);
                this.log.error(`Could not write cached status for ${vehicle.vin}: ${writeDetails}`);
              }
              continue;
            }
          }
          if (this.stopping) {
            break;
          }
          if (!(0, import_saic_client.isVehicleStatusNotOlder)(status.statusTime, this.lastStatusTimes.get(vehicle.vin))) {
            statusErrors.push(`Ignored older live status for ${vehicle.vin}`);
            continue;
          }
          const originalTripStatus = status;
          if (status.basicVehicleStatus.mileage === void 0) {
            try {
              await this.restorePollingCounters(vehicle.vin, Date.now());
              this.pollingCoordinator.markCacheAttempt(vehicle.vin);
              await this.updateVehiclePollingDiagnostics(vehicle.vin);
              const cachedStatus = await this.client.getCachedVehicleStatus(
                this.loginOptions,
                this.accessToken,
                vehicle.vin,
                this.abortController.signal
              );
              this.pollingCoordinator.recordCacheFetchSuccess(vehicle.vin, Date.now());
              await this.updateVehiclePollingDiagnostics(vehicle.vin);
              if (!this.stopping) {
                await this.updateSocFromStatus(vehicle.vin, cachedStatus);
              }
              const cachedMileage = cachedStatus.basicVehicleStatus.mileage;
              const mileage = (0, import_status_metadata.resolveOdometerValue)(void 0, cachedMileage);
              if (mileage !== void 0) {
                status = {
                  ...status,
                  basicVehicleStatus: { ...status.basicVehicleStatus, mileage }
                };
                this.log.debug(
                  `Used cached odometer for ${vehicle.vin} because live status omitted mileage`
                );
              }
            } catch (cacheError) {
              if (this.stopping) {
                break;
              }
              const details = cacheError instanceof Error ? cacheError.message : "Unknown cache error";
              this.log.debug(`Could not retrieve cached odometer for ${vehicle.vin}: ${details}`);
            }
          }
          try {
            this.log.debug(
              `Received live status for ${vehicle.vin}: ${Object.keys(status.basicVehicleStatus).length} basic fields, statusTime ${status.statusTime ?? "missing"}`
            );
            if (EXPOSE_SOURCE_STATUS_DATAPOINTS) {
              await this.createVehicleStatusObjects(vehicle.vin, status, "liveStatus", "liveStatus");
            }
            await this.createCanonicalVehicleStatusObjects(vehicle.vin, status, "live", originalTripStatus);
            if (!this.stopping && status.statusTime !== void 0) {
              this.lastStatusTimes.set(vehicle.vin, status.statusTime);
              if ((0, import_saic_client.isVehicleStatusNotOlder)(
                status.statusTime,
                this.lastCanonicalStatusTimes.get(vehicle.vin)
              )) {
                this.lastCanonicalStatusTimes.set(vehicle.vin, status.statusTime);
              }
            }
            this.pollingCoordinator.recordLiveStatus(
              vehicle.vin,
              status,
              Date.now(),
              this.pollingSettings()
            );
            await this.updateVehiclePollingDiagnostics(vehicle.vin);
            this.log.debug(`Created/updated live status objects for ${vehicle.vin}`);
          } catch (error) {
            const details = error instanceof Error ? error.message : "Unknown state write error";
            statusErrors.push(`Could not write live status for ${vehicle.vin}: ${details}`);
            this.log.error(`Could not write live status for ${vehicle.vin}: ${details}`);
          }
        }
        for (const vehicle of this.vehicles) {
          await this.expireClimateObservations(vehicle.vin).catch(
            () => this.log.debug("Could not expire climate observations.")
          );
        }
        if (this.refreshPollQueue.hasQueuedRefresh && followUpUsed) {
          this.refreshPollQueue.clearQueuedRefresh();
        } else if (this.refreshPollQueue.hasQueuedRefresh) {
          followUpUsed = true;
        }
      } while (this.refreshPollQueue.hasQueuedRefresh && !this.stopping);
      if (!this.stopping) {
        await this.setState("info.lastError", statusErrors.join("; "), true);
        await this.recordPollingError(statusErrors.join("; "));
      }
    } finally {
      this.refreshPollQueue.finish(
        this.stopping,
        () => this.triggerRefresh(),
        () => this.scheduleNextPoll()
      );
    }
  }
  async refreshPowerSavingVehicleStatuses() {
    if (this.stopping || !this.client || !this.loginOptions || !this.accessToken || !this.effectivePollingConfig) {
      return;
    }
    if (!this.refreshPollQueue.request()) {
      return;
    }
    const statusErrors = [];
    let followUpUsed = false;
    try {
      do {
        this.refreshPollQueue.clearQueuedRefresh();
        const manualRefresh = this.manualRefreshPending;
        this.manualRefreshPending = false;
        const generation = this.pollingGeneration;
        for (const vehicle of this.vehicles) {
          if (this.stopping || !manualRefresh && (!this.isPowerSavingMode() || generation !== this.pollingGeneration)) {
            break;
          }
          await this.beginSocCycle(vehicle.vin);
          const commandRefresh = this.pendingCommandRefreshVins.delete(vehicle.vin);
          let progress = this.pollingCoordinator.get(vehicle.vin);
          if (!progress) {
            this.pollingCoordinator.initialize(vehicle.vin, Date.now(), this.pollingSettings());
            await this.restorePollingCounters(vehicle.vin, Date.now());
            progress = this.pollingCoordinator.get(vehicle.vin);
          }
          let now = Date.now();
          this.pollingCoordinator.expireEvidence(vehicle.vin, now, this.pollingSettings());
          await this.restorePollingCounters(vehicle.vin, now);
          if (manualRefresh || now >= progress.nextCacheAt) {
            try {
              if (now >= this.accessTokenExpiresAt - 6e4) {
                await this.authenticate();
                if (this.stopping || !manualRefresh && generation !== this.pollingGeneration) {
                  break;
                }
                if (!this.accessToken) {
                  throw new Error("SAIC authentication did not return an access token");
                }
              }
              this.pollingCoordinator.markCacheAttempt(vehicle.vin);
              await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
              let cachedStatus;
              try {
                cachedStatus = await this.client.getCachedVehicleStatus(
                  this.loginOptions,
                  this.accessToken,
                  vehicle.vin,
                  this.abortController.signal
                );
              } catch (error) {
                if (!(error instanceof import_saic_client.SaicHttpError && (error.status === 401 || error.status === 403))) {
                  throw error;
                }
                await this.authenticate();
                if (this.stopping || !manualRefresh && (generation !== this.pollingGeneration || !this.isPowerSavingMode())) {
                  break;
                }
                if (!this.accessToken) {
                  throw new Error("SAIC authentication did not return an access token");
                }
                this.pollingCoordinator.markCacheAttempt(vehicle.vin);
                await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
                cachedStatus = await this.client.getCachedVehicleStatus(
                  this.loginOptions,
                  this.accessToken,
                  vehicle.vin,
                  this.abortController.signal
                );
              }
              now = Date.now();
              this.pollingCoordinator.recordCacheFetchSuccess(vehicle.vin, now);
              if (this.canAcceptPowerSavingStatus(vehicle.vin, cachedStatus, now)) {
                this.pollingCoordinator.recordCacheStatus(
                  vehicle.vin,
                  cachedStatus,
                  now,
                  this.pollingSettings()
                );
                await this.createCanonicalVehicleStatusObjects(vehicle.vin, cachedStatus, "cached");
                if (cachedStatus.statusTime !== void 0) {
                  this.lastStatusTimes.set(vehicle.vin, cachedStatus.statusTime);
                }
              } else {
                this.log.debug(`Ignored older cached status for ${vehicle.vin}`);
              }
            } catch (error) {
              if (this.stopping) {
                break;
              }
              const details = error instanceof Error ? error.message : "Unknown cache error";
              statusErrors.push(`Cached vehicle status request failed for ${vehicle.vin}: ${details}`);
              this.log.debug(`Could not retrieve cached status for ${vehicle.vin}: ${details}`);
              await this.recordPollingError(`Cache request failed for ${vehicle.vin}: ${details}`);
              await this.markSocIfNoObservation(vehicle.vin).catch(
                () => this.log.debug("Could not mark stale SoC.")
              );
            } finally {
              this.pollingCoordinator.finishCacheCycle(vehicle.vin, Date.now(), this.pollingSettings());
              await this.updateVehiclePollingDiagnostics(vehicle.vin);
            }
          }
          if (this.stopping || !manualRefresh && (generation !== this.pollingGeneration || !this.isPowerSavingMode())) {
            break;
          }
          const decision = manualRefresh ? { allowed: true, reason: "manual", intervalSeconds: 0 } : commandRefresh ? { allowed: true, reason: "command", intervalSeconds: 0 } : this.pollingCoordinator.decideLive(vehicle.vin, Date.now(), this.pollingSettings());
          const reason = manualRefresh ? "manual" : commandRefresh ? "command" : decision.reason;
          const canStartPowerSavingRequest = () => !this.stopping && (manualRefresh || generation === this.pollingGeneration && this.isPowerSavingMode()) && (manualRefresh || commandRefresh || this.pollingCoordinator.decideLive(vehicle.vin, Date.now(), this.pollingSettings()).allowed);
          let liveSucceeded = false;
          try {
            const result = await (0, import_power_saving_polling.executePowerSavingRequestCycle)(
              {
                manualRefresh,
                commandRefresh,
                liveAllowed: decision.allowed,
                liveReason: reason
              },
              {
                beforeRequests: async () => {
                  if (Date.now() >= this.accessTokenExpiresAt - 6e4) {
                    await this.authenticate();
                  }
                  if (!canStartPowerSavingRequest()) {
                    throw new import_saic_client.SaicVehicleStatusPolicyError();
                  }
                },
                requestCharging: async () => {
                  await this.restorePollingCounters(vehicle.vin, Date.now());
                  if (!canStartPowerSavingRequest()) {
                    throw new import_saic_client.SaicVehicleStatusPolicyError();
                  }
                  this.pollingCoordinator.markChargingAttempt(vehicle.vin);
                  const chargingRequest = this.client.getVehicleChargingStatus(
                    this.loginOptions,
                    this.accessToken,
                    vehicle.vin,
                    this.abortController.signal
                  );
                  void this.updateVehiclePollingDiagnostics(vehicle.vin).catch(
                    (error) => this.log.debug(
                      `Could not update polling diagnostics for ${vehicle.vin}: ${String(error)}`
                    )
                  );
                  const charging = await chargingRequest;
                  if (this.stopping || !manualRefresh && generation !== this.pollingGeneration) {
                    throw new import_saic_client.SaicVehicleStatusPolicyError();
                  }
                  this.pollingCoordinator.recordChargingSuccess(vehicle.vin, Date.now());
                  await this.createVehicleChargingObjects(vehicle.vin, charging, vehicle.series);
                },
                onChargingError: async (error) => {
                  if (this.stopping || !manualRefresh && generation !== this.pollingGeneration) {
                    return;
                  }
                  await this.markStateOfChargeUnavailable(vehicle.vin).catch(
                    () => this.log.debug("Could not mark unavailable state-of-charge data.")
                  );
                  const details = error instanceof Error ? error.message : "Unknown charging data error";
                  statusErrors.push(`Charging data request failed for ${vehicle.vin}: ${details}`);
                  this.log.debug(`Could not retrieve charging data for ${vehicle.vin}: ${details}`);
                },
                requestLive: () => (0, import_power_saving_polling.requestPowerSavingLiveStatus)({
                  client: this.client,
                  loginOptions: this.loginOptions,
                  accessToken: () => this.accessToken,
                  vin: vehicle.vin,
                  signal: this.abortController.signal,
                  maxAttempts: this.effectivePollingConfig.powerSavingMaxLiveAttempts,
                  canStartAttempt: canStartPowerSavingRequest,
                  authenticate: () => this.authenticate(),
                  onAttempt: async () => {
                    await this.restorePollingCounters(vehicle.vin, Date.now());
                  },
                  onAttemptStarted: () => {
                    const attemptTime = Date.now();
                    this.pollingCoordinator.markLiveAttempt(vehicle.vin, attemptTime, reason);
                    void this.updateVehiclePollingDiagnostics(vehicle.vin, attemptTime).catch(
                      (error) => this.log.debug(
                        `Could not update polling diagnostics for ${vehicle.vin}: ${String(error)}`
                      )
                    );
                  }
                })
              }
            );
            if (!result.liveStarted) {
              await this.updateVehiclePollingDiagnostics(vehicle.vin);
              continue;
            }
            const status = result.status;
            if (this.stopping || !manualRefresh && generation !== this.pollingGeneration) {
              break;
            }
            if (!this.canAcceptPowerSavingStatus(vehicle.vin, status)) {
              throw new Error("Ignored older live vehicle status");
            }
            this.pollingCoordinator.recordLiveStatus(
              vehicle.vin,
              status,
              Date.now(),
              this.pollingSettings()
            );
            await this.createCanonicalVehicleStatusObjects(vehicle.vin, status, "live");
            if (status.statusTime !== void 0) {
              this.lastStatusTimes.set(vehicle.vin, status.statusTime);
            }
            liveSucceeded = true;
          } catch (error) {
            if (this.stopping || !manualRefresh && generation !== this.pollingGeneration) {
              break;
            }
            if (!(error instanceof import_saic_client.SaicVehicleStatusPolicyError)) {
              const details = error instanceof Error ? error.message : "Unknown live status error";
              statusErrors.push(`Vehicle status request failed for ${vehicle.vin}: ${details}`);
              this.pollingCoordinator.recordLiveFailure(vehicle.vin, Date.now(), this.pollingSettings());
              this.log.debug(`Could not retrieve live status for ${vehicle.vin}: ${details}`);
              await this.recordPollingError(`Live request failed for ${vehicle.vin}: ${details}`);
              await this.markSocIfNoObservation(vehicle.vin).catch(
                () => this.log.debug("Could not mark stale SoC.")
              );
            }
          }
          if (liveSucceeded) {
            this.pollingCoordinator.finishLiveCycle(vehicle.vin, Date.now(), this.pollingSettings());
          }
          await this.updateVehiclePollingDiagnostics(vehicle.vin);
        }
        for (const vehicle of this.vehicles) {
          await this.expireClimateObservations(vehicle.vin).catch(
            () => this.log.debug("Could not expire climate observations.")
          );
        }
        if (this.refreshPollQueue.hasQueuedRefresh && followUpUsed) {
          this.refreshPollQueue.clearQueuedRefresh();
        } else if (this.refreshPollQueue.hasQueuedRefresh) {
          followUpUsed = true;
        }
      } while (this.refreshPollQueue.hasQueuedRefresh && !this.stopping);
      if (!this.stopping) {
        await this.setState("info.lastError", statusErrors.join("; "), true);
        await this.recordPollingError(statusErrors.join("; "));
      }
    } finally {
      this.refreshPollQueue.finish(
        this.stopping,
        () => this.triggerRefresh(),
        () => this.scheduleNextPoll()
      );
    }
  }
  async loadRuntimeLanguage() {
    try {
      const systemConfig = await this.getForeignObjectAsync("system.config");
      const language = systemConfig?.common?.language;
      if (typeof language === "string") {
        this.runtimeLanguage = language;
      }
    } catch {
      this.runtimeLanguage = "en";
    }
  }
  onStateChange(id, state) {
    if (this.stopping) {
      return;
    }
    const eventId = (0, import_refresh_command.normalizeStateChangeId)(id, this.namespace);
    if ((0, import_refresh_command.isRefreshCommand)(id, this.namespace, state)) {
      void this.setStateAsync("commands.refresh", { val: false, ack: true }).catch((error) => {
        const details = error instanceof Error ? error.message : "Unknown state error";
        this.log.error(`Could not acknowledge refresh command: ${details}`);
      });
      this.triggerRefresh(true);
      return;
    }
    if (eventId.startsWith(`${this.namespace}.polling.`)) {
      if (state && !state.ack) {
        void this.handlePollingStateChange(eventId, state).catch((error) => {
          const details = error instanceof Error ? error.message : "Unknown polling state error";
          this.log.error(`Could not process runtime polling setting: ${details}`);
        });
      }
      return;
    }
    if (!state || state.ack) {
      return;
    }
    const accessSettingVehicle = this.vehicles.find(({ vin }) => {
      const root = `vehicles.${this.getVehicleObjectId(vin)}`;
      return [
        "commands.access.windowControlEnabled",
        "commands.access.powerTailgateEnabled",
        "status.tires.tyrePressureLowThreshold"
      ].some((path) => eventId === `${this.namespace}.${root}.${path}`);
    });
    if (accessSettingVehicle) {
      void this.handleAccessSetting(accessSettingVehicle, eventId.slice(this.namespace.length + 1), state).catch(
        () => this.log.error("Could not update vehicle access or tyre setting.")
      );
      return;
    }
    for (const vehicle2 of this.vehicles) {
      const control = import_climate_controls.climateControlKeys.find(
        (key) => eventId === `${this.namespace}.${this.climateControlId(vehicle2.vin, key)}`
      );
      if (control) {
        void this.executeClimateControl(vehicle2, control, state.val).catch(
          () => this.log.error("Could not complete climate state handling.")
        );
        return;
      }
    }
    const batteryVehicle = this.vehicles.find(({ vin }) => {
      const ids = this.batteryStateIds.get(vin.toLowerCase());
      return ids && [ids.grossOverride, ids.netOverride, ids.overridesCommit].some(
        (id2) => eventId === `${this.namespace}.${id2}`
      );
    });
    if (batteryVehicle) {
      const ids = this.batteryStateIds.get(batteryVehicle.vin.toLowerCase());
      void this.enqueueBatteryWork(batteryVehicle.vin, () => {
        if (eventId === `${this.namespace}.${ids.overridesCommit}`) {
          return this.handleBatteryCapacityPairCommit(batteryVehicle.vin, state);
        }
        const kind = eventId === `${this.namespace}.${ids.grossOverride}` ? "gross" : "net";
        return this.handleBatteryCapacityOverride(batteryVehicle.vin, state, kind);
      }).catch(() => this.log.error("Could not process battery capacity override"));
      return;
    }
    const settingAction = settingActions.find(
      ({ id: actionId }) => this.vehicles.some(
        ({ vin }) => eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, actionId)}`
      )
    );
    const settingVehicle = this.vehicles.find(
      ({ vin }) => settingAction && eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, settingAction.id)}`
    );
    if (settingAction && settingVehicle) {
      if (state.val === true) {
        void this.executeVehicleSetting(settingVehicle.vin, settingAction.id).catch(
          () => this.log.error("Could not complete vehicle setting state handling.")
        );
      }
      return;
    }
    const settingInput = this.vehicles.flatMap(
      ({ vin }) => Object.keys(settingGroups).filter((stateId) => stateId !== "driverSeatHeatLevel" && stateId !== "passengerSeatHeatLevel").map((stateId) => ({ vin, stateId }))
    ).find(({ vin, stateId }) => eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, stateId)}`);
    if (settingInput) {
      const stateId = this.vehicleCommandStatePath(settingInput.vin, settingInput.stateId);
      this.pendingSettingEdits.set(stateId, ++this.settingEditSequence);
      void this.acknowledgeSettingEdit(stateId, state.val);
      return;
    }
    const seatHeating = this.vehicles.flatMap(
      ({ vin }) => ["driverSeatHeatLevel", "passengerSeatHeatLevel"].map((stateId) => ({ vin, stateId }))
    ).find(({ vin, stateId }) => eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, stateId)}`);
    if (seatHeating) {
      const seat = seatHeating.stateId === "driverSeatHeatLevel" ? "driver" : "passenger";
      void this.executeSeatHeating(seatHeating.vin, seat, state.val).catch(
        () => this.log.error("Could not complete seat heating state handling.")
      );
      return;
    }
    if (state.val !== true) {
      return;
    }
    const commandEntry = vehicleCommands.find(
      ({ id: commandId }) => this.vehicles.some(
        ({ vin }) => eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, commandId)}`
      )
    );
    const vehicle = this.vehicles.find(
      ({ vin }) => commandEntry && eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, commandEntry.id)}`
    );
    if (!commandEntry || !vehicle) {
      return;
    }
    void this.executeVehicleCommand(vehicle.vin, commandEntry.id).catch(
      () => this.log.error("Could not complete vehicle command state handling.")
    );
  }
  async acknowledgeSettingEdit(stateId, value) {
    try {
      await this.persistPendingSettingEdits();
      await this.setStateAsync(stateId, { val: value, ack: true });
    } catch (error) {
      const details = error instanceof Error ? error.message : "Unknown state error";
      this.log.error(`Could not persist pending setting ${stateId}: ${details}`);
    }
  }
  async persistPendingSettingEdits() {
    const write = this.pendingSettingEditsWrite.catch(() => void 0).then(async () => {
      await this.writePendingSettingEditsFile((0, import_pending_setting_edits.serializePendingSettingEdits)(this.pendingSettingEdits.keys()));
    });
    this.pendingSettingEditsWrite = write;
    await write;
  }
  async migrateLegacyPendingSettingEdits() {
    const legacyObject = await this.getObjectAsync("internal.pendingSettingEdits");
    if (legacyObject) {
      const legacyState = await this.getStateAsync("internal.pendingSettingEdits");
      const savedFileValue = await this.readPendingSettingEditsFile();
      await (0, import_pending_setting_edits.migrateLegacyPendingSettingEdits)(
        savedFileValue,
        { exists: true, value: legacyState?.val },
        (serialized) => this.writePendingSettingEditsFile(serialized),
        () => this.delObjectAsync("internal.pendingSettingEdits")
      );
    }
    const internalObject = await this.getObjectAsync("internal");
    if (!internalObject) {
      return;
    }
    const children = await this.getObjectListAsync({
      startkey: `${this.namespace}.internal.`,
      endkey: `${this.namespace}.internal.\u9999`
    });
    if (children.rows.length === 0) {
      await this.delObjectAsync("internal");
    }
  }
  async readPendingSettingEditsFile() {
    try {
      return await (0, import_promises.readFile)(this.getPendingSettingEditsFilePath(), "utf8");
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
        return void 0;
      }
      throw error;
    }
  }
  async writePendingSettingEditsFile(serialized) {
    const target = this.getPendingSettingEditsFilePath();
    await (0, import_promises.mkdir)((0, import_node_path.dirname)(target), { recursive: true });
    const temporary = `${target}.${(0, import_node_crypto.randomUUID)()}.tmp`;
    try {
      await (0, import_promises.writeFile)(temporary, serialized, { encoding: "utf8", mode: 384, flag: "wx" });
      await (0, import_promises.rename)(temporary, target);
    } finally {
      await (0, import_promises.rm)(temporary, { force: true }).catch(() => void 0);
    }
  }
  getPendingSettingEditsFilePath() {
    return (0, import_node_path.join)(utils.getAbsoluteInstanceDataDir(this), PENDING_SETTING_EDITS_FILE);
  }
  async restorePendingSettingEdits() {
    const validStateIds = new Set(
      this.vehicles.flatMap(
        ({ vin }) => Object.keys(settingGroups).filter((stateId) => stateId !== "driverSeatHeatLevel" && stateId !== "passengerSeatHeatLevel").map((stateId) => this.vehicleCommandStatePath(vin, stateId))
      )
    );
    const savedFileValue = await this.readPendingSettingEditsFile();
    for (const stateId of (0, import_pending_setting_edits.parsePendingSettingEdits)(savedFileValue, validStateIds)) {
      this.pendingSettingEdits.set(stateId, ++this.settingEditSequence);
    }
    for (const stateId of validStateIds) {
      const currentState = await this.getStateAsync(stateId);
      if (currentState && !currentState.ack && !this.pendingSettingEdits.has(stateId)) {
        this.pendingSettingEdits.set(stateId, ++this.settingEditSequence);
      }
    }
    await this.persistPendingSettingEdits();
  }
  async loadVehicleObjectIds() {
    const objects = await this.getObjectListAsync({
      startkey: `${this.namespace}.vehicles.`,
      endkey: `${this.namespace}.vehicles.\u9999`
    });
    const namespacePrefix = `${this.namespace}.`;
    const existingDeviceIds = objects.rows.filter((row) => row.value.type === "device" && row.id.startsWith(namespacePrefix)).map((row) => row.id.slice(namespacePrefix.length));
    const existingVehicleObjectIds = (0, import_vehicle_object_ids.indexExistingVehicleObjectIds)(existingDeviceIds);
    this.vehicleObjectIds = /* @__PURE__ */ new Map();
    for (const { vin } of this.vehicles) {
      this.vehicleObjectIds.set(vin.toLowerCase(), (0, import_vehicle_object_ids.resolveVehicleObjectId)(existingVehicleObjectIds, vin));
    }
  }
  getVehicleObjectId(vin) {
    return this.vehicleObjectIds.get(vin.toLowerCase()) ?? vin;
  }
  vehicleCommandStatePath(vin, id) {
    return vehicleCommandPath(this.getVehicleObjectId(vin), id);
  }
  async writeCommandFeedbackStates(commandsPath, text, succeeded) {
    const writes = await Promise.allSettled([
      Promise.resolve().then(() => this.setStateAsync(`${commandsPath}.lastCommand`, { val: text, ack: true })),
      Promise.resolve().then(
        () => this.setStateAsync(`${commandsPath}.lastCommandSucceeded`, { val: succeeded, ack: true })
      )
    ]);
    const failedWrite = writes.find((write) => write.status === "rejected");
    if (failedWrite?.status === "rejected") {
      throw failedWrite.reason;
    }
  }
  async recoverInterruptedCommandFeedback() {
    const namespacePrefix = `${this.namespace}.`;
    try {
      const objects = await this.getObjectListAsync({
        startkey: `${namespacePrefix}vehicles.`,
        endkey: `${namespacePrefix}vehicles.\u9999`
      });
      for (const row of objects.rows) {
        if (this.stopping) {
          return;
        }
        if (row.value.type !== "state" || !row.id.endsWith(".commands.lastCommand")) {
          continue;
        }
        const stateId = row.id.slice(namespacePrefix.length);
        try {
          const state = await this.getStateAsync(stateId);
          const commandId = (0, import_command_feedback.findInProgressCommandFeedback)(state?.val, commandFeedbackCommandIds);
          if (!commandId) {
            continue;
          }
          const commandsPath = stateId.slice(0, -".lastCommand".length);
          await this.writeCommandFeedbackStates(
            commandsPath,
            (0, import_command_feedback.formatCommandFeedback)(commandId, "interrupted", this.runtimeLanguage),
            false
          );
        } catch (error) {
          const details = error instanceof Error ? error.message : "Unknown state error";
          this.log.warn(`Could not recover interrupted command feedback for ${stateId}: ${details}`);
        }
      }
    } catch (error) {
      const details = error instanceof Error ? error.message : "Unknown object-list error";
      this.log.warn(`Could not scan for interrupted command feedback: ${details}`);
    }
  }
  async setLastCommandFeedback(vin, commandId, status, attempt) {
    const commandsPath = `vehicles.${this.getVehicleObjectId(vin)}.commands`;
    try {
      await this.commandFeedbackSequence.writeIfCurrent(vin, attempt, async () => {
        if (this.stopping) {
          return;
        }
        await this.writeCommandFeedbackStates(
          commandsPath,
          (0, import_command_feedback.formatCommandFeedback)(commandId, status, this.runtimeLanguage),
          (0, import_command_feedback.isCommandSuccessful)(status)
        );
      });
    } catch {
      this.log.warn("Could not update last API command feedback");
    }
  }
  async markPersistedClimateUnavailable() {
    const prefix = `${this.namespace}.vehicles.`;
    const objects = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\u9999` });
    for (const row of objects.rows) {
      if (this.stopping) {
        return;
      }
      if (row.value.type === "state" && row.id.startsWith(prefix) && (row.value.native?.climateCapability === true || /^vehicles\.[^.]+\.status\.(?:climate\.climateMode|charging\.session\.batteryHeating(?:Active|StopReason))$/.test(
        row.id.slice(this.namespace.length + 1)
      ))) {
        await this.setStateAsync(row.id.slice(this.namespace.length + 1), { val: null, ack: true });
      }
    }
  }
  /** Clear derived values at the ordinary polling cadence without waking the car. */
  async expireClimateObservations(vin) {
    if (this.stopping) {
      return;
    }
    const key = vin.toLowerCase();
    const observation = this.lastClimateStatus?.get(key);
    const timestamp = observation?.status.statusTime;
    if (observation && (typeof timestamp !== "number" || !Number.isFinite(timestamp) || Date.now() - timestamp * 1e3 > 9e5 || timestamp * 1e3 > Date.now())) {
      this.lastClimateStatus?.delete(key);
      for (const id of [
        `vehicles.${this.getVehicleObjectId(vin)}.status.climate.climateMode`,
        ...import_climate_controls.climateControlKeys.map((control) => this.climateControlId(vin, control))
      ]) {
        const current = await this.getStateAsync(id);
        if (current?.ack && current.val !== null) {
          await this.setStateAsync(id, { val: null, ack: true });
        }
      }
    }
    const chargingAt = this.batteryHeatingObservedAt.get(key);
    if (chargingAt !== void 0 && (Date.now() - chargingAt > 9e5 || chargingAt > Date.now())) {
      await this.writeBatteryHeatingStatus(vin);
    }
  }
  climateControlId(vin, key) {
    const group = key === "climateMode" || key === "airConditioning" || key === "frontDefrostSwitch" ? "climate" : "heating";
    return `vehicles.${this.getVehicleObjectId(vin)}.commands.${group}.${key}`;
  }
  async writeClimateControls(vin, status) {
    const vehicle = this.vehicles.find((item) => item.vin.toLowerCase() === vin.toLowerCase());
    const series = vehicle?.series;
    const map = this.lastClimateStatus ??= /* @__PURE__ */ new Map();
    map.set(vin.toLowerCase(), { status, receivedAt: Date.now() });
    const timestamp = status.statusTime;
    const fresh = typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp * 1e3 <= Date.now() && Date.now() - timestamp * 1e3 <= 9e5;
    const mode = fresh ? (0, import_climate_controls.decodeClimateMode)(status.basicVehicleStatus.remoteClimateStatus, series) : null;
    const modeId = `vehicles.${this.getVehicleObjectId(vin)}.status.climate.climateMode`;
    if (mode !== null || await this.getObjectAsync(modeId)) {
      await this.setObjectNotExistsAsync(modeId, {
        type: "state",
        common: { name: (0, import_runtime_translations.getRuntimeName)("climateMode"), type: "string", role: "text", read: true, write: false },
        native: {}
      });
      await this.setStateAsync(modeId, { val: mode, ack: true });
    }
    for (const key of import_climate_controls.climateControlKeys) {
      if (this.stopping) {
        return;
      }
      const id = this.climateControlId(vin, key);
      const existing = await this.getObjectAsync(id);
      if (!fresh || !(0, import_climate_controls.supportsClimateControl)(
        key,
        status,
        series,
        this.effectivePollingConfig?.region,
        existing?.native?.climateCapability === true
      )) {
        if (existing) {
          const current2 = await this.getStateAsync(id);
          if (!current2 || current2.ack) {
            await this.setStateAsync(id, { val: null, ack: true });
          }
        }
        continue;
      }
      const common = {
        name: (0, import_runtime_translations.getRuntimeName)(key),
        type: key === "climateMode" ? "string" : "boolean",
        role: key === "climateMode" ? "text" : "switch",
        read: true,
        write: true,
        ...key === "climateMode" ? {
          states: (0, import_climate_controls.climateModes)(series)
        } : {}
      };
      await this.setObjectNotExistsAsync(id, { type: "state", common, native: { climateCapability: true } });
      const current = await this.getStateAsync(id);
      if (!current || current.ack) {
        const feedback = fresh ? (0, import_climate_controls.climateControlFeedback)(key, status, series) : null;
        await this.setStateAsync(id, {
          val: key === "climateMode" && typeof feedback === "string" && !(feedback in (0, import_climate_controls.climateModes)(series)) ? null : feedback,
          ack: true
        });
      }
    }
  }
  /** A paired-seat write may change both seats; do not reuse cached pre-command telemetry. */
  pairedSeatStatusPending(vin) {
    const time = this.pairedSeatCommandTimes.get(vin.toLowerCase());
    if (time === void 0) {
      return false;
    }
    const statusTime = this.lastClimateStatus?.get(vin.toLowerCase())?.status.statusTime;
    return typeof statusTime !== "number" || !Number.isFinite(statusTime) || statusTime <= time || statusTime * 1e3 > Date.now();
  }
  async executeClimateControl(vehicle, key, requested) {
    const vin = vehicle.vin;
    const id = this.climateControlId(vin, key);
    const attempt = this.commandFeedbackSequence.beginAttempt(vin);
    const observation = this.lastClimateStatus?.get(vin.toLowerCase());
    const feedback = () => {
      const latest = this.lastClimateStatus?.get(vin.toLowerCase());
      const timestamp = latest?.status.statusTime;
      const value = latest && typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp * 1e3 <= Date.now() && Date.now() - timestamp * 1e3 <= 9e5 ? (0, import_climate_controls.climateControlFeedback)(key, latest.status, vehicle.series) : null;
      return key === "climateMode" && typeof value === "string" && !(value in (0, import_climate_controls.climateModes)(vehicle.series)) ? null : value;
    };
    if (this.vehicleCommandsInProgress.has(vin)) {
      await this.setLastCommandFeedback(vin, key, "failed", attempt);
      await this.setStateAsync(id, { val: feedback(), ack: true });
      return;
    }
    this.vehicleCommandsInProgress.add(vin);
    let sentPairedSeat = false;
    try {
      const existing = await this.getObjectAsync(id);
      if (existing?.native?.climateCapability !== true || !observation || Date.now() - observation.receivedAt > 9e5 || !(0, import_climate_controls.supportsClimateControl)(
        key,
        observation.status,
        vehicle.series,
        this.effectivePollingConfig?.region,
        existing?.native?.climateCapability === true
      )) {
        throw new Error("Climate capability or current status not confirmed");
      }
      if (typeof observation.status.statusTime !== "number" || !Number.isFinite(observation.status.statusTime) || Date.now() - observation.status.statusTime * 1e3 > 9e5 || observation.status.statusTime * 1e3 > Date.now()) {
        throw new Error("Climate status is too old");
      }
      const pairedSeat = (0, import_climate_controls.climateProfile)(vehicle.series) === "EH32" && (key === "frontLeftSeatSwitch" || key === "frontRightSeatSwitch");
      if (pairedSeat && this.pairedSeatStatusPending(vin)) {
        throw new Error("Waiting for newer vehicle status after paired seat heating command");
      }
      if (requested !== null && feedback() === requested) {
        this.log.debug(`Climate command ${key} skipped: requested state is already reported by vehicle`);
        return;
      }
      let index;
      if (key === "climateMode" || key === "airConditioning") {
        const temp = (await this.getStateAsync(this.vehicleCommandStatePath(vin, "climateTemperature")))?.val;
        index = (0, import_climate_controls.climateTargetIndex)(vehicle.series, temp);
      }
      const action = (0, import_climate_controls.resolveClimateAction)(key, requested, observation.status, vehicle.series, index);
      if (!action || !this.client || !this.loginOptions) {
        throw new Error("Unsupported or unavailable climate action");
      }
      await this.setLastCommandFeedback(vin, key, "inProgress", attempt);
      if (!this.accessToken || this.accessTokenExpiresAt <= Date.now() + 3e4) {
        await this.authenticate();
      }
      sentPairedSeat = action.kind === "frontSeats";
      await this.client.sendClimateControl(
        this.loginOptions,
        this.accessToken,
        vin,
        action,
        this.abortController.signal
      );
      await this.setLastCommandFeedback(vin, key, "apiConfirmed", attempt);
      this.triggerPostCommandRefresh(vin);
    } catch (error) {
      if (!this.stopping) {
        await this.setLastCommandFeedback(vin, key, "failed", attempt);
        this.log.warn(
          `Climate command ${key} failed: ${error instanceof Error ? error.message : "Unknown command error"}`
        );
      }
    } finally {
      if (sentPairedSeat) {
        this.pairedSeatCommandTimes.set(vin.toLowerCase(), Math.floor(Date.now() / 1e3));
      }
      this.vehicleCommandsInProgress.delete(vin);
      if (!this.stopping) {
        await this.setStateAsync(id, { val: feedback(), ack: true });
      }
    }
  }
  async executeSeatHeating(vin, seat, value) {
    const stateId = this.vehicleCommandStatePath(vin, `${seat}SeatHeatLevel`);
    const commandId = `${seat}SeatHeatLevel`;
    const attempt = this.commandFeedbackSequence.beginAttempt(vin);
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 3) {
      const feedbackUpdate = this.setLastCommandFeedback(vin, commandId, "failed", attempt);
      await this.setStateAsync(stateId, { ack: true });
      await feedbackUpdate;
      this.log.warn(`Ignored ${seat} seat heating level for ${vin}: expected an integer from 0 to 3`);
      return;
    }
    if (this.vehicleCommandsInProgress.has(vin)) {
      const feedbackUpdate = this.setLastCommandFeedback(vin, commandId, "failed", attempt);
      await this.setStateAsync(stateId, { ack: true });
      await feedbackUpdate;
      this.log.warn(`Ignored ${seat} seat heating for ${vin}: another vehicle command is still running`);
      return;
    }
    const levelCommandId = `${seat}SeatHeat${["Off", "Low", "Medium", "High"][value]}`;
    this.vehicleCommandsInProgress.add(vin);
    await this.setLastCommandFeedback(vin, levelCommandId, "inProgress", attempt);
    let apiAccepted = false;
    let sentPairedSeat = false;
    const vehicle = this.vehicles.find((item) => item.vin.toLowerCase() === vin.toLowerCase());
    const pairedSeat = (0, import_climate_controls.climateProfile)(vehicle?.series) === "EH32";
    try {
      if (pairedSeat && this.pairedSeatStatusPending(vin)) {
        throw new Error("Waiting for newer vehicle status after paired seat heating command");
      }
      if (!this.client || !this.loginOptions) {
        throw new Error("SAIC client is not initialized");
      }
      if (!this.accessToken || this.accessTokenExpiresAt <= Date.now() + 3e4) {
        await this.authenticate();
      }
      sentPairedSeat = pairedSeat;
      await this.client.sendVehicleSeatHeating(
        this.loginOptions,
        this.accessToken,
        vin,
        seat,
        value,
        this.abortController.signal
      );
      apiAccepted = true;
      await this.setLastCommandFeedback(vin, levelCommandId, "apiConfirmed", attempt);
      this.triggerPostCommandRefresh(vin);
      await this.setStateAsync(stateId, { val: value, ack: true });
      this.log.info(`SAIC ${seat} seat heating level ${value} completed for ${vin}`);
    } catch (error) {
      if (!this.stopping) {
        if (!apiAccepted) {
          await this.setLastCommandFeedback(vin, levelCommandId, "failed", attempt);
        }
        const observedLevel = this.lastClimateStatus?.get(vin.toLowerCase())?.status.basicVehicleStatus[seat === "driver" ? "frontLeftSeatHeatLevel" : "frontRightSeatHeatLevel"];
        await this.setStateAsync(stateId, { val: pairedSeat ? (0, import_climate_controls.seatLevel)(observedLevel) : value, ack: true });
        const details = error instanceof Error ? error.message : "Unknown command error";
        this.log.warn(`SAIC ${seat} seat heating failed for ${vin}: ${details}`);
      }
    } finally {
      if (sentPairedSeat) {
        this.pairedSeatCommandTimes.set(vin.toLowerCase(), Math.floor(Date.now() / 1e3));
      }
      this.vehicleCommandsInProgress.delete(vin);
    }
  }
  async executeVehicleSetting(vin, action) {
    const stateId = this.vehicleCommandStatePath(vin, action);
    const editVersions = new Map(
      settingInputsByAction[action].map((settingId) => this.vehicleCommandStatePath(vin, settingId)).filter((settingId) => this.pendingSettingEdits.has(settingId)).map((settingId) => [settingId, this.pendingSettingEdits.get(settingId)])
    );
    const attempt = this.commandFeedbackSequence.beginAttempt(vin);
    if (this.vehicleCommandsInProgress.has(vin)) {
      const feedbackUpdate = this.setLastCommandFeedback(vin, action, "failed", attempt);
      await this.setStateAsync(stateId, { val: false, ack: true });
      await feedbackUpdate;
      this.log.warn(`Ignored ${action} for ${vin}: another vehicle command is still running`);
      return;
    }
    this.vehicleCommandsInProgress.add(vin);
    try {
      await this.setStateAsync(stateId, { val: false, ack: true });
      await this.setLastCommandFeedback(vin, action, "inProgress", attempt);
      if (!this.client || !this.loginOptions) {
        throw new Error("SAIC client is not initialized");
      }
      const setting = await this.readVehicleSetting(vin, action);
      if (!this.accessToken || this.accessTokenExpiresAt <= Date.now() + 3e4) {
        await this.authenticate();
      }
      await this.client.sendVehicleSetting(
        this.loginOptions,
        this.accessToken,
        vin,
        setting,
        this.abortController.signal
      );
      await this.setLastCommandFeedback(vin, action, "apiConfirmed", attempt);
      this.triggerPostCommandRefresh(vin);
      const clearedEdits = [];
      for (const [settingId, version] of editVersions) {
        if (this.pendingSettingEdits.get(settingId) === version) {
          this.pendingSettingEdits.delete(settingId);
          clearedEdits.push([settingId, version]);
        }
      }
      try {
        await this.persistPendingSettingEdits();
      } catch (error) {
        for (const [settingId, version] of clearedEdits) {
          if (!this.pendingSettingEdits.has(settingId)) {
            this.pendingSettingEdits.set(settingId, version);
          }
        }
        const details = error instanceof Error ? error.message : "Unknown state error";
        this.log.warn(
          `SAIC ${action} completed for ${vin}, but pending edits could not be persisted: ${details}`
        );
      }
      this.log.info(`SAIC ${action} completed for ${vin}`);
    } catch (error) {
      if (!this.stopping) {
        await this.setLastCommandFeedback(vin, action, "failed", attempt);
        const details = error instanceof Error ? error.message : "Unknown settings error";
        this.log.warn(`SAIC ${action} failed for ${vin}: ${details}`);
      }
    } finally {
      this.vehicleCommandsInProgress.delete(vin);
    }
  }
  async readVehicleSetting(vin, action) {
    const readNumber = async (id) => {
      const state = await this.getStateAsync(this.vehicleCommandStatePath(vin, id));
      if (!state || typeof state.val !== "number" || !Number.isFinite(state.val)) {
        throw new Error(`Setting ${id} must contain a finite number`);
      }
      return state.val;
    };
    const readString = async (id) => {
      const state = await this.getStateAsync(this.vehicleCommandStatePath(vin, id));
      if (!state || typeof state.val !== "string") {
        throw new Error(`Setting ${id} must contain a time in HH:MM format`);
      }
      return state.val;
    };
    if (action === "climateTemperatureApply") {
      const vehicle = this.vehicles.find((item) => item.vin === vin);
      return {
        type: "climateTemperature",
        value: (0, import_saic_client.climateTemperatureToIndex)(await readNumber("climateTemperature"), vehicle?.series)
      };
    }
    if (action === "chargingSettingsApply") {
      return {
        type: "chargingSettings",
        targetSoc: (0, import_saic_client.targetSocPercentToCode)(await readNumber("chargeTargetSoc")),
        currentLimit: await readNumber("chargingCurrentLimit")
      };
    }
    if (action === "chargingScheduleApply") {
      return {
        type: "chargingSchedule",
        start: await readString("chargingScheduleStart"),
        end: await readString("chargingScheduleEnd"),
        mode: await readNumber("chargingScheduleMode")
      };
    }
    const enabled = await this.getStateAsync(this.vehicleCommandStatePath(vin, "batteryHeatingScheduleEnabled"));
    if (!enabled || typeof enabled.val !== "boolean") {
      throw new Error("Battery heating schedule enabled must be boolean");
    }
    return {
      type: "batteryHeatingSchedule",
      enabled: enabled.val,
      start: await readString("batteryHeatingScheduleStart")
    };
  }
  async executeVehicleCommand(vin, command) {
    const stateId = this.vehicleCommandStatePath(vin, command);
    const attempt = this.commandFeedbackSequence.beginAttempt(vin);
    if (this.vehicleCommandsInProgress.has(vin)) {
      const feedbackUpdate = this.setLastCommandFeedback(vin, command, "failed", attempt);
      await this.setStateAsync(stateId, { val: false, ack: true });
      await feedbackUpdate;
      this.log.warn(`Ignored ${command} command for ${vin}: another vehicle command is still running`);
      return;
    }
    this.vehicleCommandsInProgress.add(vin);
    try {
      await this.setStateAsync(stateId, { val: false, ack: true });
      await this.setLastCommandFeedback(vin, command, "inProgress", attempt);
      if (!this.client || !this.loginOptions) {
        throw new Error("SAIC client is not initialized");
      }
      if ((0, import_access_features.isAccessCommand)(command)) {
        const vehicle = this.vehicles.find((item) => item.vin.toLowerCase() === vin.toLowerCase());
        const setting = command === "closeBoot" ? "powerTailgateEnabled" : "windowControlEnabled";
        const enabled = await this.getStateAsync(
          `vehicles.${this.getVehicleObjectId(vin)}.commands.access.${setting}`
        );
        if (!(0, import_access_features.supportsAccessCommands)(this.effectivePollingConfig?.region, vehicle?.series) || enabled?.val !== true || enabled.ack !== true) {
          throw new Error("Remote access command not enabled for this verified vehicle model");
        }
      }
      if (!this.accessToken || this.accessTokenExpiresAt <= Date.now() + 3e4) {
        await this.authenticate();
      }
      await this.client.sendVehicleCommand(
        this.loginOptions,
        this.accessToken,
        vin,
        command,
        this.abortController.signal
      );
      await this.setLastCommandFeedback(vin, command, "apiConfirmed", attempt);
      if (command === "ventilateWindows" || command === "openWindows" || command === "closeWindows") {
        if (command === "ventilateWindows") {
          this.ventilationObservations.set(vin.toLowerCase(), { requestedAt: Date.now(), sawOpen: false });
        } else {
          this.ventilationObservations.delete(vin.toLowerCase());
        }
        await this.setStateAsync(
          `vehicles.${this.getVehicleObjectId(vin)}.status.access.ventilationRequested`,
          { val: command === "ventilateWindows", ack: true }
        ).catch(() => this.log.warn("Could not update ventilation request indicator"));
      }
      this.triggerPostCommandRefresh(vin);
      this.log.info(`SAIC ${command} command completed for ${vin}`);
    } catch (error) {
      if (!this.stopping) {
        await this.setLastCommandFeedback(vin, command, "failed", attempt);
        const details = error instanceof Error ? error.message : "Unknown command error";
        this.log.warn(`SAIC ${command} command failed for ${vin}: ${details}`);
      }
    } finally {
      this.vehicleCommandsInProgress.delete(vin);
    }
  }
  async getVehicleStatusFieldIds(channelId) {
    const cachedIds = this.vehicleStatusFieldIds.get(channelId);
    if (cachedIds) {
      return cachedIds;
    }
    const objectIdPrefix = `${this.namespace}.${channelId}.`;
    const objects = await this.getObjectListAsync({
      startkey: objectIdPrefix,
      endkey: `${objectIdPrefix}\u9999`
    });
    const stateIds = objects.rows.filter((row) => row.value.type === "state" && row.id.startsWith(`${this.namespace}.`)).map((row) => row.id.slice(this.namespace.length + 1));
    const fieldIds = (0, import_status_metadata.indexVehicleStatusFieldIds)(stateIds, channelId);
    this.vehicleStatusFieldIds.set(channelId, fieldIds);
    return fieldIds;
  }
  async createVehicleStatusObjects(vin, status, channel = "status", channelName = "currentStatus", options = {}) {
    if (this.stopping) {
      return;
    }
    if (!EXPOSE_SOURCE_STATUS_DATAPOINTS && (channel === "liveStatus" || channel === "cachedStatus")) {
      return;
    }
    const vehicleObjectId = this.getVehicleObjectId(vin);
    const vehicleSeries = this.vehicles.find((item) => item.vin.toLowerCase() === vin.toLowerCase())?.series;
    const statusId = `vehicles.${vehicleObjectId}.${channel}`;
    await this.setObjectNotExistsAsync(statusId, {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)(channelName) },
      native: {}
    });
    await this.extendObjectAsync(statusId, { common: { name: (0, import_runtime_translations.getRuntimeName)(channelName) } });
    if (this.stopping) {
      return;
    }
    const fieldIds = await this.getVehicleStatusFieldIds(statusId);
    for (const key of import_status_metadata.excludedVehicleStatusFields) {
      const stateId = (0, import_status_metadata.resolveVehicleStatusFieldId)(fieldIds, statusId, (0, import_status_metadata.getVehicleStatusGroup)(key), key);
      await this.delObjectAsync(stateId);
    }
    const values = { ...status.basicVehicleStatus };
    const batteryVoltageField = Object.keys(values).find((field) => field.toLowerCase() === "batteryvoltage");
    if (channel === "status" && options.includeBatteryVoltageWhenMissing !== false) {
      const field = batteryVoltageField ?? "batteryVoltage";
      if (values[field] === void 0) {
        values[field] = null;
      }
    }
    if (status.statusTime !== void 0) {
      values.statusTime = status.statusTime;
    }
    if (status.onlineStatus !== void 0) {
      values.onlineStatus = status.onlineStatus;
    }
    this.log.debug(`Writing ${Object.keys(values).length} values under ${statusId}`);
    for (const [key, value] of Object.entries(values)) {
      if (import_access_features.derivedAccessFieldNames.some((field) => field.toLowerCase() === key.toLowerCase())) {
        continue;
      }
      if (this.stopping) {
        return;
      }
      const stateId = (0, import_status_metadata.resolveVehicleStatusFieldId)(fieldIds, statusId, (0, import_status_metadata.getVehicleStatusGroup)(key), key);
      const separator = stateId.lastIndexOf(".");
      const fieldName = stateId.slice(separator + 1);
      const groupId = stateId.slice(0, separator);
      const group = groupId.slice(statusId.length + 1);
      if (import_status_metadata.excludedVehicleStatusFields.some((excludedKey) => excludedKey.toLowerCase() === fieldName.toLowerCase())) {
        await this.delObjectAsync(stateId);
        continue;
      }
      if (value === void 0) {
        const cachedElectricRange = channel === "status" && fieldName.toLowerCase() === "fuelrangeelec" ? this.vehicleElectricRanges.get(vin.toLowerCase()) : void 0;
        if ((0, import_status_metadata.resolveElectricRange)(vehicleSeries, void 0, cachedElectricRange) !== void 0) {
          continue;
        }
        if ((0, import_status_metadata.shouldDeleteUnavailableStatusValue)(fieldName)) {
          await this.delObjectAsync(stateId);
        } else {
          const previousState = await this.getStateAsync(stateId);
          if (previousState?.val === null) {
            await this.delObjectAsync(stateId);
          }
        }
        continue;
      }
      const normalizedApiValue = value === null ? null : (0, import_status_metadata.normalizeVehicleStatusValue)(fieldName, value, vehicleSeries);
      const normalizedValue = channel === "status" && fieldName.toLowerCase() === "fuelrangeelec" ? (0, import_status_metadata.resolveElectricRange)(
        vehicleSeries,
        typeof normalizedApiValue === "number" ? normalizedApiValue : void 0,
        this.vehicleElectricRanges.get(vin.toLowerCase())
      ) : normalizedApiValue;
      if (normalizedValue === void 0) {
        await this.delObjectAsync(stateId);
        continue;
      }
      await this.setObjectNotExistsAsync(groupId, {
        type: "channel",
        common: { name: (0, import_runtime_translations.getRuntimeName)(group) },
        native: {}
      });
      await this.extendObjectAsync(groupId, { common: { name: (0, import_runtime_translations.getRuntimeName)(group) } });
      if (this.stopping) {
        return;
      }
      const metadata = (0, import_status_metadata.getVehicleStatusMetadata)(fieldName);
      const common = {
        name: metadata.name,
        type: metadata.type,
        role: metadata.role,
        read: true,
        write: false,
        ...metadata.unit ? { unit: metadata.unit } : {}
      };
      await this.setObjectNotExistsAsync(stateId, {
        type: "state",
        common,
        native: {}
      });
      if (this.stopping) {
        return;
      }
      await this.extendObjectAsync(stateId, {
        type: "state",
        common,
        native: {}
      });
      if (this.stopping) {
        return;
      }
      await this.setStateAsync(stateId, { val: normalizedValue, ack: true });
      if (this.stopping) {
        return;
      }
      const seatSetting = fieldName === "frontLeftSeatHeatLevel" ? "driverSeatHeatLevel" : fieldName === "frontRightSeatHeatLevel" ? "passengerSeatHeatLevel" : void 0;
      if (seatSetting && typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3) {
        const settingId = this.vehicleCommandStatePath(vin, seatSetting);
        const settingState = await this.getStateAsync(settingId);
        if (!settingState || settingState.ack) {
          await this.setStateAsync(settingId, { val: value, ack: true });
        }
      }
      await this.delObjectAsync(`${statusId}.${fieldName}`);
    }
  }
  async createVehicleChargingObjects(vin, charging, series) {
    return this.enqueueBatteryWork(vin, async () => {
      const rawCapacity = (0, import_battery_capacity.getRawBatteryCapacity)(charging);
      const rawSoc = (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsPackSOCDsp");
      const socResolution = (0, import_state_of_charge.resolveStateOfCharge)(rawSoc);
      const receivedAt = Date.now();
      const rawImcuRange = (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "imcuVehElecRng");
      const imcuRange = typeof rawImcuRange === "number" ? (0, import_status_metadata.normalizeChargingValue)("imcuVehElecRng", rawImcuRange, series) : void 0;
      if (typeof imcuRange === "number" && Number.isFinite(imcuRange) && imcuRange >= 0) {
        this.vehicleElectricRanges.set(vin.toLowerCase(), imcuRange);
      }
      this.batteryRawValues.set(vin.toLowerCase(), rawCapacity);
      if (socResolution.stateOfCharge !== null) {
        await this.acceptSocReading(vin, {
          value: socResolution.stateOfCharge,
          source: "bmsPackSOCDsp",
          updatedAt: receivedAt
        });
      } else {
        await this.markSocStaleUnlessFallback(vin);
      }
      await this.writeVehicleChargingObjects(vin, charging, series);
      await this.recordTripCharging(vin, charging, series).catch(
        () => this.log.warn("Could not update charging trip statistics.")
      );
      const resolvedElectricRange = (0, import_status_metadata.resolveElectricRange)(
        series,
        void 0,
        typeof imcuRange === "number" ? imcuRange : void 0
      );
      if (resolvedElectricRange !== void 0) {
        await this.createVehicleStatusObjects(
          vin,
          {
            basicVehicleStatus: { fuelRangeElec: Math.round(resolvedElectricRange * 10) }
          },
          "status",
          "currentStatus",
          { includeBatteryVoltageWhenMissing: false }
        );
      }
      await this.reconcileBatteryCapacity(vin);
    });
  }
  async writeVehicleChargingObjects(vin, charging, series) {
    await this.ensureVehicleChargingGroups(vin);
    await this.ensureChargingDiagnosticStates(vin);
    await this.writeBatteryHeatingStatus(vin, charging.chrgMgmtData);
    const rootId = `vehicles.${this.getVehicleObjectId(vin)}.status.charging`;
    const existingObjects = await this.getObjectListAsync({
      startkey: `${this.namespace}.${rootId}.`,
      endkey: `${this.namespace}.${rootId}.\u9999`
    });
    const existingFieldIds = new Map(chargingGroups.map(({ id }) => [id, []]));
    for (const { id: objectId, value: object } of existingObjects.rows) {
      if (object.type !== "state") {
        continue;
      }
      const group = chargingGroups.find(({ id }) => objectId.startsWith(`${this.namespace}.${rootId}.${id}.`));
      if (!group) {
        continue;
      }
      const prefix = `${this.namespace}.${rootId}.${group.id}.`;
      const fieldId = objectId.slice(prefix.length);
      if (fieldId && !fieldId.includes(".")) {
        existingFieldIds.get(group.id)?.push(fieldId);
      }
    }
    for (const { source, id } of chargingGroups) {
      const groupId = `${rootId}.${id}`;
      const excludedFields = id === "session" ? import_status_metadata.excludedChargingSessionFields : import_status_metadata.excludedChargingStatisticsFields;
      let fields = source === "chrgMgmtData" ? (0, import_status_metadata.getChargingManagementFields)(charging.chrgMgmtData) : (0, import_status_metadata.getChargingStatisticsFields)(charging[source]);
      const currentValidity = (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsPackCrntV");
      if (source === "chrgMgmtData" && (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsPackCrnt") === void 0 && (currentValidity === 1 || currentValidity === "1")) {
        fields = fields.filter(([field]) => field.toLowerCase() !== "bmspackcrnt");
        for (const field of existingFieldIds.get(id) ?? []) {
          if (this.stopping) {
            return;
          }
          if (field.toLowerCase() === "bmspackcrnt") {
            await this.setStateAsync(`${groupId}.${field}`, { val: null, ack: true });
          }
        }
      }
      for (const field of excludedFields) {
        await this.delObjectAsync(`${groupId}.${field}`);
      }
      const valuesByField = new Map(fields);
      const resolvedFieldIds = (0, import_status_metadata.resolveChargingFieldIds)(
        fields.map(([field]) => field),
        existingFieldIds.get(id) ?? []
      );
      for (const [responseField, field] of resolvedFieldIds) {
        if (this.stopping) {
          return;
        }
        const value = valuesByField.get(responseField);
        const canonicalField = (0, import_status_metadata.resolveChargingFieldName)(field);
        if (["totalbatterycapacity", "batterycapacitysource", "batterycapacityoverride"].includes(
          canonicalField.toLowerCase()
        )) {
          await this.delObjectAsync(`${groupId}.${field}`);
          continue;
        }
        if (canonicalField === "batteryAvailableEnergy") {
          continue;
        }
        if (excludedFields.some((excludedField) => excludedField === canonicalField)) {
          await this.delObjectAsync(`${groupId}.${field}`);
          continue;
        }
        const stateId = `${groupId}.${field}`;
        if (value === void 0 && canonicalField !== "realtimePower" && canonicalField !== "bmsPackSOCDsp" && canonicalField !== "batteryAvailableEnergy") {
          await this.delObjectAsync(stateId);
          continue;
        }
        const normalizedValue = canonicalField === "realtimePower" ? (0, import_status_metadata.calculateRealtimePower)(
          (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsPackCrnt"),
          (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsPackVol"),
          (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsPackCrntV")
        ) : canonicalField === "bmsPackSOCDsp" && value === void 0 ? null : value === void 0 ? void 0 : (0, import_status_metadata.normalizeChargingValue)(
          canonicalField,
          value,
          series,
          canonicalField === "bmsChrgOtptCrntReq" ? (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsChrgOtptCrntReqV") : canonicalField === "bmsPackCrnt" ? (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsPackCrntV") : void 0
        );
        if (normalizedValue === void 0 && canonicalField !== "batteryAvailableEnergy") {
          await this.delObjectAsync(stateId);
          continue;
        }
        const metadata = (0, import_status_metadata.getChargingFieldMetadata)(canonicalField, series);
        const common = {
          name: (0, import_runtime_translations.getChargingFieldName)(canonicalField),
          type: metadata.type === "boolean" ? "boolean" : typeof normalizedValue === "string" ? "string" : "number",
          role: typeof normalizedValue === "string" ? "text" : metadata.role,
          read: true,
          write: false
        };
        if (metadata.unit) {
          common.unit = metadata.unit;
        }
        await this.setObjectNotExistsAsync(stateId, { type: "state", common, native: {} });
        await this.extendObjectAsync(stateId, { common });
        if (normalizedValue === void 0) {
          continue;
        }
        await this.setStateAsync(stateId, {
          val: normalizedValue,
          ack: true
        });
        if (canonicalField === "bmsOnBdChrgTrgtSOCDspCmd" && typeof value === "number" && value >= 1 && value <= 7) {
          const targetSocId = this.vehicleCommandStatePath(vin, "chargeTargetSoc");
          const targetSocState = await this.getStateAsync(targetSocId);
          if ((0, import_status_metadata.shouldApplySettingFeedback)(targetSocState, this.pendingSettingEdits.has(targetSocId))) {
            await this.setStateAsync(targetSocId, {
              val: (0, import_status_metadata.normalizeChargingValue)(field, value, series),
              ack: true
            });
          }
        }
      }
    }
    for (const [setting, value] of Object.entries((0, import_status_metadata.getChargingSettingFeedback)(charging.chrgMgmtData))) {
      const stateId = this.vehicleCommandStatePath(vin, setting);
      const state = await this.getStateAsync(stateId);
      if ((0, import_status_metadata.shouldApplySettingFeedback)(state, this.pendingSettingEdits.has(stateId))) {
        await this.setStateAsync(stateId, { val: value, ack: true });
      }
    }
    await this.writeChargingDiagnosticValues(vin, charging.chrgMgmtData);
    await this.delObjectAsync(`vehicles.${this.getVehicleObjectId(vin)}.charging`, { recursive: true });
  }
  async writeBatteryHeatingStatus(vin, fields) {
    const base = `vehicles.${this.getVehicleObjectId(vin)}.status.charging.session`;
    if (fields) {
      this.batteryHeatingObservedAt.set(vin.toLowerCase(), Date.now());
    } else {
      this.batteryHeatingObservedAt.delete(vin.toLowerCase());
    }
    const raw = fields ? (0, import_status_metadata.getChargingFieldValue)(fields, "bmsPTCHeatReqDspCmd") : void 0;
    const reason = fields ? (0, import_status_metadata.getChargingFieldValue)(fields, "bmsPTCHeatResp") : void 0;
    for (const [field, value, type, role] of [
      ["batteryHeatingActive", (0, import_climate_controls.batteryHeatingStatus)(raw), "boolean", "indicator"],
      [
        "batteryHeatingStopReason",
        typeof reason === "number" && Number.isInteger(reason) && reason >= 0 && reason < 255 ? reason : null,
        "number",
        "value"
      ]
    ]) {
      const id = `${base}.${field}`;
      if (value === null && !await this.getObjectAsync(id)) {
        continue;
      }
      await this.setObjectNotExistsAsync(id, {
        type: "state",
        common: {
          name: (0, import_runtime_translations.getRuntimeName)(field),
          type,
          role,
          read: true,
          write: false,
          ...field === "batteryHeatingStopReason" ? {
            states: {
              0: "None",
              2: "Battery too low",
              3: "Stop condition",
              4: "Heating not needed",
              5: "Stop time reached",
              7: "System fault"
            }
          } : {}
        },
        native: {}
      });
      await this.setStateAsync(id, { val: value, ack: true });
    }
  }
  async ensureChargingDiagnosticStates(vin) {
    const sessionId = `vehicles.${this.getVehicleObjectId(vin)}.status.charging.session`;
    for (const field of ["bmsPackSOCDspRaw", "bmsPackCrntRaw", "bmsPackVolRaw"]) {
      const id = `${sessionId}.${field}`;
      const common = {
        name: (0, import_runtime_translations.getChargingFieldName)(field),
        type: "number",
        role: "value",
        read: true,
        write: false
      };
      await this.setObjectNotExistsAsync(id, { type: "state", common, native: {} });
      await this.extendObjectAsync(id, { common });
    }
  }
  async writeChargingDiagnosticValues(vin, fields) {
    const sessionId = `vehicles.${this.getVehicleObjectId(vin)}.status.charging.session`;
    for (const [field, rawField] of [
      ["bmsPackSOCDspRaw", "bmsPackSOCDsp"],
      ["bmsPackCrntRaw", "bmsPackCrnt"],
      ["bmsPackVolRaw", "bmsPackVol"]
    ]) {
      const value = (0, import_status_metadata.getChargingFieldValue)(fields, rawField);
      await this.setStateAsync(`${sessionId}.${field}`, {
        val: typeof value === "number" && Number.isFinite(value) ? value : null,
        ack: true
      });
    }
  }
  // Invalidate previously confirmed SoC at startup even if credentials are missing or login fails.
  // Keep the value and provenance; do not delete objects or wake vehicles.
  async markPersistedSocStale() {
    const prefix = `${this.namespace}.vehicles.`;
    const objects = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\u9999` });
    const stateIds = new Set(
      objects.rows.filter((row) => row.value.type === "state" && row.id.startsWith(prefix)).map((row) => row.id.slice(this.namespace.length + 1))
    );
    for (const id of stateIds) {
      if (this.stopping) {
        return;
      }
      if (/^vehicles\.[^.]+\.status\.trips\.tracker$/.test(id)) {
        const saved = await this.getStateAsync(id);
        await this.writeTripStatistics(
          id.slice(0, -".tracker".length),
          (0, import_trip_statistics.resetTripObservation)((0, import_trip_statistics.parseTripStatistics)(saved?.ack ? saved.val : null)),
          true
        );
      }
      if (!/^vehicles\.[^.]+\.status\.energy\.stateOfCharge$/.test(id)) {
        continue;
      }
      const staleId = `${id}Stale`;
      const common = {
        name: (0, import_runtime_translations.getChargingFieldName)("stateOfChargeStale"),
        type: "boolean",
        role: "indicator",
        read: true,
        write: false
      };
      await this.setObjectNotExistsAsync(staleId, { type: "state", common, native: {} });
      await this.setStateAsync(staleId, { val: true, ack: true });
      const energyPrefix = `${id.slice(0, -"energy.stateOfCharge".length)}charging.statistics.`;
      const energyId = [...stateIds].find(
        (candidate) => candidate.startsWith(energyPrefix) && candidate.slice(energyPrefix.length).toLowerCase() === "batteryavailableenergy"
      );
      if (energyId) {
        await this.setStateAsync(energyId, { val: null, ack: true });
      }
    }
  }
  async ensureVehicleEnergyStates(vin) {
    const statusId = `vehicles.${this.getVehicleObjectId(vin)}.status`;
    const energyId = `${statusId}.energy`;
    await this.setObjectNotExistsAsync(statusId, {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("currentStatus") },
      native: {}
    });
    await this.setObjectNotExistsAsync(energyId, {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("energy") },
      native: {}
    });
    await this.extendObjectAsync(energyId, { common: { name: (0, import_runtime_translations.getRuntimeName)("energy") } });
    for (const [field, type, role] of [
      ["stateOfCharge", "number", "value.battery"],
      ["stateOfChargeSource", "string", "text"],
      ["stateOfChargeUpdatedAt", "number", "date"],
      ["stateOfChargeStale", "boolean", "indicator"]
    ]) {
      const id = `${energyId}.${field}`;
      const common = {
        name: (0, import_runtime_translations.getChargingFieldName)(field),
        type,
        role,
        read: true,
        write: false,
        ...field === "stateOfCharge" ? { unit: "%" } : {}
      };
      await this.setObjectNotExistsAsync(id, { type: "state", common, native: {} });
      await this.extendObjectAsync(id, { common });
    }
  }
  async writeStateOfCharge(vin, reading, stale) {
    await this.ensureVehicleEnergyStates(vin);
    const energyId = `vehicles.${this.getVehicleObjectId(vin)}.status.energy`;
    await this.setStateAsync(`${energyId}.stateOfCharge`, { val: reading?.value ?? null, ack: true });
    await this.setStateAsync(`${energyId}.stateOfChargeSource`, {
      val: reading?.source ?? "unavailable",
      ack: true
    });
    await this.setStateAsync(`${energyId}.stateOfChargeUpdatedAt`, { val: reading?.updatedAt ?? null, ack: true });
    await this.setStateAsync(`${energyId}.stateOfChargeStale`, { val: stale, ack: true });
    this.batterySocValues.set(vin.toLowerCase(), stale ? null : reading?.value ?? null);
  }
  async acceptSocReading(vin, reading) {
    const key = vin.toLowerCase();
    const previous = this.lastSocReadings.get(key);
    if (previous && reading.updatedAt < previous.updatedAt) {
      return;
    }
    this.lastSocReadings.set(key, reading);
    this.socReadThisCycle.add(key);
    await this.writeStateOfCharge(vin, reading, false);
  }
  async beginSocCycle(vin) {
    await this.enqueueBatteryWork(vin, async () => {
      const key = vin.toLowerCase();
      this.socReadThisCycle.delete(key);
      const reading = this.lastSocReadings.get(key);
      if (reading && Date.now() - reading.updatedAt > import_state_of_charge.SOC_MAX_AGE_MS && this.batterySocValues.get(key) != null) {
        await this.writeStateOfCharge(vin, reading, true);
        await this.reconcileBatteryCapacity(vin);
      }
    });
  }
  async markSocIfNoObservation(vin) {
    await this.enqueueBatteryWork(vin, async () => {
      const key = vin.toLowerCase();
      if (this.stopping || this.socReadThisCycle.has(key) || this.batterySocValues.get(key) == null) {
        return;
      }
      await this.writeStateOfCharge(vin, this.lastSocReadings.get(key), true);
      await this.reconcileBatteryCapacity(vin);
    });
  }
  async markSocStaleUnlessFallback(vin) {
    const key = vin.toLowerCase();
    const previous = this.lastSocReadings.get(key);
    if (previous?.source === "extendedData1" && this.socReadThisCycle.has(key) && Date.now() - previous.updatedAt <= import_state_of_charge.SOC_MAX_AGE_MS) {
      return;
    }
    this.socReadThisCycle.delete(key);
    await this.writeStateOfCharge(vin, previous, true);
  }
  async updateSocFromStatus(vin, status) {
    const key = vin.toLowerCase();
    const vehicle = this.vehicles.find((item) => item.vin.toLowerCase() === key);
    const region = this.effectivePollingConfig?.region;
    if (!(0, import_state_of_charge.supportsStatusSoc)(region, vehicle?.series)) {
      return;
    }
    await this.enqueueBatteryWork(vin, async () => {
      const previous = this.lastSocReadings.get(key);
      if (previous?.source === "bmsPackSOCDsp" && this.socReadThisCycle.has(key)) {
        return;
      }
      const reading = (0, import_state_of_charge.resolveStatusSoc)(
        (0, import_status_metadata.getChargingFieldValue)(status.basicVehicleStatus, "extendedData1"),
        status.statusTime,
        region,
        vehicle?.series,
        Date.now()
      );
      if (reading && (!previous || reading.updatedAt >= previous.updatedAt)) {
        await this.acceptSocReading(
          vin,
          previous?.source === "extendedData1" && previous.updatedAt === reading.updatedAt ? previous : reading
        );
      } else if (!this.socReadThisCycle.has(key)) {
        await this.writeStateOfCharge(vin, previous, true);
      }
      await this.reconcileBatteryCapacity(vin);
    });
  }
  async markStateOfChargeUnavailable(vin) {
    await this.enqueueBatteryWork(vin, async () => {
      await this.invalidateTripCharging(vin).catch(
        () => this.log.warn("Could not mark trip statistics unavailable.")
      );
      await this.markSocStaleUnlessFallback(vin);
      await this.writeBatteryHeatingStatus(vin);
      const prefix = `vehicles.${this.getVehicleObjectId(vin)}.status.charging.session.`;
      const fullPrefix = `${this.namespace}.${prefix}`;
      const objects = await this.getObjectListAsync({ startkey: fullPrefix, endkey: `${fullPrefix}\u9999` });
      for (const row of objects.rows) {
        if (this.stopping) {
          return;
        }
        if (row.value.type === "state" && row.id.startsWith(fullPrefix) && row.id.slice(fullPrefix.length).toLowerCase() === "bmspacksocdsp") {
          await this.setStateAsync(`${prefix}${row.id.slice(fullPrefix.length)}`, { val: null, ack: true });
        }
      }
      await this.reconcileBatteryCapacity(vin);
    });
  }
  async ensureBatteryCapacityStates(vehicle) {
    const key = vehicle.vin.toLowerCase();
    const vehicleRootId = `vehicles.${this.getVehicleObjectId(vehicle.vin)}.status.charging`;
    const rootId = `${vehicleRootId}.statistics`;
    const objects = await this.getObjectListAsync({
      startkey: `${this.namespace}.${rootId}.`,
      endkey: `${this.namespace}.${rootId}.\u9999`
    });
    const existing = /* @__PURE__ */ new Map();
    for (const row of objects.rows) {
      if (row.value.type === "state" && row.id.startsWith(`${this.namespace}.${rootId}.`)) {
        const leaf = row.id.slice(`${this.namespace}.${rootId}.`.length);
        if (!leaf.includes(".")) {
          existing.set(leaf.toLowerCase(), leaf);
        }
      }
    }
    const legacyNetOverride = `${rootId}.${existing.get("batterycapacityoverride") ?? "batteryCapacityOverride"}`;
    const sessionPrefix = `${this.namespace}.${vehicleRootId}.session.`;
    const legacySessionCapacityIds = (await this.getObjectListAsync({
      startkey: sessionPrefix,
      endkey: `${this.namespace}.${vehicleRootId}.session.\u9999`
    })).rows.filter(
      (row) => row.value.type === "state" && row.id.startsWith(sessionPrefix) && row.id.slice(sessionPrefix.length).toLowerCase() === "totalbatterycapacity"
    ).map((row) => `${vehicleRootId}.session.${row.id.slice(sessionPrefix.length)}`);
    const ids = {
      raw: `${rootId}.${existing.get("totalbatterycapacityraw") ?? "totalBatteryCapacityRaw"}`,
      grossOverride: `${rootId}.${existing.get("batterycapacitygrossoverride") ?? "batteryCapacityGrossOverride"}`,
      netOverride: `${rootId}.${existing.get("batterycapacitynetoverride") ?? "batteryCapacityNetOverride"}`,
      gross: `${rootId}.${existing.get("batterycapacitygross") ?? "batteryCapacityGross"}`,
      net: `${rootId}.${existing.get("batterycapacitynet") ?? "batteryCapacityNet"}`,
      grossSource: `${rootId}.${existing.get("batterycapacitygrosssource") ?? "batteryCapacityGrossSource"}`,
      netSource: `${rootId}.${existing.get("batterycapacitynetsource") ?? "batteryCapacityNetSource"}`,
      profileCandidates: `${rootId}.${existing.get("batterycapacityprofilecandidates") ?? "batteryCapacityProfileCandidates"}`,
      overridesCommit: `${rootId}.${existing.get("batterycapacityoverridescommit") ?? "batteryCapacityOverridesCommit"}`,
      overrideError: `${rootId}.${existing.get("batterycapacityoverrideerror") ?? "batteryCapacityOverrideError"}`,
      energy: `${rootId}.${existing.get("batteryavailableenergy") ?? "batteryAvailableEnergy"}`
    };
    this.batteryStateIds.set(key, ids);
    const existingNetRow = objects.rows.find((row) => row.id === `${this.namespace}.${ids.netOverride}`);
    const migrationVersion = existingNetRow?.value.native?.batteryCapacityMigrationVersion;
    const [savedGross, savedNet, savedLegacy, pendingCommit] = await Promise.all([
      this.getStateAsync(ids.grossOverride),
      this.getStateAsync(ids.netOverride),
      this.getStateAsync(legacyNetOverride),
      this.getStateAsync(ids.overridesCommit)
    ]);
    let grossOverride = savedGross && (0, import_battery_capacity.validBatteryCapacityOverride)(savedGross.val) ? savedGross.val : 0;
    let netOverride = savedNet && (0, import_battery_capacity.validBatteryCapacityOverride)(savedNet.val) ? savedNet.val : 0;
    const migrationPending = (!savedNet || !(0, import_battery_capacity.validBatteryCapacityOverride)(savedNet.val)) && migrationVersion !== 1 && savedLegacy != null && (0, import_battery_capacity.validBatteryCapacityOverride)(savedLegacy.val) && savedLegacy.val > 0;
    if (migrationPending) {
      netOverride = savedLegacy.val;
    }
    const pendingPair = pendingCommit && !pendingCommit.ack ? (0, import_battery_capacity.parseBatteryCapacityOverridesCommit)(pendingCommit.val) : void 0;
    if (pendingPair) {
      grossOverride = pendingPair.gross;
      netOverride = pendingPair.net;
    }
    const definitions = [
      {
        id: ids.raw,
        name: (0, import_runtime_translations.getChargingFieldName)("totalBatteryCapacityRaw"),
        type: "number",
        role: "value.energy",
        write: false,
        unit: "kWh"
      },
      {
        id: ids.grossOverride,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityGrossOverride"),
        type: "number",
        role: "level",
        write: true,
        unit: "kWh",
        def: 0,
        min: 0
      },
      {
        id: ids.netOverride,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityNetOverride"),
        type: "number",
        role: "level",
        write: true,
        unit: "kWh",
        def: 0,
        min: 0
      },
      {
        id: ids.gross,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityGross"),
        type: "number",
        role: "value.energy",
        write: false,
        unit: "kWh"
      },
      {
        id: ids.net,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityNet"),
        type: "number",
        role: "value.energy",
        write: false,
        unit: "kWh"
      },
      {
        id: ids.grossSource,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityGrossSource"),
        type: "string",
        role: "text",
        write: false
      },
      {
        id: ids.netSource,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityNetSource"),
        type: "string",
        role: "text",
        write: false
      },
      {
        id: ids.profileCandidates,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityProfileCandidates"),
        type: "string",
        role: "json",
        write: false
      },
      {
        id: ids.energy,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryAvailableEnergy"),
        type: "number",
        role: "value.energy",
        write: false,
        unit: "kWh"
      },
      {
        id: ids.overridesCommit,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityOverridesCommit"),
        type: "string",
        role: "json",
        write: true
      },
      {
        id: ids.overrideError,
        name: (0, import_runtime_translations.getChargingFieldName)("batteryCapacityOverrideError"),
        type: "string",
        role: "text",
        write: false
      }
    ];
    for (const definition of definitions) {
      const common = {
        name: definition.name,
        type: definition.type,
        role: definition.role,
        read: true,
        write: definition.write,
        ...definition.unit ? { unit: definition.unit } : {},
        ...definition.def !== void 0 ? { def: definition.def } : {},
        ...definition.min !== void 0 ? { min: definition.min } : {}
      };
      await this.setObjectNotExistsAsync(definition.id, { type: "state", common, native: {} });
      await this.extendObjectAsync(definition.id, { common });
    }
    this.batteryGrossCapacityOverrides.set(key, grossOverride);
    this.batteryNetCapacityOverrides.set(key, netOverride);
    await this.persistBatteryCapacityOverrides(vehicle.vin);
    await this.extendObjectAsync(ids.netOverride, { native: { batteryCapacityMigrationVersion: 1 } });
    if (existing.has("batterycapacityoverride")) {
      await this.delObjectAsync(legacyNetOverride);
    }
    for (const field of ["totalBatteryCapacity", "batteryCapacitySource"]) {
      const existingField = existing.get(field.toLowerCase());
      if (existingField) {
        await this.delObjectAsync(`${rootId}.${existingField}`);
      }
    }
    for (const legacyCapacityId of legacySessionCapacityIds) {
      await this.delObjectAsync(legacyCapacityId);
    }
    this.batteryRawValues.delete(key);
    await this.ensureVehicleEnergyStates(vehicle.vin);
    const energyId = `vehicles.${this.getVehicleObjectId(vehicle.vin)}.status.energy`;
    const [value, source, updatedAt] = await Promise.all(
      ["stateOfCharge", "stateOfChargeSource", "stateOfChargeUpdatedAt"].map(
        (field) => this.getStateAsync(`${energyId}.${field}`)
      )
    );
    const restored = value?.ack && source?.ack && updatedAt?.ack ? (0, import_state_of_charge.restoreSocReading)(value.val, source.val, updatedAt.val, Date.now()) : void 0;
    const reading = restored?.source === "extendedData1" && !(0, import_state_of_charge.supportsStatusSoc)(this.effectivePollingConfig?.region, vehicle.series) ? void 0 : restored;
    if (reading) {
      this.lastSocReadings.set(key, reading);
    } else {
      this.lastSocReadings.delete(key);
    }
    this.socReadThisCycle.delete(key);
    await this.writeStateOfCharge(vehicle.vin, reading, true);
    await this.ensureChargingDiagnosticStates(vehicle.vin);
    if (pendingCommit && !pendingCommit.ack) {
      await this.handleBatteryCapacityPairCommit(vehicle.vin, pendingCommit);
    }
    await this.reconcileBatteryCapacity(vehicle.vin);
  }
  async persistBatteryCapacityOverrides(vin) {
    const ids = this.batteryStateIds.get(vin.toLowerCase());
    if (!ids) {
      return;
    }
    const gross = this.batteryGrossCapacityOverrides.get(vin.toLowerCase()) ?? 0;
    const net = this.batteryNetCapacityOverrides.get(vin.toLowerCase()) ?? 0;
    await this.setStateAsync(ids.grossOverride, { val: gross, ack: true });
    await this.setStateAsync(ids.netOverride, { val: net, ack: true });
  }
  async setBatteryCapacityOverrideError(vin, message) {
    const ids = this.batteryStateIds.get(vin.toLowerCase());
    if (ids) {
      await this.setStateAsync(ids.overrideError, { val: message, ack: true });
    }
  }
  async handleBatteryCapacityPairCommit(vin, state) {
    const ids = this.batteryStateIds.get(vin.toLowerCase());
    if (!ids) {
      return;
    }
    const pair = (0, import_battery_capacity.parseBatteryCapacityOverridesCommit)(state.val);
    if (!pair) {
      await this.setBatteryCapacityOverrideError(
        vin,
        "Invalid capacity override pair; previous values were kept."
      );
      await this.setStateAsync(ids.overridesCommit, { val: state.val, ack: true });
      return;
    }
    this.batteryGrossCapacityOverrides.set(vin.toLowerCase(), pair.gross);
    this.batteryNetCapacityOverrides.set(vin.toLowerCase(), pair.net);
    await this.persistBatteryCapacityOverrides(vin);
    await this.setBatteryCapacityOverrideError(vin, "");
    await this.setStateAsync(ids.overridesCommit, { val: state.val, ack: true });
    await this.extendObjectAsync(ids.netOverride, { native: { batteryCapacityMigrationVersion: 1 } });
    await this.reconcileBatteryCapacity(vin);
  }
  enqueueBatteryWork(vin, work) {
    const key = vin.toLowerCase();
    const next = (this.batteryWork.get(key) ?? Promise.resolve()).catch(() => void 0).then(work);
    this.batteryWork.set(key, next);
    return next;
  }
  async reconcileBatteryCapacity(vin) {
    const key = vin.toLowerCase();
    const vehicle = this.vehicles.find((item) => item.vin.toLowerCase() === key);
    const ids = this.batteryStateIds.get(key);
    if (!vehicle || !ids || this.stopping) {
      return;
    }
    const raw = this.batteryRawValues.get(key);
    const grossOverride = this.batteryGrossCapacityOverrides.get(key) ?? 0;
    const netOverride = this.batteryNetCapacityOverrides.get(key) ?? 0;
    const resolution = (0, import_battery_capacity.resolveBatteryCapacities)(vehicle, grossOverride, netOverride, raw, this.config?.region);
    const conflict = resolution.gross.source === "conflict" || resolution.net.source === "conflict";
    const rawKwh = (0, import_battery_capacity.scaleRawCapacityForDisplay)(raw);
    const profileCandidates = (0, import_battery_profiles.getBatteryProfileCandidates)(vehicle, this.config?.region);
    const profileSource = resolution.profile ? [
      resolution.profile.id,
      resolution.profile.model,
      resolution.profile.variant,
      resolution.profile.market,
      resolution.profile.modelYear,
      resolution.profile.source,
      resolution.profile.sourceUrl
    ].filter((value) => Boolean(value)).join(" \u2014 ") : void 0;
    const describeSource = (source) => {
      if (source === "profile" && profileSource) {
        return `profile: ${profileSource}`;
      }
      if (source === "unknown" && profileSource) {
        return `unresolved profile candidate (not effective): ${profileSource}`;
      }
      return source;
    };
    const energy = (0, import_battery_capacity.calculateUsableEnergy)(resolution.net.capacityKwh, this.batterySocValues.get(key));
    const logSignature = [
      resolution.gross.source,
      resolution.gross.capacityKwh ?? "unknown",
      resolution.net.source,
      resolution.net.capacityKwh ?? "unknown",
      resolution.profile?.id ?? ""
    ].join("|");
    if (this.batteryResolutionLogs.get(key) !== logSignature) {
      this.batteryResolutionLogs.set(key, logSignature);
      if (conflict) {
        this.log.warn(
          "Manual and automatic battery capacity values conflict; effective capacities were withheld."
        );
      } else if (resolution.gross.source === "unknown" && resolution.net.source === "unknown") {
        this.log.debug("Battery capacity is unknown; configure gross and/or net capacity for this vehicle.");
      }
    }
    if (conflict) {
      await this.setBatteryCapacityOverrideError(
        vin,
        "Manual and automatic battery capacities conflict; adjust one override."
      );
    } else if ((await this.getStateAsync(ids.overrideError))?.val) {
      await this.setBatteryCapacityOverrideError(vin, "");
    }
    await this.setStateAsync(ids.raw, { val: rawKwh, ack: true });
    await this.setStateAsync(ids.gross, { val: resolution.gross.capacityKwh, ack: true });
    await this.setStateAsync(ids.net, { val: resolution.net.capacityKwh, ack: true });
    await this.setStateAsync(ids.grossSource, { val: describeSource(resolution.gross.source), ack: true });
    await this.setStateAsync(ids.netSource, { val: describeSource(resolution.net.source), ack: true });
    await this.setStateAsync(ids.profileCandidates, { val: JSON.stringify(profileCandidates), ack: true });
    await this.setStateAsync(ids.energy, { val: energy ?? null, ack: true });
  }
  async handleBatteryCapacityOverride(vin, state, kind) {
    const ids = this.batteryStateIds.get(vin.toLowerCase());
    if (!ids) {
      return;
    }
    const gross = kind === "gross" ? state.val : this.batteryGrossCapacityOverrides.get(vin.toLowerCase()) ?? 0;
    const net = kind === "net" ? state.val : this.batteryNetCapacityOverrides.get(vin.toLowerCase()) ?? 0;
    if (!(0, import_battery_capacity.validBatteryCapacityOverride)(gross) || !(0, import_battery_capacity.validBatteryCapacityOverride)(net) || !(0, import_battery_capacity.validBatteryCapacityOverrides)(gross, net)) {
      await this.persistBatteryCapacityOverrides(vin);
      await this.setBatteryCapacityOverrideError(
        vin,
        "Overrides must be finite positive kWh values or exactly 0; net cannot exceed gross when both are manual."
      );
      this.log.warn("Ignored invalid battery capacity override");
      return;
    }
    this.batteryGrossCapacityOverrides.set(vin.toLowerCase(), gross);
    this.batteryNetCapacityOverrides.set(vin.toLowerCase(), net);
    await this.persistBatteryCapacityOverrides(vin);
    await this.setBatteryCapacityOverrideError(vin, "");
    await this.extendObjectAsync(ids.netOverride, { native: { batteryCapacityMigrationVersion: 1 } });
    await this.reconcileBatteryCapacity(vin);
  }
  async ensureVehicleChargingGroups(vin) {
    const vehicleObjectId = this.getVehicleObjectId(vin);
    const statusId = `vehicles.${vehicleObjectId}.status`;
    const rootId = `${statusId}.charging`;
    await this.setObjectNotExistsAsync(statusId, {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("currentStatus") },
      native: {}
    });
    await this.setObjectNotExistsAsync(rootId, {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("commandGroup_charging") },
      native: {}
    });
    await this.extendObjectAsync(rootId, { common: { name: (0, import_runtime_translations.getRuntimeName)("commandGroup_charging") } });
    for (const { source, id, name } of chargingGroups) {
      const groupId = `${rootId}.${id}`;
      const groupName = (0, import_runtime_translations.getRuntimeName)(name);
      await this.setObjectNotExistsAsync(groupId, {
        type: "channel",
        common: { name: groupName },
        native: {}
      });
      await this.extendObjectAsync(groupId, { common: { name: groupName } });
      await this.delObjectAsync(`${rootId}.${source}`, { recursive: true });
    }
  }
  canAcceptPowerSavingStatus(vin, status, now = Date.now()) {
    return (0, import_vehicle_polling_policy.isPowerSavingStatusNotOlder)(status.statusTime, this.lastCanonicalStatusTimes.get(vin), now);
  }
  async tripTracker(vin) {
    const root = `vehicles.${this.getVehicleObjectId(vin)}.status.trips`;
    await this.setObjectNotExistsAsync(root, {
      type: "channel",
      common: { name: (0, import_trip_statistics.tripStatisticsName)("trips") },
      native: {}
    });
    await this.setObjectNotExistsAsync(`${root}.tracker`, {
      type: "state",
      common: {
        name: (0, import_trip_statistics.tripStatisticsName)("tracker"),
        type: "string",
        role: "json",
        read: true,
        write: false,
        expert: true
      },
      native: {}
    });
    const state = await this.getStateAsync(`${root}.tracker`);
    return { root, state: (0, import_trip_statistics.parseTripStatistics)(state?.ack ? state.val : null) };
  }
  async recordTripCharging(vin, charging, series) {
    if (this.stopping) {
      return;
    }
    const { root, state } = await this.tripTracker(vin);
    const next = (0, import_trip_statistics.observeTripCharging)(state, charging, series, Date.now());
    await this.writeTripStatistics(root, next);
  }
  async invalidateTripCharging(vin) {
    if (this.stopping) {
      return;
    }
    const { root, state } = await this.tripTracker(vin);
    const next = {
      ...state,
      charge: null,
      previous: state.previous ? { ...state.previous, counters: null, soc: null } : null,
      open: state.open ? { ...state.open, counters: null, soc: null } : null,
      split: null
    };
    await this.writeTripStatistics(root, next);
  }
  async recordTripStatus(vin, status) {
    if (this.stopping) {
      return;
    }
    const { root, state } = await this.tripTracker(vin);
    const key = vin.toLowerCase();
    const ids = this.batteryStateIds.get(key);
    const capacity = ids ? (await this.getStateAsync(ids.net))?.val : null;
    const vehicle = this.vehicles.find((item) => item.vin.toLowerCase() === key);
    const next = (0, import_trip_statistics.observeTripStatus)(
      state,
      status,
      Date.now(),
      typeof capacity === "number" && Number.isFinite(capacity) && capacity > 0 ? capacity : null,
      (0, import_trip_statistics.tripFuelTankLitres)(vehicle?.series, this.effectivePollingConfig?.region)
    );
    await this.writeTripStatistics(root, next, next === state && !state.charge);
  }
  async writeTripStatistics(root, state, forceStale = false) {
    const metadata = {
      lastTripDistance: ["value.distance", "km"],
      lastTripEfficiency: ["value", "km/kWh"],
      lastTripFuelEconomy: ["value", "L/100 km"],
      lastTripStart: ["date"],
      lastTripEnd: ["date"],
      efficiencySinceLastCharge: ["value", "km/kWh"],
      drivingEfficiencySinceLastCharge: ["value", "km/kWh"],
      parkedEnergySinceLastCharge: ["value.energy", "kWh"],
      sinceChargeUpdatedAt: ["date"],
      sinceChargeStale: ["indicator"]
    };
    await this.setStateAsync(`${root}.tracker`, { val: JSON.stringify(state), ack: true });
    for (const [field, value] of Object.entries((0, import_trip_statistics.tripStatisticsValues)(state, forceStale ? 0 : Date.now()))) {
      if (this.stopping) {
        return;
      }
      const [role, unit] = metadata[field];
      const common = {
        name: (0, import_trip_statistics.tripStatisticsName)(field),
        type: typeof value === "boolean" ? "boolean" : "number",
        role,
        read: true,
        write: false,
        ...unit ? { unit } : {}
      };
      const id = `${root}.${field}`;
      await this.setObjectNotExistsAsync(id, { type: "state", common, native: {} });
      await this.setStateAsync(id, { val: value, ack: true });
    }
  }
  async createCanonicalVehicleStatusObjects(vin, status, source, originalTripStatus = status) {
    if (this.stopping || !(0, import_saic_client.isVehicleStatusNotOlder)(status.statusTime, this.lastCanonicalStatusTimes.get(vin))) {
      return;
    }
    await this.createVehicleStatusObjects(vin, status);
    if (!this.stopping) {
      await this.updateAccessStatus(vin, status);
      await this.writeClimateControls(vin, status);
    }
    if (!this.stopping) {
      await this.updateSocFromStatus(vin, status);
    }
    if (!this.stopping) {
      await this.enqueueBatteryWork(vin, async () => {
        if (source === "live") {
          await this.recordTripStatus(vin, originalTripStatus);
        } else {
          const { root, state } = await this.tripTracker(vin);
          await this.writeTripStatistics(root, state);
        }
      }).catch(() => this.log.warn("Could not update trip statistics."));
    }
    if (this.stopping) {
      return;
    }
    const vehicleObjectId = this.getVehicleObjectId(vin);
    const sourceId = `vehicles.${vehicleObjectId}.status.source`;
    await this.setObjectNotExistsAsync(sourceId, {
      type: "state",
      common: { name: (0, import_runtime_translations.getRuntimeName)("statusSource"), type: "string", role: "text", read: true, write: false },
      native: {}
    });
    await this.extendObjectAsync(sourceId, { common: { name: (0, import_runtime_translations.getRuntimeName)("statusSource") } });
    if (this.stopping) {
      return;
    }
    await this.setStateAsync(sourceId, { val: source, ack: true });
    if (status.statusTime !== void 0) {
      const sourceTimestampId = `vehicles.${vehicleObjectId}.status.sourceTimestamp`;
      await this.setObjectNotExistsAsync(sourceTimestampId, {
        type: "state",
        common: {
          name: (0, import_runtime_translations.getRuntimeName)("statusSourceTimestamp"),
          type: "number",
          role: "date",
          read: true,
          write: false
        },
        native: {}
      });
      await this.extendObjectAsync(sourceTimestampId, {
        common: { name: (0, import_runtime_translations.getRuntimeName)("statusSourceTimestamp") }
      });
      await this.setStateAsync(sourceTimestampId, { val: status.statusTime * 1e3, ack: true });
      this.lastCanonicalStatusTimes.set(vin, status.statusTime);
    }
  }
  async createVehicleObjects(vehicle) {
    if (this.stopping) {
      return;
    }
    const vehicleObjectId = this.getVehicleObjectId(vehicle.vin);
    this.vehicleObjectIds.set(vehicle.vin.toLowerCase(), vehicleObjectId);
    const deviceId = `vehicles.${vehicleObjectId}`;
    const values = {
      vin: vehicle.vin,
      brandName: vehicle.brandName,
      modelName: vehicle.modelName,
      series: vehicle.series,
      modelYear: vehicle.modelYear,
      colorName: vehicle.colorName,
      isCurrentVehicle: vehicle.isCurrentVehicle,
      isSubaccount: vehicle.isSubaccount
    };
    const existingDevice = await this.getObjectAsync(deviceId);
    await this.setObjectNotExistsAsync(deviceId, {
      type: "device",
      common: { name: (0, import_runtime_translations.getRuntimeName)("vehicle") },
      native: {}
    });
    const existingName = existingDevice?.common.name;
    if (typeof existingName === "string" && [vehicle.name, vehicle.modelName, vehicle.vin].includes(existingName)) {
      await this.extendObjectAsync(deviceId, { common: { name: (0, import_runtime_translations.getRuntimeName)("vehicle") } });
    }
    if (this.stopping) {
      return;
    }
    await this.delObjectAsync(`${deviceId}.name`);
    await this.ensureVehicleChargingGroups(vehicle.vin);
    await this.ensureBatteryCapacityStates(vehicle);
    await this.tripTracker(vehicle.vin).then(({ root, state }) => this.writeTripStatistics(root, (0, import_trip_statistics.resetTripObservation)(state), true)).catch(() => this.log.warn("Could not initialize trip statistics."));
    const commandsId = `${deviceId}.commands`;
    await this.setObjectNotExistsAsync(commandsId, {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("commands") },
      native: {}
    });
    await this.extendObjectAsync(commandsId, { common: { name: (0, import_runtime_translations.getRuntimeName)("commands") } });
    for (const group of ["access", "climate", "heating", "charging", "schedules", "vehicle"]) {
      const groupId = `${commandsId}.${group}`;
      const groupName = (0, import_runtime_translations.getRuntimeName)(`commandGroup_${group}`);
      await this.setObjectNotExistsAsync(groupId, {
        type: "channel",
        common: { name: groupName },
        native: {}
      });
      await this.extendObjectAsync(groupId, { common: { name: groupName } });
    }
    const lastCommandId = `${commandsId}.lastCommand`;
    const lastCommandCommon = {
      name: (0, import_runtime_translations.getRuntimeName)("lastCommand"),
      type: "string",
      role: "text",
      read: true,
      write: false
    };
    await this.setObjectNotExistsAsync(lastCommandId, {
      type: "state",
      common: lastCommandCommon,
      native: {}
    });
    await this.extendObjectAsync(lastCommandId, { common: lastCommandCommon });
    const lastCommandState = await this.getStateAsync(lastCommandId);
    if (!lastCommandState || lastCommandState.val === null) {
      await this.setStateAsync(lastCommandId, { val: "", ack: true });
    }
    const lastCommandSucceededId = `${commandsId}.lastCommandSucceeded`;
    const lastCommandSucceededCommon = {
      name: (0, import_runtime_translations.getRuntimeName)("lastCommandSucceeded"),
      type: "boolean",
      role: "indicator",
      read: true,
      write: false
    };
    await this.setObjectNotExistsAsync(lastCommandSucceededId, {
      type: "state",
      common: lastCommandSucceededCommon,
      native: {}
    });
    await this.extendObjectAsync(lastCommandSucceededId, { common: lastCommandSucceededCommon });
    const lastCommandSucceededState = await this.getStateAsync(lastCommandSucceededId);
    if (!lastCommandSucceededState || typeof lastCommandSucceededState.val !== "boolean") {
      await this.setStateAsync(lastCommandSucceededId, { val: false, ack: true });
    }
    await this.ensureAccessStates(vehicle);
    for (const command of vehicleCommands) {
      if ((0, import_access_features.isAccessCommand)(command.id) && !(0, import_access_features.supportsAccessCommands)(this.effectivePollingConfig?.region, vehicle.series)) {
        continue;
      }
      const commandId = this.vehicleCommandStatePath(vehicle.vin, command.id);
      await this.setObjectNotExistsAsync(commandId, {
        type: "state",
        common: {
          name: (0, import_runtime_translations.getRuntimeName)(command.id),
          type: "boolean",
          role: "button",
          read: false,
          write: true
        },
        native: {}
      });
      await this.extendObjectAsync(commandId, {
        common: { name: (0, import_runtime_translations.getRuntimeName)(command.id) }
      });
      await this.setStateAsync(commandId, { val: false, ack: true });
    }
    const settingStates = [
      {
        id: "driverSeatHeatLevel",
        type: "number",
        role: "level",
        def: 0,
        min: 0,
        max: 3,
        states: { 0: "Off", 1: "Low", 2: "Medium", 3: "High" }
      },
      {
        id: "passengerSeatHeatLevel",
        type: "number",
        role: "level",
        def: 0,
        min: 0,
        max: 3,
        states: { 0: "Off", 1: "Low", 2: "Medium", 3: "High" }
      },
      {
        id: "climateTemperature",
        type: "number",
        role: "level.temperature",
        def: 22,
        min: (0, import_saic_client.getClimateTemperatureRange)(vehicle.series).min,
        max: (0, import_saic_client.getClimateTemperatureRange)(vehicle.series).max,
        unit: "\xB0C"
      },
      {
        id: "chargeTargetSoc",
        type: "number",
        role: "level",
        def: 80,
        min: 40,
        max: 100,
        step: 10,
        unit: "%",
        states: { 40: "40%", 50: "50%", 60: "60%", 70: "70%", 80: "80%", 90: "90%", 100: "100%" }
      },
      {
        id: "chargingCurrentLimit",
        type: "number",
        role: "level",
        def: 4,
        min: 1,
        max: 4,
        states: { 1: "6 A", 2: "8 A", 3: "16 A", 4: "Maximum" }
      },
      {
        id: "chargingScheduleStart",
        type: "string",
        role: "text",
        def: "00:00"
      },
      {
        id: "chargingScheduleEnd",
        type: "string",
        role: "text",
        def: "06:00"
      },
      {
        id: "chargingScheduleMode",
        type: "number",
        role: "level",
        def: 2,
        min: 1,
        max: 3,
        states: { 1: "Until configured time", 2: "Disabled", 3: "Until configured SOC" }
      },
      {
        id: "batteryHeatingScheduleEnabled",
        type: "boolean",
        role: "switch",
        def: false
      },
      {
        id: "batteryHeatingScheduleStart",
        type: "string",
        role: "text",
        def: "00:00"
      }
    ];
    for (const setting of settingStates) {
      const stateId = this.vehicleCommandStatePath(vehicle.vin, setting.id);
      const legacyStateId = `${commandsId}.${setting.id}`;
      const stateObject = await this.getObjectAsync(stateId);
      const legacyState = await this.getStateAsync(legacyStateId);
      const previousScheduleState = setting.id.startsWith("chargingSchedule") ? await this.getStateAsync(`${commandsId}.schedules.${setting.id}`) : null;
      await this.setObjectNotExistsAsync(stateId, {
        type: "state",
        common: {
          name: (0, import_runtime_translations.getRuntimeName)(setting.id),
          type: setting.type,
          role: setting.role,
          read: true,
          write: true,
          def: setting.def,
          ...setting.min === void 0 ? {} : { min: setting.min },
          ...setting.max === void 0 ? {} : { max: setting.max },
          ...setting.step === void 0 ? {} : { step: setting.step },
          ...setting.unit === void 0 ? {} : { unit: setting.unit },
          ...setting.states ? { states: setting.states } : {}
        },
        native: {}
      });
      const currentState = await this.getStateAsync(stateId);
      if (!currentState || currentState.val === null) {
        await this.setStateAsync(stateId, {
          val: legacyState?.val ?? previousScheduleState?.val ?? setting.def,
          ack: true
        });
      } else if (typeof currentState.val === "number" && stateObject?.common.unit !== setting.unit) {
        if (setting.id === "chargeTargetSoc" && currentState.val >= 1 && currentState.val <= 7) {
          await this.setStateAsync(stateId, { val: (currentState.val + 3) * 10, ack: true });
        }
      }
      await this.extendObjectAsync(stateId, {
        common: {
          name: (0, import_runtime_translations.getRuntimeName)(setting.id),
          type: setting.type,
          role: setting.role,
          read: true,
          write: true,
          def: setting.def,
          ...setting.min === void 0 ? {} : { min: setting.min },
          ...setting.max === void 0 ? {} : { max: setting.max },
          ...setting.step === void 0 ? {} : { step: setting.step },
          ...setting.unit === void 0 ? {} : { unit: setting.unit },
          ...setting.states ? { states: setting.states } : {}
        }
      });
      await this.delObjectAsync(legacyStateId);
    }
    for (const action of settingActions) {
      const actionId = this.vehicleCommandStatePath(vehicle.vin, action.id);
      await this.setObjectNotExistsAsync(actionId, {
        type: "state",
        common: { name: (0, import_runtime_translations.getRuntimeName)(action.id), type: "boolean", role: "button", read: false, write: true },
        native: {}
      });
      await this.extendObjectAsync(actionId, {
        common: { name: (0, import_runtime_translations.getRuntimeName)(action.id) }
      });
      await this.setStateAsync(actionId, { val: false, ack: true });
      await this.delObjectAsync(`${commandsId}.${action.id}`);
    }
    for (const id of [
      "chargingScheduleStart",
      "chargingScheduleEnd",
      "chargingScheduleMode",
      "chargingScheduleApply"
    ]) {
      await this.delObjectAsync(`${commandsId}.schedules.${id}`);
    }
    for (const command of vehicleCommands) {
      await this.delObjectAsync(`${commandsId}.${command.id}`);
    }
    this.subscribeStates(`${commandsId}.*`);
    if (this.stopping) {
      return;
    }
    for (const [key, value] of Object.entries(values)) {
      if (this.stopping) {
        return;
      }
      if (value === void 0) {
        continue;
      }
      const isBoolean = typeof value === "boolean";
      const name = (0, import_runtime_translations.getRuntimeName)(key);
      await this.setObjectNotExistsAsync(`${deviceId}.${key}`, {
        type: "state",
        common: {
          name,
          type: isBoolean ? "boolean" : "string",
          role: isBoolean ? "indicator" : key === "vin" ? "text" : "info.name",
          read: true,
          write: false
        },
        native: {}
      });
      await this.extendObjectAsync(`${deviceId}.${key}`, { common: { name } });
      if (this.stopping) {
        return;
      }
      await this.setStateAsync(`${deviceId}.${key}`, { val: value, ack: true });
    }
    await this.createVehiclePollingObjects(vehicle.vin);
  }
  async ensureAccessStates(vehicle) {
    const root = `vehicles.${this.getVehicleObjectId(vehicle.vin)}`;
    for (const group of ["status", "status.tires"]) {
      await this.setObjectNotExistsAsync(`${root}.${group}`, {
        type: "channel",
        common: { name: (0, import_runtime_translations.getRuntimeName)(group === "status" ? "currentStatus" : "tires") },
        native: {}
      });
    }
    const ensure = async (id, common, initial, reset = false) => {
      await this.setObjectNotExistsAsync(id, { type: "state", common, native: {} });
      if (reset || !await this.getStateAsync(id)) {
        await this.setStateAsync(id, { val: initial, ack: true });
      }
    };
    await ensure(
      `${root}.status.tires.tyrePressureLowThreshold`,
      {
        name: (0, import_runtime_translations.getRuntimeName)("tyrePressureLowThreshold"),
        role: "level",
        type: "number",
        read: true,
        write: true,
        unit: "bar",
        min: 0.1,
        max: 8,
        def: import_access_features.defaultTyreThreshold
      },
      import_access_features.defaultTyreThreshold
    );
    const thresholdId = `${root}.status.tires.tyrePressureLowThreshold`;
    const configured = await this.getStateAsync(thresholdId);
    const threshold = configured?.ack && (0, import_access_features.validTyreThreshold)(configured.val) ? configured.val : import_access_features.defaultTyreThreshold;
    this.tyreThresholds.set(vehicle.vin.toLowerCase(), threshold);
    if (!configured?.ack || configured.val !== threshold) {
      await this.setStateAsync(thresholdId, { val: threshold, ack: true });
    }
    await ensure(
      `${root}.status.tires.tyrePressureLow`,
      { name: (0, import_runtime_translations.getRuntimeName)("tyrePressureLow"), role: "indicator", type: "boolean", read: true, write: false },
      null,
      true
    );
    await ensure(
      `${root}.status.tires.tyrePressureLowWheels`,
      { name: (0, import_runtime_translations.getRuntimeName)("tyrePressureLowWheels"), role: "json", type: "string", read: true, write: false },
      null,
      true
    );
    this.subscribeStates(`${root}.status.tires.tyrePressureLowThreshold`);
    if (!(0, import_access_features.supportsAccessCommands)(this.effectivePollingConfig?.region, vehicle.series)) {
      return;
    }
    for (const setting of ["windowControlEnabled", "powerTailgateEnabled"]) {
      await ensure(
        `${root}.commands.access.${setting}`,
        { name: (0, import_runtime_translations.getRuntimeName)(setting), role: "switch", type: "boolean", read: true, write: true, def: false },
        false
      );
      const id = `${root}.commands.access.${setting}`;
      const stored = await this.getStateAsync(id);
      if (!stored?.ack || typeof stored.val !== "boolean") {
        await this.setStateAsync(id, { val: false, ack: true });
      }
    }
    await this.setObjectNotExistsAsync(`${root}.status.access`, {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("access") },
      native: {}
    });
    await ensure(
      `${root}.status.access.ventilationRequested`,
      {
        name: (0, import_runtime_translations.getRuntimeName)("ventilationRequested"),
        role: "indicator",
        type: "boolean",
        read: true,
        write: false
      },
      null,
      true
    );
  }
  async handleAccessSetting(vehicle, id, state) {
    if (id.endsWith(".tyrePressureLowThreshold")) {
      const key = vehicle.vin.toLowerCase();
      const value = (0, import_access_features.validTyreThreshold)(state.val) ? state.val : this.tyreThresholds.get(key) ?? import_access_features.defaultTyreThreshold;
      this.tyreThresholds.set(key, value);
      await this.setStateAsync(id, { val: value, ack: true });
      const status = this.tyreStatusSnapshots.get(vehicle.vin.toLowerCase());
      if (status) {
        await this.updateTyreWarning(vehicle.vin);
      }
      return;
    }
    const enabled = (0, import_access_features.supportsAccessCommands)(this.effectivePollingConfig?.region, vehicle.series) && state.val === true;
    await this.setStateAsync(id, { val: enabled, ack: true });
  }
  async updateTyreWarning(vin) {
    const key = vin.toLowerCase();
    const previous = this.tyreWork.get(key) ?? Promise.resolve();
    const work = previous.catch(() => void 0).then(() => this.writeTyreWarning(vin));
    this.tyreWork.set(key, work);
    try {
      await work;
    } finally {
      if (this.tyreWork.get(key) === work) {
        this.tyreWork.delete(key);
      }
    }
  }
  async writeTyreWarning(vin) {
    const status = this.tyreStatusSnapshots.get(vin.toLowerCase());
    if (this.stopping || !status) {
      return;
    }
    const root = `vehicles.${this.getVehicleObjectId(vin)}.status.tires`;
    const configured = this.tyreThresholds.get(vin.toLowerCase());
    const series = this.vehicles.find((item) => item.vin.toLowerCase() === vin.toLowerCase())?.series;
    const warning = (0, import_access_features.tyrePressureWarning)(
      status.basicVehicleStatus,
      (0, import_access_features.validTyreThreshold)(configured) ? configured : import_access_features.defaultTyreThreshold,
      series
    );
    await this.setStateAsync(`${root}.tyrePressureLow`, { val: warning.low, ack: true });
    await this.setStateAsync(`${root}.tyrePressureLowWheels`, {
      val: warning.wheels === null ? null : JSON.stringify(warning.wheels),
      ack: true
    });
  }
  async updateAccessStatus(vin, status) {
    const key = vin.toLowerCase();
    this.tyreStatusSnapshots.set(key, status);
    await this.updateTyreWarning(vin);
    const observation = this.ventilationObservations.get(key);
    if (!observation) {
      return;
    }
    const updated = (0, import_access_features.observeVentilation)(observation, status.basicVehicleStatus, status.statusTime);
    if (updated) {
      this.ventilationObservations.set(key, updated);
    } else {
      this.ventilationObservations.delete(key);
      await this.setStateAsync(`vehicles.${this.getVehicleObjectId(vin)}.status.access.ventilationRequested`, {
        val: false,
        ack: true
      });
    }
  }
  async createVehiclePollingObjects(vin) {
    const rootId = `vehicles.${this.getVehicleObjectId(vin)}.polling`;
    await this.setObjectNotExistsAsync(rootId, {
      type: "channel",
      common: { name: (0, import_runtime_translations.getRuntimeName)("polling") },
      native: {}
    });
    const definitions = [
      {
        id: "vehicleState",
        name: "vehicleState",
        type: "string",
        role: "text",
        states: {
          unknown: "Unknown",
          active: "Active",
          driving: "Driving",
          charging: "Charging",
          afterShutdown: "After shutdown",
          parked: "Parked",
          unreachable: "Unreachable"
        }
      },
      {
        id: "stateSource",
        name: "stateSource",
        type: "string",
        role: "text",
        states: { live: "Live", cache: "Cache", event: "Event", unknown: "Unknown" }
      },
      { id: "stateSince", name: "stateSince", type: "number", role: "value.time" },
      { id: "lastActivity", name: "lastActivity", type: "number", role: "value.time" },
      { id: "effectiveMode", name: "effectiveMode", type: "string", role: "text" },
      {
        id: "effectiveLiveInterval",
        name: "effectiveLiveInterval",
        type: "number",
        role: "value.interval",
        unit: "s"
      },
      { id: "lastLiveAttempt", name: "lastLiveAttempt", type: "number", role: "value.time", unit: "ms" },
      { id: "lastLiveUpdate", name: "lastLiveUpdate", type: "number", role: "value.time", unit: "ms" },
      { id: "lastCacheUpdate", name: "lastCacheUpdate", type: "number", role: "value.time" },
      { id: "lastChargingUpdate", name: "lastChargingUpdate", type: "number", role: "value.time", unit: "ms" },
      { id: "nextLiveUpdate", name: "nextLiveUpdate", type: "number", role: "value.time" },
      { id: "nextCacheUpdate", name: "nextCacheUpdate", type: "number", role: "value.time" },
      { id: "dataAge", name: "dataAge", type: "number", role: "value.interval", unit: "s" },
      { id: "lastLiveReason", name: "lastLiveReason", type: "string", role: "text" },
      { id: "liveRequestsToday", name: "liveRequestsToday", type: "number", role: "value" },
      { id: "chargingRequestsToday", name: "chargingRequestsToday", type: "number", role: "value" },
      { id: "cacheRequestsToday", name: "cacheRequestsToday", type: "number", role: "value" },
      { id: "consecutiveFailures", name: "consecutiveFailures", type: "number", role: "value" },
      { id: "backoffUntil", name: "backoffUntil", type: "number", role: "value.time" },
      { id: "lastSkipReason", name: "lastSkipReason", type: "string", role: "text" },
      { id: "counterDate", name: "counterDate", type: "string", role: "text" }
    ];
    for (const definition of definitions) {
      const common = {
        name: (0, import_runtime_translations.getRuntimeName)(definition.name),
        type: definition.type,
        role: definition.role,
        read: true,
        write: false,
        ...definition.unit ? { unit: definition.unit } : {},
        ...definition.states ? { states: definition.states } : {}
      };
      const stateId = `${rootId}.${definition.id}`;
      await this.setObjectNotExistsAsync(stateId, { type: "state", common, native: {} });
      await this.extendObjectAsync(stateId, { common });
      if (VEHICLE_POLLING_TIMESTAMP_STATES_WITHOUT_UNIT.has(definition.id)) {
        await this.removeStateUnit(stateId);
      }
      const existing = await this.getStateAsync(stateId);
      if (!existing) {
        const initial = definition.type === "string" ? "" : null;
        await this.setStateAsync(stateId, { val: initial, ack: true });
      }
    }
  }
  async initializePowerSavingVehicles() {
    if (!this.effectivePollingConfig) {
      return;
    }
    const now = Date.now();
    const settings = this.pollingSettings();
    for (const vehicle of this.vehicles) {
      const objectId = this.getVehicleObjectId(vehicle.vin);
      const timestampState = await this.getStateAsync(`vehicles.${objectId}.status.sourceTimestamp`);
      const previousStatusTime = typeof timestampState?.val === "number" && Number.isFinite(timestampState.val) ? timestampState.val / 1e3 : void 0;
      if (previousStatusTime !== void 0) {
        this.lastStatusTimes.set(vehicle.vin, previousStatusTime);
        this.lastCanonicalStatusTimes.set(vehicle.vin, previousStatusTime);
      }
      this.pollingCoordinator.initialize(vehicle.vin, now, settings, previousStatusTime);
      await this.restorePollingCounters(vehicle.vin, now);
      await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
    }
  }
  async restorePollingCounters(vin, now) {
    const rootId = `vehicles.${this.getVehicleObjectId(vin)}.polling`;
    const today = new Date(now).toISOString().slice(0, 10);
    const [dateState, liveState, chargingState, cacheState] = await Promise.all([
      this.getStateAsync(`${rootId}.counterDate`),
      this.getStateAsync(`${rootId}.liveRequestsToday`),
      this.getStateAsync(`${rootId}.chargingRequestsToday`),
      this.getStateAsync(`${rootId}.cacheRequestsToday`)
    ]);
    const date = typeof dateState?.val === "string" ? dateState.val : "";
    const count = (state) => typeof state?.val === "number" && Number.isInteger(state.val) && state.val >= 0 ? state.val : 0;
    this.pollingCoordinator.restoreDailyCounters(
      vin,
      date,
      { live: count(liveState), charging: count(chargingState), cache: count(cacheState) },
      today
    );
  }
  async updateVehiclePollingDiagnostics(vin, now = Date.now()) {
    const progress = this.pollingCoordinator.get(vin);
    if (!progress) {
      return;
    }
    const rootId = `vehicles.${this.getVehicleObjectId(vin)}.polling`;
    const today = new Date(now).toISOString().slice(0, 10);
    this.pollingCoordinator.resetDailyCounters(vin, today);
    const current = this.pollingCoordinator.get(vin);
    const settings = this.pollingSettings();
    const effectiveLiveInterval = current.state === "active" || current.state === "driving" || current.state === "charging" ? settings.activeIntervalSeconds : current.state === "afterShutdown" ? settings.afterShutdownGraceSeconds > 0 ? settings.afterShutdownIntervalSeconds : 0 : settings.parkedIntervalMinutes * 60;
    const values = {
      vehicleState: current.state,
      stateSource: current.source,
      stateSince: current.stateSince,
      lastActivity: current.lastActivity ?? null,
      effectiveMode: this.effectivePollingConfig?.pollingMode ?? "standard",
      effectiveLiveInterval,
      lastLiveAttempt: current.lastLiveAttempt ?? null,
      lastLiveUpdate: current.lastLiveUpdate ?? null,
      lastCacheUpdate: current.lastCacheUpdate ?? null,
      lastChargingUpdate: current.lastChargingUpdate ?? null,
      nextLiveUpdate: current.nextLiveAt ?? null,
      nextCacheUpdate: current.nextCacheAt,
      dataAge: this.pollingCoordinator.dataAgeSeconds(vin, now) ?? null,
      lastLiveReason: current.lastLiveReason ?? "",
      liveRequestsToday: current.liveRequestsToday,
      chargingRequestsToday: current.chargingRequestsToday,
      cacheRequestsToday: current.cacheRequestsToday,
      consecutiveFailures: current.consecutiveFailures,
      backoffUntil: current.backoffUntil ?? null,
      lastSkipReason: current.lastSkipReason ?? "",
      counterDate: today
    };
    for (const [id, value] of Object.entries(values)) {
      await this.setStateChangedAsync(`${rootId}.${id}`, { val: value, ack: true });
    }
  }
  async recordPollingError(message) {
    if (this.stopping) {
      return;
    }
    await this.setStateChangedAsync("polling.lastError", { val: message, ack: true });
  }
  onUnload(callback) {
    if (this.unloadCallbackCalled) {
      return;
    }
    this.unloadCallbackCalled = true;
    this.stopping = true;
    this.abortController.abort(new DOMException("Adapter is stopping", "AbortError"));
    this.refreshPollQueue.clearQueuedRefresh();
    this.pollTimer.clear();
    if (this.initializationRetryTimer !== void 0) {
      this.clearTimeout(this.initializationRetryTimer);
      this.initializationRetryTimer = void 0;
    }
    callback();
  }
}
if (require.main !== module) {
  module.exports = (options) => new MgSaic(options);
} else {
  (() => new MgSaic())();
}
//# sourceMappingURL=main.js.map
