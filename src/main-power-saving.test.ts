import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire, Module } from 'node:module';
import { expect } from 'chai';
import { LoginHealth, SaicLoginRejectedError } from './login-health';
import { normalizeConfig, type NormalizedMgSaicConfig, type PollingMode } from './config';
import type { PowerSavingPollingCoordinator, PowerSavingPollingSettings } from './power-saving-polling';
import {
	SaicHttpError,
	SaicVehicleStatusPolicyError,
	type SaicApiClient,
	type SaicChargingStatus,
	type SaicLoginOptions,
	type SaicVehicle,
	type SaicVehicleStatus,
	type VehicleStatusRequestOptions,
} from './saic-client';

class MockAdapterCore extends EventEmitter {
	public readonly log = {
		debug: (_message: string): void => undefined,
		warn: (_message: string): void => undefined,
		info: (_message: string): void => undefined,
		error: (_message: string): void => undefined,
	};

	public setTimeout(callback: () => void, milliseconds: number): ReturnType<typeof setTimeout> {
		return setTimeout(callback, milliseconds);
	}

	public clearTimeout(timer: ReturnType<typeof setTimeout>): void {
		clearTimeout(timer);
	}
}

const testRequire = createRequire(__filename);
const adapterCorePath = testRequire.resolve('@iobroker/adapter-core');
const mainPath = testRequire.resolve('./main');
const previousAdapterCoreModule = require.cache[adapterCorePath];
const adapterCoreModule = new Module(adapterCorePath);
adapterCoreModule.filename = adapterCorePath;
adapterCoreModule.loaded = true;
adapterCoreModule.exports = { Adapter: MockAdapterCore };
require.cache[adapterCorePath] = adapterCoreModule;
const createAdapter = testRequire('./main') as (options?: Record<string, unknown>) => unknown;
if (previousAdapterCoreModule) {
	require.cache[adapterCorePath] = previousAdapterCoreModule;
} else {
	delete require.cache[adapterCorePath];
}

const loginOptions: SaicLoginOptions = {
	baseUrl: 'https://gateway-mg-eu.soimt.com/api.app/v1/',
	regionCode: 'eu',
	tenantId: '459771',
	accountType: 'email',
	accountIdentifier: 'test@example.com',
	password: 'test-password',
};
const cachedStatus: SaicVehicleStatus = { basicVehicleStatus: { lockStatus: 1 } };
const liveStatus: SaicVehicleStatus = { basicVehicleStatus: { lockStatus: 1 } };
const chargingStatus: SaicChargingStatus = { chrgMgmtData: {}, rvsChargeStatus: {} };

interface PowerSavingAdapterHarness {
	log: { info: (message: string) => void; warn: (message: string) => void };
	refreshPowerSavingVehicleStatuses(): Promise<void>;
	refreshVehicleStatuses(): Promise<void>;
	markPersistedSocStale(): Promise<void>;
	writePendingSettingEditsFile(value: string): Promise<void>;
	applyPollingRuntimeState(id: string, value: unknown): Promise<boolean>;
	initializePollingRuntime(): Promise<void>;
	createVehiclePollingObjects(vin: string): Promise<void>;
	client: SaicApiClient;
	loginOptions: SaicLoginOptions;
	accessToken: string;
	accessTokenExpiresAt: number;
	effectivePollingConfig: NormalizedMgSaicConfig;
	nativePollingConfig: NormalizedMgSaicConfig;
	nativePollingMode: PollingMode;
	pollingOverrides: Record<string, unknown>;
	runtimeLanguage: string;
	vehicles: SaicVehicle[];
	vehicleObjectIds: Map<string, string>;
	manualRefreshPending: boolean;
	pollingGeneration: number;
	pendingCommandRefreshVins: Set<string>;
	pollingCoordinator: PowerSavingPollingCoordinator;
	restorePollingCounters: () => Promise<void>;
	updateVehiclePollingDiagnostics: (...args: unknown[]) => Promise<void>;
	createVehicleStatusObjects: (...args: unknown[]) => Promise<void>;
	createCanonicalVehicleStatusObjects: (...args: unknown[]) => Promise<void>;
	createVehicleChargingObjects: (...args: unknown[]) => Promise<void>;
	ensureBatteryCapacityStates: (vehicle: SaicVehicle) => Promise<void>;
	markStateOfChargeUnavailable: (vin: string) => Promise<void>;
	beginSocCycle: (vin: string) => Promise<void>;
	pollingSettings: () => PowerSavingPollingSettings;
	handleBatteryCapacityOverride: (vin: string, state: ioBroker.State) => Promise<void>;
	onStateChange: (id: string, state: ioBroker.State | null | undefined) => void;
	reconcileBatteryCapacity: (vin: string) => Promise<void>;
	batteryRawValues: Map<string, unknown>;
	batterySocValues: Map<string, unknown>;
	batteryWork: Map<string, Promise<void>>;
	canAcceptPowerSavingStatus: (...args: unknown[]) => boolean;
	recordPollingError: (...args: unknown[]) => Promise<void>;
	setState: (...args: unknown[]) => Promise<void>;
	authenticate: () => Promise<void>;
	triggerRefresh: () => void;
	scheduleNextPoll: () => void;
}

function createHarness(
	vehicleVins: string[],
	options: {
		manualRefresh?: boolean;
		initiallyActive?: boolean;
		bumpGenerationOnRestore?: number;
		cacheUnauthorizedResponses?: number;
		pollingMode?: PollingMode;
		runtimeLanguage?: string;
		storedRuntimeOverrides?: string;
		initialLastEventPoll?: unknown;
		cacheStatus?: SaicVehicleStatus;
	} = {},
): {
	adapter: PowerSavingAdapterHarness;
	calls: { cache: number; charging: number; live: number };
	authCalls: { count: number };
	runtimeStates: Map<string, { val: unknown; ack: boolean }>;
	runtimeObjects: Map<string, Record<string, unknown>>;
	runtimeCalls: { initializePowerSaving: number; schedule: number };
} {
	const adapter = createAdapter() as PowerSavingAdapterHarness;
	const calls = { cache: 0, charging: 0, live: 0 };
	const authCalls = { count: 0 };
	const runtimeStates = new Map<string, { val: unknown; ack: boolean }>();
	const runtimeObjects = new Map<string, Record<string, unknown>>();
	const runtimeCalls = { initializePowerSaving: 0, schedule: 0 };
	if (options.storedRuntimeOverrides) {
		runtimeStates.set('polling.internal.runtimeOverrides', { val: options.storedRuntimeOverrides, ack: true });
	}
	if (options.initialLastEventPoll !== undefined) {
		runtimeStates.set('polling.lastEventPoll', { val: options.initialLastEventPoll, ack: true });
	}
	let restoreCount = 0;
	let cacheResponse = options.cacheStatus ?? cachedStatus;
	const client = {
		getCachedVehicleStatus: () => {
			calls.cache += 1;
			if (calls.cache <= (options.cacheUnauthorizedResponses ?? 0)) {
				return Promise.reject(new SaicHttpError('Unauthorized', 401));
			}
			return Promise.resolve(cacheResponse);
		},
		getVehicleChargingStatus: () => {
			calls.charging += 1;
			return Promise.resolve(chargingStatus);
		},
		getVehicleStatus: async (
			_requestOptions: SaicLoginOptions,
			_token: string,
			_vin: string,
			_signal?: AbortSignal,
			requestOptions?: VehicleStatusRequestOptions,
		) => {
			if (requestOptions?.canStartAttempt && !requestOptions.canStartAttempt()) {
				throw new SaicVehicleStatusPolicyError();
			}
			await requestOptions?.onAttempt?.(1);
			if (requestOptions?.canStartAttempt && !requestOptions.canStartAttempt()) {
				throw new SaicVehicleStatusPolicyError();
			}
			requestOptions?.onAttemptStarted?.(1);
			calls.live += 1;
			return liveStatus;
		},
	} as unknown as SaicApiClient;
	const nativePollingMode = options.pollingMode ?? 'powerSaving';
	const nativePollingConfig = normalizeConfig({
		pollingMode: nativePollingMode,
		region: 'EU',
		accountType: 'email',
		credentialId: 'test-credential',
	});
	const setRuntimeState = (id: string, value: unknown, ack?: boolean): Promise<void> => {
		const state =
			value !== null && typeof value === 'object' && 'val' in value
				? (value as { val: unknown; ack?: boolean })
				: { val: value, ack };
		runtimeStates.set(id, { val: state.val, ack: state.ack === true });
		return Promise.resolve();
	};
	const mergeRuntimeObject = (id: string, value: unknown): void => {
		const current = runtimeObjects.get(id) ?? {};
		const update = value as Record<string, unknown>;
		const currentCommon = current.common as Record<string, unknown> | undefined;
		const updateCommon = update.common as Record<string, unknown> | undefined;
		runtimeObjects.set(id, {
			...current,
			...update,
			...(currentCommon || updateCommon ? { common: { ...currentCommon, ...updateCommon } } : {}),
		});
	};
	Object.assign(adapter, {
		client,
		namespace: 'mg-saic.0',
		loginOptions,
		accessToken: 'test-access-token',
		accessTokenExpiresAt: Number.POSITIVE_INFINITY,
		pollingOverrides: {},
		nativePollingMode,
		nativePollingConfig,
		effectivePollingConfig: nativePollingConfig,
		runtimeLanguage: options.runtimeLanguage ?? 'en',
		vehicles: vehicleVins.map(vin => ({ vin })),
		manualRefreshPending: options.manualRefresh ?? false,
		pollingGeneration: 0,
		pendingCommandRefreshVins: new Set<string>(),
		restorePollingCounters: () => {
			restoreCount += 1;
			if (restoreCount === options.bumpGenerationOnRestore) {
				adapter.pollingGeneration += 1;
			}
			return Promise.resolve();
		},
		updateVehiclePollingDiagnostics: () => Promise.resolve(),
		createCanonicalVehicleStatusObjects: () => Promise.resolve(),
		createVehicleChargingObjects: () => Promise.resolve(),
		canAcceptPowerSavingStatus: () => true,
		recordPollingError: () => Promise.resolve(),
		setState: () => Promise.resolve(),
		getObjectListAsync: () =>
			Promise.resolve({
				rows: [...runtimeObjects.entries()].map(([id, value]) => ({ id: `mg-saic.0.${id}`, value })),
			}),
		setStateAsync: setRuntimeState,
		getStateAsync: (id: string) => Promise.resolve(runtimeStates.get(id) ?? null),
		setObjectNotExistsAsync: (id: string, value: unknown) => {
			if (!runtimeObjects.has(id)) {
				runtimeObjects.set(id, value as Record<string, unknown>);
			}
			return Promise.resolve();
		},
		extendObjectAsync: (id: string, value: unknown) => {
			mergeRuntimeObject(id, value);
			return Promise.resolve();
		},
		setObjectAsync: (id: string, value: unknown) => {
			runtimeObjects.set(id, value as Record<string, unknown>);
			return Promise.resolve();
		},
		getObjectAsync: (id: string) => Promise.resolve(runtimeObjects.get(id) ?? null),
		delObjectAsync: (id: string) => {
			runtimeObjects.delete(id);
			runtimeStates.delete(id);
			return Promise.resolve();
		},
		subscribeStates: () => undefined,
		initializePowerSavingVehicles: () => {
			runtimeCalls.initializePowerSaving += 1;
			return Promise.resolve();
		},
		authenticate: () => {
			authCalls.count += 1;
			adapter.accessToken = 'refreshed-access-token';
			return Promise.resolve();
		},
		triggerRefresh: () => undefined,
		scheduleNextPoll: () => {
			runtimeCalls.schedule += 1;
		},
	});
	if (options.initiallyActive) {
		const now = Date.now();
		cacheResponse = {
			statusTime: now / 1000,
			basicVehicleStatus: { lockStatus: 1, powerMode: 2 },
		};
		const settings: PowerSavingPollingSettings = {
			cacheIntervalSeconds: 60,
			activeIntervalSeconds: 60,
			afterShutdownIntervalSeconds: 120,
			afterShutdownGraceSeconds: 0,
			parkedIntervalMinutes: 0,
		};
		for (const vehicle of adapter.vehicles) {
			adapter.pollingCoordinator.initialize(vehicle.vin, now - 60_000, settings, now / 1000 - 60);
			adapter.pollingCoordinator.recordCacheStatus(vehicle.vin, cacheResponse, now, settings);
			const progress = adapter.pollingCoordinator.get(vehicle.vin)!;
			progress.nextCacheAt = now - 1;
			progress.nextLiveAt = now;
		}
	}
	return { adapter, calls, authCalls, runtimeStates, runtimeObjects, runtimeCalls };
}

