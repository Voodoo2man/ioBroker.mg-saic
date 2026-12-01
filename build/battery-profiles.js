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
var battery_profiles_exports = {};
__export(battery_profiles_exports, {
  batteryProfiles: () => batteryProfiles,
  resolveBatteryProfile: () => resolveBatteryProfile
});
module.exports = __toCommonJS(battery_profiles_exports);
const normalized = (value) => {
  var _a;
  return (_a = value == null ? void 0 : value.trim().replace(/\s+/g, " ").toLocaleUpperCase("en-US")) != null ? _a : "";
};
const configValue = (vehicle, item) => {
  var _a, _b;
  return (_b = (_a = vehicle.vehicleModelConfiguration) == null ? void 0 : _a.find((entry) => normalized(entry.itemCode) === item)) == null ? void 0 : _b.itemValue;
};
const bType = (vehicle) => {
  var _a;
  return normalized((_a = configValue(vehicle, "BTYPE")) != null ? _a : vehicle.bType);
};
function matches(vehicle, match, region) {
  return (match.seriesExact === void 0 || normalized(vehicle.series) === normalized(match.seriesExact)) && (match.seriesStartsWith === void 0 || normalized(vehicle.series).startsWith(normalized(match.seriesStartsWith))) && (match.modelNameStartsWith === void 0 || normalized(vehicle.modelName).startsWith(normalized(match.modelNameStartsWith))) && (match.bType === void 0 || bType(vehicle) === normalized(match.bType)) && (match.region === void 0 || normalized(region) === normalized(match.region));
}
const batteryProfiles = [
  {
    id: "mg4-eh32mce-s",
    match: { seriesExact: "EH32MCE S" },
    priority: 20,
    capacityKwh: 64,
    basis: "gross",
    usableCapacityKwh: 59.5,
    nominalCapacityKwh: 64,
    source: "User-confirmed: 64 kWh gross/nominal, 59.5 kWh usable"
  },
  {
    id: "ep21-eu",
    match: { seriesExact: "EP21", region: "EU" },
    capacityKwh: 69.9,
    basis: "usable",
    usableCapacityKwh: 69.9,
    source: "HA const.py; townsmcp/mg-saic-ha#374; EU owner report"
  },
  {
    id: "mg4-eh32-x3",
    match: { seriesStartsWith: "EH32", modelNameStartsWith: "EH32 X3" },
    priority: 10,
    capacityKwh: 77,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "mg4-eh32-btype-1",
    match: { seriesStartsWith: "EH32", bType: "1" },
    capacityKwh: 64,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "mg4-eh32-btype-0",
    match: { seriesStartsWith: "EH32", bType: "0" },
    capacityKwh: 51,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "mg4-urban-ah4em-l",
    match: { seriesExact: "AH4EM L" },
    capacityKwh: 43,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "mg4-urban-ah4em-s",
    match: { seriesExact: "AH4EM S" },
    capacityKwh: 54,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "mgs5-mzs3e-btype-0",
    match: { seriesStartsWith: "MZS3E", bType: "0" },
    capacityKwh: 49,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "mgs5-mzs3e-btype-1",
    match: { seriesStartsWith: "MZS3E", bType: "1" },
    capacityKwh: 64,
    basis: "gross",
    usableCapacityKwh: 62.1,
    source: "HA const.py/logic.py, ac4ac56"
  },
  {
    id: "mg5-ep2cp3",
    match: { seriesStartsWith: "EP2CP3" },
    capacityKwh: 50.3,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "mg5-ep2dp3",
    match: { seriesStartsWith: "EP2DP3" },
    capacityKwh: 61.1,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "zs-ev-btype-0",
    match: { seriesExact: "ZS EV", bType: "0" },
    capacityKwh: 49,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "zs-ev-btype-1",
    match: { seriesExact: "ZS EV", bType: "1" },
    capacityKwh: 68.3,
    basis: "unknown",
    source: "SAIC gateway vehicle_info.py, 444b370"
  },
  {
    id: "cyberster-ec32",
    match: { seriesExact: "EC32" },
    capacityKwh: 72.5,
    basis: "usable",
    usableCapacityKwh: 72.5,
    nominalCapacityKwh: 77,
    source: "HA const.py/logic.py, ac4ac56 (77 kWh nominal noted)"
  },
  {
    id: "mgs6-mis3e",
    match: { seriesStartsWith: "MIS3E" },
    capacityKwh: 74.3,
    basis: "usable",
    usableCapacityKwh: 74.3,
    source: "HA const.py/logic.py, ac4ac56 (LR/Dual Motor profile)"
  },
  {
    id: "hs-phev-as33p",
    match: { seriesStartsWith: "AS33P" },
    capacityKwh: 23.2,
    basis: "usable",
    usableCapacityKwh: 23.2,
    nominalCapacityKwh: 24.7,
    source: "HA const.py/logic.py, ac4ac56 (24.7 kWh nominal noted)"
  }
];
function resolveBatteryProfile(vehicle, profiles = batteryProfiles, region) {
  const candidates = profiles.filter((profile) => matches(vehicle, profile.match, region));
  if (!candidates.length) {
    return void 0;
  }
  const highestPriority = Math.max(...candidates.map((profile) => {
    var _a;
    return (_a = profile.priority) != null ? _a : 0;
  }));
  const selected = candidates.filter((profile) => {
    var _a;
    return ((_a = profile.priority) != null ? _a : 0) === highestPriority;
  });
  const distinct = new Set(
    selected.map(
      (profile) => {
        var _a, _b;
        return `${profile.capacityKwh}:${profile.basis}:${(_a = profile.usableCapacityKwh) != null ? _a : ""}:${(_b = profile.nominalCapacityKwh) != null ? _b : ""}`;
      }
    )
  );
  return distinct.size === 1 ? selected[0] : void 0;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  batteryProfiles,
  resolveBatteryProfile
});
//# sourceMappingURL=battery-profiles.js.map
