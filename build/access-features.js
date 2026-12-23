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
var access_features_exports = {};
__export(access_features_exports, {
  accessCommands: () => accessCommands,
  defaultTyreThreshold: () => defaultTyreThreshold,
  derivedAccessFieldNames: () => derivedAccessFieldNames,
  isAccessCommand: () => isAccessCommand,
  observeVentilation: () => observeVentilation,
  supportsAccessCommands: () => supportsAccessCommands,
  tyrePressureWarning: () => tyrePressureWarning,
  validTyreThreshold: () => validTyreThreshold
});
module.exports = __toCommonJS(access_features_exports);
const accessCommands = ["ventilateWindows", "openWindows", "closeWindows", "closeBoot"];
const derivedAccessFieldNames = [
  "ventilationRequested",
  "tyrePressureLowThreshold",
  "tyrePressureLow",
  "tyrePressureLowWheels"
];
function isAccessCommand(command) {
  return accessCommands.includes(command);
}
function supportsAccessCommands(region, series) {
  return region === "EU" && /^MIS3E(?:\b|[A-Z0-9])/i.test(series?.trim() ?? "");
}
const defaultTyreThreshold = 2.34;
const tyreFields = [
  "frontLeftTyrePressure",
  "frontRightTyrePressure",
  "rearLeftTyrePressure",
  "rearRightTyrePressure"
];
function validTyreThreshold(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0.1 && value <= 8;
}
function tyrePressureWarning(fields, threshold, series) {
  const readings = tyreFields.flatMap((field) => {
    const raw = fields[field];
    return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= 200 ? [[field, raw]] : [];
  });
  if (!readings.length || readings.every(([, value]) => value === 0) || /^EP21/i.test(series ?? "") && readings.length === 4 && readings.every(([, value]) => value === 55)) {
    return { low: null, wheels: null };
  }
  const wheels = readings.filter(([, pressure]) => Math.round(pressure * 4) / 100 < threshold).map(([field]) => field);
  const low = wheels.length > 0 ? true : readings.length === 4 ? false : null;
  return { low, wheels: low === null ? null : wheels };
}
function observeVentilation(observation, fields, statusTime) {
  if (statusTime === void 0 || statusTime * 1e3 <= observation.requestedAt) {
    return observation;
  }
  const windowValues = ["driverWindow", "passengerWindow", "rearLeftWindow", "rearRightWindow"].map(
    (field) => fields[field]
  );
  if (windowValues.includes(1)) {
    return { ...observation, sawOpen: true };
  }
  return observation.sawOpen && windowValues.every((value) => value === 0) ? null : observation;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  accessCommands,
  defaultTyreThreshold,
  derivedAccessFieldNames,
  isAccessCommand,
  observeVentilation,
  supportsAccessCommands,
  tyrePressureWarning,
  validTyreThreshold
});
//# sourceMappingURL=access-features.js.map
