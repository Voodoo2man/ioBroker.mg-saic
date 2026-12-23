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
	accessCommandsSupported?: boolean;
}

/** Fixed allowlist: never let the GUI submit an arbitrary ioBroker state ID. */
const READ_FIELDS = [
	'status.energy.stateOfCharge',
	'status.energy.stateOfChargeStale',
	'status.energy.fuelRangeElec',
	'status.energy.fuelRange',
	'status.charging.session.realtimePower',
	'status.charging.session.bmsChrgSts',
	'status.climate.climateMode',
	'status.climate.interiorTemperature',
	'status.climate.exteriorTemperature',
	'status.climate.frontLeftSeatHeatLevel',
	'status.climate.frontRightSeatHeatLevel',
	'status.climate.secondRowLeftSeatHeatLevel',
	'status.climate.secondRowRightSeatHeatLevel',
	'status.climate.steeringHeatLevel',
	'status.charging.session.batteryHeatingActive',
	'status.access.ventilationRequested',
	'status.access.lockStatus',
	'status.access.bootStatus',
	'status.tires.tyrePressureLow',
	'polling.vehicleState',
	'commands.lastCommand',
	'commands.lastCommandSucceeded',
] as const;
const EDIT_FIELDS = [
	'commands.climate.climateTemperature',
	'commands.climate.climateMode',
	'commands.climate.airConditioning',
	'commands.climate.frontDefrostSwitch',
	'commands.heating.rearDefrostSwitch',
	'commands.heating.steeringHeatSwitch',
	// Legacy per-seat level requests can reset the opposite seat; use the model-aware switches instead.
	'commands.heating.frontLeftSeatSwitch',
	'commands.heating.frontRightSeatSwitch',
	'commands.heating.rearLeftSeatSwitch',
	'commands.heating.rearRightSeatSwitch',
	'commands.charging.chargeTargetSoc',
	'commands.charging.chargingCurrentLimit',
] as const;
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
const BUTTON_FIELDS: ReadonlyArray<{ path: string; gate?: string }> = [
	...['climateStart', 'climateStop', 'climateTemperatureApply', 'frontDefrost'].map(x => ({
		path: `commands.climate.${x}`,
	})),
	...['rearWindowHeatStart', 'rearWindowHeatStop', 'batteryHeatStart', 'batteryHeatStop'].map(x => ({
		path: `commands.heating.${x}`,
	})),
	...['chargingStart', 'chargingStop', 'chargingSettingsApply', 'chargingPortLock', 'chargingPortUnlock'].map(x => ({
		path: `commands.charging.${x}`,
	})),
	...['lock', 'unlock', 'openBoot'].map(x => ({ path: `commands.access.${x}` })),
	...['ventilateWindows', 'openWindows', 'closeWindows'].map(x => ({
		path: `commands.access.${x}`,
		gate: 'commands.access.windowControlEnabled',
	})),
	{ path: 'commands.access.closeBoot', gate: 'commands.access.powerTailgateEnabled' },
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
		for (const suffix of READ_FIELDS) {
			const entry = objects.get(suffix.toLowerCase());
			if (!entry || !entry.object.common.read) {
				continue;
			}
			controls.push({
				id: suffix,
				type: 'info',
				label: entry.object.common.name,
				unit: entry.object.common.unit,
				stateId: entry.id,
			});
		}
		for (const suffix of EDIT_FIELDS) {
			const entry = objects.get(suffix.toLowerCase());
			if (
				!entry ||
				!entry.object.common.write ||
				!entry.object.common.read ||
				!(await this.currentClimateCapability(id, suffix, entry.object))
			) {
				continue;
			}
			const common = entry.object.common;
			const options =
				typeof common.states === 'object' && !Array.isArray(common.states)
					? Object.entries(common.states).map(([key, label]) => ({
							label,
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
				label: common.name,
				unit: common.unit,
				min: common.min,
				max: common.max,
				step: common.step,
				options,
				needsConnection: true,
				// For writable controls, getStateHandler and handler are the only access paths.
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
		for (const { path, gate } of BUTTON_FIELDS) {
			const entry = objects.get(path.toLowerCase());
			if (
				!entry ||
				entry.object.common.type !== 'boolean' ||
				!entry.object.common.write ||
				!(await this.gateEnabled(id, gate))
			) {
				continue;
			}
			// A server-side confirmation cannot be bypassed by ignoring a frontend-only flag.
			actions.push({
				id: path,
				title: entry.object.common.name,
				variant: 'outlined',
				description: entry.object.common.name,
				needsConnection: true,
				handler: async (deviceId, context) => {
					if (
						deviceId !== id ||
						!(await this.commandObject(id, path)) ||
						!(await this.gateEnabled(id, gate))
					) {
						await context.showMessage({
							en: 'Vehicle control unavailable',
							de: 'Fahrzeugsteuerung nicht verfügbar',
						});
						return { refresh: 'devices' };
					}
					if (
						!(await context.showConfirmation({
							en: `Send vehicle command: ${typeof entry.object.common.name === 'string' ? entry.object.common.name : entry.object.common.name.en}?`,
							de: `Fahrzeugbefehl senden: ${typeof entry.object.common.name === 'string' ? entry.object.common.name : (entry.object.common.name.de ?? entry.object.common.name.en)}?`,
						}))
					) {
						return { refresh: 'none' };
					}
					// Recheck after the dialog: availability/permissions may have changed.
					const current = await this.commandObject(id, path);
					if (
						current?.common.type !== 'boolean' ||
						current.common.role !== 'button' ||
						!(await this.gateEnabled(id, gate))
					) {
						await context.showMessage({
							en: 'Vehicle control unavailable',
							de: 'Fahrzeugsteuerung nicht verfügbar',
						});
						return { refresh: 'devices' };
					}
					await this.adapter.setStateAsync(prefix + path, { val: true, ack: false });
					return { refresh: 'none' };
				},
			});
		}
		const indicators: NonNullable<DeviceInfo<string>['indicators']> = [];
		for (const [field, icon] of [
			['status.energy.stateOfCharge', 'battery'],
			['status.energy.fuelRangeElec', 'fa-road'],
			['status.charging.session.realtimePower', 'batteryCharging'],
			['polling.vehicleState', 'info'],
		] as const) {
			const entry = objects.get(field.toLowerCase());
			if (entry?.object.common.read) {
				indicators.push({
					id: field,
					icon,
					value: { stateId: entry.id },
					showValue: true,
					unit: entry.object.common.unit,
					tooltip: entry.object.common.name,
				});
			}
		}
		const stale = objects.get('status.energy.stateofchargestale');
		if (stale?.object.common.read) {
			indicators.push({
				id: 'socStale',
				icon: 'batteryAlert',
				color: 'warning',
				value: { stateId: stale.id },
				tooltip: stale.object.common.name,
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
			controls,
			actions,
		};
	}
}