after(() => {
	delete require.cache[mainPath];
});

describe('power-saving refresh orchestration', () => {
	it('re-authenticates once after a cache 401 and retries without starting live work', async () => {
		const { adapter, calls, authCalls } = createHarness(['TEST-VIN-1'], { cacheUnauthorizedResponses: 1 });

		await adapter.refreshPowerSavingVehicleStatuses();

		expect(calls).to.deep.equal({ cache: 2, charging: 0, live: 0 });
		expect(authCalls.count).to.equal(1);
	});

	it('limits cache authentication retry to one request', async () => {
		const { adapter, calls, authCalls } = createHarness(['TEST-VIN-1'], {
			cacheUnauthorizedResponses: Number.POSITIVE_INFINITY,
		});

		await adapter.refreshPowerSavingVehicleStatuses();

		expect(calls).to.deep.equal({ cache: 2, charging: 0, live: 0 });
		expect(authCalls.count).to.equal(1);
	});

	it('keeps multiple unknown vehicles cache-only when parked polling is disabled', async () => {
		const { adapter, calls } = createHarness(['TEST-VIN-1', 'TEST-VIN-2']);

		await adapter.refreshPowerSavingVehicleStatuses();

		expect(calls).to.deep.equal({ cache: 2, charging: 0, live: 0 });
	});

	it('updates SoC from an existing cache-only request without waking the European MG4', async () => {
		const vin = 'TEST-VIN-1';
		const timestamp = Math.floor(Date.now() / 1000) - 10;
		const { adapter, calls, runtimeStates } = createHarness([vin], {
			cacheStatus: { statusTime: timestamp, basicVehicleStatus: { extendedData1: 58, lockStatus: 1 } },
		});
		adapter.vehicles = [{ vin, series: 'EH32MCE S' }];
		const prototype = Object.getPrototypeOf(adapter) as PowerSavingAdapterHarness;
		adapter.createCanonicalVehicleStatusObjects = prototype.createCanonicalVehicleStatusObjects.bind(adapter);
		await adapter.ensureBatteryCapacityStates(adapter.vehicles[0]);
		await adapter.refreshPowerSavingVehicleStatuses();
		const energy = `vehicles.${vin}.status.energy`;
		expect(runtimeStates.get(`${energy}.stateOfCharge`)?.val).to.equal(58);
		expect(runtimeStates.get(`${energy}.stateOfChargeStale`)?.val).to.equal(false);
		expect(calls).to.deep.equal({ cache: 1, charging: 0, live: 0 });
	});

	it('updates tyre warnings through canonical polling and rejects unacknowledged or unsupported access controls', async () => {
		const vin = 'TEST-ACCESS-1';
		const { adapter, runtimeStates, calls } = createHarness([vin]);
		const model = { vin, series: 'MIS3E S' };
		adapter.vehicles = [model];
		const access = adapter as unknown as {
			ensureAccessStates(vehicle: SaicVehicle): Promise<void>;
			executeVehicleCommand(vin: string, command: string): Promise<void>;
			triggerPostCommandRefresh(vin: string): void;
		};
		const root = `vehicles.${vin}`;
		const thresholdId = `${root}.status.tires.tyrePressureLowThreshold`;
		const settingId = `${root}.commands.access.windowControlEnabled`;
		runtimeStates.set(settingId, { val: true, ack: false });
		runtimeStates.set(thresholdId, { val: 99, ack: true });
		await access.ensureAccessStates(model);
		expect(runtimeStates.get(settingId)).to.deep.equal({ val: false, ack: true });
		expect(runtimeStates.get(thresholdId)).to.deep.equal({ val: 2.34, ack: true });
		const prototype = Object.getPrototypeOf(adapter) as PowerSavingAdapterHarness;
		adapter.createCanonicalVehicleStatusObjects = prototype.createCanonicalVehicleStatusObjects.bind(adapter);
		await adapter.createCanonicalVehicleStatusObjects(
			vin,
			{
				statusTime: Math.floor(Date.now() / 1000),
				basicVehicleStatus: { frontLeftTyrePressure: 55, tyrePressureLowThreshold: 9 },
			},
			'cached',
		);
		expect(runtimeStates.get(`${root}.status.tires.tyrePressureLow`)?.val).to.equal(true);
		expect(runtimeStates.get(`${root}.status.tires.tyrePressureLowWheels`)?.val).to.equal(
			'["frontLeftTyrePressure"]',
		);
		expect(runtimeStates.get(thresholdId)?.val).to.equal(2.34);
		let sent = 0;
		adapter.client.sendVehicleCommand = () => {
			sent++;
			return Promise.resolve();
		};
		access.triggerPostCommandRefresh = () => undefined;
		await access.executeVehicleCommand(vin, 'ventilateWindows');
		expect(sent).to.equal(0);
		runtimeStates.set(settingId, { val: true, ack: true });
		await access.executeVehicleCommand(vin, 'ventilateWindows');
		expect(sent).to.equal(1);
		expect(runtimeStates.get(`${root}.status.access.ventilationRequested`)?.val).to.equal(true);
		adapter.vehicles = [{ vin, series: 'EH32' }];
		await access.executeVehicleCommand(vin, 'openWindows');
		expect(sent).to.equal(1);
		expect(calls).to.deep.equal({ cache: 0, charging: 0, live: 0 });
	});

	it('executes a manual full refresh through the mock SAIC client', async () => {
		const { adapter, calls } = createHarness(['TEST-VIN-1'], { manualRefresh: true });

		await adapter.refreshPowerSavingVehicleStatuses();

		expect(calls).to.deep.equal({ cache: 1, charging: 1, live: 1 });
	});

	it('preserves a manual refresh when the mode changes during request preparation', async () => {
		const { adapter, calls } = createHarness(['TEST-VIN-1'], {
			manualRefresh: true,
			bumpGenerationOnRestore: 3,
		});

		await adapter.refreshPowerSavingVehicleStatuses();

		expect(calls).to.deep.equal({ cache: 1, charging: 1, live: 1 });
	});

	it('cancels an automatic request when the mode changes during charging preparation', async () => {
		const { adapter, calls } = createHarness(['TEST-VIN-1'], {
			initiallyActive: true,
			bumpGenerationOnRestore: 2,
		});

		await adapter.refreshPowerSavingVehicleStatuses();

		expect(calls).to.deep.equal({ cache: 1, charging: 0, live: 0 });
	});
});

