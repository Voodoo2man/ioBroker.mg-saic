import type { AdapterInstance } from '@iobroker/adapter-core';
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
const tr = (en: string, de: string): ioBroker.StringOrTranslated => ({ en, de });
const GROUPS: Record<Group, ioBroker.StringOrTranslated> = {
	climate: tr('Climate', 'Klima'),
	charging: tr('Charging', 'Laden'),
	vehicle: tr('Vehicle', 'Fahrzeug'),
	diagnosis: tr('Diagnostics', 'Diagnose'),
};
const READ_FIELDS = {
	'status.energy.stateOfCharge': ['charging', tr('Battery', 'Akku')],
	'status.energy.stateOfChargeStale': ['diagnosis', tr('Battery value outdated', 'Akkuwert veraltet')],
	'status.energy.fuelRangeElec': ['vehicle', tr('Electric range', 'E-Reichweite')],
	'status.energy.fuelRange': ['vehicle', tr('Fuel range', 'Kraftstoff-Reichweite')],
	'status.charging.session.realtimePower': ['charging', tr('Power', 'Leistung')],
	'status.climate.climateMode': ['climate', tr('Current mode', 'Aktueller Modus')],
	'status.climate.interiorTemperature': ['climate', tr('Inside', 'Innen')],
	'status.climate.exteriorTemperature': ['climate', tr('Outside', 'Außen')],
	'status.climate.frontLeftSeatHeatLevel': ['climate', tr('Left front seat level', 'Sitz vorne links · Stufe')],
	'status.climate.frontRightSeatHeatLevel': ['climate', tr('Right front seat level', 'Sitz vorne rechts · Stufe')],
	'status.climate.secondRowLeftSeatHeatLevel': ['climate', tr('Left rear seat level', 'Sitz hinten links · Stufe')],
	'status.climate.secondRowRightSeatHeatLevel': [
		'climate',
		tr('Right rear seat level', 'Sitz hinten rechts · Stufe'),
	],
	'status.climate.steeringHeatLevel': ['climate', tr('Steering wheel heat level', 'Lenkradheizung · Stufe')],
	'status.charging.session.batteryHeatingActive': ['charging', tr('Battery heating', 'Akkuheizung')],
	'status.access.ventilationRequested': ['vehicle', tr('Ventilation requested', 'Lüftung angefordert')],
	'status.access.lockStatus': ['vehicle', tr('Doors locked', 'Türen verriegelt')],
	'status.access.bootStatus': ['vehicle', tr('Boot open', 'Kofferraum offen')],
	'status.tires.tyrePressureLow': ['vehicle', tr('Low tyre pressure', 'Reifendruck niedrig')],
	'polling.vehicleState': ['vehicle', tr('Status', 'Status')],
	'commands.lastCommand': ['diagnosis', tr('Last command', 'Letzter Befehl')],
	'commands.lastCommandSucceeded': ['diagnosis', tr('Command successful', 'Befehl erfolgreich')],
} satisfies Record<string, [Group, ioBroker.StringOrTranslated]>;
const EDIT_FIELDS = {
	'commands.climate.climateTemperature': ['climate', tr('Target temperature', 'Solltemperatur')],
	'commands.climate.climateMode': ['climate', tr('Mode', 'Modus')],
	// Avoid repeating climate on/off if a mode selection is available.
	'commands.climate.airConditioning': ['climate', tr('Air conditioning', 'Klimaanlage')],
	'commands.climate.frontDefrostSwitch': ['climate', tr('Front defrost', 'Frontscheibenheizung')],
	'commands.heating.rearDefrostSwitch': ['climate', tr('Rear defrost', 'Heckscheibenheizung')],
	'commands.heating.steeringHeatSwitch': ['climate', tr('Steering wheel', 'Lenkradheizung')],
	'commands.heating.frontLeftSeatSwitch': ['climate', tr('Front left seat', 'Sitz vorne links')],
	'commands.heating.frontRightSeatSwitch': ['climate', tr('Front right seat', 'Sitz vorne rechts')],
	'commands.heating.rearLeftSeatSwitch': ['climate', tr('Rear left seat', 'Sitz hinten links')],
	'commands.heating.rearRightSeatSwitch': ['climate', tr('Rear right seat', 'Sitz hinten rechts')],
	'commands.charging.chargeTargetSoc': ['charging', tr('Charge target', 'Ladeziel')],
	'commands.charging.chargingCurrentLimit': ['charging', tr('Current limit', 'Maximaler Ladestrom')],
} satisfies Record<string, [Group, ioBroker.StringOrTranslated]>;
const VEHICLE_STATES = {
	unknown: tr('Unknown', 'Unbekannt'),
	active: tr('Active', 'Aktiv'),
	driving: tr('Driving', 'Fahrt'),
	charging: tr('Charging', 'Lädt'),
	afterShutdown: tr('After shutdown', 'Nachlauf'),
	parked: tr('Parked', 'Geparkt'),
	unreachable: tr('Unreachable', 'Nicht erreichbar'),
};
const CLIMATE_MODES: Record<string, ioBroker.StringOrTranslated> = {
	off: tr('Off', 'Aus'),
	cool: tr('Cooling', 'Kühlen'),
	heat: tr('Heating', 'Heizen'),
	heat_cool: tr('Automatic', 'Automatik'),
	fan_only: tr('Ventilation', 'Lüftung'),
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
		tr('Start climate', 'Klima starten'),
		'commands.climate.airConditioning',
	],
	[
		'commands.climate.climateStop',
		'climate',
		tr('Stop climate', 'Klima stoppen'),
		'commands.climate.airConditioning',
	],
	['commands.climate.climateTemperatureApply', 'climate', tr('Apply temperature', 'Temperatur übernehmen')],
	[
		'commands.climate.frontDefrost',
		'climate',
		tr('Defrost front', 'Frontscheibe enteisen'),
		'commands.climate.frontDefrostSwitch',
	],
	[
		'commands.heating.rearWindowHeatStart',
		'climate',
		tr('Start rear defrost', 'Heckscheibenheizung an'),
		'commands.heating.rearDefrostSwitch',
	],
	[
		'commands.heating.rearWindowHeatStop',
		'climate',
		tr('Stop rear defrost', 'Heckscheibenheizung aus'),
		'commands.heating.rearDefrostSwitch',
	],
	['commands.heating.batteryHeatStart', 'charging', tr('Start battery heating', 'Akkuheizung an')],
	['commands.heating.batteryHeatStop', 'charging', tr('Stop battery heating', 'Akkuheizung aus')],
	['commands.charging.chargingStart', 'charging', tr('Start charging', 'Laden starten')],
	['commands.charging.chargingStop', 'charging', tr('Stop charging', 'Laden stoppen')],
	[
		'commands.charging.chargingSettingsApply',
		'charging',
		tr('Apply charging settings', 'Ladeeinstellungen übernehmen'),
	],
] satisfies [string, Group, ioBroker.StringOrTranslated, string?][];
const ACCESS_FIELDS: ReadonlyArray<{ path: string; label: ioBroker.StringOrTranslated; gate?: string }> = [
	{ path: 'commands.access.lock', label: tr('Lock vehicle', 'Fahrzeug verriegeln') },
	{ path: 'commands.access.unlock', label: tr('Unlock vehicle', 'Fahrzeug entriegeln') },
	{ path: 'commands.access.openBoot', label: tr('Open boot', 'Kofferraum öffnen') },
	{
		path: 'commands.access.closeBoot',
		label: tr('Close boot', 'Kofferraum schließen'),
		gate: 'commands.access.powerTailgateEnabled',
	},
	{
		path: 'commands.access.ventilateWindows',
		label: tr('Ventilate windows', 'Fensterlüftung'),
		gate: 'commands.access.windowControlEnabled',
	},
	{
		path: 'commands.access.openWindows',
		label: tr('Open windows', 'Fenster öffnen'),
		gate: 'commands.access.windowControlEnabled',
	},
	{
		path: 'commands.access.closeWindows',
		label: tr('Close windows', 'Fenster schließen'),
		gate: 'commands.access.windowControlEnabled',
	},
	{ path: 'commands.charging.chargingPortLock', label: tr('Lock charging port', 'Ladeanschluss verriegeln') },
	{ path: 'commands.charging.chargingPortUnlock', label: tr('Unlock charging port', 'Ladeanschluss entriegeln') },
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
		const language = (this.adapter as AdapterInstance & { language?: ioBroker.Languages }).language ?? 'en';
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
				const current = (await this.adapter.getStateAsync(prefix + suffix)) ?? emptyState();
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
					return { ...current, val: human(mapping[String(current.val)] ?? tr('Unknown', 'Unbekannt')) };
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
				textTrue: tr('Yes', 'Ja'),
				textFalse: tr('No', 'Nein'),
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
		const access: (typeof ACCESS_FIELDS)[number][] = [];
		for (const option of ACCESS_FIELDS) {
			const object = objects.get(option.path.toLowerCase())?.object;
			if (
				object?.common.type === 'boolean' &&
				object.common.role === 'button' &&
				object.common.write &&
				(await this.gateEnabled(id, option.gate))
			) {
				access.push(option);
			}
		}
		if (access.length) {
			actions.push({
				id: 'vehicleAccess',
				title: tr('Access', 'Zugang'),
				variant: 'outlined',
				needsConnection: true,
				inputBefore: {
					type: 'select',
					label: tr('Select vehicle action', 'Fahrzeugaktion auswählen'),
					options: [
						{ value: '', label: tr('Select…', 'Auswählen…') },
						...access.map(item => ({ value: item.path, label: item.label })),
					],
					defaultValue: '',
				},
				handler: async (deviceId, context, options) => {
					const selected = access.find(item => item.path === options?.value);
					const valid = async (): Promise<boolean> => {
						if (deviceId !== id || !selected || !(await this.gateEnabled(id, selected.gate))) {
							return false;
						}
						const current = await this.commandObject(id, selected.path);
						return current?.common.type === 'boolean' && current.common.role === 'button';
					};
					if (!selected || !(await valid())) {
						return { refresh: 'devices' };
					}
					const label = selected.label;
					if (
						!(await context.showConfirmation(
							typeof label === 'string'
								? label
								: {
										en: `${label.en}?`,
										de: `${label.de ?? label.en}?`,
									},
						))
					) {
						return { refresh: 'none' };
					}
					if (!(await valid())) {
						await context.showMessage(
							tr('Vehicle control unavailable', 'Fahrzeugsteuerung nicht verfügbar'),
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
								{ value: true, text: tr('Yes', 'Ja') },
								{ value: false, text: tr('No', 'Nein') },
							]
						: undefined;
			indicators.push({
				id: field,
				icon,
				value: { stateId: entry.id },
				showValue: true,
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
				label: tr('Outdated battery value', 'Akkuwert veraltet'),
				tooltip: tr('Outdated battery value', 'Akkuwert veraltet'),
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
