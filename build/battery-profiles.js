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
  getBatteryProfileCandidates: () => getBatteryProfileCandidates,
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
const positiveCapacity = (value) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
const modelYear = (vehicle) => {
  var _a, _b;
  const yearMatch = /\b(20\d{2})\b|\bMY\s?(\d{2})\b/i.exec((_a = vehicle.modelYear) != null ? _a : "");
  return yearMatch ? Number((_b = yearMatch[1]) != null ? _b : `20${yearMatch[2]}`) : void 0;
};
function matches(vehicle, match, region) {
  const year = modelYear(vehicle);
  const hasYearRange = match.modelYearFrom !== void 0 || match.modelYearTo !== void 0;
  return (match.seriesExact === void 0 || normalized(vehicle.series) === normalized(match.seriesExact)) && (match.seriesStartsWith === void 0 || normalized(vehicle.series).startsWith(normalized(match.seriesStartsWith))) && (match.modelNameStartsWith === void 0 || normalized(vehicle.modelName).startsWith(normalized(match.modelNameStartsWith))) && (match.bType === void 0 || bType(vehicle) === normalized(match.bType)) && (match.region === void 0 || normalized(region) === normalized(match.region)) && (!hasYearRange || year !== void 0 && (match.modelYearFrom === void 0 || year >= match.modelYearFrom) && (match.modelYearTo === void 0 || year <= match.modelYearTo));
}
function couldMatchCandidate(vehicle, match, region) {
  const series = normalized(vehicle.series);
  if (!series || match.seriesExact === void 0 && match.seriesStartsWith === void 0 || match.seriesExact !== void 0 && series !== normalized(match.seriesExact) || match.seriesStartsWith !== void 0 && !series.startsWith(normalized(match.seriesStartsWith))) {
    return false;
  }
  const knownModelName = normalized(vehicle.modelName);
  if (match.modelNameStartsWith !== void 0 && knownModelName && !knownModelName.startsWith(normalized(match.modelNameStartsWith))) {
    return false;
  }
  const knownBType = bType(vehicle);
  if (match.bType !== void 0 && knownBType && knownBType !== normalized(match.bType)) {
    return false;
  }
  const knownRegion = normalized(region);
  if (match.region !== void 0 && knownRegion && knownRegion !== normalized(match.region)) {
    return false;
  }
  const knownYear = modelYear(vehicle);
  return knownYear === void 0 || (match.modelYearFrom === void 0 || knownYear >= match.modelYearFrom) && (match.modelYearTo === void 0 || knownYear <= match.modelYearTo);
}
const batteryProfiles = [
  {
    id: "mg4-eh32mce-s-64",
    match: { seriesExact: "EH32MCE S", modelYearFrom: 2022, modelYearTo: 2025 },
    priority: 20,
    capacityKwh: 64,
    basis: "unknown",
    nominalCapacityKwh: 64,
    userSelectableUsableCapacityKwh: 61.7,
    model: "MG4 Electric",
    variant: "64 kWh",
    market: "UK source record",
    modelYear: "MY22\u201325",
    sourceUrl: "https://ev-database.org/car/1708/MG-MG4-Electric-64-kWh",
    source: "The vehicle owner confirmed that the detected EH32MCE S is the MG4 Electric 64 kWh variant; it is available only for explicit Admin selection in this preview. EV Database lists 64.0 kWh nominal / 61.7 kWh usable for the UK MY22\u201325 variant."
  },
  {
    id: "mg4-eh32-x3",
    match: { seriesStartsWith: "EH32", modelNameStartsWith: "EH32 X3", modelYearFrom: 2023, modelYearTo: 2025 },
    priority: 10,
    capacityKwh: 77,
    basis: "gross",
    usableCapacityKwh: 74.4,
    nominalCapacityKwh: 77,
    model: "MG4 Electric",
    variant: "77 kWh",
    market: "UK source record",
    modelYear: "MY23\u201325",
    sourceUrl: "https://ev-database.org/car/1973/MG-MG4-Electric-77-kWh",
    source: "SAIC gateway series/model mapping at commit 444b370; EV Database lists 77.0 kWh nominal / 74.4 kWh usable for the UK MY23\u201325 77 kWh variant."
  },
  {
    id: "mg4-eh32-btype-1",
    match: { seriesStartsWith: "EH32", bType: "1", modelYearFrom: 2022, modelYearTo: 2025 },
    capacityKwh: 64,
    basis: "gross",
    usableCapacityKwh: 61.7,
    nominalCapacityKwh: 64,
    model: "MG4 Electric",
    variant: "64 kWh",
    market: "UK source record",
    modelYear: "MY22\u201325",
    sourceUrl: "https://ev-database.org/car/1708/MG-MG4-Electric-64-kWh",
    source: "SAIC gateway series/BType mapping at commit 444b370; EV Database lists 64.0 kWh nominal / 61.7 kWh usable for the UK MY22\u201325 64 kWh variant."
  },
  {
    id: "mg4-eh32-btype-0",
    match: { seriesStartsWith: "EH32", bType: "0", modelYearFrom: 2022, modelYearTo: 2025 },
    capacityKwh: 51,
    basis: "gross",
    usableCapacityKwh: 50.8,
    nominalCapacityKwh: 51,
    model: "MG4 Electric",
    variant: "51 kWh",
    market: "UK source record",
    modelYear: "MY22\u201325",
    sourceUrl: "https://ev-database.org/car/1707/MG-MG4-Electric-51-kWh",
    source: "SAIC gateway series/BType mapping at commit 444b370; EV Database lists 51.0 kWh nominal / 50.8 kWh usable for the UK MY22\u201325 51 kWh variant."
  },
  {
    id: "mg4-urban-ah4em-l",
    match: { seriesExact: "AH4EM L", modelYearFrom: 2026, modelYearTo: 2026 },
    capacityKwh: 42.8,
    basis: "gross",
    usableCapacityKwh: 41.9,
    nominalCapacityKwh: 42.8,
    model: "MG4 Urban",
    variant: "Standard Range",
    market: "UK source record",
    modelYear: "MY26",
    sourceUrl: "https://ev-database.org/car/3470/MG-MG4-Urban-Standard-Range",
    source: "SAIC gateway series mapping at commit 444b370; EV Database lists 42.8 kWh nominal / 41.9 kWh usable for the UK MY26 Standard Range variant."
  },
  {
    id: "mg4-urban-ah4em-s",
    match: { seriesExact: "AH4EM S", modelYearFrom: 2026, modelYearTo: 2026 },
    capacityKwh: 53.9,
    basis: "gross",
    usableCapacityKwh: 52.8,
    nominalCapacityKwh: 53.9,
    model: "MG4 Urban",
    variant: "Comfort/Premium Long Range",
    market: "UK source record",
    modelYear: "MY26",
    sourceUrl: "https://ev-database.org/car/3471/MG-MG4-Urban-Comfort-Long-Range",
    source: "SAIC gateway series mapping at commit 444b370; EV Database lists 53.9 kWh nominal / 52.8 kWh usable for UK MY26 Comfort and Premium Long Range variants."
  },
  {
    id: "mgs5-mzs3e-btype-0",
    match: { seriesStartsWith: "MZS3E", bType: "0", modelYearFrom: 2025 },
    capacityKwh: 49,
    basis: "gross",
    usableCapacityKwh: 47.1,
    nominalCapacityKwh: 49,
    model: "MGS5 EV",
    variant: "49 kWh",
    market: "UK source record",
    modelYear: "MY25+",
    sourceUrl: "https://ev-database.org/car/3146/MG-MGS5-EV-49-kWh",
    source: "SAIC gateway series/BType mapping at commit 444b370; EV Database lists 49.0 kWh nominal / 47.1 kWh usable for the UK MGS5 EV 49 kWh variant."
  },
  {
    id: "mgs5-mzs3e-btype-1",
    match: { seriesStartsWith: "MZS3E", bType: "1", modelYearFrom: 2025 },
    capacityKwh: 64,
    basis: "gross",
    usableCapacityKwh: 62.1,
    nominalCapacityKwh: 64,
    model: "MGS5 EV",
    variant: "64 kWh",
    market: "UK source record",
    modelYear: "MY25+",
    sourceUrl: "https://ev-database.org/car/3147/MG-MGS5-EV-64-kWh",
    source: "SAIC gateway series/BType mapping at commit 444b370; EV Database values agree with the MGS5 64 kWh profile in HA const.py/logic.py at commit ac4ac56."
  },
  {
    id: "mg5-ep2cp3",
    match: { seriesStartsWith: "EP2CP3", modelYearFrom: 2022, modelYearTo: 2025 },
    capacityKwh: 50.3,
    basis: "gross",
    nominalCapacityKwh: 50.3,
    model: "MG5 Electric",
    variant: "Standard Range",
    market: "Netherlands/Germany source records",
    modelYear: "MY22\u201325",
    sourceUrl: "https://ev-database.org/car/1646/MG-MG5-Electric-Standard-Range",
    source: "SAIC gateway series mapping at commit 444b370; EV Database lists 50.3 kWh nominal. Its 46.0 kWh usable value is estimated and is deliberately not used."
  },
  {
    id: "mg5-ep2dp3",
    match: { seriesStartsWith: "EP2DP3", modelYearFrom: 2022, modelYearTo: 2025 },
    capacityKwh: 61.1,
    basis: "gross",
    usableCapacityKwh: 57.4,
    nominalCapacityKwh: 61.1,
    model: "MG5 Electric",
    variant: "Long Range",
    market: "UK source record",
    modelYear: "2022\u201325",
    sourceUrl: "https://ev-database.org/car/1474/MG-MG5-Electric-Long-Range",
    source: "SAIC gateway series mapping at commit 444b370; EV Database lists 61.1 kWh nominal / 57.4 kWh usable for the UK Long Range variant."
  },
  {
    id: "zs-ev-btype-0",
    match: { seriesExact: "ZS EV", bType: "0", modelYearFrom: 2022, modelYearTo: 2025 },
    capacityKwh: 51.1,
    basis: "gross",
    usableCapacityKwh: 49,
    nominalCapacityKwh: 51.1,
    model: "MG ZS EV",
    variant: "Standard Range",
    market: "UK source record",
    modelYear: "2022\u201325",
    sourceUrl: "https://ev-database.org/car/1540/MG-ZS-EV-Standard-Range",
    source: "SAIC gateway series/BType mapping at commit 444b370; EV Database lists 51.1 kWh nominal / 49.0 kWh usable for the revised UK Standard Range model."
  },
  {
    id: "zs-ev-btype-1",
    match: { seriesExact: "ZS EV", bType: "1", modelYearFrom: 2022, modelYearTo: 2025 },
    capacityKwh: 72.6,
    basis: "gross",
    usableCapacityKwh: 68.3,
    nominalCapacityKwh: 72.6,
    model: "MG ZS EV",
    variant: "Long Range",
    market: "UK source record",
    modelYear: "MY22\u201325",
    sourceUrl: "https://ev-database.org/car/1541/MG-ZS-EV-Long-Range",
    source: "SAIC gateway series/BType mapping at commit 444b370; EV Database lists 72.6 kWh nominal / 68.3 kWh usable for the revised UK Long Range model."
  },
  {
    id: "cyberster-ec32-unresolved",
    match: { seriesExact: "EC32", modelYearFrom: 2024 },
    capacityKwh: 77,
    basis: "unknown",
    nominalCapacityKwh: 77,
    userSelectableUsableCapacityKwh: 74.4,
    model: "MG Cyberster",
    variant: "Trophy / GT",
    market: "UK source records",
    modelYear: "2024 onward",
    sourceUrl: "https://ev-database.org/car/2202/MG-Cyberster-Trophy",
    source: "EV Database lists 77.0 kWh nominal / 74.4 kWh usable for both UK Trophy and GT variants. SAIC gateway and HA implementations report 72.5 kWh without settled capacity semantics; conflicting evidence keeps this profile out of effective gross/net resolution."
  },
  {
    id: "mgs6-mis3e",
    match: { seriesStartsWith: "MIS3E", modelYearFrom: 2025 },
    capacityKwh: 77,
    basis: "gross",
    usableCapacityKwh: 74.3,
    nominalCapacityKwh: 77,
    model: "MGS6 EV",
    variant: "RWD / Dual Motor",
    market: "UK source records",
    modelYear: "2025 onward",
    sourceUrl: "https://ev-database.org/car/3418/MG-MGS6-EV-RWD-77-kWh",
    source: "EV Database lists 77.0 kWh nominal / 74.3 kWh usable for both UK RWD and Dual Motor variants; the MGS6 profile mapping is cross-checked against HA const.py/logic.py at commit ac4ac56."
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
function getBatteryProfileCandidates(vehicle, region) {
  const resolvedProfile = resolveBatteryProfile(vehicle, batteryProfiles, region);
  const hasValidAutomaticProfile = resolvedProfile !== void 0 && resolvedProfile.basis !== "unknown" && positiveCapacity(resolvedProfile.capacityKwh) !== null;
  if (hasValidAutomaticProfile) {
    return [];
  }
  const series = normalized(vehicle.series);
  const hasExactSeriesProfile = batteryProfiles.some(
    (profile) => profile.match.seriesExact !== void 0 && normalized(profile.match.seriesExact) === series
  );
  return batteryProfiles.filter((profile) => {
    const broadSeriesMatch = profile.match.seriesExact === void 0 && profile.match.seriesStartsWith !== void 0 && normalized(profile.match.seriesStartsWith) !== series;
    return Boolean(profile.sourceUrl) && !(hasExactSeriesProfile && broadSeriesMatch) && couldMatchCandidate(vehicle, profile.match, region);
  }).map((profile) => {
    var _a, _b, _c, _d, _e, _f, _g;
    return {
      id: profile.id,
      model: (_a = profile.model) != null ? _a : null,
      variant: (_b = profile.variant) != null ? _b : null,
      market: (_c = profile.market) != null ? _c : null,
      modelYear: (_d = profile.modelYear) != null ? _d : null,
      grossCapacityKwh: (_e = profile.basis === "gross" ? positiveCapacity(profile.capacityKwh) : null) != null ? _e : positiveCapacity(profile.nominalCapacityKwh),
      netCapacityKwh: (_g = (_f = positiveCapacity(profile.usableCapacityKwh)) != null ? _f : profile.basis === "usable" ? positiveCapacity(profile.capacityKwh) : null) != null ? _g : positiveCapacity(profile.userSelectableUsableCapacityKwh),
      sourceUrl: profile.sourceUrl
    };
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  batteryProfiles,
  getBatteryProfileCandidates,
  resolveBatteryProfile
});
//# sourceMappingURL=battery-profiles.js.map
