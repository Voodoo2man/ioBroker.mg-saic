import { expect } from 'chai';
import type { AdapterInstance } from '@iobroker/adapter-core';
import type { ActionContext, DeviceInfo, DeviceLoadContext } from '@iobroker/dm-utils';
import { MgDeviceManagement, validDeviceControlValue } from './mg-device-management';

class TestManager extends MgDeviceManagement {
	public info(id: string): Promise<DeviceInfo<string>> {
		return this.getDeviceInfo(id);
	}
	public listForTest(context: DeviceLoadContext<string>): Promise<void> {
		return this.loadDevices(context);
	}
}

const root = 'vehicles.ID.';
const namespace = 'mg-saic.0';
function state(val: ioBroker.StateValue, ack = true): ioBroker.State {
	return { val, ack, ts: 1, lc: 1, from: '' };
}
function harness(): {
	dm: TestManager;
	add: (suffix: string, common: Partial<ioBroker.StateCommon>, val: ioBroker.StateValue) => void;
	values: Map<string, ioBroker.State>;
	writes: Array<[string, unknown]>;
	objects: Map<string, ioBroker.StateObject>;
	vehicles: Array<{ id: string; name: string; accessCommandsSupported: boolean; series?: string }>;
	setAvailable: (value: boolean) => void;
} {
	const objects = new Map<string, ioBroker.StateObject>();
	const values = new Map<string, ioBroker.State>([['info.connection', state(true)]]);
	const writes: Array<[string, unknown]> = [];
	let available = true;
	const vehicles = [{ id: 'ID', name: 'Test vehicle', accessCommandsSupported: true, series: 'EH32' }];
	const add = (suffix: string, common: Partial<ioBroker.StateCommon>, val: ioBroker.StateValue): void => {
		const id = root + suffix;
		objects.set(id, {
			_id: `${namespace}.${id}`,
			type: 'state',
			common: { name: suffix, type: 'boolean', role: 'button', read: true, write: true, ...common },
			native: {},
		});
		values.set(id, state(val));
	};
	const fake = {
		namespace,
		on: () => undefined,
		getObjectAsync: (id: string) => Promise.resolve(objects.get(id)),
		getStateAsync: (id: string) => Promise.resolve(values.get(id)),
		getObjectListAsync: () =>
			Promise.resolve({ rows: [...objects.values()].map(value => ({ id: value._id, value })) }),
		setStateAsync: (id: string, value: { val: ioBroker.StateValue; ack: boolean }) => {
			writes.push([id, value]);
			values.set(id, state(value.val, value.ack));
			return Promise.resolve();
		},
	} as unknown as AdapterInstance;
	const dm = new TestManager(
		fake,
		() => vehicles,
		() => available,
	);
	const setAvailable = (value: boolean): void => {
		available = value;
	};
	return { dm, add, values, writes, objects, vehicles, setAvailable };
}
function dialog(accept: boolean, change?: () => void): ActionContext {
	return {
		showConfirmation: () => {
			change?.();
			return Promise.resolve(accept);
		},
		showMessage: () => Promise.resolve(),
	} as unknown as ActionContext;
}

