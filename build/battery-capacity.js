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
var battery_capacity_exports = {};
__export(battery_capacity_exports, {
  calculateUsableEnergy: () => calculateUsableEnergy,
  getRawBatteryCapacity: () => getRawBatteryCapacity,
  normalizeRawCapacity: () => normalizeRawCapacity,
  resolveBatteryCapacity: () => resolveBatteryCapacity,
  scaleRawCapacityForDisplay: () => scaleRawCapacityForDisplay,
  validPositiveCapacity: () => validPositiveCapacity
});
module.exports = __toCommonJS(battery_capacity_exports);
var import_battery_profiles = require("./battery-profiles");
function getRawBatteryCapacity(status) {
  var _a;
  const read = (fields) => {
    var _a2;
    return (_a2 = Object.entries(fields).find(([key]) => key.toLowerCase() === "totalbatterycapacity")) == null ? void 0 : _a2[1];
  };
  return (_a = read(status.rvsChargeStatus)) != null ? _a : read(status.chrgMgmtData);
}
function validPositiveCapacity(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
function scaleRawCapacityForDisplay(value) {
  return typeof value === "number" && Number.isFinite(value) ? Number((value * 0.1).toFixed(1)) : null;
}
function normalizeRawCapacity(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value === -128) {
    return void 0;
  }
  const capacity = value * 0.1;
  return Number.isFinite(capacity) && capacity > 0 ? Number(capacity.toFixed(1)) : void 0;
}
function resolveBatteryCapacity(vehicle, override, rawApiValue, region) {
  if (validPositiveCapacity(override)) {
    return { capacityKwh: override, source: "manual", usableCapacityKwh: override };
  }
  const profile = (0, import_battery_profiles.resolveBatteryProfile)(vehicle, void 0, region);
  if (profile) {
    return {
      capacityKwh: profile.capacityKwh,
      source: "profile",
      ...profile.usableCapacityKwh === void 0 ? {} : { usableCapacityKwh: profile.usableCapacityKwh },
      profile
    };
  }
  const apiCapacity = normalizeRawCapacity(rawApiValue);
  if (apiCapacity !== void 0 && apiCapacity !== 72.5) {
    return { capacityKwh: apiCapacity, source: "api" };
  }
  return { capacityKwh: null, source: "unknown" };
}
function calculateUsableEnergy(usableCapacityKwh, socPercent) {
  if (!validPositiveCapacity(usableCapacityKwh) || typeof socPercent !== "number" || !Number.isFinite(socPercent) || socPercent < 0 || socPercent > 100) {
    return void 0;
  }
  return Number((usableCapacityKwh * socPercent / 100).toFixed(2));
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  calculateUsableEnergy,
  getRawBatteryCapacity,
  normalizeRawCapacity,
  resolveBatteryCapacity,
  scaleRawCapacityForDisplay,
  validPositiveCapacity
});
//# sourceMappingURL=battery-capacity.js.map