describe('runtime polling mode selector', () => {
	it('creates a localized writable enum and normalizes the legacy event timestamp', async () => {
		const { adapter, runtimeObjects, runtimeStates } = createHarness([], {
			pollingMode: 'standard',
			runtimeLanguage: 'de',
			initialLastEventPoll: 1_710_000_000_000,
		});
		runtimeObjects.set('polling.lastEventPoll', {
			type: 'state',
			common: { type: 'number', role: 'value.time', read: true, write: false, unit: 'ms' },
			native: {},
		});

		await adapter.initializePollingRuntime();

		const modeCommon = runtimeObjects.get('polling.mode')?.common as Record<string, unknown>;
		expect(modeCommon).to.include({ type: 'string', role: 'text', read: true, write: true });
		expect(modeCommon.states).to.include({
			standard: 'Standard',
			powerSaving: 'Erweitert (manuell)',
			powerSavingLevel1: 'Stufe 1',
			powerSavingLevel5: 'Stufe 5',
		});
		expect(runtimeObjects.has('polling.powerSavingMode')).to.equal(false);
		const lastEventCommon = runtimeObjects.get('polling.lastEventPoll')?.common as Record<string, unknown>;
		expect(lastEventCommon).to.include({ type: 'string', role: 'text', read: true, write: false });
		expect(lastEventCommon).not.to.have.property('unit');
		expect(runtimeStates.get('polling.lastEventPoll')).to.deep.equal({
			val: '2024-03-09T16:00:00.000Z',
			ack: true,
		});

		const withoutTimestamp = createHarness([], { pollingMode: 'standard' });
		await withoutTimestamp.adapter.initializePollingRuntime();
		expect(withoutTimestamp.runtimeStates.get('polling.lastEventPoll')).to.deep.equal({ val: '', ack: true });
	});

	it('removes only the obsolete powerSavingMode state during initialization', async () => {
		const { adapter, runtimeObjects, runtimeStates } = createHarness([], { pollingMode: 'standard' });
		const obsoleteObject = {
			type: 'state',
			common: { type: 'boolean', role: 'switch', read: true, write: true },
			native: {},
		};
		const unrelatedObject = { type: 'state', common: { type: 'string' }, native: {} };
		runtimeObjects.set('polling.powerSavingMode', obsoleteObject);
		runtimeStates.set('polling.powerSavingMode', { val: true, ack: true });
		runtimeObjects.set('polling.userCustom', unrelatedObject);
		runtimeStates.set('polling.userCustom', { val: 'preserve me', ack: true });

		await adapter.initializePollingRuntime();

		expect(runtimeObjects.has('polling.powerSavingMode')).to.equal(false);
		expect(runtimeStates.has('polling.powerSavingMode')).to.equal(false);
		expect(runtimeObjects.get('polling.userCustom')).to.equal(unrelatedObject);
		expect(runtimeStates.get('polling.userCustom')).to.deep.equal({ val: 'preserve me', ack: true });
	});

	it('applies and persists complete fixed profiles, including their event and command flags', async () => {
		const { adapter, runtimeStates, runtimeCalls } = createHarness([], { pollingMode: 'standard' });

		expect(await adapter.applyPollingRuntimeState('mode', 'powerSavingLevel5')).to.equal(true);

		expect(adapter.effectivePollingConfig).to.include({
			pollingMode: 'powerSaving',
			powerSavingCacheIntervalSeconds: 60,
			powerSavingActiveIntervalSeconds: 60,
			powerSavingAfterShutdownIntervalSeconds: 60,
			powerSavingAfterShutdownGraceSeconds: 600,
			powerSavingParkedIntervalMinutes: 60,
			powerSavingMaxLiveAttempts: 2,
			powerSavingEventsEnabled: false,
			powerSavingEventIntervalSeconds: 60,
			powerSavingRefreshAfterCommand: true,
		});
		expect(runtimeStates.get('polling.mode')).to.deep.equal({ val: 'powerSavingLevel5', ack: true });
		expect(runtimeStates.get('polling.cacheInterval')).to.deep.equal({ val: 60, ack: true });
		expect(runtimeStates.get('polling.activeInterval')).to.deep.equal({ val: 60, ack: true });
		expect(runtimeStates.get('polling.afterShutdownInterval')).to.deep.equal({ val: 60, ack: true });
		expect(runtimeStates.get('polling.afterShutdownGrace')).to.deep.equal({ val: 600, ack: true });
		expect(runtimeStates.get('polling.parkedInterval')).to.deep.equal({ val: 60, ack: true });
		expect(runtimeStates.get('polling.maxLiveAttempts')).to.deep.equal({ val: 2, ack: true });
		expect(runtimeStates.get('polling.eventsEnabled')).to.deep.equal({ val: false, ack: true });
		expect(runtimeStates.get('polling.eventInterval')).to.deep.equal({ val: 60, ack: true });
		expect(runtimeStates.get('polling.refreshAfterCommand')).to.deep.equal({ val: true, ack: true });
		expect(runtimeCalls.initializePowerSaving).to.equal(1);
		expect(runtimeCalls.schedule).to.equal(1);
		const persisted = JSON.parse(runtimeStates.get('polling.internal.runtimeOverrides')!.val as string) as {
			overrides: Record<string, unknown>;
		};
		expect(persisted.overrides).to.deep.equal({ pollingMode: 'powerSavingLevel5' });

		const restarted = createHarness([], {
			pollingMode: 'standard',
			storedRuntimeOverrides: runtimeStates.get('polling.internal.runtimeOverrides')!.val as string,
		});
		await restarted.adapter.initializePollingRuntime();
		expect(restarted.runtimeStates.get('polling.mode')).to.deep.equal({ val: 'powerSavingLevel5', ack: true });
		expect(restarted.runtimeStates.get('polling.activeInterval')).to.deep.equal({ val: 60, ack: true });
		expect(restarted.runtimeStates.get('polling.eventsEnabled')).to.deep.equal({ val: false, ack: true });
	});

	it('switches fixed profiles to Advanced when a setting is edited and preserves the other profile values', async () => {
		const { adapter, runtimeStates } = createHarness([], { pollingMode: 'standard' });

		expect(await adapter.applyPollingRuntimeState('mode', 'powerSavingLevel4')).to.equal(true);
		expect(await adapter.applyPollingRuntimeState('activeInterval', 90)).to.equal(true);

		expect(adapter.effectivePollingConfig).to.include({
			pollingMode: 'powerSaving',
			powerSavingCacheIntervalSeconds: 60,
			powerSavingActiveIntervalSeconds: 90,
			powerSavingParkedIntervalMinutes: 1440,
			powerSavingEventsEnabled: false,
			powerSavingRefreshAfterCommand: true,
		});
		expect(runtimeStates.get('polling.mode')).to.deep.equal({ val: 'powerSaving', ack: true });
	});

	it('keeps Standard selected when an inactive power-saving setting is edited', async () => {
		const { adapter, runtimeStates } = createHarness([], { pollingMode: 'standard' });

		expect(await adapter.applyPollingRuntimeState('cacheInterval', 120)).to.equal(true);

		expect(adapter.effectivePollingConfig?.pollingMode).to.equal('standard');
		expect(adapter.effectivePollingConfig?.powerSavingCacheIntervalSeconds).to.equal(120);
		expect(runtimeStates.get('polling.mode')).to.deep.equal({ val: 'standard', ack: true });
	});

	it('switches between Advanced and Standard without losing the manual settings', async () => {
		const { adapter, runtimeStates } = createHarness([], { pollingMode: 'standard' });
		expect(await adapter.applyPollingRuntimeState('cacheInterval', 120)).to.equal(true);

		expect(await adapter.applyPollingRuntimeState('mode', 'powerSaving')).to.equal(true);
		expect(adapter.effectivePollingConfig).to.include({
			pollingMode: 'powerSaving',
			powerSavingCacheIntervalSeconds: 120,
		});
		expect(runtimeStates.get('polling.mode')).to.deep.equal({ val: 'powerSaving', ack: true });

		expect(await adapter.applyPollingRuntimeState('mode', 'standard')).to.equal(true);
		expect(adapter.effectivePollingConfig).to.include({
			pollingMode: 'standard',
			powerSavingCacheIntervalSeconds: 120,
		});
		expect(runtimeStates.get('polling.mode')).to.deep.equal({ val: 'standard', ack: true });
		expect(runtimeStates.has('polling.powerSavingMode')).to.equal(false);
	});
});

describe('vehicle polling diagnostic timestamps', () => {
	it('omits units from requested timestamps and clears units on existing objects', async () => {
		const { adapter, runtimeObjects } = createHarness([], { pollingMode: 'standard' });
		const rootId = 'vehicles.TEST-VIN-1.polling';
		const unitlessTimestampIds = [
			'stateSince',
			'nextCacheUpdate',
			'nextLiveUpdate',
			'lastCacheUpdate',
			'lastActivity',
			'backoffUntil',
		];
		for (const id of unitlessTimestampIds) {
			runtimeObjects.set(`${rootId}.${id}`, {
				type: 'state',
				common: { name: id, type: 'number', role: 'value.time', read: true, write: false, unit: 'ms' },
				native: {},
			});
		}

		await adapter.createVehiclePollingObjects('TEST-VIN-1');

		for (const id of unitlessTimestampIds) {
			const common = runtimeObjects.get(`${rootId}.${id}`)?.common as Record<string, unknown>;
			expect(common, id).not.to.have.property('unit');
		}
		expect((runtimeObjects.get(`${rootId}.lastLiveUpdate`)?.common as Record<string, unknown>).unit).to.equal('ms');
		expect((runtimeObjects.get(`${rootId}.dataAge`)?.common as Record<string, unknown>).unit).to.equal('s');
	});
});

