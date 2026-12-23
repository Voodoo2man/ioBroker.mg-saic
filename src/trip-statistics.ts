import type { SaicChargingStatus, SaicVehicleStatus } from './saic-client';
import { getChargingFieldValue, normalizeChargingValue } from './status-metadata';
import { resolveStateOfCharge } from './state-of-charge';

type Numeric = number | null;
interface Counters {
	km: number;
	kwh: number;
}
interface ChargeSample {
	at: number;
	counters: Counters | null;
	soc: Numeric;
	charging: boolean;
}
interface Observation {
	at: number;
	active: boolean;
	odometer: number;
	fuel: Numeric;
	soc: Numeric;
	counters: Counters | null;
	charging: boolean;
}
interface Trip {
	start: number;
	end: number;
	distance: number;
	efficiency: Numeric;
	fuelEconomy: Numeric;
}
interface Split {
	km: number;
	kwh: number;
	parked: number;
}
export interface TripStatistics {
	version: 1;
	charge: ChargeSample | null;
	previous: Observation | null;
	open: Observation | null;
	last: Trip | null;
	split: Split | null;
}

const MAX_PAIR_MS = 5 * 60_000;
const MAX_OBSERVATION_GAP_MS = 60 * 60_000;
const round = (n: number): number => Math.round(n * 100) / 100;
const bounded = (n: unknown, min = 0, max = 10_000_000): n is number =>
	typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const numeric = (n: unknown, max?: number): Numeric => (bounded(n, 0, max) ? n : null);
const ratio = (a: number, b: number): Numeric => (a > 0 && b > 0 ? round(a / b) : null);

export function emptyTripStatistics(): TripStatistics {
	return { version: 1, charge: null, previous: null, open: null, last: null, split: null };
}

/** Drop incomplete observations across unobserved downtime, retaining the completed trip. */
export function resetTripObservation(state: TripStatistics): TripStatistics {
	return { ...emptyTripStatistics(), last: state.last };
}

function validCounters(value: any): value is Counters | null {
	return value === null || (value && bounded(value.km) && bounded(value.kwh));
}

function validObservation(value: any): value is Observation | null {
	return (
		value === null ||
		(value &&
			bounded(value.at, 1, 9e15) &&
			typeof value.active === 'boolean' &&
			bounded(value.odometer) &&
			(value.fuel === null || bounded(value.fuel, 0, 100)) &&
			(value.soc === null || bounded(value.soc, 0, 100)) &&
			validCounters(value.counters) &&
			typeof value.charging === 'boolean')
	);
}

/**
 * Restore only a bounded, versioned and fully valid tracker.
 *
 * @param value
 */
export function parseTripStatistics(value: unknown): TripStatistics {
	if (typeof value !== 'string' || value.length > 8192) {
		return emptyTripStatistics();
	}
	try {
		const state = JSON.parse(value);
		if (
			state?.version !== 1 ||
			!validObservation(state.previous) ||
			!validObservation(state.open) ||
			(state.charge !== null &&
				(!state.charge ||
					!bounded(state.charge.at, 1, 9e15) ||
					!validCounters(state.charge.counters) ||
					(state.charge.soc !== null && !bounded(state.charge.soc, 0, 100)) ||
					typeof state.charge.charging !== 'boolean')) ||
			(state.last !== null &&
				(!state.last ||
					!bounded(state.last.start, 1, 9e15) ||
					!bounded(state.last.end, state.last.start, 9e15) ||
					!bounded(state.last.distance, 0.1, 2000) ||
					(state.last.efficiency !== null && !bounded(state.last.efficiency)) ||
					(state.last.fuelEconomy !== null && !bounded(state.last.fuelEconomy)))) ||
			(state.split !== null &&
				(!state.split || !bounded(state.split.km) || !bounded(state.split.kwh) || !bounded(state.split.parked)))
		) {
			return emptyTripStatistics();
		}
		return state as TripStatistics;
	} catch {
		return emptyTripStatistics();
	}
}

/**
 * Retain one charging observation for pairing with a fresh vehicle timestamp; no extra requests.
 *
 * @param state
 * @param charging
 * @param series
 * @param now
 */
