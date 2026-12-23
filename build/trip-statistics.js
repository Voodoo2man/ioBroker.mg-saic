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
var trip_statistics_exports = {};
__export(trip_statistics_exports, {
  emptyTripStatistics: () => emptyTripStatistics,
  observeTripCharging: () => observeTripCharging,
  observeTripStatus: () => observeTripStatus,
  parseTripStatistics: () => parseTripStatistics,
  resetTripObservation: () => resetTripObservation,
  tripFuelTankLitres: () => tripFuelTankLitres,
  tripStatisticsName: () => tripStatisticsName,
  tripStatisticsValues: () => tripStatisticsValues
});
module.exports = __toCommonJS(trip_statistics_exports);
var import_status_metadata = require("./status-metadata");
var import_state_of_charge = require("./state-of-charge");
const MAX_PAIR_MS = 5 * 6e4;
const MAX_OBSERVATION_GAP_MS = 60 * 6e4;
const round = (n) => Math.round(n * 100) / 100;
const bounded = (n, min = 0, max = 1e7) => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
const numeric = (n, max) => bounded(n, 0, max) ? n : null;
const ratio = (a, b) => a > 0 && b > 0 ? round(a / b) : null;
function emptyTripStatistics() {
  return { version: 1, charge: null, previous: null, open: null, last: null, split: null };
}
function resetTripObservation(state) {
  return { ...emptyTripStatistics(), last: state.last };
}
function validCounters(value) {
  return value === null || value && bounded(value.km) && bounded(value.kwh);
}
function validObservation(value) {
  return value === null || value && bounded(value.at, 1, 9e15) && typeof value.active === "boolean" && bounded(value.odometer) && (value.fuel === null || bounded(value.fuel, 0, 100)) && (value.soc === null || bounded(value.soc, 0, 100)) && validCounters(value.counters) && typeof value.charging === "boolean";
}
function parseTripStatistics(value) {
  if (typeof value !== "string" || value.length > 8192) {
    return emptyTripStatistics();
  }
  try {
    const state = JSON.parse(value);
    if (state?.version !== 1 || !validObservation(state.previous) || !validObservation(state.open) || state.charge !== null && (!state.charge || !bounded(state.charge.at, 1, 9e15) || !validCounters(state.charge.counters) || state.charge.soc !== null && !bounded(state.charge.soc, 0, 100) || typeof state.charge.charging !== "boolean") || state.last !== null && (!state.last || !bounded(state.last.start, 1, 9e15) || !bounded(state.last.end, state.last.start, 9e15) || !bounded(state.last.distance, 0.1, 2e3) || state.last.efficiency !== null && !bounded(state.last.efficiency) || state.last.fuelEconomy !== null && !bounded(state.last.fuelEconomy)) || state.split !== null && (!state.split || !bounded(state.split.km) || !bounded(state.split.kwh) || !bounded(state.split.parked))) {
      return emptyTripStatistics();
    }
    return state;
  } catch {
    return emptyTripStatistics();
  }
}
function observeTripCharging(state, charging, series, now) {
  const readCounter = (field) => {
    const raw = (0, import_status_metadata.getChargingFieldValue)(charging.rvsChargeStatus, field);
    if (!bounded(raw) || raw === 65535 || raw === 655350) {
      return null;
    }
    return numeric((0, import_status_metadata.normalizeChargingValue)(field, raw, series));
  };
  const km = readCounter("mileageSinceLastCharge");
  const kwh = readCounter("powerUsageSinceLastCharge");
  const chargingStatus = (0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsChrgSts");
  const active = chargingStatus !== 0 && chargingStatus !== 5;
  return {
    ...state,
    charge: {
      at: now,
      counters: km === null || kwh === null ? null : { km, kwh },
      soc: (0, import_state_of_charge.resolveStateOfCharge)((0, import_status_metadata.getChargingFieldValue)(charging.chrgMgmtData, "bmsPackSOCDsp")).stateOfCharge,
      charging: active
    }
  };
}
function tripFuelTankLitres(series, region) {
  if (region?.toUpperCase() !== "EU") {
    return null;
  }
  const prefix = series?.trim().toUpperCase().split(/\s+/)[0];
  return prefix === "ZP22" ? 36 : prefix === "IS31P" ? 65 : null;
}
function counterDelta(start, end) {
  if (!start || !end || end.km < start.km || end.kwh < start.kwh) {
    return null;
  }
  return { km: end.km - start.km, kwh: end.kwh - start.kwh };
}
function observeTripStatus(state, status, now, capacity, tank) {
  const at = (status.statusTime ?? 0) * 1e3;
  if (!bounded(at, 1, 9e15) || Math.abs(now - at) > MAX_PAIR_MS || state.previous && at <= state.previous.at) {
    return state;
  }
  const { powerMode, mileage, fuelLevelPrc } = status.basicVehicleStatus;
  if (![0, 2, 3].includes(powerMode ?? -1) || !bounded(mileage)) {
    return { ...state, previous: null, open: null, split: null, charge: null };
  }
  const charge = state.charge && Math.abs(state.charge.at - at) <= MAX_PAIR_MS ? state.charge : null;
  const current = {
    at,
    active: powerMode !== 0,
    odometer: mileage / 10,
    fuel: numeric(fuelLevelPrc, 100),
    soc: charge?.soc ?? null,
    counters: charge?.charging === false ? charge.counters : null,
    charging: charge?.charging === true
  };
  const prev = state.previous;
  const connected = prev !== null && at - prev.at <= MAX_OBSERVATION_GAP_MS && current.odometer >= prev.odometer && current.odometer - prev.odometer <= 2e3;
  let open = connected ? state.open : null;
  let last = state.last;
  let split = connected ? state.split : null;
  const delta = connected ? counterDelta(prev.counters, current.counters) : null;
  if (!delta) {
    split = null;
  }
  if (!current.active && current.counters?.km === 0 && current.counters.kwh === 0) {
    split = { km: 0, kwh: 0, parked: 0 };
  }
  if (connected && !prev.active && current.active) {
    open = prev;
    if (!delta || Math.abs(delta.km - (current.odometer - prev.odometer)) > 1 || delta.km === 0 && delta.kwh > 0) {
      split = null;
    }
  }
  const inconsistentDistance = connected && delta !== null && Math.abs(delta.km - (current.odometer - prev.odometer)) > 1;
  if (inconsistentDistance) {
    split = null;
  }
  if (open && (prev?.counters && current.counters && !delta || inconsistentDistance)) {
    open = { ...open, counters: null };
  }
  if (open && (!charge || current.charging)) {
    open = { ...open, counters: null, soc: null };
  }
  if (open && (current.fuel === null || prev?.fuel === null || prev?.fuel != null && current.fuel > prev.fuel)) {
    open = { ...open, fuel: null };
  }
  if (connected && split && delta) {
    if (prev.active || current.active) {
      split = { ...split, km: split.km + delta.km, kwh: split.kwh + delta.kwh };
    } else if (!current.active && delta.km === 0 && current.odometer === prev.odometer) {
      split = { ...split, parked: split.parked + delta.kwh };
    } else {
      split = null;
    }
  }
  if (connected && prev.active && !current.active) {
    if (open) {
      const km = current.odometer - open.odometer;
      if (km > 0 && km <= 2e3) {
        const counterEnergy = counterDelta(open.counters, current.counters)?.kwh;
        const socEnergy = capacity && open.soc !== null && current.soc !== null && open.soc > current.soc ? (open.soc - current.soc) * capacity / 100 : null;
        const fuel = tank && open.fuel !== null && current.fuel !== null && open.fuel > current.fuel ? (open.fuel - current.fuel) * tank / 100 : null;
        last = {
          start: open.at,
          end: at,
          distance: round(km),
          efficiency: km >= 1 ? ratio(km, (counterEnergy && counterEnergy > 0 ? counterEnergy : socEnergy) ?? 0) : null,
          fuelEconomy: km >= 1 && fuel !== null ? round(fuel / km * 100) : null
        };
      }
    }
    open = null;
  }
  return { version: 1, charge: null, previous: current, open, last, split };
}
function tripStatisticsValues(state, now) {
  const current = state.previous;
  const fresh = current !== null && Math.abs(now - current.at) <= MAX_PAIR_MS && current.counters !== null;
  const pending = state.charge && Math.abs(now - state.charge.at) <= MAX_PAIR_MS ? state.charge : null;
  const total = pending ? pending.charging ? null : pending.counters : fresh ? current.counters : null;
  const updatedAt = total ? pending?.at ?? current?.at ?? null : null;
  return {
    lastTripDistance: state.last?.distance ?? null,
    lastTripEfficiency: state.last?.efficiency ?? null,
    lastTripFuelEconomy: state.last?.fuelEconomy ?? null,
    lastTripStart: state.last?.start ?? null,
    lastTripEnd: state.last?.end ?? null,
    efficiencySinceLastCharge: total ? ratio(total.km, total.kwh) : null,
    drivingEfficiencySinceLastCharge: fresh && !pending && state.split ? ratio(state.split.km, state.split.kwh) : null,
    parkedEnergySinceLastCharge: fresh && !pending && state.split ? round(state.split.parked) : null,
    sinceChargeUpdatedAt: updatedAt,
    sinceChargeStale: total === null
  };
}
const tripNames = {
  trips: [
    "Trip statistics",
    "Fahrstatistik",
    "\u0421\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430 \u043F\u043E\u0435\u0437\u0434\u043E\u043A",
    "Estat\xEDsticas de viagens",
    "Ritstatistieken",
    "Statistiques de trajets",
    "Statistiche di viaggio",
    "Estad\xEDsticas de viajes",
    "Statystyki podr\xF3\u017Cy",
    "\u0421\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430 \u043F\u043E\u0457\u0437\u0434\u043E\u043A",
    "\u884C\u7A0B\u7EDF\u8BA1"
  ],
  tracker: [
    "Trip statistics storage",
    "Fahrstatistik-Speicher",
    "\u0425\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 \u043F\u043E\u0435\u0437\u0434\u043E\u043A",
    "Armazenamento de viagens",
    "Ritstatistiekopslag",
    "Stockage des trajets",
    "Archivio viaggi",
    "Almacenamiento de viajes",
    "Zapis podr\xF3\u017Cy",
    "\u0421\u0445\u043E\u0432\u0438\u0449\u0435 \u043F\u043E\u0457\u0437\u0434\u043E\u043A",
    "\u884C\u7A0B\u7EDF\u8BA1\u5B58\u50A8"
  ],
  lastTripDistance: [
    "Last trip distance (estimated)",
    "Strecke letzte Fahrt (gesch\xE4tzt)",
    "\u0420\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0439 \u043F\u043E\u0435\u0437\u0434\u043A\u0438 (\u043E\u0446\u0435\u043D\u043A\u0430)",
    "Dist\xE2ncia da \xFAltima viagem (estimada)",
    "Afstand laatste rit (geschat)",
    "Distance du dernier trajet (estim\xE9e)",
    "Distanza ultimo viaggio (stimata)",
    "Distancia del \xFAltimo viaje (estimada)",
    "Dystans ostatniej podr\xF3\u017Cy (szacowany)",
    "\u0412\u0456\u0434\u0441\u0442\u0430\u043D\u044C \u043E\u0441\u0442\u0430\u043D\u043D\u044C\u043E\u0457 \u043F\u043E\u0457\u0437\u0434\u043A\u0438 (\u043E\u0446\u0456\u043D\u043A\u0430)",
    "\u4E0A\u6B21\u884C\u7A0B\u8DDD\u79BB\uFF08\u4F30\u7B97\uFF09"
  ],
  lastTripEfficiency: [
    "Last trip efficiency (estimated)",
    "Effizienz letzte Fahrt (gesch\xE4tzt)",
    "\u042D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0439 \u043F\u043E\u0435\u0437\u0434\u043A\u0438 (\u043E\u0446\u0435\u043D\u043A\u0430)",
    "Efici\xEAncia da \xFAltima viagem (estimada)",
    "Effici\xEBntie laatste rit (geschat)",
    "Efficacit\xE9 du dernier trajet (estim\xE9e)",
    "Efficienza ultimo viaggio (stimata)",
    "Eficiencia del \xFAltimo viaje (estimada)",
    "Efektywno\u015B\u0107 ostatniej podr\xF3\u017Cy (szacowana)",
    "\u0415\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u0456\u0441\u0442\u044C \u043E\u0441\u0442\u0430\u043D\u043D\u044C\u043E\u0457 \u043F\u043E\u0457\u0437\u0434\u043A\u0438 (\u043E\u0446\u0456\u043D\u043A\u0430)",
    "\u4E0A\u6B21\u884C\u7A0B\u80FD\u6548\uFF08\u4F30\u7B97\uFF09"
  ],
  lastTripFuelEconomy: [
    "Last trip fuel economy (estimated)",
    "Kraftstoffverbrauch letzte Fahrt (gesch\xE4tzt)",
    "\u0420\u0430\u0441\u0445\u043E\u0434 \u0442\u043E\u043F\u043B\u0438\u0432\u0430 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0439 \u043F\u043E\u0435\u0437\u0434\u043A\u0438 (\u043E\u0446\u0435\u043D\u043A\u0430)",
    "Consumo da \xFAltima viagem (estimado)",
    "Brandstofverbruik laatste rit (geschat)",
    "Consommation du dernier trajet (estim\xE9e)",
    "Consumo ultimo viaggio (stimato)",
    "Consumo del \xFAltimo viaje (estimado)",
    "Zu\u017Cycie paliwa ostatniej podr\xF3\u017Cy (szacowane)",
    "\u0412\u0438\u0442\u0440\u0430\u0442\u0430 \u043F\u0430\u043B\u0438\u0432\u0430 \u043E\u0441\u0442\u0430\u043D\u043D\u044C\u043E\u0457 \u043F\u043E\u0457\u0437\u0434\u043A\u0438 (\u043E\u0446\u0456\u043D\u043A\u0430)",
    "\u4E0A\u6B21\u884C\u7A0B\u6CB9\u8017\uFF08\u4F30\u7B97\uFF09"
  ],
  lastTripStart: [
    "Last trip start observation",
    "Letzte Fahrt: beobachteter Start",
    "\u041D\u0430\u0431\u043B\u044E\u0434\u0430\u0435\u043C\u043E\u0435 \u043D\u0430\u0447\u0430\u043B\u043E \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0439 \u043F\u043E\u0435\u0437\u0434\u043A\u0438",
    "In\xEDcio observado da \xFAltima viagem",
    "Waargenomen start laatste rit",
    "D\xE9but observ\xE9 du dernier trajet",
    "Inizio osservato ultimo viaggio",
    "Inicio observado del \xFAltimo viaje",
    "Zaobserwowany pocz\u0105tek ostatniej podr\xF3\u017Cy",
    "\u0421\u043F\u043E\u0441\u0442\u0435\u0440\u0435\u0436\u0435\u043D\u0438\u0439 \u043F\u043E\u0447\u0430\u0442\u043E\u043A \u043E\u0441\u0442\u0430\u043D\u043D\u044C\u043E\u0457 \u043F\u043E\u0457\u0437\u0434\u043A\u0438",
    "\u4E0A\u6B21\u884C\u7A0B\u89C2\u6D4B\u5F00\u59CB\u65F6\u95F4"
  ],
  lastTripEnd: [
    "Last trip end observation",
    "Letzte Fahrt: beobachtetes Ende",
    "\u041D\u0430\u0431\u043B\u044E\u0434\u0430\u0435\u043C\u043E\u0435 \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u0435 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0439 \u043F\u043E\u0435\u0437\u0434\u043A\u0438",
    "Fim observado da \xFAltima viagem",
    "Waargenomen einde laatste rit",
    "Fin observ\xE9e du dernier trajet",
    "Fine osservata ultimo viaggio",
    "Fin observado del \xFAltimo viaje",
    "Zaobserwowany koniec ostatniej podr\xF3\u017Cy",
    "\u0421\u043F\u043E\u0441\u0442\u0435\u0440\u0435\u0436\u0435\u043D\u0435 \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u043D\u044F \u043E\u0441\u0442\u0430\u043D\u043D\u044C\u043E\u0457 \u043F\u043E\u0457\u0437\u0434\u043A\u0438",
    "\u4E0A\u6B21\u884C\u7A0B\u89C2\u6D4B\u7ED3\u675F\u65F6\u95F4"
  ],
  efficiencySinceLastCharge: [
    "Efficiency since last charge",
    "Effizienz seit letzter Ladung",
    "\u042D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C \u0441 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0439 \u0437\u0430\u0440\u044F\u0434\u043A\u0438",
    "Efici\xEAncia desde a \xFAltima carga",
    "Effici\xEBntie sinds laatste lading",
    "Efficacit\xE9 depuis la derni\xE8re charge",
    "Efficienza dall\u2019ultima ricarica",
    "Eficiencia desde la \xFAltima carga",
    "Efektywno\u015B\u0107 od ostatniego \u0142adowania",
    "\u0415\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u0456\u0441\u0442\u044C \u0437 \u043E\u0441\u0442\u0430\u043D\u043D\u044C\u043E\u0457 \u0437\u0430\u0440\u044F\u0434\u043A\u0438",
    "\u4E0A\u6B21\u5145\u7535\u4EE5\u6765\u7684\u80FD\u6548"
  ],
  drivingEfficiencySinceLastCharge: [
    "Driving efficiency since charge (estimated)",
    "Fahreffizienz seit Ladung (gesch\xE4tzt)",
    "\u042D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C \u0434\u0432\u0438\u0436\u0435\u043D\u0438\u044F \u0441 \u0437\u0430\u0440\u044F\u0434\u043A\u0438 (\u043E\u0446\u0435\u043D\u043A\u0430)",
    "Efici\xEAncia de condu\xE7\xE3o desde a carga (estimada)",
    "Rijeffici\xEBntie sinds lading (geschat)",
    "Efficacit\xE9 en roulant depuis la charge (estim\xE9e)",
    "Efficienza di guida dalla ricarica (stimata)",
    "Eficiencia en marcha desde la carga (estimada)",
    "Efektywno\u015B\u0107 jazdy od \u0142adowania (szacowana)",
    "\u0415\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u0456\u0441\u0442\u044C \u0440\u0443\u0445\u0443 \u0437 \u0437\u0430\u0440\u044F\u0434\u043A\u0438 (\u043E\u0446\u0456\u043D\u043A\u0430)",
    "\u5145\u7535\u4EE5\u6765\u7684\u884C\u9A76\u80FD\u6548\uFF08\u4F30\u7B97\uFF09"
  ],
  parkedEnergySinceLastCharge: [
    "Parked energy since charge (estimated)",
    "Standverbrauch seit Ladung (gesch\xE4tzt)",
    "\u0420\u0430\u0441\u0445\u043E\u0434 \u044D\u043D\u0435\u0440\u0433\u0438\u0438 \u043D\u0430 \u0441\u0442\u043E\u044F\u043D\u043A\u0435 \u0441 \u0437\u0430\u0440\u044F\u0434\u043A\u0438 (\u043E\u0446\u0435\u043D\u043A\u0430)",
    "Energia em estacionamento desde a carga (estimada)",
    "Parkeerverbruik sinds lading (geschat)",
    "\xC9nergie \xE0 l\u2019arr\xEAt depuis la charge (estim\xE9e)",
    "Energia in sosta dalla ricarica (stimata)",
    "Energ\xEDa en estacionamiento desde la carga (estimada)",
    "Energia na postoju od \u0142adowania (szacowana)",
    "\u0415\u043D\u0435\u0440\u0433\u0456\u044F \u043D\u0430 \u0441\u0442\u043E\u044F\u043D\u0446\u0456 \u0437 \u0437\u0430\u0440\u044F\u0434\u043A\u0438 (\u043E\u0446\u0456\u043D\u043A\u0430)",
    "\u5145\u7535\u4EE5\u6765\u7684\u505C\u8F66\u80FD\u8017\uFF08\u4F30\u7B97\uFF09"
  ],
  sinceChargeUpdatedAt: [
    "Since-charge data updated at",
    "Ladestatistik aktualisiert",
    "\u0414\u0430\u043D\u043D\u044B\u0435 \u0441 \u0437\u0430\u0440\u044F\u0434\u043A\u0438 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u044B",
    "Dados desde a carga atualizados em",
    "Laadstatistieken bijgewerkt",
    "Mise \xE0 jour des donn\xE9es depuis la charge",
    "Aggiornamento dati dalla ricarica",
    "Datos desde la carga actualizados",
    "Aktualizacja danych od \u0142adowania",
    "\u0414\u0430\u043D\u0456 \u0437 \u0437\u0430\u0440\u044F\u0434\u043A\u0438 \u043E\u043D\u043E\u0432\u043B\u0435\u043D\u043E",
    "\u5145\u7535\u7EDF\u8BA1\u66F4\u65B0\u65F6\u95F4"
  ],
  sinceChargeStale: [
    "Since-charge data stale",
    "Ladestatistik veraltet",
    "\u0414\u0430\u043D\u043D\u044B\u0435 \u0441 \u0437\u0430\u0440\u044F\u0434\u043A\u0438 \u0443\u0441\u0442\u0430\u0440\u0435\u043B\u0438",
    "Dados desde a carga desatualizados",
    "Laadstatistieken verouderd",
    "Donn\xE9es depuis la charge obsol\xE8tes",
    "Dati dalla ricarica obsoleti",
    "Datos desde la carga obsoletos",
    "Nieaktualne dane od \u0142adowania",
    "\u0417\u0430\u0441\u0442\u0430\u0440\u0456\u043B\u0456 \u0434\u0430\u043D\u0456 \u0437 \u0437\u0430\u0440\u044F\u0434\u043A\u0438",
    "\u5145\u7535\u7EDF\u8BA1\u5DF2\u8FC7\u65F6"
  ]
};
function tripStatisticsName(key) {
  const names = tripNames[key];
  const [en, de, ru, pt, nl, fr, it, es, pl, uk, zh] = names;
  return { en, de, ru, pt, nl, fr, it, es, pl, uk, "zh-cn": zh };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  emptyTripStatistics,
  observeTripCharging,
  observeTripStatus,
  parseTripStatistics,
  resetTripObservation,
  tripFuelTankLitres,
  tripStatisticsName,
  tripStatisticsValues
});
//# sourceMappingURL=trip-statistics.js.map
