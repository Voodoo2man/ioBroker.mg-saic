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
var climate_controls_exports = {};
__export(climate_controls_exports, {
  batteryHeatingStatus: () => batteryHeatingStatus,
  climateControlFeedback: () => climateControlFeedback,
  climateControlKeys: () => climateControlKeys,
  climateModes: () => climateModes,
  climateProfile: () => climateProfile,
  climateTargetIndex: () => climateTargetIndex,
  decodeClimateMode: () => decodeClimateMode,
  resolveClimateAction: () => resolveClimateAction,
  seatLevel: () => seatLevel,
  supportsClimateControl: () => supportsClimateControl
});
module.exports = __toCommonJS(climate_controls_exports);
function climateProfile(series) {
  return ["P12L", "ZP22", "ZS32", "EH32", "AH4EM", "MIS3E", "MZS3E", "EC32", "IS31P", "AS33P", "S12L", "EP21"].find(
    (prefix) => series?.trim().toUpperCase().startsWith(prefix)
  );
}
function decodeClimateMode(raw, series) {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0 || raw > 254) {
    return null;
  }
  if (raw === 0) {
    return "off";
  }
  if (raw === 6) {
    return "on_local";
  }
  const profile = climateProfile(series);
  if (profile && !["ZP22", "ZS32"].includes(profile) && raw === 5) {
    return "defrost";
  }
  if (["EH32", "EC32"].includes(profile ?? "")) {
    return raw === 2 ? "heat" : raw === 3 ? "cool" : "unknown";
  }
  if (["P12L", "AH4EM", "MIS3E", "EP21"].includes(profile ?? "")) {
    return raw === 1 ? "fan_only" : raw === 2 ? "heat_cool" : raw === 3 ? "cool" : raw === 4 && profile === "MIS3E" ? "heat" : "unknown";
  }
  if (["MZS3E", "IS31P"].includes(profile ?? "")) {
    return raw === 1 ? "fan_only" : raw === 2 || raw === 3 ? "cool" : raw === 4 ? "heat" : "unknown";
  }
  if (["ZP22", "ZS32", "AS33P"].includes(profile ?? "") && raw === 2) {
    return "heat_cool";
  }
  if (profile === "S12L") {
    return raw === 2 ? "fan_only" : raw === 3 ? "cool" : "unknown";
  }
  return "unknown";
}
function seatLevel(raw) {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 3 ? raw : null;
}
function bool(raw) {
  return raw === 0 ? false : raw === 1 ? true : null;
}
function batteryHeatingStatus(raw) {
  return raw === 1 ? true : raw === 0 || raw === 2 ? false : null;
}
const climateControlKeys = [
  "climateMode",
  "airConditioning",
  "frontDefrostSwitch",
  "rearDefrostSwitch",
  "steeringHeatSwitch",
  "frontLeftSeatSwitch",
  "frontRightSeatSwitch",
  "rearLeftSeatSwitch",
  "rearRightSeatSwitch"
];
function climateControlFeedback(key, status, series) {
  const raw = status.basicVehicleStatus;
  const mode = decodeClimateMode(raw.remoteClimateStatus, series);
  if (key === "climateMode") {
    return mode;
  }
  if (key === "airConditioning") {
    return mode === null || mode === "unknown" || mode === "on_local" ? null : mode !== "off" && mode !== "fan_only" && mode !== "defrost";
  }
  if (key === "frontDefrostSwitch") {
    return mode === null || mode === "unknown" || mode === "on_local" ? null : mode === "defrost";
  }
  if (key === "rearDefrostSwitch") {
    return bool(raw.rmtHtdRrWndSt);
  }
  const field = key === "steeringHeatSwitch" ? "steeringHeatLevel" : key === "frontLeftSeatSwitch" ? "frontLeftSeatHeatLevel" : key === "frontRightSeatSwitch" ? "frontRightSeatHeatLevel" : key === "rearLeftSeatSwitch" ? "secondRowLeftSeatHeatLevel" : "secondRowRightSeatHeatLevel";
  const level = seatLevel(raw[field]);
  return level === null ? null : level > 0;
}
function supportsClimateControl(key, status, series, region, previouslyProven = false) {
  const profile = climateProfile(series);
  if (region !== "EU" || !["EH32", "MIS3E"].includes(profile ?? "")) {
    return false;
  }
  const feedback = climateControlFeedback(key, status, series);
  if (key === "steeringHeatSwitch" || key === "rearLeftSeatSwitch" || key === "rearRightSeatSwitch") {
    return profile === "MIS3E" && (feedback === true || previouslyProven);
  }
  if (key === "frontLeftSeatSwitch" || key === "frontRightSeatSwitch") {
    return profile === "MIS3E" ? feedback !== null : seatLevel(status.basicVehicleStatus.frontLeftSeatHeatLevel) !== null && seatLevel(status.basicVehicleStatus.frontRightSeatHeatLevel) !== null;
  }
  return feedback !== null && feedback !== "unknown";
}
function climateTargetIndex(series, target) {
  if (typeof target !== "number" || !Number.isInteger(target)) {
    return;
  }
  const profile = climateProfile(series);
  if (profile === "EH32" && target >= 17 && target <= 31) {
    return target - 14;
  }
  if (profile === "MIS3E") {
    if (target === 16) {
      return 1;
    }
    if (target >= 17 && target <= 28) {
      return target - 14;
    }
  }
}
function climateModes(series) {
  return climateProfile(series) === "MIS3E" ? { off: "Off", heat_cool: "Automatic", fan_only: "Ventilation" } : { off: "Off", cool: "Cooling", heat: "Heating" };
}
function resolveClimateAction(key, requested, status, series, temperatureIndex) {
  const profile = climateProfile(series);
  if (!["EH32", "MIS3E"].includes(profile ?? "")) {
    return;
  }
  const actual = decodeClimateMode(status.basicVehicleStatus.remoteClimateStatus, series);
  if (key === "climateMode" || key === "airConditioning" || key === "frontDefrostSwitch") {
    if (actual === "on_local" || actual === "unknown" || actual === null) {
      return;
    }
    if (key !== "climateMode" && typeof requested !== "boolean") {
      return;
    }
    const mode = key === "climateMode" ? requested : key === "frontDefrostSwitch" ? requested ? "defrost" : "off" : requested ? profile === "MIS3E" ? "heat_cool" : "cool" : "off";
    if (mode === "off") {
      if (key === "airConditioning" && climateControlFeedback(key, status, series) !== true) {
        return;
      }
      if (key === "frontDefrostSwitch" && actual !== "defrost") {
        return;
      }
      return { kind: "climateStop" };
    }
    if (mode === "defrost" && key === "frontDefrostSwitch" && actual === "off") {
      return { kind: "climate", mode: 5, temperatureIndex: 8, ac: profile !== "MIS3E" };
    }
    if (mode === "heat" && profile === "EH32") {
      return { kind: "climate", mode: 2, temperatureIndex: 19, ac: false };
    }
    if (typeof temperatureIndex !== "number" || !Number.isInteger(temperatureIndex) || temperatureIndex < 1 || temperatureIndex > 19) {
      return;
    }
    if (profile === "MIS3E") {
      if (mode === "heat_cool") {
        return { kind: "climate", mode: 2, temperatureIndex, ac: false };
      }
      if (mode === "fan_only") {
        return { kind: "climate", mode: 1, temperatureIndex, ac: true };
      }
    } else {
      if (mode === "cool") {
        return { kind: "climate", mode: 3, temperatureIndex, ac: true };
      }
    }
    return;
  }
  if (typeof requested !== "boolean") {
    return;
  }
  if (key === "rearDefrostSwitch") {
    return { kind: "rearDefrost", enabled: requested };
  }
  if (key === "steeringHeatSwitch" && profile === "MIS3E") {
    return { kind: "steering", enabled: requested };
  }
  if ((key === "rearLeftSeatSwitch" || key === "rearRightSeatSwitch") && profile === "MIS3E") {
    return { kind: "rearSeat", side: key === "rearLeftSeatSwitch" ? "left" : "right", enabled: requested };
  }
  if (key === "frontLeftSeatSwitch" || key === "frontRightSeatSwitch") {
    const left = seatLevel(status.basicVehicleStatus.frontLeftSeatHeatLevel);
    const right = seatLevel(status.basicVehicleStatus.frontRightSeatHeatLevel);
    if (profile === "MIS3E") {
      const level2 = key === "frontLeftSeatSwitch" ? left : right;
      if (level2 === null) {
        return;
      }
      return {
        kind: "frontSeat",
        side: key === "frontLeftSeatSwitch" ? "left" : "right",
        level: requested ? Math.max(1, level2) : 0
      };
    }
    if (left === null || right === null) {
      return;
    }
    const selected = key === "frontLeftSeatSwitch" ? left : right;
    const level = requested ? Math.max(1, selected) : 0;
    return {
      kind: "frontSeats",
      left: key === "frontLeftSeatSwitch" ? level : left,
      right: key === "frontRightSeatSwitch" ? level : right
    };
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  batteryHeatingStatus,
  climateControlFeedback,
  climateControlKeys,
  climateModes,
  climateProfile,
  climateTargetIndex,
  decodeClimateMode,
  resolveClimateAction,
  seatLevel,
  supportsClimateControl
});
//# sourceMappingURL=climate-controls.js.map