export function observeTripCharging(
	state: TripStatistics,
	charging: SaicChargingStatus,
	series: string | undefined,
	now: number,
): TripStatistics {
	const readCounter = (field: string): Numeric => {
		const raw = getChargingFieldValue(charging.rvsChargeStatus, field);
		if (!bounded(raw) || raw === 65535 || raw === 655350) {
			return null;
		}
		return numeric(normalizeChargingValue(field, raw, series));
	};
	const km = readCounter('mileageSinceLastCharge');
	const kwh = readCounter('powerUsageSinceLastCharge');
	const chargingStatus = getChargingFieldValue(charging.chrgMgmtData, 'bmsChrgSts');
	// HA a7a76a8 sensor.py _INACTIVE_CHARGING_STATUSES: only 0 and 5 are confirmed inactive.
	// All other or unknown statuses are unsuitable for trip energy accounting.
	const active = chargingStatus !== 0 && chargingStatus !== 5;
	return {
		...state,
		charge: {
			at: now,
			counters: km === null || kwh === null ? null : { km, kwh },
			soc: resolveStateOfCharge(getChargingFieldValue(charging.chrgMgmtData, 'bmsPackSOCDsp')).stateOfCharge,
			charging: active,
		},
	};
}

/**
 * Tank capacities restricted to evidenced EU series (HA const.py, a7a76a8).
 *
 * @param series
 * @param region
 */
export function tripFuelTankLitres(series: string | undefined, region: string | undefined): Numeric {
	if (region?.toUpperCase() !== 'EU') {
		return null;
	}
	const prefix = series?.trim().toUpperCase().split(/\s+/)[0];
	// ZS32 can also be petrol; AS33P market split and disputed capacity are intentionally not guessed.
	return prefix === 'ZP22' ? 36 : prefix === 'IS31P' ? 65 : null;
}

function counterDelta(start: Counters | null, end: Counters | null): Counters | null {
	if (!start || !end || end.km < start.km || end.kwh < start.kwh) {
		return null;
	}
	return { km: end.km - start.km, kwh: end.kwh - start.kwh };
}

/**
 * Observe only distinct fresh status reports; never attribute data from an unobserved trip.
 *
 * @param state
 * @param status
 * @param now
 * @param capacity
 * @param tank
 */
export function observeTripStatus(
	state: TripStatistics,
	status: SaicVehicleStatus,
	now: number,
	capacity: Numeric,
	tank: Numeric,
): TripStatistics {
	const at = (status.statusTime ?? 0) * 1000;
	if (!bounded(at, 1, 9e15) || Math.abs(now - at) > MAX_PAIR_MS || (state.previous && at <= state.previous.at)) {
		return state;
	}
	const { powerMode, mileage, fuelLevelPrc } = status.basicVehicleStatus;
	if (![0, 2, 3].includes(powerMode ?? -1) || !bounded(mileage)) {
		return { ...state, previous: null, open: null, split: null, charge: null };
	}
	const charge = state.charge && Math.abs(state.charge.at - at) <= MAX_PAIR_MS ? state.charge : null;
	const current: Observation = {
		at,
		active: powerMode !== 0,
		odometer: mileage / 10,
		fuel: numeric(fuelLevelPrc, 100),
		soc: charge?.soc ?? null,
		counters: charge?.charging === false ? charge.counters : null,
		charging: charge?.charging === true,
	};
	const prev = state.previous;
	const connected =
		prev !== null &&
		at - prev.at <= MAX_OBSERVATION_GAP_MS &&
		current.odometer >= prev.odometer &&
		current.odometer - prev.odometer <= 2000;
	let open = connected ? state.open : null;
	let last = state.last;
	let split = connected ? state.split : null;
	const delta = connected ? counterDelta(prev.counters, current.counters) : null;
	if (!delta) {
		split = null;
	}
	// Only start a complete tally when the actual since-charge counters begin at zero.
	if (!current.active && current.counters?.km === 0 && current.counters.kwh === 0) {
		split = { km: 0, kwh: 0, parked: 0 };
	}
	if (connected && !prev.active && current.active) {
		open = prev;
		// Treat the observed parked-to-driving interval as approximate driving only
		// if the odometer corroborates the vehicle's distance counter.
		if (
			!delta ||
			Math.abs(delta.km - (current.odometer - prev.odometer)) > 1 ||
			(delta.km === 0 && delta.kwh > 0)
		) {
			split = null;
		}
	}
	const inconsistentDistance =
		connected && delta !== null && Math.abs(delta.km - (current.odometer - prev.odometer)) > 1;
	if (inconsistentDistance) {
		split = null;
	}
	if (open && ((prev?.counters && current.counters && !delta) || inconsistentDistance)) {
		open = { ...open, counters: null };
	}
	if (open && (!charge || current.charging)) {
		// Do not calculate efficiency across charging or unavailable charging samples.
		open = { ...open, counters: null, soc: null };
	}
	if (open && (current.fuel === null || prev?.fuel === null || (prev?.fuel != null && current.fuel > prev.fuel))) {
		open = { ...open, fuel: null };
	}
	if (connected && split && delta) {
		if (prev.active || current.active) {
			split = { ...split, km: split.km + delta.km, kwh: split.kwh + delta.kwh };
		} else if (!current.active && delta.km === 0 && current.odometer === prev.odometer) {
			split = { ...split, parked: split.parked + delta.kwh };
		} else {
			// A trip or inconsistent counter was missed between parked reports.
			split = null;
		}
	}
	if (connected && prev.active && !current.active) {
		if (open) {
			const km = current.odometer - open.odometer;
			if (km > 0 && km <= 2000) {
				const counterEnergy = counterDelta(open.counters, current.counters)?.kwh;
				const socEnergy =
					capacity && open.soc !== null && current.soc !== null && open.soc > current.soc
						? ((open.soc - current.soc) * capacity) / 100
						: null;
				const fuel =
					tank && open.fuel !== null && current.fuel !== null && open.fuel > current.fuel
						? ((open.fuel - current.fuel) * tank) / 100
						: null;
				last = {
					start: open.at,
					end: at,
					distance: round(km),
					efficiency:
						km >= 1
							? ratio(km, (counterEnergy && counterEnergy > 0 ? counterEnergy : socEnergy) ?? 0)
							: null,
					fuelEconomy: km >= 1 && fuel !== null ? round((fuel / km) * 100) : null,
				};
			}
		}
		open = null;
	}
	return { version: 1, charge: null, previous: current, open, last, split };
}