describe('battery capacity state integration', () => {
	it('creates battery voltage as null when omitted and normalizes it in the correct vehicle namespace', async () => {
		const vin = 'TEST-VIN-1';
		const vehicleObjectId = 'CANONICAL-TEST-VEHICLE';
		const { adapter, runtimeObjects, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [{ vin, series: 'AS33P S' }];
		adapter.vehicleObjectIds.set(vin.toLowerCase(), vehicleObjectId);
		const prototype = Object.getPrototypeOf(adapter) as {
			createVehicleStatusObjects: PowerSavingAdapterHarness['createVehicleStatusObjects'];
			createVehicleChargingObjects: PowerSavingAdapterHarness['createVehicleChargingObjects'];
		};
		adapter.createVehicleStatusObjects = prototype.createVehicleStatusObjects.bind(adapter);
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		const batteryVoltageId = `vehicles.${vehicleObjectId}.status.energy.batteryVoltage`;

		await adapter.createVehicleStatusObjects(vin, { basicVehicleStatus: {} });

		expect(runtimeObjects.has(batteryVoltageId)).to.equal(true);
		expect(runtimeStates.get(batteryVoltageId)).to.deep.equal({ val: null, ack: true });
		expect(runtimeStates.has(`vehicles.${vin}.status.energy.batteryVoltage`)).to.equal(false);

		await adapter.createVehicleStatusObjects(vin, { basicVehicleStatus: { BATTERYVOLTAGE: 142 } });

		expect(runtimeStates.get(batteryVoltageId)).to.deep.equal({ val: 14.2, ack: true });

		await adapter.createVehicleStatusObjects(vin, { basicVehicleStatus: {} });

		expect(runtimeStates.get(batteryVoltageId)).to.deep.equal({ val: null, ack: true });

		await adapter.createVehicleStatusObjects(vin, { basicVehicleStatus: { batteryVoltage: 142 } });

		await adapter.createVehicleChargingObjects(
			vin,
			{ chrgMgmtData: { imcuVehElecRng: 321 }, rvsChargeStatus: {} },
			'AS33P S',
		);

		expect(runtimeStates.get(batteryVoltageId)).to.deep.equal({ val: 14.2, ack: true });
		expect(runtimeStates.get(`vehicles.${vehicleObjectId}.status.energy.fuelRangeElec`)).to.deep.equal({
			val: 321,
			ack: true,
		});
		expect([...runtimeStates.keys()].filter(id => id.endsWith('.batteryVoltage'))).to.deep.equal([
			batteryVoltageId,
		]);
	});

	it('leaves invalid requested charging current readings empty and scales valid MIS3E values', async () => {
		const vin = 'TEST-VIN-1';
		const { adapter, runtimeStates } = createHarness([vin]);
		const prototype = Object.getPrototypeOf(adapter) as {
			createVehicleChargingObjects: PowerSavingAdapterHarness['createVehicleChargingObjects'];
		};
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		const currentId = `vehicles.${vin}.status.charging.session.bmsChrgOtptCrntReq`;

		await adapter.createVehicleChargingObjects(
			vin,
			{
				chrgMgmtData: { bmsChrgOtptCrntReq: 1023 },
				rvsChargeStatus: {},
			},
			'MIS3E',
		);
		expect(runtimeStates.get(currentId)).to.deep.equal({ val: null, ack: true });

		await adapter.createVehicleChargingObjects(
			vin,
			{
				chrgMgmtData: { bmsChrgOtptCrntReq: 1234, bmsChrgOtptCrntReqV: 1 },
				rvsChargeStatus: {},
			},
			'MIS3E',
		);
		expect(runtimeStates.get(currentId)).to.deep.equal({ val: null, ack: true });

		await adapter.createVehicleChargingObjects(
			vin,
			{
				chrgMgmtData: { bmsChrgOtptCrntReq: -1 },
				rvsChargeStatus: {},
			},
			'MIS3E',
		);
		expect(runtimeStates.get(currentId)).to.deep.equal({ val: null, ack: true });

		await adapter.createVehicleChargingObjects(
			vin,
			{
				chrgMgmtData: { bmsChrgOtptCrntReq: 1234, bmsChrgOtptCrntReqV: 0 },
				rvsChargeStatus: {},
			},
			'MIS3E',
		);
		expect(runtimeStates.get(currentId)).to.deep.equal({ val: 61.7, ack: true });
	});

	it('keeps the previous SoC marked stale when the BMS fails, without estimating energy', async () => {
		const vin = 'TEST-VIN-1';
		const vehicle: SaicVehicle = { vin, series: 'MZS3E', bType: '1', modelYear: '2025' };
		const { adapter, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		const prototype = Object.getPrototypeOf(adapter) as {
			createVehicleChargingObjects: PowerSavingAdapterHarness['createVehicleChargingObjects'];
		};
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		await adapter.ensureBatteryCapacityStates(vehicle);
		const chargingId = `vehicles.${vin}.status.charging.session`;
		const energyId = `vehicles.${vin}.status.energy`;
		const statsId = `vehicles.${vin}.status.charging.statistics`;

		await adapter.createVehicleChargingObjects(vin, {
			chrgMgmtData: { bmsPackSOCDsp: 860 },
			rvsChargeStatus: {},
		});
		expect(runtimeStates.get(`${energyId}.stateOfCharge`)).to.deep.equal({ val: 86, ack: true });
		expect(runtimeStates.get(`${energyId}.stateOfChargeSource`)).to.deep.equal({
			val: 'bmsPackSOCDsp',
			ack: true,
		});
		expect(runtimeStates.get(`${chargingId}.bmsPackSOCDspRaw`)).to.deep.equal({ val: 860, ack: true });
		expect(runtimeStates.get(`${statsId}.batteryAvailableEnergy`)).to.deep.equal({ val: 53.41, ack: true });

		await adapter.createVehicleChargingObjects(vin, {
			chrgMgmtData: { bmsPackSOCDsp: 1023, extendedData1: 860 },
			rvsChargeStatus: {},
		});
		expect(runtimeStates.get(`${energyId}.stateOfCharge`)).to.deep.equal({ val: 86, ack: true });
		expect(runtimeStates.get(`${energyId}.stateOfChargeStale`)).to.deep.equal({ val: true, ack: true });
		expect(runtimeStates.get(`${energyId}.stateOfChargeSource`)).to.deep.equal({
			val: 'bmsPackSOCDsp',
			ack: true,
		});
		expect(runtimeStates.get(`${chargingId}.bmsPackSOCDspRaw`)).to.deep.equal({ val: 1023, ack: true });
		expect(runtimeStates.get(`${statsId}.batteryAvailableEnergy`)).to.deep.equal({ val: null, ack: true });

		await adapter.createVehicleChargingObjects(vin, {
			chrgMgmtData: { bmsPackSOCDsp: 0 },
			rvsChargeStatus: {},
		});
		expect(runtimeStates.get(`${energyId}.stateOfCharge`)).to.deep.equal({ val: 0, ack: true });
		expect(runtimeStates.get(`${statsId}.batteryAvailableEnergy`)).to.deep.equal({ val: 0, ack: true });
	});

	it('keeps the previous settings file until a replacement succeeds and cleans temporary files', async () => {
		const directory = await mkdtemp(join(tmpdir(), 'mg-saic-pending-test-'));
		try {
			const { adapter } = createHarness([]);
			const target = join(directory, 'pending.json');
			Object.assign(adapter, { getPendingSettingEditsFilePath: () => target });
			await adapter.writePendingSettingEditsFile('["first"]');
			await adapter.writePendingSettingEditsFile('["second"]');
			expect(await readFile(target, 'utf8')).to.equal('["second"]');
			const blocked = join(directory, 'blocked');
			await mkdir(blocked);
			Object.assign(adapter, { getPendingSettingEditsFilePath: () => blocked });
			let rejected = false;
			try {
				await adapter.writePendingSettingEditsFile('[]');
			} catch {
				rejected = true;
			}
			expect(rejected).to.equal(true);
			expect((await readdir(directory)).sort()).to.deep.equal(['blocked', 'pending.json']);
			expect(await readFile(target, 'utf8')).to.equal('["second"]');
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('reports connection loss when the central credential cannot authenticate', async () => {
		const { adapter } = createHarness([]);
		const prototype = Object.getPrototypeOf(adapter) as PowerSavingAdapterHarness;
		adapter.authenticate = prototype.authenticate.bind(adapter);
		const updates: unknown[][] = [];
		Object.assign(adapter, {
			config: { credentialId: 'test' },
			loginHealth: new LoginHealth(),
			resolveCentralCredential: () => Promise.reject(new Error('credential unavailable')),
			setState: (...args: unknown[]) => {
				updates.push(args);
				return Promise.resolve();
			},
		});
		let rejected = false;
		try {
			await adapter.authenticate();
		} catch {
			rejected = true;
		}
		expect(rejected).to.equal(true);
		expect(adapter.accessTokenExpiresAt).to.equal(0);
		expect(updates).to.deep.equal([['info.connection', false, true]]);
	});

	it('returns health findings using the current login state without authenticating', () => {
		const { adapter } = createHarness([]);
		const loginHealth = new LoginHealth();
		const rejection = new SaicLoginRejectedError(15033);
		loginHealth.finish(loginHealth.begin(), 0, rejection);
		loginHealth.finish(loginHealth.begin(), 60_000, rejection);
		const responses: unknown[] = [];
		Object.assign(adapter, {
			loginHealth,
			sendTo: (_from: string, _command: string, result: unknown) => responses.push(result),
		});
		const target = adapter as unknown as { onMessage: (message: ioBroker.Message) => void; stopping: boolean };
		const message = { from: 'system.adapter.admin.0', command: 'getHealth', callback: {} } as ioBroker.Message;
		target.onMessage(message);
		expect(responses[0]).to.deep.equal(loginHealth.findings());
		loginHealth.finish(loginHealth.begin(), 61_000);
		target.onMessage(message);
		expect(responses[1]).to.deep.equal([]);
	});

	it('uses cached MG4 SoC from the existing standard mileage fallback without extra requests', async () => {
		const vin = 'TEST-VIN-1';
		const timestamp = Math.floor(Date.now() / 1000) - 10;
		const { adapter, calls, runtimeStates } = createHarness([vin], {
			pollingMode: 'standard',
			cacheStatus: { statusTime: timestamp, basicVehicleStatus: { extendedData1: 61, mileage: 7050 } },
		});
		adapter.vehicles = [{ vin, series: 'EH32MCE S' }];
		adapter.pollingCoordinator.initialize(vin, Date.now(), adapter.pollingSettings());
		const prototype = Object.getPrototypeOf(adapter) as PowerSavingAdapterHarness;
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		adapter.createCanonicalVehicleStatusObjects = prototype.createCanonicalVehicleStatusObjects.bind(adapter);
		await adapter.ensureBatteryCapacityStates(adapter.vehicles[0]);
		await adapter.refreshVehicleStatuses();
		const energy = `vehicles.${vin}.status.energy`;
		expect(runtimeStates.get(`${energy}.stateOfCharge`)?.val).to.equal(61);
		expect(runtimeStates.get(`${energy}.stateOfChargeUpdatedAt`)?.val).to.equal(timestamp * 1000);
		expect(runtimeStates.get(`${energy}.stateOfChargeStale`)?.val).to.equal(false);
		expect(calls).to.deep.equal({ cache: 1, charging: 1, live: 1 });
	});

	it('marks all vehicle SoC values stale if standard authentication fails before polling', async () => {
		const vins = ['TEST-VIN-1', 'TEST-VIN-2'];
		const { adapter, calls, runtimeStates } = createHarness(vins, { pollingMode: 'standard' });
		const prototype = Object.getPrototypeOf(adapter) as PowerSavingAdapterHarness;
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		for (const vehicle of adapter.vehicles) {
			await adapter.ensureBatteryCapacityStates(vehicle);
			await adapter.createVehicleChargingObjects(vehicle.vin, {
				chrgMgmtData: { bmsPackSOCDsp: 700 },
				rvsChargeStatus: {},
			});
		}
		adapter.accessTokenExpiresAt = 0;
		adapter.authenticate = () => Promise.reject(new Error('authentication failed'));
		await adapter.refreshVehicleStatuses();
		for (const vin of vins) {
			const energy = `vehicles.${vin}.status.energy`;
			expect(runtimeStates.get(`${energy}.stateOfCharge`)?.val).to.equal(70);
			expect(runtimeStates.get(`${energy}.stateOfChargeStale`)?.val).to.equal(true);
		}
		expect(calls).to.deep.equal({ cache: 0, charging: 0, live: 0 });
	});

	it('marks persisted SoC stale before knowing the vehicle list without erasing its provenance', async () => {
		const { adapter, runtimeStates, runtimeObjects } = createHarness([]);
		const energy = 'vehicles.EXISTING.status.energy';
		const available = 'vehicles.EXISTING.status.charging.statistics.BATTERYAVAILABLEENERGY';
		for (const [id, val] of [
			[`${energy}.stateOfCharge`, 78],
			[`${energy}.stateOfChargeUpdatedAt`, 1000],
			[`${energy}.stateOfChargeSource`, 'bmsPackSOCDsp'],
			[available, 38],
		]) {
			runtimeObjects.set(String(id), { type: 'state' });
			runtimeStates.set(String(id), { val, ack: true });
		}
		await adapter.markPersistedSocStale();
		expect(runtimeStates.get(`${energy}.stateOfCharge`)?.val).to.equal(78);
		expect(runtimeStates.get(`${energy}.stateOfChargeUpdatedAt`)?.val).to.equal(1000);
		expect(runtimeStates.get(`${energy}.stateOfChargeSource`)?.val).to.equal('bmsPackSOCDsp');
		expect(runtimeStates.get(`${energy}.stateOfChargeStale`)?.val).to.equal(true);
		expect(runtimeStates.get(available)?.val).to.equal(null);
	});

	it('publishes trip statistics for an observed drive independently per vehicle without API calls', async () => {
		const vin = 'TEST-TRIP';
		const other = 'TEST-OTHER';
		const { adapter, calls, runtimeStates } = createHarness([vin, other]);
		adapter.vehicles = [
			{ vin, series: 'EH32' },
			{ vin: other, series: 'EH32' },
		];
		const prototype = Object.getPrototypeOf(adapter) as PowerSavingAdapterHarness;
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		adapter.createCanonicalVehicleStatusObjects = prototype.createCanonicalVehicleStatusObjects.bind(adapter);
		const at = Math.floor(Date.now() / 1000) - 30;
		for (const [seconds, mode, distance, energy] of [
			[0, 0, 0, 0],
			[10, 2, 1, 0.2],
			[20, 0, 10, 2],
		]) {
			await adapter.createVehicleChargingObjects(
				vin,
				{
					chrgMgmtData: { bmsChrgSts: 0, bmsPackSOCDsp: 700 },
					rvsChargeStatus: { mileageSinceLastCharge: distance * 10, powerUsageSinceLastCharge: energy * 10 },
				},
				'EH32',
			);
			await adapter.createCanonicalVehicleStatusObjects(
				vin,
				{ statusTime: at + seconds, basicVehicleStatus: { powerMode: mode, mileage: 10_000 + distance * 10 } },
				'cached',
			);
			await adapter.createCanonicalVehicleStatusObjects(
				vin,
				{ statusTime: at + seconds, basicVehicleStatus: { powerMode: mode, mileage: 10_000 + distance * 10 } },
				'live',
			);
		}
		const base = `vehicles.${vin}.status.trips`;
		expect(runtimeStates.get(`${base}.lastTripDistance`)).to.deep.equal({ val: 10, ack: true });
		expect(runtimeStates.get(`${base}.lastTripEfficiency`)?.val).to.equal(5);
		expect(runtimeStates.has(`vehicles.${other}.status.trips.lastTripDistance`)).to.equal(false);
		// Simulate standard-mode mileage synthesized from a separate cached report.
		await adapter.createCanonicalVehicleStatusObjects(
			vin,
			{ statusTime: at + 21, basicVehicleStatus: { powerMode: 2, mileage: 10100 } },
			'live',
		);
		await adapter.createCanonicalVehicleStatusObjects(
			vin,
			{ statusTime: at + 22, basicVehicleStatus: { powerMode: 0, mileage: 10300 } },
			'live',
			{ statusTime: at + 22, basicVehicleStatus: { powerMode: 0 } },
		);
		expect(runtimeStates.get(`${base}.lastTripDistance`)?.val).to.equal(10);
		expect(calls).to.deep.equal({ cache: 0, charging: 0, live: 0 });
	});

	it('publishes confirmed climate feedback and never acknowledges an API acceptance as physical success', async () => {
		const vin = 'TEST-CLIMATE';
		const vehicle: SaicVehicle = { vin, series: 'EH32 S' };
		const { adapter, runtimeStates, runtimeObjects } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		const actual = adapter as unknown as {
			writeClimateControls: (vin: string, status: SaicVehicleStatus) => Promise<void>;
			executeClimateControl: (vehicle: SaicVehicle, key: 'airConditioning', requested: boolean) => Promise<void>;
		};
		const stateId = `vehicles.${vin}.commands.climate.airConditioning`;
		const timestamp = Math.floor(Date.now() / 1000);
		await actual.writeClimateControls(vin, {
			statusTime: timestamp,
			basicVehicleStatus: { remoteClimateStatus: 0 },
		});
		expect(runtimeObjects.has(stateId)).to.equal(true);
		expect(runtimeStates.get(stateId)).to.deep.equal({ val: false, ack: true });
		let sent = 0;
		adapter.client.sendClimateControl = () => {
			sent++;
			return Promise.resolve();
		};
		runtimeStates.set(`vehicles.${vin}.commands.climate.climateTemperature`, { val: 22, ack: true });
		runtimeStates.set(stateId, { val: true, ack: false });
		await actual.executeClimateControl(vehicle, 'airConditioning', true);
		expect(sent).to.equal(1);
		expect(runtimeStates.get(stateId)).to.deep.equal({ val: false, ack: true });
		await actual.writeClimateControls(vin, {
			statusTime: timestamp,
			basicVehicleStatus: { remoteClimateStatus: 3 },
		});
		expect(runtimeStates.get(stateId)).to.deep.equal({ val: true, ack: true });
		await actual.writeClimateControls(vin, {
			statusTime: timestamp - 901,
			basicVehicleStatus: { remoteClimateStatus: 3 },
		});
		expect(runtimeStates.get(stateId)).to.deep.equal({ val: null, ack: true });
		await actual.executeClimateControl(vehicle, 'airConditioning', false);
		expect(sent).to.equal(1);
	});

	it('does not stop unrelated defrost and blocks paired seat commands until newer telemetry', async () => {
		const vin = 'TEST-PAIRED';
		const vehicle: SaicVehicle = { vin, series: 'EH32 S' };
		const { adapter, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		const actual = adapter as unknown as {
			writeClimateControls: (vin: string, status: SaicVehicleStatus) => Promise<void>;
			executeClimateControl: (
				vehicle: SaicVehicle,
				key: 'frontLeftSeatSwitch' | 'frontRightSeatSwitch' | 'airConditioning',
				requested: boolean,
			) => Promise<void>;
			executeSeatHeating: (vin: string, seat: 'driver' | 'passenger', level: number) => Promise<void>;
			pairedSeatCommandTimes: Map<string, number>;
		};
		let sent = 0;
		adapter.client.sendClimateControl = () => {
			sent++;
			return Promise.resolve();
		};
		adapter.client.sendVehicleSeatHeating = () => {
			sent++;
			return Promise.resolve();
		};
		const ts = Math.floor(Date.now() / 1000) - 10;
		const snapshot = (timestamp: number, left: number): SaicVehicleStatus => ({
			statusTime: timestamp,
			basicVehicleStatus: { remoteClimateStatus: 5, frontLeftSeatHeatLevel: left, frontRightSeatHeatLevel: 0 },
		});
		await actual.writeClimateControls(vin, snapshot(ts, 0));
		await actual.executeClimateControl(vehicle, 'airConditioning', false);
		expect(sent).to.equal(0);
		await actual.executeClimateControl(vehicle, 'frontLeftSeatSwitch', true);
		expect(sent).to.equal(1);
		await actual.executeClimateControl(vehicle, 'frontRightSeatSwitch', true);
		await actual.executeSeatHeating(vin, 'passenger', 1);
		expect(sent).to.equal(1);
		// Simulate the passage of time without waiting or making another request.
		actual.pairedSeatCommandTimes.set(vin.toLowerCase(), ts);
		await actual.writeClimateControls(vin, snapshot(ts + 1, 1));
		await actual.executeSeatHeating(vin, 'passenger', 1);
		expect(sent).to.equal(2);
		await actual.executeClimateControl(vehicle, 'frontRightSeatSwitch', true);
		expect(sent).to.equal(2);
		expect(runtimeStates.get(`vehicles.${vin}.commands.heating.frontRightSeatSwitch`)).to.deep.equal({
			val: false,
			ack: true,
		});
	});

	it('expires climate and battery heating observations during normal polling without extra requests', async () => {
		const vin = 'TEST-CLIMATE-EXPIRY';
		const vehicle: SaicVehicle = { vin, series: 'EH32 S' };
		const { adapter, runtimeStates, calls } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		const actual = adapter as unknown as {
			writeClimateControls: (vin: string, status: SaicVehicleStatus) => Promise<void>;
			writeBatteryHeatingStatus: (vin: string, fields: SaicChargingStatus['chrgMgmtData']) => Promise<void>;
			expireClimateObservations: (vin: string) => Promise<void>;
			lastClimateStatus: Map<string, { status: SaicVehicleStatus }>;
			batteryHeatingObservedAt: Map<string, number>;
		};
		await actual.writeClimateControls(vin, {
			statusTime: Math.floor(Date.now() / 1000),
			basicVehicleStatus: { remoteClimateStatus: 3 },
		});
		await actual.writeBatteryHeatingStatus(vin, { bmsPTCHeatReqDspCmd: 1 });
		const climate = `vehicles.${vin}.commands.climate.airConditioning`;
		const battery = `vehicles.${vin}.status.charging.session.batteryHeatingActive`;
		expect(runtimeStates.get(climate)?.val).to.equal(true);
		expect(runtimeStates.get(battery)?.val).to.equal(true);
		actual.lastClimateStatus.get(vin.toLowerCase())!.status.statusTime = Math.floor(Date.now() / 1000) - 901;
		actual.batteryHeatingObservedAt.set(vin.toLowerCase(), Date.now() - 901_000);
		await actual.expireClimateObservations(vin);
		expect(runtimeStates.get(climate)).to.deep.equal({ val: null, ack: true });
		expect(runtimeStates.get(battery)).to.deep.equal({ val: null, ack: true });
		expect(calls.live).to.equal(0);
		expect(calls.charging).to.equal(0);
	});

	it('uses fresh timestamped EU MG4 fallback, prefers BMS and retains a stale value after failures and restart', async () => {
		const vin = 'TEST-VIN-1';
		const vehicle: SaicVehicle = { vin, series: 'EH32MCE S' };
		const { adapter, calls, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		const prototype = Object.getPrototypeOf(adapter) as PowerSavingAdapterHarness;
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		adapter.createCanonicalVehicleStatusObjects = prototype.createCanonicalVehicleStatusObjects.bind(adapter);
		await adapter.ensureBatteryCapacityStates(vehicle);
		const energy = `vehicles.${vin}.status.energy`;
		const session = `vehicles.${vin}.status.charging.session`;
		const reading = (field: string): unknown => runtimeStates.get(`${energy}.${field}`)?.val;
		const timestamp = Math.floor(Date.now() / 1000) - 10;
		await adapter.beginSocCycle(vin);
		await adapter.createVehicleChargingObjects(vin, { chrgMgmtData: { bmsPackSOCDsp: 1023 }, rvsChargeStatus: {} });
		await adapter.createCanonicalVehicleStatusObjects(
			vin,
			{ statusTime: timestamp, basicVehicleStatus: { extendedData1: 68 } },
			'live',
		);
		expect(reading('stateOfCharge')).to.equal(68);
		expect(reading('stateOfChargeSource')).to.equal('extendedData1');
		expect(reading('stateOfChargeUpdatedAt')).to.equal(timestamp * 1000);
		expect(reading('stateOfChargeStale')).to.equal(false);
		expect(runtimeStates.get(`${session}.bmsPackSOCDspRaw`)?.val).to.equal(1023);
		// Cache first, failed charging second, as in power-saving polling.
		await adapter.beginSocCycle(vin);
		await adapter.createCanonicalVehicleStatusObjects(
			vin,
			{ statusTime: timestamp + 1, basicVehicleStatus: { extendedData1: 69 } },
			'cached',
		);
		await adapter.markStateOfChargeUnavailable(vin);
		expect(reading('stateOfCharge')).to.equal(69);
		expect(reading('stateOfChargeStale')).to.equal(false);
		await adapter.createVehicleChargingObjects(vin, { chrgMgmtData: { bmsPackSOCDsp: 705 }, rvsChargeStatus: {} });
		await adapter.createCanonicalVehicleStatusObjects(
			vin,
			{ statusTime: timestamp + 2, basicVehicleStatus: { extendedData1: 70 } },
			'live',
		);
		expect(reading('stateOfCharge')).to.equal(70.5);
		expect(reading('stateOfChargeSource')).to.equal('bmsPackSOCDsp');
		const bmsTimestamp = reading('stateOfChargeUpdatedAt');
		await adapter.beginSocCycle(vin);
		await adapter.markStateOfChargeUnavailable(vin);
		await adapter.createCanonicalVehicleStatusObjects(
			vin,
			{ statusTime: timestamp + 3, basicVehicleStatus: { extendedData1: 12 } },
			'cached',
		);
		expect(reading('stateOfCharge')).to.equal(70.5);
		expect(reading('stateOfChargeUpdatedAt')).to.equal(bmsTimestamp);
		expect(reading('stateOfChargeStale')).to.equal(true);
		await adapter.ensureBatteryCapacityStates(vehicle);
		expect(reading('stateOfCharge')).to.equal(70.5);
		expect(reading('stateOfChargeUpdatedAt')).to.equal(bmsTimestamp);
		expect(reading('stateOfChargeStale')).to.equal(true);
		expect(calls).to.deep.equal({ cache: 0, charging: 0, live: 0 });
	});

	it('clears an existing case-preserved session SoC on charging failure without creating one', async () => {
		const vin = 'TEST-VIN-1';
		const { adapter, runtimeObjects, runtimeStates } = createHarness([vin]);
		const id = `vehicles.${vin}.status.charging.session.BMSPACKSOCDSP`;
		runtimeObjects.set(id, { type: 'state' });
		runtimeStates.set(id, { val: 86, ack: true });
		await adapter.markStateOfChargeUnavailable(vin);
		expect(runtimeStates.get(id)).to.deep.equal({ val: null, ack: true });
		runtimeObjects.delete(id);
		runtimeStates.delete(id);
		await adapter.markStateOfChargeUnavailable(vin);
		expect(runtimeStates.has(id)).to.equal(false);
		expect(runtimeStates.has(`vehicles.${vin}.status.charging.session.bmsPackSOCDsp`)).to.equal(false);
	});

	it('keeps invalid pack current raw while clearing normalized current and power', async () => {
		const vin = 'TEST-VIN-1';
		const { adapter, runtimeStates } = createHarness([vin]);
		const prototype = Object.getPrototypeOf(adapter) as {
			createVehicleChargingObjects: PowerSavingAdapterHarness['createVehicleChargingObjects'];
		};
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		const id = `vehicles.${vin}.status.charging.session`;
		await adapter.createVehicleChargingObjects(vin, {
			chrgMgmtData: { bmsPackCrnt: 19800, bmsPackVol: 1707, bmsPackCrntV: 1 },
			rvsChargeStatus: {},
		});
		expect(runtimeStates.get(`${id}.bmsPackCrnt`)).to.deep.equal({ val: null, ack: true });
		expect(runtimeStates.get(`${id}.realtimePower`)).to.deep.equal({ val: null, ack: true });
		expect(runtimeStates.get(`${id}.bmsPackCrntRaw`)).to.deep.equal({ val: 19800, ack: true });
		const casePreserved = createHarness([vin]);
		casePreserved.adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(
			casePreserved.adapter,
		);
		await casePreserved.adapter.createVehicleChargingObjects(vin, {
			chrgMgmtData: { BMSPACKCRNT: 19800, bmsPackVol: 1707 },
			rvsChargeStatus: {},
		});
		expect(casePreserved.runtimeStates.get(`${id}.BMSPACKCRNT`)).to.deep.equal({ val: 10, ack: true });
		await casePreserved.adapter.createVehicleChargingObjects(vin, {
			chrgMgmtData: { bmsPackCrntV: 1 },
			rvsChargeStatus: {},
		});
		expect(casePreserved.runtimeStates.get(`${id}.BMSPACKCRNT`)).to.deep.equal({ val: null, ack: true });
		expect(casePreserved.runtimeStates.has(`${id}.bmsPackCrnt`)).to.equal(false);
		expect(casePreserved.runtimeStates.get(`${id}.bmsPackCrntRaw`)).to.deep.equal({ val: null, ack: true });
		const fresh = createHarness([vin]);
		fresh.adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(fresh.adapter);
		await fresh.adapter.createVehicleChargingObjects(vin, {
			chrgMgmtData: { bmsPackCrntV: 1 },
			rvsChargeStatus: {},
		});
		expect(fresh.runtimeStates.has(`${id}.bmsPackCrnt`)).to.equal(false);
	});

	it('uses the AS33P live range from the existing charging response', async () => {
		const vin = 'TEST-VIN-1';
		const vehicle: SaicVehicle = { vin, series: 'AS33P S' };
		const { adapter, calls, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		const prototype = Object.getPrototypeOf(adapter) as {
			createCanonicalVehicleStatusObjects: PowerSavingAdapterHarness['createCanonicalVehicleStatusObjects'];
			createVehicleChargingObjects: PowerSavingAdapterHarness['createVehicleChargingObjects'];
		};
		adapter.createCanonicalVehicleStatusObjects = prototype.createCanonicalVehicleStatusObjects.bind(adapter);
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		const rangeId = `vehicles.${vin}.status.energy.fuelRangeElec`;

		await adapter.createCanonicalVehicleStatusObjects(vin, { basicVehicleStatus: { fuelRangeElec: 450 } }, 'live');
		expect(runtimeStates.has(rangeId)).to.equal(false);

		await adapter.createVehicleChargingObjects(
			vin,
			{ chrgMgmtData: { imcuVehElecRng: 321 }, rvsChargeStatus: {} },
			vehicle.series,
		);
		expect(runtimeStates.get(rangeId)).to.deep.equal({ val: 321, ack: true });
		expect(calls).to.deep.equal({ cache: 0, charging: 0, live: 0 });
	});

	it('uses evidenced gross and net profile values for SoC energy', async () => {
		const vin = 'TEST-VIN-1';
		const vehicle: SaicVehicle = { vin, series: 'MZS3E', bType: '1', modelYear: '2025' };
		const { adapter, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		await adapter.ensureBatteryCapacityStates(vehicle);
		adapter.batterySocValues.set(vin.toLowerCase(), 80);
		adapter.batteryRawValues.set(vin.toLowerCase(), 725);
		await adapter.reconcileBatteryCapacity(vin);

		const state = (id: string): { val: unknown; ack: boolean } | undefined =>
			runtimeStates.get(`vehicles.${vin}.status.charging.statistics.${id}`);
		expect(state('totalBatteryCapacity')).to.equal(undefined);
		expect(state('batteryCapacityGrossSource')?.val).to.contain('profile:');
		expect(state('batteryCapacityGross')).to.deep.equal({ val: 64, ack: true });
		expect(state('batteryCapacityNet')).to.deep.equal({ val: 62.1, ack: true });
		expect(state('batteryAvailableEnergy')).to.deep.equal({ val: 49.68, ack: true });
	});

	it('migrates the legacy override once and removes duplicate capacity states during startup', async () => {
		const vin = 'TEST-VIN-1';
		const statsId = `vehicles.${vin}.status.charging.statistics`;
		const legacyOverrideId = `${statsId}.batteryCapacityOverride`;
		const netOverrideId = `${statsId}.batteryCapacityNetOverride`;
		const legacyStatsIds = [`${statsId}.totalBatteryCapacity`, `${statsId}.batteryCapacitySource`];
		const legacySessionCapacityId = `vehicles.${vin}.status.charging.session.totalBatteryCapacity`;
		const vehicle: SaicVehicle = { vin, series: 'MZS3E', bType: '1', modelYear: '2025' };
		const first = createHarness([vin]);
		first.adapter.vehicles[0] = vehicle;
		first.runtimeObjects.set(legacyOverrideId, {
			type: 'state',
			common: { type: 'number', role: 'level', read: true, write: true, unit: 'kWh' },
			native: {},
		});
		first.runtimeStates.set(legacyOverrideId, { val: 50, ack: true });
		for (const legacyId of [...legacyStatsIds, legacySessionCapacityId]) {
			first.runtimeObjects.set(legacyId, {
				type: 'state',
				common: { type: 'number', role: 'value.energy', read: true, write: false, unit: 'kWh' },
				native: {},
			});
			first.runtimeStates.set(legacyId, { val: 72.5, ack: true });
		}

		await first.adapter.ensureBatteryCapacityStates(vehicle);

		expect(first.runtimeStates.get(netOverrideId)).to.deep.equal({ val: 50, ack: true });
		expect(first.runtimeObjects.get(netOverrideId)?.native).to.deep.include({ batteryCapacityMigrationVersion: 1 });
		expect(first.runtimeObjects.get(netOverrideId)?.common).to.include({
			def: 0,
			min: 0,
			unit: 'kWh',
			write: true,
		});
		for (const legacyId of [legacyOverrideId, ...legacyStatsIds, legacySessionCapacityId]) {
			expect(first.runtimeObjects.has(legacyId), `${legacyId} object`).to.equal(false);
			expect(first.runtimeStates.has(legacyId), `${legacyId} state`).to.equal(false);
		}
		expect(first.runtimeStates.get(`${statsId}.batteryCapacityNet`)).to.deep.equal({ val: 50, ack: true });

		const restarted = createHarness([vin]);
		restarted.adapter.vehicles[0] = vehicle;
		restarted.runtimeStates.set(netOverrideId, first.runtimeStates.get(netOverrideId)!);
		restarted.runtimeObjects.set(netOverrideId, first.runtimeObjects.get(netOverrideId)!);
		await restarted.adapter.ensureBatteryCapacityStates(vehicle);

		expect(restarted.runtimeStates.get(netOverrideId)).to.deep.equal({ val: 50, ack: true });
		expect(restarted.runtimeStates.get(`${statsId}.batteryCapacityNet`)).to.deep.equal({ val: 50, ack: true });
		expect(restarted.runtimeObjects.has(legacyOverrideId)).to.equal(false);
	});

	it('preserves a canonical zero override over a positive legacy value', async () => {
		const vin = 'TEST-VIN-1';
		const statsId = `vehicles.${vin}.status.charging.statistics`;
		const legacyOverrideId = `${statsId}.batteryCapacityOverride`;
		const netOverrideId = `${statsId}.batteryCapacityNetOverride`;
		const vehicle: SaicVehicle = { vin, series: 'MZS3E', bType: '1', modelYear: '2025' };
		const { adapter, runtimeObjects, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		runtimeObjects.set(netOverrideId, {
			type: 'state',
			common: { type: 'number', role: 'level', read: true, write: true },
			native: {},
		});
		runtimeStates.set(netOverrideId, { val: 0, ack: true });
		runtimeObjects.set(legacyOverrideId, {
			type: 'state',
			common: { type: 'number', role: 'level', read: true, write: true },
			native: {},
		});
		runtimeStates.set(legacyOverrideId, { val: 55, ack: true });

		await adapter.ensureBatteryCapacityStates(vehicle);

		expect(runtimeStates.get(netOverrideId)).to.deep.equal({ val: 0, ack: true });
		expect(runtimeStates.get(`${statsId}.batteryCapacityNet`)).to.deep.equal({ val: 62.1, ack: true });
		expect(runtimeObjects.has(legacyOverrideId)).to.equal(false);
		expect(runtimeStates.has(legacyOverrideId)).to.equal(false);
	});

	it('does not repeat legacy migration after its marker was written', async () => {
		const vin = 'TEST-VIN-1';
		const statsId = `vehicles.${vin}.status.charging.statistics`;
		const legacyOverrideId = `${statsId}.batteryCapacityOverride`;
		const netOverrideId = `${statsId}.batteryCapacityNetOverride`;
		const vehicle: SaicVehicle = { vin, series: 'MZS3E', bType: '1', modelYear: '2025' };
		const { adapter, runtimeObjects, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		runtimeObjects.set(netOverrideId, {
			type: 'state',
			common: { type: 'number', role: 'level', read: true, write: true },
			native: { batteryCapacityMigrationVersion: 1 },
		});
		runtimeStates.set(netOverrideId, { val: -1, ack: true });
		runtimeObjects.set(legacyOverrideId, {
			type: 'state',
			common: { type: 'number', role: 'level', read: true, write: true },
			native: {},
		});
		runtimeStates.set(legacyOverrideId, { val: 55, ack: true });

		await adapter.ensureBatteryCapacityStates(vehicle);

		expect(runtimeStates.get(netOverrideId)).to.deep.equal({ val: 0, ack: true });
		expect(runtimeStates.get(`${statsId}.batteryCapacityNet`)).to.deep.equal({ val: 62.1, ack: true });
		expect(runtimeStates.has(legacyOverrideId)).to.equal(false);
	});

	it('does not recreate legacy capacity datapoints while retaining the raw API diagnostic value', async () => {
		const vin = 'TEST-VIN-1';
		const statsId = `vehicles.${vin}.status.charging.statistics`;
		const sessionId = `vehicles.${vin}.status.charging.session`;
		const vehicle: SaicVehicle = { vin, series: 'MZS3E', bType: '1', modelYear: '2025' };
		const { adapter, runtimeObjects, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		const prototype = Object.getPrototypeOf(adapter) as {
			createVehicleChargingObjects: PowerSavingAdapterHarness['createVehicleChargingObjects'];
		};
		adapter.createVehicleChargingObjects = prototype.createVehicleChargingObjects.bind(adapter);
		await adapter.ensureBatteryCapacityStates(vehicle);

		await adapter.createVehicleChargingObjects(
			vin,
			{
				chrgMgmtData: { totalBatteryCapacity: 640 },
				rvsChargeStatus: {
					totalBatteryCapacity: 725,
					batteryCapacityOverride: 88,
					batteryCapacitySource: 'api',
				},
			},
			vehicle.series,
		);

		expect(runtimeStates.get(`${statsId}.totalBatteryCapacityRaw`)).to.deep.equal({ val: 72.5, ack: true });
		for (const id of [
			`${statsId}.totalBatteryCapacity`,
			`${statsId}.batteryCapacitySource`,
			`${statsId}.batteryCapacityOverride`,
			`${sessionId}.totalBatteryCapacity`,
		]) {
			expect(runtimeObjects.has(id), `${id} object`).to.equal(false);
			expect(runtimeStates.has(id), `${id} state`).to.equal(false);
		}
	});

	it('commits gross and net overrides atomically and preserves the prior pair on invalid input', async () => {
		const vin = 'TEST-VIN-1';
		const vehicle: SaicVehicle = { vin, series: 'MZS3E', bType: '1', modelYear: '2025' };
		const { adapter, calls, runtimeStates } = createHarness([vin]);
		adapter.vehicles = [vehicle];
		const statsId = `vehicles.${vin}.status.charging.statistics`;
		runtimeStates.set(`${statsId}.batteryCapacityGrossOverride`, { val: 64, ack: true });
		runtimeStates.set(`${statsId}.batteryCapacityNetOverride`, { val: 61, ack: true });
		await adapter.ensureBatteryCapacityStates(vehicle);
		adapter.batterySocValues.set(vin.toLowerCase(), 86);
		const state = (id: string): { val: unknown; ack: boolean } | undefined => runtimeStates.get(`${statsId}.${id}`);
		const commitId = `${statsId}.batteryCapacityOverridesCommit`;

		adapter.onStateChange(`mg-saic.0.${commitId}`, {
			val: JSON.stringify({ gross: 51, net: 48 }),
			ack: false,
		} as ioBroker.State);
		await adapter.batteryWork.get(vin.toLowerCase());
		expect(state('batteryCapacityGrossOverride')).to.deep.equal({ val: 51, ack: true });
		expect(state('batteryCapacityNetOverride')).to.deep.equal({ val: 48, ack: true });
		expect(state('batteryCapacityGross')).to.deep.equal({ val: 51, ack: true });
		expect(state('batteryCapacityNet')).to.deep.equal({ val: 48, ack: true });
		expect(state('batteryAvailableEnergy')).to.deep.equal({ val: 41.28, ack: true });
		expect(runtimeStates.get(commitId)).to.deep.equal({
			val: JSON.stringify({ gross: 51, net: 48 }),
			ack: true,
		});

		adapter.onStateChange(`mg-saic.0.${commitId}`, {
			val: JSON.stringify({ gross: 51, net: 52 }),
			ack: false,
		} as ioBroker.State);
		await adapter.batteryWork.get(vin.toLowerCase());
		expect(state('batteryCapacityGrossOverride')).to.deep.equal({ val: 51, ack: true });
		expect(state('batteryCapacityNetOverride')).to.deep.equal({ val: 48, ack: true });
		expect(state('batteryCapacityOverrideError')?.val).to.contain('Invalid');
		expect(calls).to.deep.equal({ cache: 0, charging: 0, live: 0 });
	});

	it('recomputes energy locally and preserves canonical overrides during polling and writes', async () => {
		const firstVin = 'TEST-VIN-1';
		const secondVin = 'TEST-VIN-2';
		const firstVehicle: SaicVehicle = { vin: firstVin, series: 'MZS3E', bType: '1', modelYear: '2025' };
		const secondVehicle: SaicVehicle = { vin: secondVin, series: 'MZS3E', bType: '0', modelYear: '2025' };
		const { adapter, calls, runtimeStates } = createHarness([firstVin, secondVin]);
		adapter.vehicles = [firstVehicle, secondVehicle];
		const warnings: string[] = [];
		const infos: string[] = [];
		adapter.log.warn = message => warnings.push(message);
		adapter.log.info = message => infos.push(message);
		const statsId = (vin: string): string => `vehicles.${vin}.status.charging.statistics`;
		const firstNetOverrideId = `${statsId(firstVin)}.batteryCapacityNetOverride`;
		const legacyOverrideId = `${statsId(firstVin)}.batteryCapacityOverride`;
		runtimeStates.set(firstNetOverrideId, { val: 50, ack: true });
		await adapter.ensureBatteryCapacityStates(firstVehicle);
		await adapter.ensureBatteryCapacityStates(secondVehicle);
		adapter.batterySocValues.set(firstVin.toLowerCase(), 80);
		adapter.batterySocValues.set(secondVin.toLowerCase(), 80);
		adapter.batteryRawValues.set(firstVin.toLowerCase(), 725);
		adapter.batteryRawValues.set(secondVin.toLowerCase(), 621);
		await adapter.reconcileBatteryCapacity(firstVin);
		await adapter.reconcileBatteryCapacity(secondVin);

		const state = (vin: string, id: string): { val: unknown; ack: boolean } | undefined =>
			runtimeStates.get(`${statsId(vin)}.${id}`);
		expect(state(firstVin, 'batteryCapacityNet')).to.deep.equal({ val: 50, ack: true });
		expect(state(firstVin, 'batteryCapacityNetSource')?.val).to.equal('manual');
		expect(state(firstVin, 'batteryAvailableEnergy')).to.deep.equal({ val: 40, ack: true });
		expect(state(secondVin, 'batteryCapacityNet')).to.deep.equal({ val: 47.1, ack: true });
		expect(state(secondVin, 'batteryCapacityGrossSource')?.val).to.contain('profile:');
		expect(state(secondVin, 'batteryAvailableEnergy')).to.deep.equal({ val: 37.68, ack: true });
		expect(state(firstVin, 'totalBatteryCapacityRaw')).to.deep.equal({ val: 72.5, ack: true });
		expect(warnings).to.deep.equal([]);
		expect(infos).to.deep.equal([]);
		adapter.batteryRawValues.set(secondVin.toLowerCase(), 725);
		await adapter.reconcileBatteryCapacity(secondVin);
		await adapter.reconcileBatteryCapacity(secondVin);
		expect(state(secondVin, 'totalBatteryCapacityRaw')).to.deep.equal({ val: 72.5, ack: true });
		expect(state(secondVin, 'batteryCapacityNet')).to.deep.equal({ val: 47.1, ack: true });

		adapter.onStateChange(`mg-saic.0.${firstNetOverrideId}`, { val: 0, ack: false } as ioBroker.State);
		await adapter.batteryWork.get(firstVin.toLowerCase());
		expect(state(firstVin, 'batteryCapacityNetOverride')).to.deep.equal({ val: 0, ack: true });
		expect(state(firstVin, 'batteryCapacityNet')).to.deep.equal({ val: 62.1, ack: true });
		expect(state(firstVin, 'batteryCapacityGrossSource')?.val).to.contain('profile:');
		expect(state(firstVin, 'batteryAvailableEnergy')).to.deep.equal({ val: 49.68, ack: true });

		adapter.onStateChange(`mg-saic.0.${firstNetOverrideId}`, { val: 45, ack: false } as ioBroker.State);
		await adapter.batteryWork.get(firstVin.toLowerCase());
		expect(state(firstVin, 'batteryCapacityNet')).to.deep.equal({ val: 45, ack: true });
		expect(state(firstVin, 'batteryCapacityNetSource')?.val).to.equal('manual');
		expect(state(firstVin, 'batteryAvailableEnergy')).to.deep.equal({ val: 36, ack: true });

		runtimeStates.set(firstNetOverrideId, { val: -1, ack: false });
		adapter.onStateChange(`mg-saic.0.${firstNetOverrideId}`, { val: -1, ack: false } as ioBroker.State);
		await adapter.batteryWork.get(firstVin.toLowerCase());
		expect(state(firstVin, 'batteryCapacityNetOverride')).to.deep.equal({ val: 45, ack: true });
		expect(state(firstVin, 'batteryCapacityNet')).to.deep.equal({ val: 45, ack: true });

		adapter.onStateChange(`mg-saic.0.${legacyOverrideId}`, { val: 55, ack: false } as ioBroker.State);
		expect(state(firstVin, 'batteryCapacityNetOverride')).to.deep.equal({ val: 45, ack: true });
		expect(calls).to.deep.equal({ cache: 0, charging: 0, live: 0 });
	});
});
