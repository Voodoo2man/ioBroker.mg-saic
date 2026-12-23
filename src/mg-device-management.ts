import type { AdapterInstance } from '@iobroker/adapter-core';
import { getRuntimeName, getChargingFieldName, supportedLanguages, type LocalizedName } from './runtime-translations';
import { getVehicleStatusMetadata } from './status-metadata';
import {
	DeviceManagement,
	type DeviceInfo,
	type DeviceLoadContext,
	type DeviceControl,
	type DeviceAction,
	type ControlState,
	type DeviceStatus,
} from '@iobroker/dm-utils';

interface ManagedVehicle {
	id: string;
	name?: string;
	modelName?: string;
	brandName?: string;
	series?: string;
	accessCommandsSupported?: boolean;
}

/** Fixed allowlist: never let the GUI submit an arbitrary ioBroker state ID. */
type Group = 'climate' | 'charging' | 'vehicle' | 'diagnosis';
// Existing adapter translations supply all eleven locales. Keep short card labels in EN/DE.
const rt = (key: string, en: string, de: string): LocalizedName => ({ ...getRuntimeName(key), en, de });
const ct = (key: string, en: string, de: string): LocalizedName => ({ ...getChargingFieldName(key), en, de });
const vt = (key: string, en: string, de: string): LocalizedName => ({ ...getVehicleStatusMetadata(key).name, en, de });
const tr = (
	en: string,
	de: string,
	ru: string,
	pt: string,
	nl: string,
	fr: string,
	it: string,
	es: string,
	pl: string,
	uk: string,
	zh: string,
): LocalizedName => ({ en, de, ru, pt, nl, fr, it, es, pl, uk, 'zh-cn': zh });
const GROUPS: Record<Group, ioBroker.StringOrTranslated> = {
	climate: rt('commandGroup_climate', 'Climate', 'Klima'),
	charging: rt('commandGroup_charging', 'Charging', 'Laden'),
	vehicle: rt('commandGroup_vehicle', 'Vehicle', 'Fahrzeug'),
	diagnosis: tr(
		'Diagnostics',
		'Diagnose',
		'Диагностика',
		'Diagnóstico',
		'Diagnostiek',
		'Diagnostic',
		'Diagnostica',
		'Diagnóstico',
		'Diagnostyka',
		'Діагностика',
		'诊断',
	),
};
const READ_FIELDS = {
	'status.energy.stateOfCharge': ['charging', ct('stateOfCharge', 'Battery', 'Akku')],
	'status.energy.stateOfChargeStale': [
		'diagnosis',
		ct('stateOfChargeStale', 'Battery value outdated', 'Akkuwert veraltet'),
	],
	'status.energy.fuelRangeElec': ['vehicle', ct('fuelRangeElec', 'Electric range', 'E-Reichweite')],
	'status.energy.fuelRange': ['vehicle', vt('fuelRange', 'Fuel range', 'Kraftstoff-Reichweite')],
	'status.charging.session.realtimePower': ['charging', ct('realtimePower', 'Power', 'Leistung')],
	'status.climate.climateMode': ['climate', rt('climateMode', 'Current mode', 'Aktueller Modus')],
	'status.climate.interiorTemperature': ['climate', vt('interiorTemperature', 'Inside', 'Innen')],
	'status.climate.exteriorTemperature': ['climate', vt('exteriorTemperature', 'Outside', 'Außen')],
	'status.climate.frontLeftSeatHeatLevel': [
		'climate',
		vt('frontLeftSeatHeatLevel', 'Left front seat level', 'Sitz vorne links · Stufe'),
	],
	'status.climate.frontRightSeatHeatLevel': [
		'climate',
		vt('frontRightSeatHeatLevel', 'Right front seat level', 'Sitz vorne rechts · Stufe'),
	],
	'status.climate.secondRowLeftSeatHeatLevel': [
		'climate',
		vt('secondRowLeftSeatHeatLevel', 'Left rear seat level', 'Sitz hinten links · Stufe'),
	],
	'status.climate.secondRowRightSeatHeatLevel': [
		'climate',
		vt('secondRowRightSeatHeatLevel', 'Right rear seat level', 'Sitz hinten rechts · Stufe'),
	],
	'status.climate.steeringHeatLevel': [
		'climate',
		vt('steeringHeatLevel', 'Steering wheel heat level', 'Lenkradheizung · Stufe'),
	],
	'status.charging.session.batteryHeatingActive': [
		'charging',
		rt('batteryHeatingActive', 'Battery heating', 'Akkuheizung'),
	],
	'status.access.ventilationRequested': [
		'vehicle',
		rt('ventilationRequested', 'Ventilation requested', 'Lüftung angefordert'),
	],
	'status.access.lockStatus': ['vehicle', vt('lockStatus', 'Doors locked', 'Türen verriegelt')],
	'status.access.bootStatus': ['vehicle', vt('bootStatus', 'Boot open', 'Kofferraum offen')],
	'status.tires.tyrePressureLow': ['vehicle', rt('tyrePressureLow', 'Low tyre pressure', 'Reifendruck niedrig')],
	'polling.vehicleState': ['vehicle', rt('vehicleState', 'Status', 'Status')],
	'commands.lastCommand': ['diagnosis', rt('lastCommand', 'Last command', 'Letzter Befehl')],
	'commands.lastCommandSucceeded': [
		'diagnosis',
		rt('lastCommandSucceeded', 'Command successful', 'Befehl erfolgreich'),
	],
} satisfies Record<string, [Group, ioBroker.StringOrTranslated]>;
const EDIT_FIELDS = {
	'commands.climate.climateTemperature': [
		'climate',
		rt('climateTemperature', 'Target temperature', 'Solltemperatur'),
	],
	'commands.climate.climateMode': ['climate', rt('climateMode', 'Mode', 'Modus')],
	// Avoid repeating climate on/off if a mode selection is available.
	'commands.climate.airConditioning': ['climate', rt('airConditioning', 'Air conditioning', 'Klimaanlage')],
	'commands.climate.frontDefrostSwitch': [
		'climate',
		rt('frontDefrostSwitch', 'Front defrost', 'Frontscheibenheizung'),
	],
	'commands.heating.rearDefrostSwitch': ['climate', rt('rearDefrostSwitch', 'Rear defrost', 'Heckscheibenheizung')],
	'commands.heating.steeringHeatSwitch': ['climate', rt('steeringHeatSwitch', 'Steering wheel', 'Lenkradheizung')],
	'commands.heating.frontLeftSeatSwitch': [
		'climate',
		rt('frontLeftSeatSwitch', 'Front left seat', 'Sitz vorne links'),
	],
	'commands.heating.frontRightSeatSwitch': [
		'climate',
		rt('frontRightSeatSwitch', 'Front right seat', 'Sitz vorne rechts'),
	],
	'commands.heating.rearLeftSeatSwitch': ['climate', rt('rearLeftSeatSwitch', 'Rear left seat', 'Sitz hinten links')],
	'commands.heating.rearRightSeatSwitch': [
		'climate',
		rt('rearRightSeatSwitch', 'Rear right seat', 'Sitz hinten rechts'),
	],
	'commands.charging.chargeTargetSoc': ['charging', rt('chargeTargetSoc', 'Charge target', 'Ladeziel')],
	'commands.charging.chargingCurrentLimit': [
		'charging',
		rt('chargingCurrentLimit', 'Current limit', 'Maximaler Ladestrom'),
	],
} satisfies Record<string, [Group, ioBroker.StringOrTranslated]>;
const VEHICLE_STATES = {
	unknown: tr(
		'Unknown',
		'Unbekannt',
		'Неизвестно',
		'Desconhecido',
		'Onbekend',
		'Inconnu',
		'Sconosciuto',
		'Desconocido',
		'Nieznany',
		'Невідомо',
		'未知',
	),
	active: tr(
		'Active',
		'Aktiv',
		'Активен',
		'Ativo',
		'Actief',
		'Actif',
		'Attivo',
		'Activo',
		'Aktywny',
		'Активний',
		'活动',
	),
	driving: rt('driving', 'Driving', 'Fahrt'),
	charging: tr(
		'Charging',
		'Lädt',
		'Заряжается',
		'A carregar',
		'Laadt op',
		'En charge',
		'In carica',
		'Cargando',
		'Ładowanie',
		'Заряджається',
		'充电中',
	),
	afterShutdown: tr(
		'After shutdown',
		'Nachlauf',
		'После выключения',
		'Após desligar',
		'Na uitschakelen',
		'Après arrêt',
		'Dopo spegnimento',
		'Tras apagar',
		'Po wyłączeniu',
		'Після вимкнення',
		'关闭后',
	),
	parked: tr(
		'Parked',
		'Geparkt',
		'На парковке',
		'Estacionado',
		'Geparkeerd',
		'Stationné',
		'Parcheggiato',
		'Estacionado',
		'Zaparkowany',
		'Припарковано',
		'已停车',
	),
	unreachable: tr(
		'Unreachable',
		'Nicht erreichbar',
		'Недоступен',
		'Inacessível',
		'Onbereikbaar',
		'Injoignable',
		'Non raggiungibile',
		'Inaccesible',
		'Nieosiągalny',
		'Недоступний',
		'无法连接',
	),
};
const CLIMATE_MODES: Record<string, ioBroker.StringOrTranslated> = {
	off: tr('Off', 'Aus', 'Выкл.', 'Desligado', 'Uit', 'Arrêt', 'Spento', 'Apagado', 'Wył.', 'Вимкнено', '关闭'),
	cool: tr(
		'Cooling',
		'Kühlen',
		'Охлаждение',
		'Arrefecimento',
		'Koelen',
		'Refroidissement',
		'Raffreddamento',
		'Refrigeración',
		'Chłodzenie',
		'Охолодження',
		'制冷',
	),
	heat: tr(
		'Heating',
		'Heizen',
		'Обогрев',
		'Aquecimento',
		'Verwarmen',
		'Chauffage',
		'Riscaldamento',
		'Calefacción',
		'Ogrzewanie',
		'Обігрів',
		'加热',
	),
	heat_cool: tr(
		'Automatic',
		'Automatik',
		'Авто',
		'Automático',
		'Automatisch',
		'Automatique',
		'Automatico',
		'Automático',
		'Automatyczny',
		'Автоматично',
		'自动',
	),
	defrost: tr(
		'Defrost',
		'Enteisen',
		'Разморозка',
		'Desembaciamento',
		'Ontdooien',
		'Dégivrage',
		'Sbrinamento',
		'Descongelación',
		'Odszranianie',
		'Розморожування',
		'除霜',
	),
	on_local: tr(
		'Manual climate',
		'Manuell am Fahrzeug',
		'Ручной режим',
		'Climatização manual',
		'Handmatige klimaatregeling',
		'Climatisation manuelle',
		'Climatizzazione manuale',
		'Climatización manual',
		'Klimatyzacja ręczna',
		'Ручний режим',
		'手动空调',
	),
	unknown: tr(
		'Unknown',
		'Unbekannt',
		'Неизвестно',
		'Desconhecido',
		'Onbekend',
		'Inconnu',
		'Sconosciuto',
		'Desconocido',
		'Nieznany',
		'Невідомо',
		'未知',
	),
	fan_only: tr(
		'Ventilation',
		'Lüftung',
		'Вентиляция',
		'Ventilação',
		'Ventilatie',
		'Ventilation',
		'Ventilazione',
		'Ventilación',
		'Wentylacja',
		'Вентиляція',
		'通风',
	),
};
const DYNAMIC_CLIMATE_FIELDS = new Set<string>([
	'commands.climate.climateMode',
	'commands.climate.airConditioning',
	'commands.climate.frontDefrostSwitch',
	'commands.heating.rearDefrostSwitch',
	'commands.heating.steeringHeatSwitch',
	'commands.heating.frontLeftSeatSwitch',
	'commands.heating.frontRightSeatSwitch',
	'commands.heating.rearLeftSeatSwitch',
	'commands.heating.rearRightSeatSwitch',
]);
const BUTTON_FIELDS = [
	[
		'commands.climate.climateStart',
		'climate',
		rt('climateStart', 'Start climate', 'Klima starten'),
		'commands.climate.airConditioning',
	],
	[
		'commands.climate.climateStop',
		'climate',
		rt('climateStop', 'Stop climate', 'Klima stoppen'),
		'commands.climate.airConditioning',
	],
	[
		'commands.climate.climateTemperatureApply',
		'climate',
		rt('climateTemperatureApply', 'Apply temperature', 'Temperatur übernehmen'),
	],
	[
		'commands.climate.frontDefrost',
		'climate',
		rt('frontDefrost', 'Defrost front', 'Frontscheibe enteisen'),
		'commands.climate.frontDefrostSwitch',
	],
	[
		'commands.heating.rearWindowHeatStart',
		'climate',
		rt('rearWindowHeatStart', 'Start rear defrost', 'Heckscheibenheizung an'),
		'commands.heating.rearDefrostSwitch',
	],
	[
		'commands.heating.rearWindowHeatStop',
		'climate',
		rt('rearWindowHeatStop', 'Stop rear defrost', 'Heckscheibenheizung aus'),
		'commands.heating.rearDefrostSwitch',
	],
	[
		'commands.heating.batteryHeatStart',
		'charging',
		rt('batteryHeatStart', 'Start battery heating', 'Akkuheizung an'),
	],
	['commands.heating.batteryHeatStop', 'charging', rt('batteryHeatStop', 'Stop battery heating', 'Akkuheizung aus')],
	['commands.charging.chargingStart', 'charging', rt('chargingStart', 'Start charging', 'Laden starten')],
	['commands.charging.chargingStop', 'charging', rt('chargingStop', 'Stop charging', 'Laden stoppen')],
	[
		'commands.charging.chargingSettingsApply',
		'charging',
		rt('chargingSettingsApply', 'Apply charging settings', 'Ladeeinstellungen übernehmen'),
	],
] satisfies [string, Group, ioBroker.StringOrTranslated, string?][];
/** Compact, distinct icons for the native Device Manager action row. */
function accessIcon(path: string): string {
	return `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#518cce" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`).toString('base64')}`;
}
const ACCESS_FIELDS: ReadonlyArray<{ path: string; label: ioBroker.StringOrTranslated; icon: string; gate?: string }> =
	[
		{
			path: 'commands.access.lock',
			icon: accessIcon('M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3'),
			label: rt('lock', 'Lock vehicle', 'Fahrzeug verriegeln'),
		},
		{
			path: 'commands.access.unlock',
			icon: accessIcon('M7 10V7a5 5 0 0 1 9.5-2M5 10h14v11H5zM12 14v3'),
			label: rt('unlock', 'Unlock vehicle', 'Fahrzeug entriegeln'),
		},
		{
			path: 'commands.access.openBoot',
			icon: accessIcon('M3 16h18v4H3zM5 16l2-5h10l2 5M5 10l7-7 7 7M12 3v5'),
			label: rt('openBoot', 'Open boot', 'Kofferraum öffnen'),
		},
		{
			path: 'commands.access.closeBoot',
			icon: accessIcon('M3 16h18v4H3zM5 16l2-5h10l2 5M8 5l4 4 4-4M12 2v7'),
			label: rt('closeBoot', 'Close boot', 'Kofferraum schließen'),
			gate: 'commands.access.powerTailgateEnabled',
		},
		{
			path: 'commands.access.ventilateWindows',
			icon: accessIcon('M3 6h18l-3 13H6zM7 13h10M8 10h8'),
			label: rt('ventilateWindows', 'Ventilate windows', 'Fensterlüftung'),
			gate: 'commands.access.windowControlEnabled',
		},
		{
			path: 'commands.access.openWindows',
			icon: accessIcon('M3 5h18l-3 14H6zM8 12l4 4 4-4M12 9v7'),
			label: rt('openWindows', 'Open windows', 'Fenster öffnen'),
			gate: 'commands.access.windowControlEnabled',
		},
		{
			path: 'commands.access.closeWindows',
			icon: accessIcon('M3 5h18l-3 14H6zM8 12l4-4 4 4M12 8v7'),
			label: rt('closeWindows', 'Close windows', 'Fenster schließen'),
			gate: 'commands.access.windowControlEnabled',
		},
		{
			path: 'commands.charging.chargingPortLock',
			icon: accessIcon('M3 4v5m5-5v5M1 9h9v3a4.5 4.5 0 0 1-4.5 4.5V21M14 13v-2a3 3 0 0 1 6 0v2M12 13h10v8H12z'),
			label: rt('chargingPortLock', 'Lock charging port', 'Ladeanschluss verriegeln'),
		},
		{
			path: 'commands.charging.chargingPortUnlock',
			icon: accessIcon('M3 4v5m5-5v5M1 9h9v3a4.5 4.5 0 0 1-4.5 4.5V21M14 13v-2a3 3 0 0 1 5.5-1.6M12 13h10v8H12z'),
			label: rt('chargingPortUnlock', 'Unlock charging port', 'Ladeanschluss entriegeln'),
		},
	];
/** Validate only documented scalar values and the actual object metadata. */
export function validDeviceControlValue(common: ioBroker.StateCommon, value: ControlState): boolean {
	if (!common.write || value === null || typeof value !== common.type) {
		return false;
	}
	if (typeof value === 'number') {
		if (
			!Number.isFinite(value) ||
			(common.min !== undefined && value < common.min) ||
			(common.max !== undefined && value > common.max)
		) {
			return false;
		}
		if (
			common.step &&
			Math.abs(
				(value - (common.min ?? 0)) / common.step - Math.round((value - (common.min ?? 0)) / common.step),
			) > 1e-8
		) {
			return false;
		}
	}
	if (common.states && typeof common.states === 'object' && !Array.isArray(common.states)) {
		return Object.hasOwn(common.states, String(value));
	}
	return typeof value !== 'string'; // Strings must be members of a known enum.
}

function emptyState(): ioBroker.State {
	return { val: null, ack: true, ts: 0, lc: 0, from: '' };
}

/** A local Device Manager view. Only existing adapter state objects are used. */
export class MgDeviceManagement extends DeviceManagement {
	constructor(
		adapter: AdapterInstance,
		private readonly vehicles: () => readonly ManagedVehicle[],
		private readonly available: () => boolean,
		private readonly runtimeLanguage: () => string = () => 'en',
	) {
		super(adapter);
	}

	private async deviceConnected(id: string): Promise<boolean> {
		if (!this.available() || !this.vehicles().some(vehicle => vehicle.id === id)) {
			return false;
		}
		const connection = await this.adapter.getStateAsync('info.connection');
		return connection?.ack === true && connection.val === true;
	}

	protected async loadDevices(context: DeviceLoadContext<string>): Promise<void> {
		const vehicles = [...this.vehicles()];
		context.setTotalDevices(vehicles.length);
		for (const vehicle of vehicles) {
			context.addDevice(await this.getDeviceInfo(vehicle.id));
		}
	}

	protected async getDeviceStatus(id: string): Promise<DeviceStatus> {
		const connected = await this.deviceConnected(id);
		return { connection: connected ? 'connected' : 'disconnected' };
	}

	private async gateEnabled(id: string, gate?: string): Promise<boolean> {
		if (!gate) {
			return true;
		}
		if (!this.vehicles().find(vehicle => vehicle.id === id)?.accessCommandsSupported) {
			return false;
		}
		const object = await this.adapter.getObjectAsync(`vehicles.${id}.${gate}`);
		const state = await this.adapter.getStateAsync(`vehicles.${id}.${gate}`);
		return object?.type === 'state' && object.common.write === true && state?.ack === true && state.val === true;
	}

	private async commandObject(id: string, suffix: string): Promise<ioBroker.StateObject | undefined> {
		if (!(await this.deviceConnected(id))) {
			return undefined;
		}
		const object = await this.adapter.getObjectAsync(`vehicles.${id}.${suffix}`);
		if (
			object?.type !== 'state' ||
			!object.common.write ||
			!(await this.currentClimateCapability(id, suffix, object))
		) {
			return undefined;
		}
		return object;
	}

	private async currentClimateCapability(id: string, suffix: string, object: ioBroker.StateObject): Promise<boolean> {
		if (!DYNAMIC_CLIMATE_FIELDS.has(suffix)) {
			return true;
		}
		if (object.native?.climateCapability !== true) {
			return false;
		}
		const current = await this.adapter.getStateAsync(`vehicles.${id}.${suffix}`);
		return (
			current?.ack === true &&
			current.val !== null &&
			current.ts <= Date.now() &&
			Date.now() - current.ts <= 900_000 &&
			validDeviceControlValue(object.common, current.val)
		);
	}

	protected async getDeviceInfo(id: string): Promise<DeviceInfo<string>> {
		const vehicle = this.vehicles().find(entry => entry.id === id);
		if (!vehicle || !this.available()) {
			return { id, name: { en: 'Vehicle unavailable', de: 'Fahrzeug nicht verfügbar' }, status: 'disconnected' };
		}
		const prefix = `vehicles.${id}.`;
		const namespacePrefix = `${this.adapter.namespace}.${prefix}`;
		const rows = await this.adapter.getObjectListAsync({
			startkey: namespacePrefix,
			endkey: `${namespacePrefix}\u9999`,
		});
		const objects = new Map<string, { id: string; object: ioBroker.StateObject }>();
		for (const row of rows.rows) {
			if (row.id.startsWith(namespacePrefix) && row.value.type === 'state') {
				const suffix = row.id.slice(namespacePrefix.length);
				objects.set(suffix.toLowerCase(), { id: row.id, object: row.value });
			}
		}

		const controls: DeviceControl<string>[] = [];
		const actions: DeviceAction<string>[] = [];
		const bev = /^(EH32|MIS3E)(?:\b|[A-Z0-9])/i.test(vehicle.series?.trim() ?? '');
		const electricRange = objects.get('status.energy.fuelrangeelec');
		const hideFuel = bev && Boolean(electricRange);
		const language =
			supportedLanguages.find(
				locale =>
					this.runtimeLanguage().toLowerCase() === locale ||
					this.runtimeLanguage().toLowerCase().startsWith(`${locale}-`),
			) ?? 'en';
		const human = (label: ioBroker.StringOrTranslated): string =>
			typeof label === 'string' ? label : (label[language] ?? label.en);

		for (const [suffix, [group, label]] of Object.entries(READ_FIELDS)) {
			if (hideFuel && suffix === 'status.energy.fuelRange') {
				continue;
			}
			const entry = objects.get(suffix.toLowerCase());
			if (!entry || !entry.object.common.read) {
				continue;
			}
			const readState = async (): Promise<ioBroker.State> => {
				const current =
					(await this.adapter.getStateAsync(entry.id.slice(this.adapter.namespace.length + 1))) ??
					emptyState();
				if (current.val === null) {
					return { ...current, val: '—' };
				}
				const mapping: Record<string, ioBroker.StringOrTranslated> | undefined =
					suffix === 'polling.vehicleState'
						? VEHICLE_STATES
						: suffix === 'status.climate.climateMode'
							? CLIMATE_MODES
							: undefined;
				if (mapping) {
					return {
						...current,
						val: human(
							mapping[String(current.val)] ??
								tr(
									'Unknown',
									'Unbekannt',
									'Неизвестно',
									'Desconhecido',
									'Onbekend',
									'Inconnu',
									'Sconosciuto',
									'Desconocido',
									'Nieznany',
									'Невідомо',
									'未知',
								),
						),
					};
				}
				return current;
			};
			controls.push({
				id: suffix,
				type: 'info',
				label,
				group,
				unit: entry.object.common.unit,
				showSemicolon: true,
				textTrue: tr('Yes', 'Ja', 'Да', 'Sim', 'Ja', 'Oui', 'Sì', 'Sí', 'Tak', 'Так', '是'),
				textFalse: tr('No', 'Nein', 'Нет', 'Não', 'Nee', 'Non', 'No', 'No', 'Nie', 'Ні', '否'),
				stateId: entry.id,
				state: await readState(),
				getStateHandler: deviceId =>
					deviceId === id && this.vehicles().some(item => item.id === id) ? readState() : emptyState(),
			});
		}
		for (const [suffix, [group, label]] of Object.entries(EDIT_FIELDS)) {
			const entry = objects.get(suffix.toLowerCase());
			if (
				!entry ||
				!entry.object.common.write ||
				!entry.object.common.read ||
				!(await this.currentClimateCapability(id, suffix, entry.object))
			) {
				continue;
			}
			if (
				suffix === 'commands.climate.airConditioning' &&
				controls.some(c => c.id === 'commands.climate.climateMode')
			) {
				continue;
			}
			const common = entry.object.common;
			const options =
				typeof common.states === 'object' && !Array.isArray(common.states)
					? Object.entries(common.states).map(([key, label]) => ({
							label: suffix === 'commands.climate.climateMode' ? (CLIMATE_MODES[key] ?? label) : label,
							value: common.type === 'number' ? Number(key) : key,
						}))
					: undefined;
			if (
				common.type !== 'boolean' &&
				!options?.length &&
				(common.type !== 'number' || common.min === undefined || common.max === undefined)
			) {
				continue;
			}
			controls.push({
				id: suffix,
				type: common.type === 'boolean' ? 'switch' : options?.length ? 'select' : 'number',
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
				state: (await this.adapter.getStateAsync(prefix + suffix)) ?? emptyState(),
				getStateHandler: async deviceId =>
					deviceId === id && (await this.commandObject(id, suffix))
						? ((await this.adapter.getStateAsync(prefix + suffix)) ?? emptyState())
						: emptyState(),
				handler: async (deviceId, actionId, value) => {
					const current =
						deviceId === id && actionId === suffix ? await this.commandObject(id, suffix) : undefined;
					if (!current || !validDeviceControlValue(current.common, value)) {
						return { error: { code: 422, message: 'Invalid or unavailable vehicle control' } };
					}
					await this.adapter.setStateAsync(prefix + suffix, { val: value, ack: false });
					return (await this.adapter.getStateAsync(prefix + suffix)) ?? emptyState();
				},
			});
		}
		const actualControls = new Set(controls.map(control => control.id));
		if (actualControls.has('commands.climate.climateMode')) {
			const duplicate = controls.findIndex(control => control.id === 'status.climate.climateMode');
			if (duplicate !== -1) {
				controls.splice(duplicate, 1);
			}
		}
		for (const [path, group, label, replacement] of BUTTON_FIELDS) {
			const object = objects.get(path.toLowerCase())?.object;
			if (
				!object ||
				object.common.type !== 'boolean' ||
				object.common.role !== 'button' ||
				!object.common.write ||
				(replacement && actualControls.has(replacement)) ||
				(replacement === 'commands.climate.airConditioning' &&
					actualControls.has('commands.climate.climateMode'))
			) {
				continue;
			}
			controls.push({
				id: path,
				type: 'button',
				group,
				label,
				variant: 'outlined',
				needsConnection: true,
				handler: async (deviceId, actionId, value) => {
					const current =
						deviceId === id && actionId === path && value === true
							? await this.commandObject(id, path)
							: undefined;
					if (current?.common.role !== 'button' || current.common.type !== 'boolean') {
						return { error: { code: 422, message: 'Invalid or unavailable vehicle control' } };
					}
					await this.adapter.setStateAsync(prefix + path, { val: true, ack: false });
					return emptyState();
				},
			});
		}
		for (const option of ACCESS_FIELDS) {
			const object = objects.get(option.path.toLowerCase())?.object;
			if (
				object?.common.type !== 'boolean' ||
				object.common.role !== 'button' ||
				!object.common.write ||
				!(await this.gateEnabled(id, option.gate))
			) {
				continue;
			}
			actions.push({
				id: option.path,
				icon: option.icon,
				description: option.label,
				needsConnection: true,
				handler: async (deviceId, context, options) => {
					const selected = option;
					const valid = async (): Promise<boolean> => {
						if (
							deviceId !== id ||
							options?.value !== undefined ||
							!(await this.gateEnabled(id, selected.gate))
						) {
							return false;
						}
						const current = await this.commandObject(id, selected.path);
						return current?.common.type === 'boolean' && current.common.role === 'button';
					};
					if (!(await valid())) {
						return { refresh: 'devices' };
					}
					const label = selected.label;
					if (
						!(await context.showConfirmation(
							typeof label === 'string'
								? label
								: (Object.fromEntries(
										supportedLanguages.map(locale => [locale, `${label[locale] ?? label.en}?`]),
									) as LocalizedName),
						))
					) {
						return { refresh: 'none' };
					}
					if (!(await valid())) {
						await context.showMessage(
							tr(
								'Vehicle control unavailable',
								'Fahrzeugsteuerung nicht verfügbar',
								'Управление недоступно',
								'Controlo indisponível',
								'Bediening niet beschikbaar',
								'Commande indisponible',
								'Comando non disponibile',
								'Control no disponible',
								'Sterowanie niedostępne',
								'Керування недоступне',
								'车辆控制不可用',
							),
						);
						return { refresh: 'devices' };
					}
					await this.adapter.setStateAsync(prefix + selected.path, { val: true, ack: false });
					return { refresh: 'none' };
				},
			});
		}
		const grouped: DeviceControl<string>[] = [];
		for (const [key, label] of Object.entries(GROUPS)) {
			const items = controls.filter(control => control.group === key);
			if (items.length) {
				grouped.push({ id: key, type: 'group', label }, ...items);
			}
		}
		const indicators: NonNullable<DeviceInfo<string>['indicators']> = [];
		for (const [field, icon, defaultVisible] of [
			['status.energy.stateOfCharge', 'battery', true],
			['status.energy.fuelRangeElec', 'lines', true],
			['status.energy.fuelRange', 'lines', !electricRange],
			['status.charging.session.realtimePower', 'batteryCharging', true],
			['status.climate.interiorTemperature', 'info', false],
			['status.climate.exteriorTemperature', 'info', false],
			['status.access.lockStatus', 'info', false],
			['status.tires.tyrePressureLow', 'info', false],
			['polling.vehicleState', 'info', false],
		] as const) {
			const entry = objects.get(field.toLowerCase());
			if (!entry?.object.common.read || (hideFuel && field === 'status.energy.fuelRange')) {
				continue;
			}
			const label = READ_FIELDS[field][1];
			const levels =
				field === 'polling.vehicleState'
					? Object.entries(VEHICLE_STATES).map(([value, text]) => ({ value, text }))
					: entry.object.common.type === 'boolean'
						? [
								{
									value: true,
									text:
										field === 'status.access.lockStatus'
											? tr(
													'Locked',
													'Verriegelt',
													'Заперто',
													'Trancado',
													'Vergrendeld',
													'Verrouillé',
													'Bloccato',
													'Bloqueado',
													'Zamknięty',
													'Замкнено',
													'已锁定',
												)
											: tr(
													'Pressure low',
													'Druck niedrig',
													'Низкое давление',
													'Pressão baixa',
													'Lage druk',
													'Pression basse',
													'Pressione bassa',
													'Presión baja',
													'Niskie ciśnienie',
													'Низький тиск',
													'胎压过低',
												),
									color: field === 'status.access.lockStatus' ? 'success' : 'warning',
								},

								{
									value: false,
									text:
										field === 'status.access.lockStatus'
											? tr(
													'Unlocked',
													'Entriegelt',
													'Открыто',
													'Destrancado',
													'Ontgrendeld',
													'Déverrouillé',
													'Sbloccato',
													'Desbloqueado',
													'Odblokowany',
													'Відімкнено',
													'已解锁',
												)
											: tr(
													'Pressure OK',
													'Druck OK',
													'Давление в норме',
													'Pressão OK',
													'Druk OK',
													'Pression OK',
													'Pressione OK',
													'Presión correcta',
													'Ciśnienie OK',
													'Тиск у нормі',
													'胎压正常',
												),
									color: field === 'status.access.lockStatus' ? 'warning' : 'success',
								},
							]
						: undefined;
			indicators.push({
				id: field,
				icon,
				value: { stateId: entry.id },
				showValue: entry.object.common.type !== 'boolean',
				text: entry.object.common.type === 'boolean' ? '—' : undefined,
				unit: entry.object.common.unit,
				label,
				tooltip: label,
				configurable: true,
				defaultVisible,
				hideIfEmpty: entry.object.common.type !== 'boolean',
				levels,
			});
		}
		const stale = objects.get('status.energy.stateofchargestale');
		if (stale?.object.common.read) {
			indicators.push({
				id: 'socStale',
				icon: 'batteryAlert',
				color: 'warning',
				value: { stateId: stale.id },
				label: ct('stateOfChargeStale', 'Outdated battery value', 'Akkuwert veraltet'),
				tooltip: ct('stateOfChargeStale', 'Outdated battery value', 'Akkuwert veraltet'),
			});
		}

		return {
			id,
			name: vehicle.name ||
				vehicle.modelName || { objectId: namespacePrefix.slice(0, -1), property: 'common.name' },
			manufacturer: vehicle.brandName,
			model: vehicle.modelName,
			connectionType: 'other',
			status: await this.getDeviceStatus(id),
			indicators,
			controls: grouped,
			actions,
		};
	}
}
