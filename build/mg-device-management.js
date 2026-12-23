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
var import_runtime_translations = require("./runtime-translations");
var import_status_metadata = require("./status-metadata");
var import_dm_utils = require("@iobroker/dm-utils");
const rt = (key, en, de) => ({ ...(0, import_runtime_translations.getRuntimeName)(key), en, de });
const ct = (key, en, de) => ({ ...(0, import_runtime_translations.getChargingFieldName)(key), en, de });
const vt = (key, en, de) => ({ ...(0, import_status_metadata.getVehicleStatusMetadata)(key).name, en, de });
const tr = (en, de, ru, pt, nl, fr, it, es, pl, uk, zh) => ({ en, de, ru, pt, nl, fr, it, es, pl, uk, "zh-cn": zh });
const GROUPS = {
  climate: rt("commandGroup_climate", "Climate", "Klima"),
  charging: rt("commandGroup_charging", "Charging", "Laden"),
  vehicle: rt("commandGroup_vehicle", "Vehicle", "Fahrzeug"),
  diagnosis: tr(
    "Diagnostics",
    "Diagnose",
    "\u0414\u0438\u0430\u0433\u043D\u043E\u0441\u0442\u0438\u043A\u0430",
    "Diagn\xF3stico",
    "Diagnostiek",
    "Diagnostic",
    "Diagnostica",
    "Diagn\xF3stico",
    "Diagnostyka",
    "\u0414\u0456\u0430\u0433\u043D\u043E\u0441\u0442\u0438\u043A\u0430",
    "\u8BCA\u65AD"
  )
};
const READ_FIELDS = {
  "status.energy.stateOfCharge": ["charging", ct("stateOfCharge", "Battery", "Akku")],
  "status.energy.stateOfChargeStale": [
    "diagnosis",
    ct("stateOfChargeStale", "Battery value outdated", "Akkuwert veraltet")
  ],
  "status.energy.fuelRangeElec": ["vehicle", ct("fuelRangeElec", "Electric range", "E-Reichweite")],
  "status.energy.fuelRange": ["vehicle", vt("fuelRange", "Fuel range", "Kraftstoff-Reichweite")],
  "status.charging.session.realtimePower": ["charging", ct("realtimePower", "Power", "Leistung")],
  "status.climate.climateMode": ["climate", rt("climateMode", "Current mode", "Aktueller Modus")],
  "status.climate.interiorTemperature": ["climate", vt("interiorTemperature", "Inside", "Innen")],
  "status.climate.exteriorTemperature": ["climate", vt("exteriorTemperature", "Outside", "Au\xDFen")],
  "status.climate.frontLeftSeatHeatLevel": [
    "climate",
    vt("frontLeftSeatHeatLevel", "Left front seat level", "Sitz vorne links \xB7 Stufe")
  ],
  "status.climate.frontRightSeatHeatLevel": [
    "climate",
    vt("frontRightSeatHeatLevel", "Right front seat level", "Sitz vorne rechts \xB7 Stufe")
  ],
  "status.climate.secondRowLeftSeatHeatLevel": [
    "climate",
    vt("secondRowLeftSeatHeatLevel", "Left rear seat level", "Sitz hinten links \xB7 Stufe")
  ],
  "status.climate.secondRowRightSeatHeatLevel": [
    "climate",
    vt("secondRowRightSeatHeatLevel", "Right rear seat level", "Sitz hinten rechts \xB7 Stufe")
  ],
  "status.climate.steeringHeatLevel": [
    "climate",
    vt("steeringHeatLevel", "Steering wheel heat level", "Lenkradheizung \xB7 Stufe")
  ],
  "status.charging.session.batteryHeatingActive": [
    "charging",
    rt("batteryHeatingActive", "Battery heating", "Akkuheizung")
  ],
  "status.access.ventilationRequested": [
    "vehicle",
    rt("ventilationRequested", "Ventilation requested", "L\xFCftung angefordert")
  ],
  "status.access.lockStatus": ["vehicle", vt("lockStatus", "Doors locked", "T\xFCren verriegelt")],
  "status.access.bootStatus": ["vehicle", vt("bootStatus", "Boot open", "Kofferraum offen")],
  "status.tires.tyrePressureLow": ["vehicle", rt("tyrePressureLow", "Low tyre pressure", "Reifendruck niedrig")],
  "polling.vehicleState": ["vehicle", rt("vehicleState", "Status", "Status")],
  "commands.lastCommand": ["diagnosis", rt("lastCommand", "Last command", "Letzter Befehl")],
  "commands.lastCommandSucceeded": [
    "diagnosis",
    rt("lastCommandSucceeded", "Command successful", "Befehl erfolgreich")
  ]
};
const EDIT_FIELDS = {
  "commands.climate.climateTemperature": [
    "climate",
    rt("climateTemperature", "Target temperature", "Solltemperatur")
  ],
  "commands.climate.climateMode": ["climate", rt("climateMode", "Mode", "Modus")],
  // Avoid repeating climate on/off if a mode selection is available.
  "commands.climate.airConditioning": ["climate", rt("airConditioning", "Air conditioning", "Klimaanlage")],
  "commands.climate.frontDefrostSwitch": [
    "climate",
    rt("frontDefrostSwitch", "Front defrost", "Frontscheibenheizung")
  ],
  "commands.heating.rearDefrostSwitch": ["climate", rt("rearDefrostSwitch", "Rear defrost", "Heckscheibenheizung")],
  "commands.heating.steeringHeatSwitch": ["climate", rt("steeringHeatSwitch", "Steering wheel", "Lenkradheizung")],
  "commands.heating.frontLeftSeatSwitch": [
    "climate",
    rt("frontLeftSeatSwitch", "Front left seat", "Sitz vorne links")
  ],
  "commands.heating.frontRightSeatSwitch": [
    "climate",
    rt("frontRightSeatSwitch", "Front right seat", "Sitz vorne rechts")
  ],
  "commands.heating.rearLeftSeatSwitch": ["climate", rt("rearLeftSeatSwitch", "Rear left seat", "Sitz hinten links")],
  "commands.heating.rearRightSeatSwitch": [
    "climate",
    rt("rearRightSeatSwitch", "Rear right seat", "Sitz hinten rechts")
  ],
  "commands.charging.chargeTargetSoc": ["charging", rt("chargeTargetSoc", "Charge target", "Ladeziel")],
  "commands.charging.chargingCurrentLimit": [
    "charging",
    rt("chargingCurrentLimit", "Current limit", "Maximaler Ladestrom")
  ]
};
const VEHICLE_STATES = {
  unknown: tr(
    "Unknown",
    "Unbekannt",
    "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E",
    "Desconhecido",
    "Onbekend",
    "Inconnu",
    "Sconosciuto",
    "Desconocido",
    "Nieznany",
    "\u041D\u0435\u0432\u0456\u0434\u043E\u043C\u043E",
    "\u672A\u77E5"
  ),
  active: tr(
    "Active",
    "Aktiv",
    "\u0410\u043A\u0442\u0438\u0432\u0435\u043D",
    "Ativo",
    "Actief",
    "Actif",
    "Attivo",
    "Activo",
    "Aktywny",
    "\u0410\u043A\u0442\u0438\u0432\u043D\u0438\u0439",
    "\u6D3B\u52A8"
  ),
  driving: rt("driving", "Driving", "Fahrt"),
  charging: tr(
    "Charging",
    "L\xE4dt",
    "\u0417\u0430\u0440\u044F\u0436\u0430\u0435\u0442\u0441\u044F",
    "A carregar",
    "Laadt op",
    "En charge",
    "In carica",
    "Cargando",
    "\u0141adowanie",
    "\u0417\u0430\u0440\u044F\u0434\u0436\u0430\u0454\u0442\u044C\u0441\u044F",
    "\u5145\u7535\u4E2D"
  ),
  afterShutdown: tr(
    "After shutdown",
    "Nachlauf",
    "\u041F\u043E\u0441\u043B\u0435 \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F",
    "Ap\xF3s desligar",
    "Na uitschakelen",
    "Apr\xE8s arr\xEAt",
    "Dopo spegnimento",
    "Tras apagar",
    "Po wy\u0142\u0105czeniu",
    "\u041F\u0456\u0441\u043B\u044F \u0432\u0438\u043C\u043A\u043D\u0435\u043D\u043D\u044F",
    "\u5173\u95ED\u540E"
  ),
  parked: tr(
    "Parked",
    "Geparkt",
    "\u041D\u0430 \u043F\u0430\u0440\u043A\u043E\u0432\u043A\u0435",
    "Estacionado",
    "Geparkeerd",
    "Stationn\xE9",
    "Parcheggiato",
    "Estacionado",
    "Zaparkowany",
    "\u041F\u0440\u0438\u043F\u0430\u0440\u043A\u043E\u0432\u0430\u043D\u043E",
    "\u5DF2\u505C\u8F66"
  ),
  unreachable: tr(
    "Unreachable",
    "Nicht erreichbar",
    "\u041D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D",
    "Inacess\xEDvel",
    "Onbereikbaar",
    "Injoignable",
    "Non raggiungibile",
    "Inaccesible",
    "Nieosi\u0105galny",
    "\u041D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0438\u0439",
    "\u65E0\u6CD5\u8FDE\u63A5"
  )
};
const CLIMATE_MODES = {
  off: tr("Off", "Aus", "\u0412\u044B\u043A\u043B.", "Desligado", "Uit", "Arr\xEAt", "Spento", "Apagado", "Wy\u0142.", "\u0412\u0438\u043C\u043A\u043D\u0435\u043D\u043E", "\u5173\u95ED"),
  cool: tr(
    "Cooling",
    "K\xFChlen",
    "\u041E\u0445\u043B\u0430\u0436\u0434\u0435\u043D\u0438\u0435",
    "Arrefecimento",
    "Koelen",
    "Refroidissement",
    "Raffreddamento",
    "Refrigeraci\xF3n",
    "Ch\u0142odzenie",
    "\u041E\u0445\u043E\u043B\u043E\u0434\u0436\u0435\u043D\u043D\u044F",
    "\u5236\u51B7"
  ),
  heat: tr(
    "Heating",
    "Heizen",
    "\u041E\u0431\u043E\u0433\u0440\u0435\u0432",
    "Aquecimento",
    "Verwarmen",
    "Chauffage",
    "Riscaldamento",
    "Calefacci\xF3n",
    "Ogrzewanie",
    "\u041E\u0431\u0456\u0433\u0440\u0456\u0432",
    "\u52A0\u70ED"
  ),
  heat_cool: tr(
    "Automatic",
    "Automatik",
    "\u0410\u0432\u0442\u043E",
    "Autom\xE1tico",
    "Automatisch",
    "Automatique",
    "Automatico",
    "Autom\xE1tico",
    "Automatyczny",
    "\u0410\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u043D\u043E",
    "\u81EA\u52A8"
  ),
  defrost: tr(
    "Defrost",
    "Enteisen",
    "\u0420\u0430\u0437\u043C\u043E\u0440\u043E\u0437\u043A\u0430",
    "Desembaciamento",
    "Ontdooien",
    "D\xE9givrage",
    "Sbrinamento",
    "Descongelaci\xF3n",
    "Odszranianie",
    "\u0420\u043E\u0437\u043C\u043E\u0440\u043E\u0436\u0443\u0432\u0430\u043D\u043D\u044F",
    "\u9664\u971C"
  ),
  on_local: tr(
    "Manual climate",
    "Manuell am Fahrzeug",
    "\u0420\u0443\u0447\u043D\u043E\u0439 \u0440\u0435\u0436\u0438\u043C",
    "Climatiza\xE7\xE3o manual",
    "Handmatige klimaatregeling",
    "Climatisation manuelle",
    "Climatizzazione manuale",
    "Climatizaci\xF3n manual",
    "Klimatyzacja r\u0119czna",
    "\u0420\u0443\u0447\u043D\u0438\u0439 \u0440\u0435\u0436\u0438\u043C",
    "\u624B\u52A8\u7A7A\u8C03"
  ),
  unknown: tr(
    "Unknown",
    "Unbekannt",
    "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E",
    "Desconhecido",
    "Onbekend",
    "Inconnu",
    "Sconosciuto",
    "Desconocido",
    "Nieznany",
    "\u041D\u0435\u0432\u0456\u0434\u043E\u043C\u043E",
    "\u672A\u77E5"
  ),
  fan_only: tr(
    "Ventilation",
    "L\xFCftung",
    "\u0412\u0435\u043D\u0442\u0438\u043B\u044F\u0446\u0438\u044F",
    "Ventila\xE7\xE3o",
    "Ventilatie",
    "Ventilation",
    "Ventilazione",
    "Ventilaci\xF3n",
    "Wentylacja",
    "\u0412\u0435\u043D\u0442\u0438\u043B\u044F\u0446\u0456\u044F",
    "\u901A\u98CE"
  )
};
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
  [
    "commands.climate.climateStart",
    "climate",
    rt("climateStart", "Start climate", "Klima starten"),
    "commands.climate.airConditioning"
  ],
  [
    "commands.climate.climateStop",
    "climate",
    rt("climateStop", "Stop climate", "Klima stoppen"),
    "commands.climate.airConditioning"
  ],
  [
    "commands.climate.climateTemperatureApply",
    "climate",
    rt("climateTemperatureApply", "Apply temperature", "Temperatur \xFCbernehmen")
  ],
  [
    "commands.climate.frontDefrost",
    "climate",
    rt("frontDefrost", "Defrost front", "Frontscheibe enteisen"),
    "commands.climate.frontDefrostSwitch"
  ],
  [
    "commands.heating.rearWindowHeatStart",
    "climate",
    rt("rearWindowHeatStart", "Start rear defrost", "Heckscheibenheizung an"),
    "commands.heating.rearDefrostSwitch"
  ],
  [
    "commands.heating.rearWindowHeatStop",
    "climate",
    rt("rearWindowHeatStop", "Stop rear defrost", "Heckscheibenheizung aus"),
    "commands.heating.rearDefrostSwitch"
  ],
  [
    "commands.heating.batteryHeatStart",
    "charging",
    rt("batteryHeatStart", "Start battery heating", "Akkuheizung an")
  ],
  ["commands.heating.batteryHeatStop", "charging", rt("batteryHeatStop", "Stop battery heating", "Akkuheizung aus")],
  ["commands.charging.chargingStart", "charging", rt("chargingStart", "Start charging", "Laden starten")],
  ["commands.charging.chargingStop", "charging", rt("chargingStop", "Stop charging", "Laden stoppen")],
  [
    "commands.charging.chargingSettingsApply",
    "charging",
    rt("chargingSettingsApply", "Apply charging settings", "Ladeeinstellungen \xFCbernehmen")
  ]
];
const ACCESS_FIELDS = [
  { path: "commands.access.lock", label: rt("lock", "Lock vehicle", "Fahrzeug verriegeln") },
  { path: "commands.access.unlock", label: rt("unlock", "Unlock vehicle", "Fahrzeug entriegeln") },
  { path: "commands.access.openBoot", label: rt("openBoot", "Open boot", "Kofferraum \xF6ffnen") },
  {
    path: "commands.access.closeBoot",
    label: rt("closeBoot", "Close boot", "Kofferraum schlie\xDFen"),
    gate: "commands.access.powerTailgateEnabled"
  },
  {
    path: "commands.access.ventilateWindows",
    label: rt("ventilateWindows", "Ventilate windows", "Fensterl\xFCftung"),
    gate: "commands.access.windowControlEnabled"
  },
  {
    path: "commands.access.openWindows",
    label: rt("openWindows", "Open windows", "Fenster \xF6ffnen"),
    gate: "commands.access.windowControlEnabled"
  },
  {
    path: "commands.access.closeWindows",
    label: rt("closeWindows", "Close windows", "Fenster schlie\xDFen"),
    gate: "commands.access.windowControlEnabled"
  },
  {
    path: "commands.charging.chargingPortLock",
    label: rt("chargingPortLock", "Lock charging port", "Ladeanschluss verriegeln")
  },
  {
    path: "commands.charging.chargingPortUnlock",
    label: rt("chargingPortUnlock", "Unlock charging port", "Ladeanschluss entriegeln")
  }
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
  constructor(adapter, vehicles, available, runtimeLanguage = () => "en") {
    super(adapter);
    this.vehicles = vehicles;
    this.available = available;
    this.runtimeLanguage = runtimeLanguage;
  }
  vehicles;
  available;
  runtimeLanguage;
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
    const bev = /^(EH32|MIS3E)(?:\b|[A-Z0-9])/i.test(vehicle.series?.trim() ?? "");
    const electricRange = objects.get("status.energy.fuelrangeelec");
    const hideFuel = bev && Boolean(electricRange);
    const language = import_runtime_translations.supportedLanguages.find(
      (locale) => this.runtimeLanguage().toLowerCase() === locale || this.runtimeLanguage().toLowerCase().startsWith(`${locale}-`)
    ) ?? "en";
    const human = (label) => typeof label === "string" ? label : label[language] ?? label.en;
    for (const [suffix, [group, label]] of Object.entries(READ_FIELDS)) {
      if (hideFuel && suffix === "status.energy.fuelRange") {
        continue;
      }
      const entry = objects.get(suffix.toLowerCase());
      if (!entry || !entry.object.common.read) {
        continue;
      }
      const readState = async () => {
        const current = await this.adapter.getStateAsync(entry.id.slice(this.adapter.namespace.length + 1)) ?? emptyState();
        if (current.val === null) {
          return { ...current, val: "\u2014" };
        }
        const mapping = suffix === "polling.vehicleState" ? VEHICLE_STATES : suffix === "status.climate.climateMode" ? CLIMATE_MODES : void 0;
        if (mapping) {
          return {
            ...current,
            val: human(
              mapping[String(current.val)] ?? tr(
                "Unknown",
                "Unbekannt",
                "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E",
                "Desconhecido",
                "Onbekend",
                "Inconnu",
                "Sconosciuto",
                "Desconocido",
                "Nieznany",
                "\u041D\u0435\u0432\u0456\u0434\u043E\u043C\u043E",
                "\u672A\u77E5"
              )
            )
          };
        }
        return current;
      };
      controls.push({
        id: suffix,
        type: "info",
        label,
        group,
        unit: entry.object.common.unit,
        showSemicolon: true,
        textTrue: tr("Yes", "Ja", "\u0414\u0430", "Sim", "Ja", "Oui", "S\xEC", "S\xED", "Tak", "\u0422\u0430\u043A", "\u662F"),
        textFalse: tr("No", "Nein", "\u041D\u0435\u0442", "N\xE3o", "Nee", "Non", "No", "No", "Nie", "\u041D\u0456", "\u5426"),
        stateId: entry.id,
        state: await readState(),
        getStateHandler: (deviceId) => deviceId === id && this.vehicles().some((item) => item.id === id) ? readState() : emptyState()
      });
    }
    for (const [suffix, [group, label]] of Object.entries(EDIT_FIELDS)) {
      const entry = objects.get(suffix.toLowerCase());
      if (!entry || !entry.object.common.write || !entry.object.common.read || !await this.currentClimateCapability(id, suffix, entry.object)) {
        continue;
      }
      if (suffix === "commands.climate.airConditioning" && controls.some((c) => c.id === "commands.climate.climateMode")) {
        continue;
      }
      const common = entry.object.common;
      const options = typeof common.states === "object" && !Array.isArray(common.states) ? Object.entries(common.states).map(([key, label2]) => ({
        label: suffix === "commands.climate.climateMode" ? CLIMATE_MODES[key] ?? label2 : label2,
        value: common.type === "number" ? Number(key) : key
      })) : void 0;
      if (common.type !== "boolean" && !options?.length && (common.type !== "number" || common.min === void 0 || common.max === void 0)) {
        continue;
      }
      controls.push({
        id: suffix,
        type: common.type === "boolean" ? "switch" : options?.length ? "select" : "number",
        label,
        group,
        unit: common.unit,
        min: common.min,
        max: common.max,
        step: common.step,
        options,
        needsConnection: true,
        // GUI v10.1+ subscribes to this state ID and fetches via dm:deviceControlState.
        // Changes always go through dm:deviceControl and the validated handler.
        stateId: entry.id,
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
    const actualControls = new Set(controls.map((control) => control.id));
    if (actualControls.has("commands.climate.climateMode")) {
      const duplicate = controls.findIndex((control) => control.id === "status.climate.climateMode");
      if (duplicate !== -1) {
        controls.splice(duplicate, 1);
      }
    }
    for (const [path, group, label, replacement] of BUTTON_FIELDS) {
      const object = objects.get(path.toLowerCase())?.object;
      if (!object || object.common.type !== "boolean" || object.common.role !== "button" || !object.common.write || replacement && actualControls.has(replacement) || replacement === "commands.climate.airConditioning" && actualControls.has("commands.climate.climateMode")) {
        continue;
      }
      controls.push({
        id: path,
        type: "button",
        group,
        label,
        variant: "outlined",
        needsConnection: true,
        handler: async (deviceId, actionId, value) => {
          const current = deviceId === id && actionId === path && value === true ? await this.commandObject(id, path) : void 0;
          if (current?.common.role !== "button" || current.common.type !== "boolean") {
            return { error: { code: 422, message: "Invalid or unavailable vehicle control" } };
          }
          await this.adapter.setStateAsync(prefix + path, { val: true, ack: false });
          return emptyState();
        }
      });
    }
    const access = [];
    for (const option of ACCESS_FIELDS) {
      const object = objects.get(option.path.toLowerCase())?.object;
      if (object?.common.type === "boolean" && object.common.role === "button" && object.common.write && await this.gateEnabled(id, option.gate)) {
        access.push(option);
      }
    }
    if (access.length) {
      actions.push({
        id: "vehicleAccess",
        title: rt("commandGroup_access", "Access", "Zugang"),
        variant: "outlined",
        needsConnection: true,
        inputBefore: {
          type: "select",
          label: tr(
            "Select vehicle action",
            "Fahrzeugaktion ausw\xE4hlen",
            "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435",
            "Selecionar a\xE7\xE3o",
            "Kies voertuigactie",
            "Choisir une action",
            "Scegli azione",
            "Elegir acci\xF3n",
            "Wybierz dzia\u0142anie",
            "\u0412\u0438\u0431\u0435\u0440\u0456\u0442\u044C \u0434\u0456\u044E",
            "\u9009\u62E9\u8F66\u8F86\u64CD\u4F5C"
          ),
          options: [
            {
              value: "",
              label: tr(
                "Select\u2026",
                "Ausw\xE4hlen\u2026",
                "\u0412\u044B\u0431\u0440\u0430\u0442\u044C\u2026",
                "Selecionar\u2026",
                "Kiezen\u2026",
                "Choisir\u2026",
                "Seleziona\u2026",
                "Seleccionar\u2026",
                "Wybierz\u2026",
                "\u0412\u0438\u0431\u0440\u0430\u0442\u0438\u2026",
                "\u9009\u62E9\u2026"
              )
            },
            ...access.map((item) => ({ value: item.path, label: item.label }))
          ],
          defaultValue: ""
        },
        handler: async (deviceId, context, options) => {
          const selected = access.find((item) => item.path === options?.value);
          const valid = async () => {
            if (deviceId !== id || !selected || !await this.gateEnabled(id, selected.gate)) {
              return false;
            }
            const current = await this.commandObject(id, selected.path);
            return current?.common.type === "boolean" && current.common.role === "button";
          };
          if (!selected || !await valid()) {
            return { refresh: "devices" };
          }
          const label = selected.label;
          if (!await context.showConfirmation(
            typeof label === "string" ? label : Object.fromEntries(
              import_runtime_translations.supportedLanguages.map((locale) => [locale, `${label[locale] ?? label.en}?`])
            )
          )) {
            return { refresh: "none" };
          }
          if (!await valid()) {
            await context.showMessage(
              tr(
                "Vehicle control unavailable",
                "Fahrzeugsteuerung nicht verf\xFCgbar",
                "\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E",
                "Controlo indispon\xEDvel",
                "Bediening niet beschikbaar",
                "Commande indisponible",
                "Comando non disponibile",
                "Control no disponible",
                "Sterowanie niedost\u0119pne",
                "\u041A\u0435\u0440\u0443\u0432\u0430\u043D\u043D\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0435",
                "\u8F66\u8F86\u63A7\u5236\u4E0D\u53EF\u7528"
              )
            );
            return { refresh: "devices" };
          }
          await this.adapter.setStateAsync(prefix + selected.path, { val: true, ack: false });
          return { refresh: "none" };
        }
      });
    }
    const grouped = [];
    for (const [key, label] of Object.entries(GROUPS)) {
      const items = controls.filter((control) => control.group === key);
      if (items.length) {
        grouped.push({ id: key, type: "group", label }, ...items);
      }
    }
    const indicators = [];
    for (const [field, icon, defaultVisible] of [
      ["status.energy.stateOfCharge", "battery", true],
      ["status.energy.fuelRangeElec", "lines", true],
      ["status.energy.fuelRange", "lines", !electricRange],
      ["status.charging.session.realtimePower", "batteryCharging", true],
      ["status.climate.interiorTemperature", "info", false],
      ["status.climate.exteriorTemperature", "info", false],
      ["status.access.lockStatus", "info", false],
      ["status.tires.tyrePressureLow", "info", false],
      ["polling.vehicleState", "info", false]
    ]) {
      const entry = objects.get(field.toLowerCase());
      if (!entry?.object.common.read || hideFuel && field === "status.energy.fuelRange") {
        continue;
      }
      const label = READ_FIELDS[field][1];
      const levels = field === "polling.vehicleState" ? Object.entries(VEHICLE_STATES).map(([value, text]) => ({ value, text })) : entry.object.common.type === "boolean" ? [
        {
          value: true,
          text: field === "status.access.lockStatus" ? tr(
            "Locked",
            "Verriegelt",
            "\u0417\u0430\u043F\u0435\u0440\u0442\u043E",
            "Trancado",
            "Vergrendeld",
            "Verrouill\xE9",
            "Bloccato",
            "Bloqueado",
            "Zamkni\u0119ty",
            "\u0417\u0430\u043C\u043A\u043D\u0435\u043D\u043E",
            "\u5DF2\u9501\u5B9A"
          ) : tr(
            "Pressure low",
            "Druck niedrig",
            "\u041D\u0438\u0437\u043A\u043E\u0435 \u0434\u0430\u0432\u043B\u0435\u043D\u0438\u0435",
            "Press\xE3o baixa",
            "Lage druk",
            "Pression basse",
            "Pressione bassa",
            "Presi\xF3n baja",
            "Niskie ci\u015Bnienie",
            "\u041D\u0438\u0437\u044C\u043A\u0438\u0439 \u0442\u0438\u0441\u043A",
            "\u80CE\u538B\u8FC7\u4F4E"
          ),
          color: field === "status.access.lockStatus" ? "success" : "warning"
        },
        {
          value: false,
          text: field === "status.access.lockStatus" ? tr(
            "Unlocked",
            "Entriegelt",
            "\u041E\u0442\u043A\u0440\u044B\u0442\u043E",
            "Destrancado",
            "Ontgrendeld",
            "D\xE9verrouill\xE9",
            "Sbloccato",
            "Desbloqueado",
            "Odblokowany",
            "\u0412\u0456\u0434\u0456\u043C\u043A\u043D\u0435\u043D\u043E",
            "\u5DF2\u89E3\u9501"
          ) : tr(
            "Pressure OK",
            "Druck OK",
            "\u0414\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0432 \u043D\u043E\u0440\u043C\u0435",
            "Press\xE3o OK",
            "Druk OK",
            "Pression OK",
            "Pressione OK",
            "Presi\xF3n correcta",
            "Ci\u015Bnienie OK",
            "\u0422\u0438\u0441\u043A \u0443 \u043D\u043E\u0440\u043C\u0456",
            "\u80CE\u538B\u6B63\u5E38"
          ),
          color: field === "status.access.lockStatus" ? "warning" : "success"
        }
      ] : void 0;
      indicators.push({
        id: field,
        icon,
        value: { stateId: entry.id },
        showValue: entry.object.common.type !== "boolean",
        text: entry.object.common.type === "boolean" ? "\u2014" : void 0,
        unit: entry.object.common.unit,
        label,
        tooltip: label,
        configurable: true,
        defaultVisible,
        hideIfEmpty: entry.object.common.type !== "boolean",
        levels
      });
    }
    const stale = objects.get("status.energy.stateofchargestale");
    if (stale?.object.common.read) {
      indicators.push({
        id: "socStale",
        icon: "batteryAlert",
        color: "warning",
        value: { stateId: stale.id },
        label: ct("stateOfChargeStale", "Outdated battery value", "Akkuwert veraltet"),
        tooltip: ct("stateOfChargeStale", "Outdated battery value", "Akkuwert veraltet")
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
      controls: grouped,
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