/**
 * Public values; the historical completed trip survives partial observations and restarts.
 *
 * @param state
 * @param now
 */
export function tripStatisticsValues(state: TripStatistics, now: number): Record<string, Numeric | boolean> {
	const current = state.previous;
	const fresh = current !== null && Math.abs(now - current.at) <= MAX_PAIR_MS && current.counters !== null;
	const pending = state.charge && Math.abs(now - state.charge.at) <= MAX_PAIR_MS ? state.charge : null;
	const total = pending ? (pending.charging ? null : pending.counters) : fresh ? current.counters : null;
	const updatedAt = total ? (pending?.at ?? current?.at ?? null) : null;
	return {
		lastTripDistance: state.last?.distance ?? null,
		lastTripEfficiency: state.last?.efficiency ?? null,
		lastTripFuelEconomy: state.last?.fuelEconomy ?? null,
		lastTripStart: state.last?.start ?? null,
		lastTripEnd: state.last?.end ?? null,
		efficiencySinceLastCharge: total ? ratio(total.km, total.kwh) : null,
		drivingEfficiencySinceLastCharge:
			fresh && !pending && state.split ? ratio(state.split.km, state.split.kwh) : null,
		parkedEnergySinceLastCharge: fresh && !pending && state.split ? round(state.split.parked) : null,
		sinceChargeUpdatedAt: updatedAt,
		sinceChargeStale: total === null,
	};
}

