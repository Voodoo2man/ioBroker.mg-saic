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
  resolveStateOfCharge: () => resolveStateOfCharge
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  resolveStateOfCharge
});
//# sourceMappingURL=state-of-charge.js.map