describe('MG-SAIC Device Manager', () => {
	it('lists only current vehicles and allowlisted existing telemetry (including stale flag), without sending any command', async () => {
		const { dm, add, writes } = harness();
		add('status.energy.stateOfCharge', { type: 'number', write: false, role: 'value.battery' }, 72);
		add('status.energy.stateOfChargeStale', { write: false, role: 'indicator' }, false);
		add('accessToken', { type: 'string', write: false }, 'secret');
		const devices: DeviceInfo<string>[] = [];
		let count = 0;
		await dm.listForTest({
			setTotalDevices: n => {
				count = n;
			},
			addDevice: d => devices.push(d),
		});
		expect(count).to.equal(1);
		expect(devices[0].name).to.equal('Test vehicle');
		expect(devices[0].controls?.filter(c => c.type !== 'group').map(c => c.id)).to.deep.equal([
			'status.energy.stateOfCharge',
			'status.energy.stateOfChargeStale',
		]);
		expect(JSON.stringify(devices)).not.to.include('secret');
		expect(writes).to.deep.equal([]);
		expect((await dm.info('missing')).status).to.equal('disconnected');
	});

	it('requires the real backend confirmation and validates the device and gate again after the dialog', async () => {
		const { dm, add, writes, values, vehicles } = harness();
		add('commands.access.closeBoot', {}, false);
		add('commands.access.powerTailgateEnabled', { role: 'switch' }, false);
		expect((await dm.info('ID')).actions).to.have.length(0);
		values.set(`${root}commands.access.powerTailgateEnabled`, state(true));
		vehicles[0].accessCommandsSupported = false;
		expect((await dm.info('ID')).actions).to.have.length(0);
		vehicles[0].accessCommandsSupported = true;
		const action = (await dm.info('ID')).actions?.[0];
		expect(action?.id).to.equal('commands.access.closeBoot');
		expect(action?.inputBefore).to.equal(undefined);
		expect(action?.icon).to.match(/^data:image\/svg\+xml;base64,/);
		expect(action?.description).to.include({ de: 'Kofferraum schließen' });
		if (!action || !('handler' in action) || !action.handler) {
			throw new Error('Missing handler');
		}
		await action.handler('ID', dialog(false));
		await action.handler('ID', dialog(true), { value: 'commands.access.invalid' });
		await action.handler('ID', dialog(true), { value: '' });
		await action.handler('unrelated', dialog(true));
		await action.handler(
			'ID',
			dialog(true, () => {
				vehicles[0].accessCommandsSupported = false;
			}),
		);
		vehicles[0].accessCommandsSupported = true;
		await action.handler(
			'ID',
			dialog(true, () => values.set(`${root}commands.access.powerTailgateEnabled`, state(false))),
		);
		expect(writes).to.deep.equal([]);
		values.set(`${root}commands.access.powerTailgateEnabled`, state(true));
		await action.handler('ID', dialog(true));
		expect(writes).to.deep.equal([[`${root}commands.access.closeBoot`, { val: true, ack: false }]]);
	});

	it('writes only validated settings as unacknowledged values and rejects removed objects or disconnected vehicles', async () => {
		const { dm, add, writes, objects, values } = harness();
		add(
			'commands.charging.chargeTargetSoc',
			{
				type: 'number',
				role: 'level',
				min: 40,
				max: 100,
				step: 10,
				states: { 40: '40%', 80: '80%', 100: '100%' },
			},
			80,
		);
		const control = (await dm.info('ID')).controls?.find(c => c.type !== 'group');
		if (!control?.handler) {
			throw new Error('Missing handler');
		}
		const context = {} as Parameters<typeof control.handler>[3];
		await control.handler('ID', control.id, 81, context);
		await control.handler('other', control.id, 100, context);
		await control.handler('ID', 'arbitrary', 100, context);
		expect(writes).to.have.length(0);
		await control.handler('ID', control.id, 100, context);
		expect(writes).to.deep.equal([[`${root}commands.charging.chargeTargetSoc`, { val: 100, ack: false }]]);
		values.set('info.connection', state(false));
		await control.handler('ID', control.id, 40, context);
		values.set('info.connection', state(true));
		objects.delete(`${root}commands.charging.chargeTargetSoc`);
		await control.handler('ID', control.id, 40, context);
		expect(writes).to.have.length(1);
	});

	it('hides unsupported or stale climate capability and rechecks capability before writes', async () => {
		const { dm, add, objects, values, writes } = harness();
		const suffix = 'commands.heating.rearDefrostSwitch';
		add(suffix, { role: 'switch' }, false);
		expect((await dm.info('ID')).controls).to.have.length(0);
		objects.get(root + suffix)!.native.climateCapability = true;
		expect((await dm.info('ID')).controls).to.have.length(0);
		values.set(root + suffix, { ...state(false), ts: Date.now() });
		const control = (await dm.info('ID')).controls?.find(c => c.type !== 'group');
		expect(control?.stateId).to.equal(`${namespace}.${root}${suffix}`);
		if (!control?.handler) {
			throw new Error('Missing handler');
		}
		const context = {} as Parameters<typeof control.handler>[3];
		values.set(root + suffix, { ...state(null), ts: Date.now() });
		await control.handler('ID', suffix, true, context);
		expect(writes).to.have.length(0);
		expect((await dm.info('ID')).controls).to.have.length(0);
	});

	it('shows reported front seat levels without exposing legacy paired seat writes', async () => {
		const { dm, add, writes } = harness();
		add('commands.heating.driverSeatHeatLevel', { type: 'number', role: 'level', min: 0, max: 3 }, 2);
		add('commands.heating.passengerSeatHeatLevel', { type: 'number', role: 'level', min: 0, max: 3 }, 1);
		add('status.climate.frontLeftSeatHeatLevel', { type: 'number', role: 'value', write: false }, 2);
		const controls = (await dm.info('ID')).controls ?? [];
		expect(controls.filter(control => control.type !== 'group').map(control => control.id)).to.deep.equal([
			'status.climate.frontLeftSeatHeatLevel',
		]);
		expect(writes).to.deep.equal([]);
	});

	it('groups important controls, uses compact access icon buttons, and gives card indicators native visibility choices', async () => {
		const { dm, add, writes } = harness();
		add('status.energy.stateOfCharge', { type: 'number', write: false, unit: '%' }, 82);
		add('status.energy.fuelRangeElec', { type: 'number', write: false, unit: 'km' }, 216);
		add('status.energy.fuelRange', { type: 'number', write: false, unit: 'km' }, 216);
		add('status.climate.interiorTemperature', { type: 'number', write: false, unit: '°C' }, null);
		add('status.access.lockStatus', { write: false }, false);
		add('polling.vehicleState', { type: 'string', write: false }, 'parked');
		add('commands.charging.chargingStart', {}, false);
		add('commands.charging.chargingStop', {}, false);
		add('commands.access.lock', {}, false);
		add('commands.access.unlock', {}, false);
		const result = await dm.info('ID');
		expect(result.actions?.map(a => a.id)).to.deep.equal(['commands.access.lock', 'commands.access.unlock']);
		expect(
			result.actions?.every(a => a.icon?.startsWith('data:image/svg+xml;base64,') && !a.title && !a.inputBefore),
		).to.equal(true);
		expect(new Set(result.actions?.map(a => a.icon)).size).to.equal(2);
		expect(result.controls?.filter(c => c.type === 'group').map(c => c.id)).to.deep.equal([
			'climate',
			'charging',
			'vehicle',
		]);
		expect(result.controls?.find(c => c.id === 'commands.charging.chargingStart')?.type).to.equal('button');
		expect(result.controls?.find(c => c.id === 'status.energy.fuelRange')).to.equal(undefined);
		expect(result.controls?.find(c => c.id === 'status.climate.interiorTemperature')?.state?.val).to.equal('—');
		expect(result.controls?.find(c => c.id === 'polling.vehicleState')?.state?.val).to.equal('Parked');
		expect(result.controls?.find(c => c.id === 'status.access.lockStatus')?.textFalse).to.include({
			en: 'No',
			de: 'Nein',
		});
		expect(result.indicators?.find(i => i.id === 'status.energy.fuelRangeElec')).to.include({
			configurable: true,
			defaultVisible: true,
			icon: 'lines',
		});
		expect(result.indicators?.find(i => i.id === 'status.climate.interiorTemperature')).to.include({
			configurable: true,
			defaultVisible: false,
		});
		expect(writes).to.deep.equal([]);
		const start = result.controls?.find(c => c.id === 'commands.charging.chargingStart');
		if (!start?.handler) {
			throw new Error('Missing start button');
		}
		const ctx = {} as Parameters<typeof start.handler>[3];
		await start.handler('ID', start.id, false, ctx);
		expect(writes).to.deep.equal([]);
		await start.handler('ID', start.id, true, ctx);
		expect(writes).to.deep.equal([[root + start.id, { val: true, ack: false }]]);
	});

	it('preserves actual state casing and displays mode and boolean meanings without inventing unknown values', async () => {
		const { dm, add, values } = harness();
		add('status.climate.InteriorTemperature', { type: 'number', write: false }, 21);
		add('status.climate.climateMode', { type: 'string', write: false }, 'defrost');
		add('status.access.lockStatus', { write: false }, false);
		add('status.tires.tyrePressureLow', { write: false }, null);
		const info = await dm.info('ID');
		expect(info.controls?.find(c => c.id === 'status.climate.interiorTemperature')?.state?.val).to.equal(21);
		expect(info.controls?.find(c => c.id === 'status.climate.climateMode')?.state?.val).to.equal('Defrost');
		expect(info.controls?.find(c => c.id === 'status.tires.tyrePressureLow')?.state?.val).to.equal('—');
		const lock = info.indicators?.find(i => i.id === 'status.access.lockStatus');
		expect(lock?.levels?.find(l => l.value === false)?.text).to.include({ en: 'Unlocked', de: 'Entriegelt' });
		expect(Object.keys(lock?.levels?.[0]?.text ?? {})).to.have.length(11);
		const tyres = info.indicators?.find(i => i.id === 'status.tires.tyrePressureLow');
		expect(tyres?.levels?.find(l => l.value === false)?.text).to.include({ en: 'Pressure OK', de: 'Druck OK' });
		expect(tyres?.text).to.equal('—');
		values.set(`${root}status.climate.climateMode`, state('on_local'));
		expect((await dm.info('ID')).controls?.find(c => c.id === 'status.climate.climateMode')?.state?.val).to.equal(
			'Manual climate',
		);
	});

	it('validates finite values, bools and string enums without coercion', () => {
		const common = {
			name: 'mode',
			role: 'level',
			read: true,
			write: true,
			type: 'string',
			states: { off: 'Off', auto: 'Auto' },
		} as ioBroker.StateCommon;
		expect(validDeviceControlValue(common, 'auto')).to.equal(true);
		expect(validDeviceControlValue(common, 'unknown')).to.equal(false);
		expect(validDeviceControlValue(common, null)).to.equal(false);
		expect(validDeviceControlValue({ ...common, write: false }, 'off')).to.equal(false);
		expect(validDeviceControlValue({ ...common, type: 'number', states: undefined }, Infinity)).to.equal(false);
	});
});