const tripNames: Record<string, readonly string[]> = {
	trips: [
		'Trip statistics',
		'Fahrstatistik',
		'Статистика поездок',
		'Estatísticas de viagens',
		'Ritstatistieken',
		'Statistiques de trajets',
		'Statistiche di viaggio',
		'Estadísticas de viajes',
		'Statystyki podróży',
		'Статистика поїздок',
		'行程统计',
	],
	tracker: [
		'Trip statistics storage',
		'Fahrstatistik-Speicher',
		'Хранилище поездок',
		'Armazenamento de viagens',
		'Ritstatistiekopslag',
		'Stockage des trajets',
		'Archivio viaggi',
		'Almacenamiento de viajes',
		'Zapis podróży',
		'Сховище поїздок',
		'行程统计存储',
	],
	lastTripDistance: [
		'Last trip distance (estimated)',
		'Strecke letzte Fahrt (geschätzt)',
		'Расстояние последней поездки (оценка)',
		'Distância da última viagem (estimada)',
		'Afstand laatste rit (geschat)',
		'Distance du dernier trajet (estimée)',
		'Distanza ultimo viaggio (stimata)',
		'Distancia del último viaje (estimada)',
		'Dystans ostatniej podróży (szacowany)',
		'Відстань останньої поїздки (оцінка)',
		'上次行程距离（估算）',
	],
	lastTripEfficiency: [
		'Last trip efficiency (estimated)',
		'Effizienz letzte Fahrt (geschätzt)',
		'Эффективность последней поездки (оценка)',
		'Eficiência da última viagem (estimada)',
		'Efficiëntie laatste rit (geschat)',
		'Efficacité du dernier trajet (estimée)',
		'Efficienza ultimo viaggio (stimata)',
		'Eficiencia del último viaje (estimada)',
		'Efektywność ostatniej podróży (szacowana)',
		'Ефективність останньої поїздки (оцінка)',
		'上次行程能效（估算）',
	],
	lastTripFuelEconomy: [
		'Last trip fuel economy (estimated)',
		'Kraftstoffverbrauch letzte Fahrt (geschätzt)',
		'Расход топлива последней поездки (оценка)',
		'Consumo da última viagem (estimado)',
		'Brandstofverbruik laatste rit (geschat)',
		'Consommation du dernier trajet (estimée)',
		'Consumo ultimo viaggio (stimato)',
		'Consumo del último viaje (estimado)',
		'Zużycie paliwa ostatniej podróży (szacowane)',
		'Витрата палива останньої поїздки (оцінка)',
		'上次行程油耗（估算）',
	],
	lastTripStart: [
		'Last trip start observation',
		'Letzte Fahrt: beobachteter Start',
		'Наблюдаемое начало последней поездки',
		'Início observado da última viagem',
		'Waargenomen start laatste rit',
		'Début observé du dernier trajet',
		'Inizio osservato ultimo viaggio',
		'Inicio observado del último viaje',
		'Zaobserwowany początek ostatniej podróży',
		'Спостережений початок останньої поїздки',
		'上次行程观测开始时间',
	],
	lastTripEnd: [
		'Last trip end observation',
		'Letzte Fahrt: beobachtetes Ende',
		'Наблюдаемое окончание последней поездки',
		'Fim observado da última viagem',
		'Waargenomen einde laatste rit',
		'Fin observée du dernier trajet',
		'Fine osservata ultimo viaggio',
		'Fin observado del último viaje',
		'Zaobserwowany koniec ostatniej podróży',
		'Спостережене завершення останньої поїздки',
		'上次行程观测结束时间',
	],
	efficiencySinceLastCharge: [
		'Efficiency since last charge',
		'Effizienz seit letzter Ladung',
		'Эффективность с последней зарядки',
		'Eficiência desde a última carga',
		'Efficiëntie sinds laatste lading',
		'Efficacité depuis la dernière charge',
		'Efficienza dall’ultima ricarica',
		'Eficiencia desde la última carga',
		'Efektywność od ostatniego ładowania',
		'Ефективність з останньої зарядки',
		'上次充电以来的能效',
	],
	drivingEfficiencySinceLastCharge: [
		'Driving efficiency since charge (estimated)',
		'Fahreffizienz seit Ladung (geschätzt)',
		'Эффективность движения с зарядки (оценка)',
		'Eficiência de condução desde a carga (estimada)',
		'Rijefficiëntie sinds lading (geschat)',
		'Efficacité en roulant depuis la charge (estimée)',
		'Efficienza di guida dalla ricarica (stimata)',
		'Eficiencia en marcha desde la carga (estimada)',
		'Efektywność jazdy od ładowania (szacowana)',
		'Ефективність руху з зарядки (оцінка)',
		'充电以来的行驶能效（估算）',
	],
	parkedEnergySinceLastCharge: [
		'Parked energy since charge (estimated)',
		'Standverbrauch seit Ladung (geschätzt)',
		'Расход энергии на стоянке с зарядки (оценка)',
		'Energia em estacionamento desde a carga (estimada)',
		'Parkeerverbruik sinds lading (geschat)',
		'Énergie à l’arrêt depuis la charge (estimée)',
		'Energia in sosta dalla ricarica (stimata)',
		'Energía en estacionamiento desde la carga (estimada)',
		'Energia na postoju od ładowania (szacowana)',
		'Енергія на стоянці з зарядки (оцінка)',
		'充电以来的停车能耗（估算）',
	],
	sinceChargeUpdatedAt: [
		'Since-charge data updated at',
		'Ladestatistik aktualisiert',
		'Данные с зарядки обновлены',
		'Dados desde a carga atualizados em',
		'Laadstatistieken bijgewerkt',
		'Mise à jour des données depuis la charge',
		'Aggiornamento dati dalla ricarica',
		'Datos desde la carga actualizados',
		'Aktualizacja danych od ładowania',
		'Дані з зарядки оновлено',
		'充电统计更新时间',
	],
	sinceChargeStale: [
		'Since-charge data stale',
		'Ladestatistik veraltet',
		'Данные с зарядки устарели',
		'Dados desde a carga desatualizados',
		'Laadstatistieken verouderd',
		'Données depuis la charge obsolètes',
		'Dati dalla ricarica obsoleti',
		'Datos desde la carga obsoletos',
		'Nieaktualne dane od ładowania',
		'Застарілі дані з зарядки',
		'充电统计已过时',
	],
};

export function tripStatisticsName(key: string): ioBroker.StringOrTranslated {
	const names = tripNames[key];
	const [en, de, ru, pt, nl, fr, it, es, pl, uk, zh] = names;
	return { en, de, ru, pt, nl, fr, it, es, pl, uk, 'zh-cn': zh };
}
