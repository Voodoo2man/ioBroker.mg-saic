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
var state_of_charge_exports = {};
__export(state_of_charge_exports, {
  SOC_MAX_AGE_MS: () => SOC_MAX_AGE_MS,
  resolveStateOfCharge: () => resolveStateOfCharge,
  resolveStatusSoc: () => resolveStatusSoc,
  restoreSocReading: () => restoreSocReading,
  supportsStatusSoc: () => supportsStatusSoc
});
module.exports = __toCommonJS(state_of_charge_exports);
function resolveStateOfCharge(rawValue) {
  const raw = typeof rawValue === "number" && Number.isFinite(rawValue) ? rawValue : null;
  if (raw === null) {
    return { stateOfCharge: null, rawValue: raw, source: "unavailable" };
  }
  const stateOfCharge = raw * 0.1;
  if (!Number.isFinite(stateOfCharge) || stateOfCharge < 0 || stateOfCharge > 100) {
    return { stateOfCharge: null, rawValue: raw, source: "unavailable" };
  }
  return { stateOfCharge: Number(stateOfCharge.toFixed(1)), rawValue: raw, source: "bmsPackSOCDsp" };
}
const SOC_MAX_AGE_MS = 15 * 6e4;
function supportsStatusSoc(region, series) {
  return region?.trim() === "EU" && /^EH32(?:[A-Z0-9]|\s|$)/i.test(series?.trim() ?? "");
}
function resolveStatusSoc(value, statusTime, region, series, now) {
  if (!supportsStatusSoc(region, series) || typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100 || typeof statusTime !== "number") {
    return void 0;
  }
  const updatedAt = statusTime * 1e3;
  if (!Number.isFinite(updatedAt) || updatedAt > now || now - updatedAt > SOC_MAX_AGE_MS) {
    return void 0;
  }
  return { value, source: "extendedData1", updatedAt };
}
function restoreSocReading(value, source, updatedAt, now) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100 || source !== "bmsPackSOCDsp" && source !== "extendedData1" || typeof updatedAt !== "number" || !Number.isFinite(updatedAt) || updatedAt <= 0 || updatedAt > now) {
    return void 0;
  }
  return { value, source, updatedAt };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SOC_MAX_AGE_MS,
  resolveStateOfCharge,
  resolveStatusSoc,
  restoreSocReading,
  supportsStatusSoc
});
//# sourceMappingURL=state-of-charge.js.map
