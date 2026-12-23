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
var mg_device_management_exports = {};
__export(mg_device_management_exports, {
  MgDeviceManagement: () => MgDeviceManagement,
  validDeviceControlValue: () => validDeviceControlValue
});
module.exports = __toCommonJS(mg_device_management_exports);
var import_dm_utils = require("@iobroker/dm-utils");
const READ_FIELDS = [
  "status.energy.stateOfCharge",
  "status.energy.stateOfChargeStale",
  "status.energy.fuelRangeElec",
  "status.energy.fuelRange",
  "status.charging.session.realtimePower",
  "status.charging.session.bmsChrgSts",
  "status.climate.climateMode",
  "status.climate.interiorTemperature",
  "status.climate.exteriorTemperature",
  "status.climate.frontLeftSeatHeatLevel",
  "status.climate.frontRightSeatHeatLevel",
  "status.climate.secondRowLeftSeatHeatLevel",
  "status.climate.secondRowRightSeatHeatLevel",
  "status.climate.steeringHeatLevel",
  "status.charging.session.batteryHeatingActive",
  "status.access.ventilationRequested",
  "status.access.lockStatus",
  "status.access.bootStatus",
  "status.tires.tyrePressureLow",
  "polling.vehicleState",
  "commands.lastCommand",
  "commands.lastCommandSucceeded"
];
const EDIT_FIELDS = [
  "commands.climate.climateTemperature",
  "commands.climate.climateMode",
  "commands.climate.airConditioning",
  "commands.climate.frontDefrostSwitch",
  "commands.heating.rearDefrostSwitch",
  "commands.heating.steeringHeatSwitch",
  // Legacy per-seat level requests can reset the opposite seat; use the model-aware switches instead.
  "commands.heating.frontLeftSeatSwitch",
  "commands.heating.frontRightSeatSwitch",
  "commands.heating.rearLeftSeatSwitch",
  "commands.heating.rearRightSeatSwitch",
  "commands.charging.chargeTargetSoc",
  "commands.charging.chargingCurrentLimit"
];
const DYNAMIC_CLIMATE_FIELDS = /* @__PURE__ */ new Set([
  "commands.climate.climateMode",
  "commands.climate.airConditioning",
  "commands.climate.frontDefrostSwitch",
  "commands.heating.rearDefrostSwitch",
  "commands.heating.steeringHeatSwitch",
  "commands.heating.frontLeftSeatSwitch",
  "commands.heating.frontRightSeatSwitch",
  "commands.heating.rearLeftSeatSwitch",
  "commands.heating.rearRightSeatSwitch"
]);
const BUTTON_FIELDS = [
  ...["climateStart", "climateStop", "climateTemperatureApply", "frontDefrost"].map((x) => ({
    path: `commands.climate.${x}`
  })),
  ...["rearWindowHeatStart", "rearWindowHeatStop", "batteryHeatStart", "batteryHeatStop"].map((x) => ({
    path: `commands.heating.${x}`
  })),
  ...["chargingStart", "chargingStop", "chargingSettingsApply", "chargingPortLock", "chargingPortUnlock"].map((x) => ({
    path: `commands.charging.${x}`
  })),
  ...["lock", "unlock", "openBoot"].map((x) => ({ path: `commands.access.${x}` })),
  ...["ventilateWindows", "openWindows", "closeWindows"].map((x) => ({
    path: `commands.access.${x}`,
    gate: "commands.access.windowControlEnabled"
  })),
  { path: "commands.access.closeBoot", gate: "commands.access.powerTailgateEnabled" }
];
function validDeviceControlValue(common, value) {
  if (!common.write || value === null || typeof value !== common.type) {
    return false;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || common.min !== void 0 && value < common.min || common.max !== void 0 && value > common.max) {
      return false;
    }
    if (common.step && Math.abs(
      (value - (common.min ?? 0)) / common.step - Math.round((value - (common.min ?? 0)) / common.step)
    ) > 1e-8) {
      return false;
    }
  }
  if (common.states && typeof common.states === "object" && !Array.isArray(common.states)) {
    return Object.hasOwn(common.states, String(value));
  }
  return typeof value !== "string";
}
function emptyState() {
  return { val: null, ack: true, ts: 0, lc: 0, from: "" };
}
class MgDeviceManagement extends import_dm_utils.DeviceManagement {
  constructor(adapter, vehicles, available) {
    super(adapter);
    this.vehicles = vehicles;
    this.available = available;
  }
  vehicles;
  available;
  async deviceConnected(id) {
    if (!this.available() || !this.vehicles().some((vehicle) => vehicle.id === id)) {
      return false;
    }
    const connection = await this.adapter.getStateAsync("info.connection");
    return connection?.ack === true && connection.val === true;
  }
  async loadDevices(context) {
    const vehicles = [...this.vehicles()];
    context.setTotalDevices(vehicles.length);
    for (const vehicle of vehicles) {
      context.addDevice(await this.getDeviceInfo(vehicle.id));
    }
  }
  async getDeviceStatus(id) {
    const connected = await this.deviceConnected(id);
    return { connection: connected ? "connected" : "disconnected" };
  }
  async gateEnabled(id, gate) {
    if (!gate) {
      return true;
    }
    if (!this.vehicles().find((vehicle) => vehicle.id === id)?.accessCommandsSupported) {
      return false;
    }
    const object = await this.adapter.getObjectAsync(`vehicles.${id}.${gate}`);
    const state = await this.adapter.getStateAsync(`vehicles.${id}.${gate}`);
    return object?.type === "state" && object.common.write === true && state?.ack === true && state.val === true;
  }
  async commandObject(id, suffix) {
    if (!await this.deviceConnected(id)) {
      return void 0;
    }
    const object = await this.adapter.getObjectAsync(`vehicles.${id}.${suffix}`);
    if (object?.type !== "state" || !object.common.write || !await this.currentClimateCapability(id, suffix, object)) {
      return void 0;
    }
    return object;
  }
  async currentClimateCapability(id, suffix, object) {
    if (!DYNAMIC_CLIMATE_FIELDS.has(suffix)) {
      return true;
    }
    if (object.native?.climateCapability !== true) {
      return false;
    }
    const current = await this.adapter.getStateAsync(`vehicles.${id}.${suffix}`);
    return current?.ack === true && current.val !== null && current.ts <= Date.now() && Date.now() - current.ts <= 9e5 && validDeviceControlValue(object.common, current.val);
  }
  async getDeviceInfo(id) {
    const vehicle = this.vehicles().find((entry) => entry.id === id);
    if (!vehicle || !this.available()) {
      return { id, name: { en: "Vehicle unavailable", de: "Fahrzeug nicht verf\xFCgbar" }, status: "disconnected" };
    }
    const prefix = `vehicles.${id}.`;
    const namespacePrefix = `${this.adapter.namespace}.${prefix}`;
    const rows = await this.adapter.getObjectListAsync({
      startkey: namespacePrefix,
      endkey: `${namespacePrefix}\u9999`
    });
    const objects = /* @__PURE__ */ new Map();
    for (const row of rows.rows) {
      if (row.id.startsWith(namespacePrefix) && row.value.type === "state") {
        const suffix = row.id.slice(namespacePrefix.length);
        objects.set(suffix.toLowerCase(), { id: row.id, object: row.value });
      }
    }
    const controls = [];
    const actions = [];
    for (const suffix of READ_FIELDS) {
      const entry = objects.get(suffix.toLowerCase());
      if (!entry || !entry.object.common.read) {
        continue;
      }
      controls.push({
        id: suffix,
        type: "info",
        label: entry.object.common.name,
        unit: entry.object.common.unit,
        stateId: entry.id
      });
    }
    for (const suffix of EDIT_FIELDS) {
      const entry = objects.get(suffix.toLowerCase());
      if (!entry || !entry.object.common.write || !entry.object.common.read || !await this.currentClimateCapability(id, suffix, entry.object)) {
        continue;
      }
      const common = entry.object.common;
      const options = typeof common.states === "object" && !Array.isArray(common.states) ? Object.entries(common.states).map(([key, label]) => ({
        label,
        value: common.type === "number" ? Number(key) : key
      })) : void 0;
      if (common.type !== "boolean" && !options?.length && (common.type !== "number" || common.min === void 0 || common.max === void 0)) {
        continue;
      }
      controls.push({
        id: suffix,
        type: common.type === "boolean" ? "switch" : options?.length ? "select" : "number",
        label: common.name,
        unit: common.unit,
        min: common.min,
        max: common.max,
        step: common.step,
        options,
        needsConnection: true,
        // For writable controls, getStateHandler and handler are the only access paths.
        state: await this.adapter.getStateAsync(prefix + suffix) ?? emptyState(),
        getStateHandler: async (deviceId) => deviceId === id && await this.commandObject(id, suffix) ? await this.adapter.getStateAsync(prefix + suffix) ?? emptyState() : emptyState(),
        handler: async (deviceId, actionId, value) => {
          const current = deviceId === id && actionId === suffix ? await this.commandObject(id, suffix) : void 0;
          if (!current || !validDeviceControlValue(current.common, value)) {
            return { error: { code: 422, message: "Invalid or unavailable vehicle control" } };
          }
          await this.adapter.setStateAsync(prefix + suffix, { val: value, ack: false });
          return await this.adapter.getStateAsync(prefix + suffix) ?? emptyState();
        }
      });
    }
    for (const { path, gate } of BUTTON_FIELDS) {
      const entry = objects.get(path.toLowerCase());
      if (!entry || entry.object.common.type !== "boolean" || !entry.object.common.write || !await this.gateEnabled(id, gate)) {
        continue;
      }
      actions.push({
        id: path,
        title: entry.object.common.name,
        variant: "outlined",
        description: entry.object.common.name,
        needsConnection: true,
        handler: async (deviceId, context) => {
          if (deviceId !== id || !await this.commandObject(id, path) || !await this.gateEnabled(id, gate)) {
            await context.showMessage({
              en: "Vehicle control unavailable",
              de: "Fahrzeugsteuerung nicht verf\xFCgbar"
            });
            return { refresh: "devices" };
          }
          if (!await context.showConfirmation({
            en: `Send vehicle command: ${typeof entry.object.common.name === "string" ? entry.object.common.name : entry.object.common.name.en}?`,
            de: `Fahrzeugbefehl senden: ${typeof entry.object.common.name === "string" ? entry.object.common.name : entry.object.common.name.de ?? entry.object.common.name.en}?`
          })) {
            return { refresh: "none" };
          }
          const current = await this.commandObject(id, path);
          if (current?.common.type !== "boolean" || current.common.role !== "button" || !await this.gateEnabled(id, gate)) {
            await context.showMessage({
              en: "Vehicle control unavailable",
              de: "Fahrzeugsteuerung nicht verf\xFCgbar"
            });
            return { refresh: "devices" };
          }
          await this.adapter.setStateAsync(prefix + path, { val: true, ack: false });
          return { refresh: "none" };
        }
      });
    }
    const indicators = [];
    for (const [field, icon] of [
      ["status.energy.stateOfCharge", "battery"],
      ["status.energy.fuelRangeElec", "fa-road"],
      ["status.charging.session.realtimePower", "batteryCharging"],
      ["polling.vehicleState", "info"]
    ]) {
      const entry = objects.get(field.toLowerCase());
      if (entry?.object.common.read) {
        indicators.push({
          id: field,
          icon,
          value: { stateId: entry.id },
          showValue: true,
          unit: entry.object.common.unit,
          tooltip: entry.object.common.name
        });
      }
    }
    const stale = objects.get("status.energy.stateofchargestale");
    if (stale?.object.common.read) {
      indicators.push({
        id: "socStale",
        icon: "batteryAlert",
        color: "warning",
        value: { stateId: stale.id },
        tooltip: stale.object.common.name
      });
    }
    return {
      id,
      name: vehicle.name || vehicle.modelName || { objectId: namespacePrefix.slice(0, -1), property: "common.name" },
      manufacturer: vehicle.brandName,
      model: vehicle.modelName,
      connectionType: "other",
      status: await this.getDeviceStatus(id),
      indicators,
      controls,
      actions
    };
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MgDeviceManagement,
  validDeviceControlValue
});
//# sourceMappingURL=mg-device-management.js.map
