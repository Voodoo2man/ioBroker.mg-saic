import {
	batteryHeatingStatus,
	climateControlFeedback,
	climateControlKeys,
	climateModes,
	climateProfile,
	climateTargetIndex,
	decodeClimateMode,
	resolveClimateAction,
	seatLevel,
	supportsClimateControl,
	type ClimateControl,
} from './climate-controls';
import * as utils from '@iobroker/adapter-core';
import {
	observeTripCharging,
	observeTripStatus,
	parseTripStatistics,
	resetTripObservation,
	tripFuelTankLitres,
	tripStatisticsValues,
	tripStatisticsName,
	type TripStatistics,
} from './trip-statistics';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { MgDeviceManagement } from './mg-device-management';
import { dirname, join } from 'node:path';
import {
	DEFAULT_POLL_INTERVAL_SECONDS,
	MAX_POLL_INTERVAL_SECONDS,
	normalizeConfig,
	validateConfig,
	type MgSaicConfig,
	type NormalizedMgSaicConfig,
	type PollingMode,
} from './config';
import {
	executePowerSavingRequestCycle,
	requestPowerSavingLiveStatus,
	PowerSavingPollingCoordinator,
	type PowerSavingPollingSettings,
} from './power-saving-polling';
import { isPowerSavingStatusNotOlder } from './vehicle-polling-policy';
import {
	clearDeprecatedNativeCredentials,
	getLoginPasswordCredential,
	type AccountLoginCredential,
} from './credentials';
import { calculateInitializationRetryDelayMs } from './initialization-retry';
import { LoginHealth } from './login-health';
import {
	SaicApiClient,
	SaicHttpError,
	SaicRemoteInstructionError,
	SaicVehicleStatusPolicyError,
	climateTemperatureToIndex,
	getClimateTemperatureRange,
	isVehicleStatusNotOlder,
	targetSocPercentToCode,
	type SaicVehicleSetting,
	type SaicVehicleCommand,
	type SaicVehicle,
	type SaicVehicleStatus,
	type SaicChargingStatus,
} from './saic-client';
import {
	accessCommands,
	defaultTyreThreshold,
	derivedAccessFieldNames,
	isAccessCommand,
	observeVentilation,
	supportsAccessCommands,
	tyrePressureWarning,
	validTyreThreshold,
	type VentilationObservation,
} from './access-features';
import { resolveSaicRegion } from './regions';
import { isRefreshCommand, normalizeStateChangeId } from './refresh-command';
import { RefreshPollQueue } from './refresh-poll-queue';
import { RefreshPollTimer } from './refresh-poll-timer';
import {
	migrateLegacyPendingSettingEdits,
	parsePendingSettingEdits,
	serializePendingSettingEdits,
} from './pending-setting-edits';
import {
	getVehicleStatusGroup,
	getVehicleStatusMetadata,
	getChargingSettingFeedback,
	resolveChargingFieldIds,
	calculateRealtimePower,
	getChargingFieldMetadata,
	getChargingManagementFields,
	getChargingFieldValue,
	resolveChargingFieldName,
	getChargingStatisticsFields,
	excludedChargingSessionFields,
	excludedChargingStatisticsFields,
	excludedVehicleStatusFields,
	normalizeChargingValue,
	normalizeVehicleStatusValue,
	resolveOdometerValue,
	resolveElectricRange,
	shouldApplySettingFeedback,
	shouldDeleteUnavailableStatusValue,
	indexVehicleStatusFieldIds,
	resolveVehicleStatusFieldId,
} from './status-metadata';
import { getChargingFieldName, getPollingModeStates, getRuntimeName } from './runtime-translations';
import {
	CommandFeedbackSequence,
	findInProgressCommandFeedback,
	formatCommandFeedback,
	isCommandSuccessful,
	type CommandFeedbackStatus,
} from './command-feedback';
import { indexExistingVehicleObjectIds, resolveVehicleObjectId } from './vehicle-object-ids';
import {
	calculateUsableEnergy,
	getRawBatteryCapacity,
	parseBatteryCapacityOverridesCommit,
	resolveBatteryCapacities,
	scaleRawCapacityForDisplay,
	validBatteryCapacityOverride,
	validBatteryCapacityOverrides,
} from './battery-capacity';
import {
	resolveStateOfCharge,
	resolveStatusSoc,
	restoreSocReading,
	SOC_MAX_AGE_MS,
	supportsStatusSoc,
	type StateOfChargeReading,
} from './state-of-charge';
import { getBatteryProfileCandidates } from './battery-profiles';

const chargingGroups = [
	{ source: 'chrgMgmtData', id: 'session', name: 'chargingManagement' },
	{ source: 'rvsChargeStatus', id: 'statistics', name: 'chargeStatus' },
] as const;

const vehicleCommands: Array<{ id: SaicVehicleCommand }> = [
	{ id: 'lock' },
	{ id: 'unlock' },
	{ id: 'openBoot' },
	...accessCommands.map(id => ({ id })),
	{ id: 'climateStart' },
	{ id: 'climateStop' },
	{ id: 'frontDefrost' },
	{ id: 'rearWindowHeatStart' },
	{ id: 'rearWindowHeatStop' },
	{ id: 'batteryHeatStart' },
	{ id: 'batteryHeatStop' },
	{ id: 'chargingStart' },
	{ id: 'chargingStop' },
	{ id: 'chargingPortLock' },
	{ id: 'chargingPortUnlock' },
	{ id: 'findMyCar' },
];

const commandGroups: Partial<Record<SaicVehicleCommand, string>> = {
	lock: 'access',
	unlock: 'access',
	openBoot: 'access',
	closeBoot: 'access',
	ventilateWindows: 'access',
	openWindows: 'access',
	closeWindows: 'access',
	climateStart: 'climate',
	climateStop: 'climate',
	frontDefrost: 'climate',
	rearWindowHeatStart: 'heating',
	rearWindowHeatStop: 'heating',
	batteryHeatStart: 'heating',
	batteryHeatStop: 'heating',
	chargingStart: 'charging',
	chargingStop: 'charging',
	chargingPortLock: 'charging',
	chargingPortUnlock: 'charging',
	findMyCar: 'vehicle',
};

const settingGroups: Record<string, string> = {
	driverSeatHeatLevel: 'heating',
	passengerSeatHeatLevel: 'heating',
	climateTemperature: 'climate',
	chargeTargetSoc: 'charging',
	chargingCurrentLimit: 'charging',
	chargingScheduleStart: 'charging',
	chargingScheduleEnd: 'charging',
	chargingScheduleMode: 'charging',
	batteryHeatingScheduleEnabled: 'schedules',
	batteryHeatingScheduleStart: 'schedules',
};

const actionGroups: Record<SettingAction, string> = {
	climateTemperatureApply: 'climate',
	chargingSettingsApply: 'charging',
	chargingScheduleApply: 'charging',
	batteryHeatingScheduleApply: 'schedules',
};

function vehicleCommandPath(vin: string, id: string): string {
	const group =
		id in commandGroups
			? commandGroups[id as SaicVehicleCommand]
			: id in settingGroups
				? settingGroups[id]
				: actionGroups[id as SettingAction];
	if (!group) {
		throw new Error(`Missing command group for ${id}`);
	}
	return `vehicles.${vin}.commands.${group}.${id}`;
}

const settingActions = [
	{ id: 'climateTemperatureApply' },
	{ id: 'chargingSettingsApply' },
	{ id: 'chargingScheduleApply' },
	{ id: 'batteryHeatingScheduleApply' },
] as const;

type SettingAction = (typeof settingActions)[number]['id'];

const settingInputsByAction: Record<SettingAction, string[]> = {
	climateTemperatureApply: ['climateTemperature'],
	chargingSettingsApply: ['chargeTargetSoc', 'chargingCurrentLimit'],
	chargingScheduleApply: ['chargingScheduleStart', 'chargingScheduleEnd', 'chargingScheduleMode'],
	batteryHeatingScheduleApply: ['batteryHeatingScheduleEnabled', 'batteryHeatingScheduleStart'],
};

const commandFeedbackCommandIds = [
	...climateControlKeys,
	...vehicleCommands.map(({ id }) => id),
	...settingActions.map(({ id }) => id),
	'driverSeatHeatLevel',
	'passengerSeatHeatLevel',
	...(['Off', 'Low', 'Medium', 'High'] as const).flatMap(level => [
		`driverSeatHeat${level}`,
		`passengerSeatHeat${level}`,
	]),
];

const EXPOSE_SOURCE_STATUS_DATAPOINTS = false;
const PENDING_SETTING_EDITS_FILE = 'pending-setting-edits.json';
const POLLING_RUNTIME_OVERRIDES_STATE = 'polling.internal.runtimeOverrides';
const POLLING_RUNTIME_OVERRIDE_VERSION = 2;
const VEHICLE_POLLING_TIMESTAMP_STATES_WITHOUT_UNIT = new Set([
	'stateSince',
	'lastActivity',
	'lastCacheUpdate',
	'nextLiveUpdate',
	'nextCacheUpdate',
	'backoffUntil',
]);
const POLLING_MODES = [
	'standard',
	'powerSaving',
	'powerSavingLevel1',
	'powerSavingLevel2',
	'powerSavingLevel3',
	'powerSavingLevel4',
	'powerSavingLevel5',
] as const satisfies readonly PollingMode[];
const pollingRuntimeStateToField = {
	cacheInterval: 'powerSavingCacheIntervalSeconds',
	activeInterval: 'powerSavingActiveIntervalSeconds',
	parkedInterval: 'powerSavingParkedIntervalMinutes',
	afterShutdownInterval: 'powerSavingAfterShutdownIntervalSeconds',
	afterShutdownGrace: 'powerSavingAfterShutdownGraceSeconds',
	maxLiveAttempts: 'powerSavingMaxLiveAttempts',
	eventsEnabled: 'powerSavingEventsEnabled',
	eventInterval: 'powerSavingEventIntervalSeconds',
	refreshAfterCommand: 'powerSavingRefreshAfterCommand',
} as const;

const POWER_SAVING_NATIVE_FIELDS = [
	'pollingMode',
	'powerSavingCacheIntervalSeconds',
	'powerSavingActiveIntervalSeconds',
	'powerSavingAfterShutdownIntervalSeconds',
	'powerSavingAfterShutdownGraceSeconds',
	'powerSavingParkedIntervalMinutes',
	'powerSavingMaxLiveAttempts',
	'powerSavingEventsEnabled',
	'powerSavingEventIntervalSeconds',
	'powerSavingRefreshAfterCommand',
] as const;

function isPollingMode(value: unknown): value is PollingMode {
	return typeof value === 'string' && POLLING_MODES.includes(value as PollingMode);
}

function formatUtcDateTime(value: unknown): string {
	const timestamp =
		typeof value === 'number'
			? value
			: typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
				? Date.parse(value)
				: Number.NaN;
	if (!Number.isFinite(timestamp)) {
		return '';
	}
	const date = new Date(timestamp);
	return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

type PollingNativeField = (typeof POWER_SAVING_NATIVE_FIELDS)[number];
type PollingSettingsOverrides = Partial<Omit<Pick<NormalizedMgSaicConfig, PollingNativeField>, 'pollingMode'>>;
type PollingRuntimeOverrides = PollingSettingsOverrides & { pollingMode?: PollingMode };
type PollingNativeSnapshot = Omit<Pick<NormalizedMgSaicConfig, PollingNativeField>, 'pollingMode'> & {
	pollingMode: PollingMode;
};

interface StoredPollingOverrides {
	version: number;
	nativeSnapshot: PollingNativeSnapshot;
	overrides: PollingRuntimeOverrides;
}

class MgSaic extends utils.Adapter {
	public constructor(options: Partial<utils.AdapterOptions> = {}) {
		super({
			...options,
			name: 'mg-saic',
		});
		this.pollTimer = new RefreshPollTimer(
			(callback, milliseconds) => this.setTimeout(callback, milliseconds),
			timer => this.clearTimeout(timer),
		);
		this.on('ready', this.onReady.bind(this));
		this.on('stateChange', this.onStateChange.bind(this));
		this.on('message', this.onMessage.bind(this));
		new MgDeviceManagement(
			this,
			() =>
				this.vehicles.map(vehicle => ({
					id: this.getVehicleObjectId(vehicle.vin),
					name: vehicle.name,
					modelName: vehicle.modelName,
					brandName: vehicle.brandName,
					series: vehicle.series,
					accessCommandsSupported: supportsAccessCommands(
						this.effectivePollingConfig?.region,
						vehicle.series,
					),
				})),
			() => !this.stopping,
			() => this.runtimeLanguage,
		);
		this.on('unload', this.onUnload.bind(this));
	}

	private readonly pollTimer: RefreshPollTimer<ioBroker.Timeout>;
	private pollIntervalMilliseconds?: number;
	private initializationRetryCount = 0;
	private initializationRetryTimer?: ioBroker.Timeout;
	private readonly refreshPollQueue = new RefreshPollQueue();
	private readonly loginHealth = new LoginHealth();
	private stopping = false;
	private unloadCallbackCalled = false;
	private readonly abortController = new AbortController();
	private client?: SaicApiClient;
	private loginOptions?: {
		baseUrl: string;
		regionCode: string;
		tenantId: string;
		accountType: 'email' | 'phone';
		accountIdentifier: string;
		phoneCountryCode?: string;
		password: string;
	};
	private accessToken?: string;
	private accessTokenExpiresAt = 0;
	private vehicles: SaicVehicle[] = [];
	private vehicleObjectIds = new Map<string, string>();
	private readonly vehicleStatusFieldIds = new Map<string, Map<string, string>>();
	private readonly lastStatusTimes = new Map<string, number>();
	private readonly lastCanonicalStatusTimes = new Map<string, number>();
	private readonly ventilationObservations = new Map<string, VentilationObservation>();
	private readonly tyreWork = new Map<string, Promise<void>>();
	private readonly tyreThresholds = new Map<string, number>();
	private readonly tyreStatusSnapshots = new Map<string, SaicVehicleStatus>();
	private readonly vehicleCommandsInProgress = new Set<string>();
	private readonly batteryHeatingObservedAt = new Map<string, number>();
	private readonly pairedSeatCommandTimes = new Map<string, number>();
	private lastClimateStatus?: Map<string, { status: SaicVehicleStatus; receivedAt: number }>;
	private readonly commandFeedbackSequence = new CommandFeedbackSequence();
	private readonly pendingSettingEdits = new Map<string, number>();
	private pendingSettingEditsWrite: Promise<void> = Promise.resolve();
	private settingEditSequence = 0;
	private runtimeLanguage = 'en';
	private nativePollingMode: PollingMode = 'standard';
	private nativePollingConfig?: NormalizedMgSaicConfig;
	private effectivePollingConfig?: NormalizedMgSaicConfig;
	private pollingOverrides: PollingRuntimeOverrides = {};
	private readonly pollingCoordinator = new PowerSavingPollingCoordinator();
	private readonly pendingCommandRefreshVins = new Set<string>();
	private readonly batteryGrossCapacityOverrides = new Map<string, number>();
	private readonly batteryNetCapacityOverrides = new Map<string, number>();
	private readonly batteryRawValues = new Map<string, unknown>();
	private readonly batterySocValues = new Map<string, number | null>();
	private readonly lastSocReadings = new Map<string, StateOfChargeReading>();
	private readonly socReadThisCycle = new Set<string>();
	private readonly vehicleElectricRanges = new Map<string, number>();
	private readonly batteryWork = new Map<string, Promise<void>>();
	private readonly batteryResolutionLogs = new Map<string, string>();
	private readonly batteryStateIds = new Map<
		string,
		{
			raw: string;
			grossOverride: string;
			netOverride: string;
			gross: string;
			net: string;
			grossSource: string;
			netSource: string;
			profileCandidates: string;
			overridesCommit: string;
			overrideError: string;
			energy: string;
		}
	>();
	private pollingGeneration = 0;
	private pollingModeGeneration = 0;
	private manualRefreshPending = false;

	private async onReady(): Promise<void> {
		if (this.stopping) {
			return;
		}
		await this.loadRuntimeLanguage();
		if (this.stopping) {
			return;
		}
		await this.recoverInterruptedCommandFeedback();
		if (this.stopping) {
			return;
		}
		const config = this.config as unknown as MgSaicConfig;
		this.nativePollingMode = isPollingMode(config.pollingMode) ? config.pollingMode : 'standard';
		this.nativePollingConfig = normalizeConfig(config);
		this.effectivePollingConfig = this.nativePollingConfig;
		await this.extendObjectAsync('info', { common: { name: getRuntimeName('info') } });
		await this.extendObjectAsync('info.backend', { common: { name: getRuntimeName('backend') } });
		await this.extendObjectAsync('info.connection', { common: { name: getRuntimeName('connection') } });
		await this.extendObjectAsync('info.lastError', { common: { name: getRuntimeName('initializationError') } });
		try {
			await this.migrateLegacyPendingSettingEdits();
		} catch (error) {
			const details = error instanceof Error ? error.message : 'Unknown storage error';
			this.log.warn(`Could not migrate pending setting edits: ${details}`);
		}
		await this.setObjectNotExistsAsync('commands', {
			type: 'channel',
			common: { name: getRuntimeName('commands') },
			native: {},
		});
		await this.setObjectAsync('vehicles', {
			type: 'folder',
			common: { name: 'Vehicles' },
			native: {},
		});
		await this.setObjectNotExistsAsync('commands.refresh', {
			type: 'state',
			common: {
				name: getRuntimeName('refresh'),
				type: 'boolean',
				role: 'button',
				read: false,
				write: true,
			},
			native: {},
		});
		await this.extendObjectAsync('commands.refresh', { common: { name: getRuntimeName('refresh') } });
		if (this.stopping) {
			return;
		}
		await this.setStateAsync('commands.refresh', { val: false, ack: true });
		if (this.stopping) {
			return;
		}
		this.subscribeStates('commands.refresh');
		await this.initializePollingRuntime();
		if (this.stopping) {
			return;
		}
		await this.setState('info.connection', false, true);
		await this.markPersistedSocStale().catch(() => this.log.warn('Could not mark persisted SoC stale at startup.'));
		await this.markPersistedClimateUnavailable().catch(() =>
			this.log.warn('Could not mark persisted climate states unavailable.'),
		);
		await this.setState('info.backend', config.region?.trim() || 'not configured', true);
		if (!(await this.clearDeprecatedCredentials())) {
			const message = 'Could not clear deprecated iSmart login values from the adapter configuration';
			await this.setState('info.lastError', message, true);
			this.scheduleInitializationRetry();
			return;
		}
		const errors = validateConfig({ ...config, ...this.pollingOverrides });
		await this.setState('info.lastError', errors.join('; '), true);
		if (errors.length) {
			this.log.warn(`Configuration is incomplete: ${errors.join('; ')}`);
			return;
		}

		const region = resolveSaicRegion(config.region ?? '');
		if (!region) {
			return;
		}

		try {
			this.client = new SaicApiClient(
				undefined,
				Date.now,
				undefined,
				message => this.log.debug(message),
				undefined,
				{
					setTimeout: (callback, milliseconds) => {
						const timer = this.setTimeout(callback, milliseconds);
						return () => {
							if (timer !== undefined) {
								this.clearTimeout(timer);
							}
						};
					},
				},
			);
			this.loginOptions = {
				...region,
				accountType: config.accountType as 'email' | 'phone',
				accountIdentifier: '',
				phoneCountryCode: config.phoneCountryCode,
				password: '',
			};
			await this.authenticate();
			if (this.stopping) {
				return;
			}
			this.vehicles = await this.client.listVehicles(
				this.loginOptions,
				this.accessToken!,
				this.abortController.signal,
			);
		} catch (error) {
			if (this.stopping) {
				return;
			}
			const details = error instanceof Error ? error.message : 'Unknown initialization error';
			const message = `SAIC initialization failed: ${details}`;
			await this.setState('info.connection', false, true);
			await this.setState('info.lastError', message, true);
			this.log.warn(message);
			this.scheduleInitializationRetry();
			return;
		}

		try {
			await this.loadVehicleObjectIds();
			for (const vehicle of this.vehicles) {
				if (this.stopping) {
					return;
				}
				await this.createVehicleObjects(vehicle);
				const vehicleObjectId = this.getVehicleObjectId(vehicle.vin);
				if (!EXPOSE_SOURCE_STATUS_DATAPOINTS) {
					await this.delObjectAsync(`vehicles.${vehicleObjectId}.cachedStatus`, { recursive: true });
				}
				await this.delObjectAsync(`vehicles.${vehicleObjectId}.canonicalStatus`, { recursive: true });
			}
			this.subscribeStates('vehicles.*.status.charging.statistics.batteryCapacityGrossOverride');
			this.subscribeStates('vehicles.*.status.charging.statistics.batteryCapacityNetOverride');
			this.subscribeStates('vehicles.*.status.charging.statistics.batteryCapacityOverridesCommit');
			await this.initializePowerSavingVehicles();
			try {
				await this.restorePendingSettingEdits();
			} catch (error) {
				const details = error instanceof Error ? error.message : 'Unknown storage error';
				this.log.warn(`Could not restore pending setting edits: ${details}`);
			}
			await this.setState('info.connection', true, true);
			this.initializationRetryCount = 0;
			this.log.info(`SAIC account authenticated; discovered ${this.vehicles.length} vehicle(s).`);
			if (this.vehicles.length === 0) {
				await this.setState('info.lastError', 'No vehicles are linked to this SAIC account', true);
				this.log.warn('No vehicles are linked to this SAIC account.');
				return;
			}

			const intervalSeconds = config.pollIntervalSeconds ?? DEFAULT_POLL_INTERVAL_SECONDS;
			this.pollIntervalMilliseconds = intervalSeconds * 1000;
			await this.refreshVehicleStatuses();
		} catch (error) {
			if (this.stopping) {
				return;
			}
			const details = error instanceof Error ? error.message : 'Unknown local adapter error';
			await this.setState('info.lastError', `Could not initialize vehicle objects: ${details}`, true);
			this.log.error(`Could not initialize vehicle objects: ${details}`);
		}
	}

	private scheduleInitializationRetry(): void {
		if (this.stopping) {
			return;
		}
		this.initializationRetryCount += 1;
		const retryDelayMs = calculateInitializationRetryDelayMs(this.initializationRetryCount);
		if (this.initializationRetryTimer !== undefined) {
			this.clearTimeout(this.initializationRetryTimer);
		}
		this.log.info(
			`Retrying SAIC initialization in ${retryDelayMs / 1000} seconds (${this.initializationRetryCount})`,
		);
		this.initializationRetryTimer = this.setTimeout(() => {
			this.initializationRetryTimer = undefined;
			if (!this.stopping) {
				void this.onReady();
			}
		}, retryDelayMs);
	}

	private async initializePollingRuntime(): Promise<void> {
		const nativeConfig = this.nativePollingConfig;
		if (!nativeConfig) {
			return;
		}
		await this.delObjectAsync('polling.powerSavingMode');
		await this.setObjectNotExistsAsync('polling', {
			type: 'channel',
			common: { name: getRuntimeName('polling') },
			native: {},
		});
		await this.extendObjectAsync('polling', { common: { name: getRuntimeName('polling') } });
		await this.setObjectNotExistsAsync('polling.internal', {
			type: 'channel',
			common: { name: getRuntimeName('polling') },
			native: {},
		});
		const numericStates: Array<{
			id: string;
			name: string;
			min: number;
			max: number;
			unit: string;
		}> = [
			{ id: 'cacheInterval', name: 'cacheInterval', min: 60, max: MAX_POLL_INTERVAL_SECONDS, unit: 's' },
			{ id: 'activeInterval', name: 'activeInterval', min: 60, max: MAX_POLL_INTERVAL_SECONDS, unit: 's' },
			{ id: 'parkedInterval', name: 'parkedInterval', min: 0, max: 35_791, unit: 'min' },
			{
				id: 'afterShutdownInterval',
				name: 'afterShutdownInterval',
				min: 60,
				max: MAX_POLL_INTERVAL_SECONDS,
				unit: 's',
			},
			{ id: 'afterShutdownGrace', name: 'afterShutdownGrace', min: 0, max: 3600, unit: 's' },
			{ id: 'maxLiveAttempts', name: 'maxLiveAttempts', min: 1, max: 5, unit: '' },
			{ id: 'eventInterval', name: 'eventInterval', min: 60, max: MAX_POLL_INTERVAL_SECONDS, unit: 's' },
		];
		for (const state of numericStates) {
			await this.createPollingState(state.id, getRuntimeName(state.name), {
				type: 'number',
				role:
					state.id === 'cacheInterval' || state.id === 'activeInterval' || state.id === 'parkedInterval'
						? 'level'
						: 'level',
				read: true,
				write: true,
				min: state.min,
				max: state.max,
				...(state.unit ? { unit: state.unit } : {}),
			});
		}
		for (const id of ['eventsEnabled', 'refreshAfterCommand']) {
			await this.createPollingState(id, getRuntimeName(id), {
				type: 'boolean',
				role: 'switch',
				read: true,
				write: true,
			});
		}
		await this.createPollingState('resetOverrides', getRuntimeName('resetOverrides'), {
			type: 'boolean',
			role: 'button',
			read: false,
			write: true,
		});
		await this.createPollingState('mode', getRuntimeName('mode'), {
			type: 'string',
			role: 'text',
			read: true,
			write: true,
			states: getPollingModeStates(this.runtimeLanguage),
		});
		for (const id of ['eventsStatus', 'lastError']) {
			await this.createPollingState(id, getRuntimeName(id), {
				type: 'string',
				role: 'text',
				read: true,
				write: false,
			});
		}
		await this.createPollingState('lastEventPoll', getRuntimeName('lastEventPoll'), {
			type: 'string',
			role: 'text',
			read: true,
			write: false,
		});
		await this.removeStateUnit('polling.lastEventPoll');
		await this.setObjectNotExistsAsync(POLLING_RUNTIME_OVERRIDES_STATE, {
			type: 'state',
			common: { name: 'Runtime polling overrides', type: 'string', role: 'json', read: true, write: false },
			native: {},
		});
		this.subscribeStates('polling.*');

		const overrideState = await this.getStateAsync(POLLING_RUNTIME_OVERRIDES_STATE);
		if (typeof overrideState?.val === 'string') {
			try {
				const stored = JSON.parse(overrideState.val) as StoredPollingOverrides;
				const nativeSnapshot = this.nativePollingSnapshot();
				const supportedVersion = stored.version === 1 || stored.version === POLLING_RUNTIME_OVERRIDE_VERSION;
				const comparisonSnapshot =
					stored.version === 1
						? { ...nativeSnapshot, pollingMode: this.nativePollingConfig!.pollingMode }
						: nativeSnapshot;
				if (
					supportedVersion &&
					stored.nativeSnapshot &&
					stored.overrides &&
					typeof stored.overrides === 'object'
				) {
					for (const field of POWER_SAVING_NATIVE_FIELDS) {
						const value = stored.overrides[field];
						if (
							value !== undefined &&
							stored.nativeSnapshot[field] === comparisonSnapshot[field] &&
							this.isValidPollingOverride(field, value)
						) {
							this.pollingOverrides[field] = value as never;
						}
					}
				}
			} catch {
				this.log.warn('Ignoring invalid persisted polling overrides');
			}
		}
		this.effectivePollingConfig = normalizeConfig({ ...nativeConfig, ...this.pollingOverrides });
		const validationErrors = validateConfig(this.effectivePollingConfig);
		if (validationErrors.length) {
			this.pollingOverrides = {};
			this.effectivePollingConfig = nativeConfig;
			this.log.warn(`Ignoring invalid persisted polling overrides: ${validationErrors.join('; ')}`);
		}
		const lastEventPoll = await this.getStateAsync('polling.lastEventPoll');
		await this.setStateAsync('polling.lastEventPoll', {
			val: formatUtcDateTime(lastEventPoll?.val),
			ack: true,
		});
		await this.persistPollingOverrides();
		await this.updatePollingGlobalStates();
	}

	private async createPollingState(
		id: string,
		name: ReturnType<typeof getRuntimeName>,
		common: Omit<ioBroker.StateCommon, 'name'>,
	): Promise<void> {
		const stateId = `polling.${id}`;
		await this.setObjectNotExistsAsync(stateId, { type: 'state', common: { name, ...common }, native: {} });
		await this.extendObjectAsync(stateId, { common: { name, ...common } });
	}

	private async removeStateUnit(stateId: string): Promise<void> {
		const object = await this.getObjectAsync(stateId);
		if (!object || object.common.unit === undefined) {
			return;
		}
		const common = { ...object.common };
		delete common.unit;
		await this.setObjectAsync(stateId, { ...object, common } as ioBroker.StateObject);
	}

	private nativePollingSnapshot(): PollingNativeSnapshot {
		const config = this.nativePollingConfig!;
		return {
			...Object.fromEntries(
				POWER_SAVING_NATIVE_FIELDS.filter(field => field !== 'pollingMode').map(field => [
					field,
					config[field],
				]),
			),
			pollingMode: this.nativePollingMode,
		} as PollingNativeSnapshot;
	}

	private selectedPollingMode(): PollingMode {
		return this.pollingOverrides.pollingMode ?? this.nativePollingMode;
	}

	private currentPollingSettingsOverrides(): PollingSettingsOverrides {
		const config = this.effectivePollingConfig!;
		return {
			powerSavingCacheIntervalSeconds: config.powerSavingCacheIntervalSeconds,
			powerSavingActiveIntervalSeconds: config.powerSavingActiveIntervalSeconds,
			powerSavingAfterShutdownIntervalSeconds: config.powerSavingAfterShutdownIntervalSeconds,
			powerSavingAfterShutdownGraceSeconds: config.powerSavingAfterShutdownGraceSeconds,
			powerSavingParkedIntervalMinutes: config.powerSavingParkedIntervalMinutes,
			powerSavingMaxLiveAttempts: config.powerSavingMaxLiveAttempts,
			powerSavingEventsEnabled: config.powerSavingEventsEnabled,
			powerSavingEventIntervalSeconds: config.powerSavingEventIntervalSeconds,
			powerSavingRefreshAfterCommand: config.powerSavingRefreshAfterCommand,
		};
	}

	private isValidPollingOverride(field: PollingNativeField, value: unknown): boolean {
		if (field === 'pollingMode') {
			return isPollingMode(value);
		}
		if (field === 'powerSavingEventsEnabled' || field === 'powerSavingRefreshAfterCommand') {
			return typeof value === 'boolean';
		}
		if (typeof value !== 'number' || !Number.isInteger(value)) {
			return false;
		}
		if (field === 'powerSavingAfterShutdownGraceSeconds') {
			return value >= 0 && value <= 3600;
		}
		if (field === 'powerSavingParkedIntervalMinutes') {
			return value === 0 || (value >= 60 && value <= 35_791);
		}
		if (field === 'powerSavingMaxLiveAttempts') {
			return value >= 1 && value <= 5;
		}
		return value >= 60 && value <= MAX_POLL_INTERVAL_SECONDS;
	}

	private async persistPollingOverrides(): Promise<void> {
		if (!this.nativePollingConfig) {
			return;
		}
		const stored: StoredPollingOverrides = {
			version: POLLING_RUNTIME_OVERRIDE_VERSION,
			nativeSnapshot: this.nativePollingSnapshot(),
			overrides: this.pollingOverrides,
		};
		await this.setStateAsync(POLLING_RUNTIME_OVERRIDES_STATE, { val: JSON.stringify(stored), ack: true });
	}

	private async updatePollingGlobalStates(): Promise<void> {
		const config = this.effectivePollingConfig;
		if (!config) {
			return;
		}
		const selectedMode = this.selectedPollingMode();
		const values: Record<string, string | number | boolean | null> = {
			cacheInterval: config.powerSavingCacheIntervalSeconds,
			activeInterval: config.powerSavingActiveIntervalSeconds,
			parkedInterval: config.powerSavingParkedIntervalMinutes,
			afterShutdownInterval: config.powerSavingAfterShutdownIntervalSeconds,
			afterShutdownGrace: config.powerSavingAfterShutdownGraceSeconds,
			maxLiveAttempts: config.powerSavingMaxLiveAttempts,
			eventsEnabled: config.powerSavingEventsEnabled,
			eventInterval: config.powerSavingEventIntervalSeconds,
			refreshAfterCommand: config.powerSavingRefreshAfterCommand,
			mode: selectedMode,
			eventsStatus:
				config.pollingMode !== 'powerSaving' || !config.powerSavingEventsEnabled ? 'disabled' : 'unsupported',
			lastError: '',
		};
		for (const [id, value] of Object.entries(values)) {
			await this.setStateAsync(`polling.${id}`, { val: value, ack: true });
		}
	}

	private pollingSettings(): PowerSavingPollingSettings {
		const config = this.effectivePollingConfig!;
		return {
			cacheIntervalSeconds: config.powerSavingCacheIntervalSeconds,
			activeIntervalSeconds: config.powerSavingActiveIntervalSeconds,
			afterShutdownIntervalSeconds: config.powerSavingAfterShutdownIntervalSeconds,
			afterShutdownGraceSeconds: config.powerSavingAfterShutdownGraceSeconds,
			parkedIntervalMinutes: config.powerSavingParkedIntervalMinutes,
		};
	}

	private isPowerSavingMode(): boolean {
		return this.effectivePollingConfig?.pollingMode === 'powerSaving';
	}

	private async applyPollingRuntimeState(id: string, value: unknown): Promise<boolean> {
		if (id === 'resetOverrides') {
			if (value !== true) {
				await this.setStateAsync('polling.resetOverrides', { val: false, ack: true });
				return true;
			}
			const previousConfig = this.effectivePollingConfig;
			this.pollingOverrides = {};
			this.effectivePollingConfig = this.nativePollingConfig;
			await this.persistPollingOverrides();
			await this.setStateAsync('polling.resetOverrides', { val: false, ack: true });
			await this.updatePollingGlobalStates();
			this.pollingGeneration += 1;
			if (previousConfig?.pollingMode !== this.effectivePollingConfig?.pollingMode) {
				this.pollingModeGeneration += 1;
				if (!this.isPowerSavingMode()) {
					this.pendingCommandRefreshVins.clear();
				}
			}
			this.pollTimer.clear();
			if (previousConfig?.pollingMode !== this.effectivePollingConfig?.pollingMode) {
				if (this.isPowerSavingMode()) {
					await this.initializePowerSavingVehicles();
				}
			} else if (this.isPowerSavingMode()) {
				const now = Date.now();
				for (const vehicle of this.vehicles) {
					this.pollingCoordinator.reschedule(vehicle.vin, now, this.pollingSettings());
					await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
				}
			}
			this.scheduleNextPoll();
			return true;
		}

		let nextOverrides: PollingRuntimeOverrides;
		if (id === 'mode') {
			const mode = value;
			if (!isPollingMode(mode)) {
				return false;
			}
			nextOverrides =
				mode !== 'standard' && mode !== 'powerSaving'
					? { pollingMode: mode }
					: { ...this.currentPollingSettingsOverrides(), pollingMode: mode };
		} else if (id in pollingRuntimeStateToField) {
			const field = pollingRuntimeStateToField[id as keyof typeof pollingRuntimeStateToField];
			if (!this.isValidPollingOverride(field, value)) {
				return false;
			}
			const currentMode = this.selectedPollingMode();
			nextOverrides =
				currentMode !== 'standard' && currentMode !== 'powerSaving'
					? { ...this.currentPollingSettingsOverrides(), pollingMode: 'powerSaving' }
					: { ...this.pollingOverrides };
			nextOverrides[field] = value as never;
		} else {
			return false;
		}

		const candidate = normalizeConfig({ ...this.nativePollingConfig!, ...nextOverrides });
		const errors = validateConfig(candidate);
		if (errors.length) {
			await this.setStateAsync('polling.lastError', errors.join('; '), true);
			return false;
		}
		const previousConfig = this.effectivePollingConfig;
		this.pollingOverrides = nextOverrides;
		this.effectivePollingConfig = candidate;
		await this.persistPollingOverrides();
		await this.updatePollingGlobalStates();
		this.pollingGeneration += 1;
		if (previousConfig?.pollingMode !== candidate.pollingMode) {
			this.pollingModeGeneration += 1;
			if (candidate.pollingMode !== 'powerSaving') {
				this.pendingCommandRefreshVins.clear();
			}
		}
		this.pollTimer.clear();
		if (previousConfig?.pollingMode !== candidate.pollingMode && candidate.pollingMode === 'powerSaving') {
			await this.initializePowerSavingVehicles();
		} else if (candidate.pollingMode === 'powerSaving') {
			const now = Date.now();
			for (const vehicle of this.vehicles) {
				this.pollingCoordinator.reschedule(vehicle.vin, now, this.pollingSettings());
				await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
			}
		}
		this.scheduleNextPoll();
		return true;
	}

	private async handlePollingStateChange(id: string, state: ioBroker.State): Promise<boolean> {
		const prefix = `${this.namespace}.polling.`;
		if (!id.startsWith(prefix)) {
			return false;
		}
		const relativeId = id.slice(prefix.length);
		if (relativeId === 'resetOverrides' || relativeId === 'mode' || relativeId in pollingRuntimeStateToField) {
			const accepted = await this.applyPollingRuntimeState(relativeId, state.val);
			if (!accepted) {
				await this.updatePollingGlobalStates();
				await this.setStateAsync('polling.lastError', `Invalid runtime polling value for ${relativeId}`, true);
				this.log.warn(`Ignored invalid runtime polling value for ${relativeId}`);
			}
			return true;
		}
		return false;
	}

	private async clearDeprecatedCredentials(): Promise<boolean> {
		const cleared = await clearDeprecatedNativeCredentials(
			this.config as unknown as Record<string, unknown>,
			config => this.updateConfig(config),
		);
		if (!cleared) {
			this.log.warn('Could not clear deprecated iSmart login values from the adapter configuration');
		}
		return cleared;
	}

	private async resolveCentralCredential(credentialId: string): Promise<AccountLoginCredential> {
		let credential: utils.Credentials.CredentialInfo<utils.Credentials.LoginPasswordCredentials>;
		try {
			credential = await utils.Credentials.getCredentials<utils.Credentials.LoginPasswordCredentials>(
				this,
				credentialId,
			);
		} catch {
			throw new Error('The selected central iSmart credential is unavailable');
		}
		try {
			return getLoginPasswordCredential(credential, values => utils.Credentials.getCredentialForm(values));
		} catch {
			throw new Error('Select a custom Login/Password credential for the iSmart account');
		}
	}

	private async authenticate(): Promise<void> {
		if (!this.client || !this.loginOptions || this.stopping) {
			throw new Error('Adapter is stopping or not initialized');
		}
		const attempt = this.loginHealth.begin();
		try {
			const credentialId = (this.config as unknown as MgSaicConfig).credentialId?.trim();
			if (!credentialId) {
				throw new Error('An ioBroker Login/Password credential is required');
			}
			const credential = await this.resolveCentralCredential(credentialId);
			if (this.stopping) {
				return;
			}
			this.loginOptions.accountIdentifier = credential.accountIdentifier;
			this.loginOptions.password = credential.password;
			const login = await this.client.login(this.loginOptions, this.abortController.signal);
			if (this.stopping) {
				return;
			}
			this.loginHealth.finish(attempt, Date.now());
			this.accessToken = login.accessToken;
			this.accessTokenExpiresAt = Date.now() + login.expiresIn * 1000;
			await this.setState('info.connection', true, true);
		} catch (error) {
			if (!this.stopping) {
				this.loginHealth.finish(attempt, Date.now(), error);
				this.accessTokenExpiresAt = 0; // Retry authentication on the next poll; do not discard the token needed to enter polling.
				await this.setState('info.connection', false, true).catch(() =>
					this.log.warn('Could not update connection status after authentication failed.'),
				);
			}
			throw error;
		}
	}

	private onMessage(message: ioBroker.Message): void {
		if (message?.command === 'getHealth' && message.callback) {
			this.sendTo(
				message.from,
				message.command,
				this.stopping ? [] : this.loginHealth.findings(),
				message.callback,
			);
		}
	}

	private triggerRefresh(manual = false): void {
		if (manual) {
			this.manualRefreshPending = true;
		}
		this.pollTimer.clear();
		void this.refreshVehicleStatuses().catch(error => {
			const details = error instanceof Error ? error.message : 'Unknown refresh error';
			this.log.error(`Vehicle status refresh failed: ${details}`);
		});
	}

	private triggerPostCommandRefresh(vin: string): void {
		if (
			this.stopping ||
			!this.isPowerSavingMode() ||
			!this.effectivePollingConfig?.powerSavingRefreshAfterCommand
		) {
			return;
		}
		this.pendingCommandRefreshVins.add(vin);
		this.triggerRefresh();
	}

	private scheduleNextPoll(): void {
		if (this.stopping) {
			return;
		}
		if (this.isPowerSavingMode()) {
			const nextDueAt = this.pollingCoordinator.nextDueAt();
			if (nextDueAt !== undefined) {
				this.pollTimer.schedule(() => this.triggerRefresh(), Math.max(0, nextDueAt - Date.now()));
			}
			return;
		}
		if (this.pollIntervalMilliseconds === undefined) {
			return;
		}
		this.pollTimer.schedule(() => this.triggerRefresh(), this.pollIntervalMilliseconds);
	}

	private async refreshVehicleStatuses(): Promise<void> {
		if (this.isPowerSavingMode()) {
			await this.refreshPowerSavingVehicleStatuses();
			return;
		}
		if (this.stopping || !this.client || !this.loginOptions || !this.accessToken) {
			return;
		}
		if (!this.refreshPollQueue.request()) {
			return;
		}
		const statusErrors: string[] = [];
		const modeGeneration = this.pollingModeGeneration;
		let followUpUsed = false;
		try {
			do {
				this.refreshPollQueue.clearQueuedRefresh();
				const manualRefresh = this.manualRefreshPending;
				this.manualRefreshPending = false;
				for (const vehicle of this.vehicles) {
					await this.beginSocCycle(vehicle.vin);
				}
				for (const vehicle of this.vehicles) {
					if (this.stopping || this.isPowerSavingMode() || modeGeneration !== this.pollingModeGeneration) {
						break;
					}
					if (Date.now() >= this.accessTokenExpiresAt - 60_000) {
						try {
							await this.authenticate();
						} catch (error) {
							if (this.stopping) {
								break;
							}
							const details = error instanceof Error ? error.message : 'Unknown authentication error';
							statusErrors.push(`SAIC re-authentication failed: ${details}`);
							await this.setState('info.connection', false, true);
							for (const item of this.vehicles) {
								await this.markSocIfNoObservation(item.vin).catch(() =>
									this.log.debug('Could not mark stale SoC.'),
								);
							}
							break;
						}
					}
					if (this.stopping || this.isPowerSavingMode() || modeGeneration !== this.pollingModeGeneration) {
						break;
					}
					try {
						await this.restorePollingCounters(vehicle.vin, Date.now());
						this.pollingCoordinator.markChargingAttempt(vehicle.vin);
						await this.updateVehiclePollingDiagnostics(vehicle.vin);
						const charging = await this.client.getVehicleChargingStatus(
							this.loginOptions,
							this.accessToken,
							vehicle.vin,
							this.abortController.signal,
						);
						this.pollingCoordinator.recordChargingSuccess(vehicle.vin, Date.now());
						await this.createVehicleChargingObjects(vehicle.vin, charging, vehicle.series);
					} catch (error) {
						if (this.stopping) {
							break;
						}
						const details = error instanceof Error ? error.message : 'Unknown charging data error';
						await this.markStateOfChargeUnavailable(vehicle.vin);
						statusErrors.push(`Charging data request failed for ${vehicle.vin}: ${details}`);
						this.log.warn(`Could not retrieve charging data for vehicle ${vehicle.vin}: ${details}`);
					}
					let status: SaicVehicleStatus;
					if (this.stopping || this.isPowerSavingMode() || modeGeneration !== this.pollingModeGeneration) {
						break;
					}
					const requestOptions = {
						canStartAttempt: () =>
							!this.stopping &&
							!this.isPowerSavingMode() &&
							modeGeneration === this.pollingModeGeneration,
						onAttempt: async () => {
							const attemptTime = Date.now();
							await this.restorePollingCounters(vehicle.vin, attemptTime);
							this.pollingCoordinator.markLiveAttempt(
								vehicle.vin,
								attemptTime,
								manualRefresh ? 'manual' : 'standard',
							);
							await this.updateVehiclePollingDiagnostics(vehicle.vin, attemptTime);
						},
					};
					try {
						this.log.debug(`Refreshing live status for ${vehicle.vin}`);
						status = await this.client.getVehicleStatus(
							this.loginOptions,
							this.accessToken,
							vehicle.vin,
							this.abortController.signal,
							requestOptions,
						);
					} catch (error) {
						if (
							this.stopping ||
							this.isPowerSavingMode() ||
							modeGeneration !== this.pollingModeGeneration
						) {
							break;
						}
						if (error instanceof SaicHttpError && (error.status === 401 || error.status === 403)) {
							try {
								await this.authenticate();
								status = await this.client.getVehicleStatus(
									this.loginOptions,
									this.accessToken,
									vehicle.vin,
									this.abortController.signal,
									requestOptions,
								);
							} catch (reauthError) {
								if (this.stopping) {
									break;
								}
								const details =
									reauthError instanceof Error ? reauthError.message : 'Unknown authentication error';
								statusErrors.push(`SAIC re-authentication failed for ${vehicle.vin}: ${details}`);
								await this.setState('info.connection', false, true);
								continue;
							}
						} else {
							const details = error instanceof Error ? error.message : 'Unknown error';
							const diagnostic =
								error instanceof SaicRemoteInstructionError
									? `SAIC/MG returned remote instruction code 4 for ${vehicle.vin}; this is a response from the MG/SAIC service or vehicle, not an adapter parsing/processing error. Diagnostic: ${details}`
									: details;
							statusErrors.push(`Vehicle status request failed for ${vehicle.vin}: ${diagnostic}`);
							this.log.warn(
								`Could not retrieve current status for vehicle ${vehicle.vin}: ${diagnostic}`,
							);
							let cachedStatus: SaicVehicleStatus;
							try {
								this.log.debug(`Refreshing cached status as fallback for ${vehicle.vin}`);
								await this.restorePollingCounters(vehicle.vin, Date.now());
								this.pollingCoordinator.markCacheAttempt(vehicle.vin);
								await this.updateVehiclePollingDiagnostics(vehicle.vin);
								cachedStatus = await this.client.getCachedVehicleStatus(
									this.loginOptions,
									this.accessToken,
									vehicle.vin,
									this.abortController.signal,
								);
								this.pollingCoordinator.recordCacheFetchSuccess(vehicle.vin, Date.now());
								await this.updateVehiclePollingDiagnostics(vehicle.vin);
							} catch (cacheError) {
								if (this.stopping) {
									break;
								}
								const cacheDetails = cacheError instanceof Error ? cacheError.message : 'Unknown error';
								statusErrors.push(
									`Cached vehicle status request failed for ${vehicle.vin}: ${cacheDetails}`,
								);
								this.log.warn(
									`Could not retrieve cached status for vehicle ${vehicle.vin}: ${cacheDetails}`,
								);
								continue;
							}
							try {
								if (EXPOSE_SOURCE_STATUS_DATAPOINTS) {
									await this.createVehicleStatusObjects(
										vehicle.vin,
										cachedStatus,
										'cachedStatus',
										'cachedStatus',
									);
								}
								await this.createCanonicalVehicleStatusObjects(vehicle.vin, cachedStatus, 'cached');
							} catch (error) {
								const writeDetails =
									error instanceof Error ? error.message : 'Unknown state write error';
								statusErrors.push(`Could not write cached status for ${vehicle.vin}: ${writeDetails}`);
								this.log.error(`Could not write cached status for ${vehicle.vin}: ${writeDetails}`);
							}
							continue;
						}
					}
					if (this.stopping) {
						break;
					}
					if (!isVehicleStatusNotOlder(status.statusTime, this.lastStatusTimes.get(vehicle.vin))) {
						statusErrors.push(`Ignored older live status for ${vehicle.vin}`);
						continue;
					}
					const originalTripStatus = status;
					if (status.basicVehicleStatus.mileage === undefined) {
						try {
							await this.restorePollingCounters(vehicle.vin, Date.now());
							this.pollingCoordinator.markCacheAttempt(vehicle.vin);
							await this.updateVehiclePollingDiagnostics(vehicle.vin);
							const cachedStatus = await this.client.getCachedVehicleStatus(
								this.loginOptions,
								this.accessToken,
								vehicle.vin,
								this.abortController.signal,
							);
							this.pollingCoordinator.recordCacheFetchSuccess(vehicle.vin, Date.now());
							await this.updateVehiclePollingDiagnostics(vehicle.vin);
							// Reuse this already requested status solely with its own vehicle timestamp.
							if (!this.stopping) {
								await this.updateSocFromStatus(vehicle.vin, cachedStatus);
							}
							const cachedMileage = cachedStatus.basicVehicleStatus.mileage;
							const mileage = resolveOdometerValue(undefined, cachedMileage);
							if (mileage !== undefined) {
								status = {
									...status,
									basicVehicleStatus: { ...status.basicVehicleStatus, mileage },
								};
								this.log.debug(
									`Used cached odometer for ${vehicle.vin} because live status omitted mileage`,
								);
							}
						} catch (cacheError) {
							if (this.stopping) {
								break;
							}
							const details = cacheError instanceof Error ? cacheError.message : 'Unknown cache error';
							this.log.debug(`Could not retrieve cached odometer for ${vehicle.vin}: ${details}`);
						}
					}
					try {
						this.log.debug(
							`Received live status for ${vehicle.vin}: ${Object.keys(status.basicVehicleStatus).length} basic fields, statusTime ${status.statusTime ?? 'missing'}`,
						);
						if (EXPOSE_SOURCE_STATUS_DATAPOINTS) {
							await this.createVehicleStatusObjects(vehicle.vin, status, 'liveStatus', 'liveStatus');
						}
						await this.createCanonicalVehicleStatusObjects(vehicle.vin, status, 'live', originalTripStatus);
						if (!this.stopping && status.statusTime !== undefined) {
							this.lastStatusTimes.set(vehicle.vin, status.statusTime);
							if (
								isVehicleStatusNotOlder(
									status.statusTime,
									this.lastCanonicalStatusTimes.get(vehicle.vin),
								)
							) {
								this.lastCanonicalStatusTimes.set(vehicle.vin, status.statusTime);
							}
						}
						this.pollingCoordinator.recordLiveStatus(
							vehicle.vin,
							status,
							Date.now(),
							this.pollingSettings(),
						);
						await this.updateVehiclePollingDiagnostics(vehicle.vin);
						this.log.debug(`Created/updated live status objects for ${vehicle.vin}`);
					} catch (error) {
						const details = error instanceof Error ? error.message : 'Unknown state write error';
						statusErrors.push(`Could not write live status for ${vehicle.vin}: ${details}`);
						this.log.error(`Could not write live status for ${vehicle.vin}: ${details}`);
					}
				}
				for (const vehicle of this.vehicles) {
					await this.expireClimateObservations(vehicle.vin).catch(() =>
						this.log.debug('Could not expire climate observations.'),
					);
				}
				if (this.refreshPollQueue.hasQueuedRefresh && followUpUsed) {
					this.refreshPollQueue.clearQueuedRefresh();
				} else if (this.refreshPollQueue.hasQueuedRefresh) {
					followUpUsed = true;
				}
			} while (this.refreshPollQueue.hasQueuedRefresh && !this.stopping);
			if (!this.stopping) {
				await this.setState('info.lastError', statusErrors.join('; '), true);
				await this.recordPollingError(statusErrors.join('; '));
			}
		} finally {
			this.refreshPollQueue.finish(
				this.stopping,
				() => this.triggerRefresh(),
				() => this.scheduleNextPoll(),
			);
		}
	}

	private async refreshPowerSavingVehicleStatuses(): Promise<void> {
		if (this.stopping || !this.client || !this.loginOptions || !this.accessToken || !this.effectivePollingConfig) {
			return;
		}
		if (!this.refreshPollQueue.request()) {
			return;
		}
		const statusErrors: string[] = [];
		let followUpUsed = false;
		try {
			do {
				this.refreshPollQueue.clearQueuedRefresh();
				const manualRefresh = this.manualRefreshPending;
				this.manualRefreshPending = false;
				const generation = this.pollingGeneration;
				for (const vehicle of this.vehicles) {
					if (
						this.stopping ||
						(!manualRefresh && (!this.isPowerSavingMode() || generation !== this.pollingGeneration))
					) {
						break;
					}
					await this.beginSocCycle(vehicle.vin);
					const commandRefresh = this.pendingCommandRefreshVins.delete(vehicle.vin);
					let progress = this.pollingCoordinator.get(vehicle.vin);
					if (!progress) {
						this.pollingCoordinator.initialize(vehicle.vin, Date.now(), this.pollingSettings());
						await this.restorePollingCounters(vehicle.vin, Date.now());
						progress = this.pollingCoordinator.get(vehicle.vin)!;
					}
					let now = Date.now();
					this.pollingCoordinator.expireEvidence(vehicle.vin, now, this.pollingSettings());
					await this.restorePollingCounters(vehicle.vin, now);

					if (manualRefresh || now >= progress.nextCacheAt) {
						try {
							if (now >= this.accessTokenExpiresAt - 60_000) {
								await this.authenticate();
								if (this.stopping || (!manualRefresh && generation !== this.pollingGeneration)) {
									break;
								}
								if (!this.accessToken) {
									throw new Error('SAIC authentication did not return an access token');
								}
							}
							this.pollingCoordinator.markCacheAttempt(vehicle.vin);
							await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
							let cachedStatus: SaicVehicleStatus;
							try {
								cachedStatus = await this.client.getCachedVehicleStatus(
									this.loginOptions,
									this.accessToken,
									vehicle.vin,
									this.abortController.signal,
								);
							} catch (error) {
								if (!(
									error instanceof SaicHttpError &&
									(error.status === 401 || error.status === 403)
								)) {
									throw error;
								}
								await this.authenticate();
								if (
									this.stopping ||
									(!manualRefresh &&
										(generation !== this.pollingGeneration || !this.isPowerSavingMode()))
								) {
									break;
								}
								if (!this.accessToken) {
									throw new Error('SAIC authentication did not return an access token');
								}
								this.pollingCoordinator.markCacheAttempt(vehicle.vin);
								await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
								cachedStatus = await this.client.getCachedVehicleStatus(
									this.loginOptions,
									this.accessToken,
									vehicle.vin,
									this.abortController.signal,
								);
							}
							now = Date.now();
							this.pollingCoordinator.recordCacheFetchSuccess(vehicle.vin, now);
							if (this.canAcceptPowerSavingStatus(vehicle.vin, cachedStatus, now)) {
								this.pollingCoordinator.recordCacheStatus(
									vehicle.vin,
									cachedStatus,
									now,
									this.pollingSettings(),
								);
								await this.createCanonicalVehicleStatusObjects(vehicle.vin, cachedStatus, 'cached');
								if (cachedStatus.statusTime !== undefined) {
									this.lastStatusTimes.set(vehicle.vin, cachedStatus.statusTime);
								}
							} else {
								this.log.debug(`Ignored older cached status for ${vehicle.vin}`);
							}
						} catch (error) {
							if (this.stopping) {
								break;
							}
							const details = error instanceof Error ? error.message : 'Unknown cache error';
							statusErrors.push(`Cached vehicle status request failed for ${vehicle.vin}: ${details}`);
							this.log.debug(`Could not retrieve cached status for ${vehicle.vin}: ${details}`);
							await this.recordPollingError(`Cache request failed for ${vehicle.vin}: ${details}`);
							await this.markSocIfNoObservation(vehicle.vin).catch(() =>
								this.log.debug('Could not mark stale SoC.'),
							);
						} finally {
							this.pollingCoordinator.finishCacheCycle(vehicle.vin, Date.now(), this.pollingSettings());
							await this.updateVehiclePollingDiagnostics(vehicle.vin);
						}
					}

					if (
						this.stopping ||
						(!manualRefresh && (generation !== this.pollingGeneration || !this.isPowerSavingMode()))
					) {
						break;
					}
					const decision = manualRefresh
						? { allowed: true, reason: 'manual' as const, intervalSeconds: 0 }
						: commandRefresh
							? { allowed: true, reason: 'command' as const, intervalSeconds: 0 }
							: this.pollingCoordinator.decideLive(vehicle.vin, Date.now(), this.pollingSettings());
					const reason = manualRefresh ? 'manual' : commandRefresh ? 'command' : decision.reason;
					const canStartPowerSavingRequest = (): boolean =>
						!this.stopping &&
						(manualRefresh || (generation === this.pollingGeneration && this.isPowerSavingMode())) &&
						(manualRefresh ||
							commandRefresh ||
							this.pollingCoordinator.decideLive(vehicle.vin, Date.now(), this.pollingSettings())
								.allowed);
					let liveSucceeded = false;
					try {
						const result = await executePowerSavingRequestCycle<SaicVehicleStatus>(
							{
								manualRefresh,
								commandRefresh,
								liveAllowed: decision.allowed,
								liveReason: reason,
							},
							{
								beforeRequests: async () => {
									if (Date.now() >= this.accessTokenExpiresAt - 60_000) {
										await this.authenticate();
									}
									if (!canStartPowerSavingRequest()) {
										throw new SaicVehicleStatusPolicyError();
									}
								},
								requestCharging: async () => {
									await this.restorePollingCounters(vehicle.vin, Date.now());
									if (!canStartPowerSavingRequest()) {
										throw new SaicVehicleStatusPolicyError();
									}
									this.pollingCoordinator.markChargingAttempt(vehicle.vin);
									const chargingRequest = this.client!.getVehicleChargingStatus(
										this.loginOptions!,
										this.accessToken!,
										vehicle.vin,
										this.abortController.signal,
									);
									void this.updateVehiclePollingDiagnostics(vehicle.vin).catch(error =>
										this.log.debug(
											`Could not update polling diagnostics for ${vehicle.vin}: ${String(error)}`,
										),
									);
									const charging = await chargingRequest;
									if (this.stopping || (!manualRefresh && generation !== this.pollingGeneration)) {
										throw new SaicVehicleStatusPolicyError();
									}
									this.pollingCoordinator.recordChargingSuccess(vehicle.vin, Date.now());
									await this.createVehicleChargingObjects(vehicle.vin, charging, vehicle.series);
								},
								onChargingError: async error => {
									if (this.stopping || (!manualRefresh && generation !== this.pollingGeneration)) {
										return;
									}
									await this.markStateOfChargeUnavailable(vehicle.vin).catch(() =>
										this.log.debug('Could not mark unavailable state-of-charge data.'),
									);
									const details =
										error instanceof Error ? error.message : 'Unknown charging data error';
									statusErrors.push(`Charging data request failed for ${vehicle.vin}: ${details}`);
									this.log.debug(`Could not retrieve charging data for ${vehicle.vin}: ${details}`);
								},
								requestLive: () =>
									requestPowerSavingLiveStatus({
										client: this.client!,
										loginOptions: this.loginOptions!,
										accessToken: () => this.accessToken!,
										vin: vehicle.vin,
										signal: this.abortController.signal,
										maxAttempts: this.effectivePollingConfig!.powerSavingMaxLiveAttempts,
										canStartAttempt: canStartPowerSavingRequest,
										authenticate: () => this.authenticate(),
										onAttempt: async () => {
											await this.restorePollingCounters(vehicle.vin, Date.now());
										},
										onAttemptStarted: () => {
											const attemptTime = Date.now();
											this.pollingCoordinator.markLiveAttempt(vehicle.vin, attemptTime, reason);
											void this.updateVehiclePollingDiagnostics(vehicle.vin, attemptTime).catch(
												error =>
													this.log.debug(
														`Could not update polling diagnostics for ${vehicle.vin}: ${String(error)}`,
													),
											);
										},
									}),
							},
						);
						if (!result.liveStarted) {
							await this.updateVehiclePollingDiagnostics(vehicle.vin);
							continue;
						}
						const status = result.status!;
						if (this.stopping || (!manualRefresh && generation !== this.pollingGeneration)) {
							break;
						}
						if (!this.canAcceptPowerSavingStatus(vehicle.vin, status)) {
							throw new Error('Ignored older live vehicle status');
						}
						this.pollingCoordinator.recordLiveStatus(
							vehicle.vin,
							status,
							Date.now(),
							this.pollingSettings(),
						);
						await this.createCanonicalVehicleStatusObjects(vehicle.vin, status, 'live');
						if (status.statusTime !== undefined) {
							this.lastStatusTimes.set(vehicle.vin, status.statusTime);
						}
						liveSucceeded = true;
					} catch (error) {
						if (this.stopping || (!manualRefresh && generation !== this.pollingGeneration)) {
							break;
						}
						if (!(error instanceof SaicVehicleStatusPolicyError)) {
							const details = error instanceof Error ? error.message : 'Unknown live status error';
							statusErrors.push(`Vehicle status request failed for ${vehicle.vin}: ${details}`);
							this.pollingCoordinator.recordLiveFailure(vehicle.vin, Date.now(), this.pollingSettings());
							this.log.debug(`Could not retrieve live status for ${vehicle.vin}: ${details}`);
							await this.recordPollingError(`Live request failed for ${vehicle.vin}: ${details}`);
							await this.markSocIfNoObservation(vehicle.vin).catch(() =>
								this.log.debug('Could not mark stale SoC.'),
							);
						}
					}
					if (liveSucceeded) {
						this.pollingCoordinator.finishLiveCycle(vehicle.vin, Date.now(), this.pollingSettings());
					}
					await this.updateVehiclePollingDiagnostics(vehicle.vin);
				}
				for (const vehicle of this.vehicles) {
					await this.expireClimateObservations(vehicle.vin).catch(() =>
						this.log.debug('Could not expire climate observations.'),
					);
				}
				if (this.refreshPollQueue.hasQueuedRefresh && followUpUsed) {
					this.refreshPollQueue.clearQueuedRefresh();
				} else if (this.refreshPollQueue.hasQueuedRefresh) {
					followUpUsed = true;
				}
			} while (this.refreshPollQueue.hasQueuedRefresh && !this.stopping);
			if (!this.stopping) {
				await this.setState('info.lastError', statusErrors.join('; '), true);
				await this.recordPollingError(statusErrors.join('; '));
			}
		} finally {
			this.refreshPollQueue.finish(
				this.stopping,
				() => this.triggerRefresh(),
				() => this.scheduleNextPoll(),
			);
		}
	}

	private async loadRuntimeLanguage(): Promise<void> {
		try {
			const systemConfig = await this.getForeignObjectAsync('system.config');
			const language = systemConfig?.common?.language;
			if (typeof language === 'string') {
				this.runtimeLanguage = language;
			}
		} catch {
			this.runtimeLanguage = 'en';
		}
	}

	private onStateChange(id: string, state: ioBroker.State | null | undefined): void {
		if (this.stopping) {
			return;
		}
		const eventId = normalizeStateChangeId(id, this.namespace);
		if (isRefreshCommand(id, this.namespace, state)) {
			void this.setStateAsync('commands.refresh', { val: false, ack: true }).catch(error => {
				const details = error instanceof Error ? error.message : 'Unknown state error';
				this.log.error(`Could not acknowledge refresh command: ${details}`);
			});
			this.triggerRefresh(true);
			return;
		}
		if (eventId.startsWith(`${this.namespace}.polling.`)) {
			if (state && !state.ack) {
				void this.handlePollingStateChange(eventId, state).catch(error => {
					const details = error instanceof Error ? error.message : 'Unknown polling state error';
					this.log.error(`Could not process runtime polling setting: ${details}`);
				});
			}
			return;
		}
		if (!state || state.ack) {
			return;
		}
		const accessSettingVehicle = this.vehicles.find(({ vin }) => {
			const root = `vehicles.${this.getVehicleObjectId(vin)}`;
			return [
				'commands.access.windowControlEnabled',
				'commands.access.powerTailgateEnabled',
				'status.tires.tyrePressureLowThreshold',
			].some(path => eventId === `${this.namespace}.${root}.${path}`);
		});
		if (accessSettingVehicle) {
			void this.handleAccessSetting(accessSettingVehicle, eventId.slice(this.namespace.length + 1), state).catch(
				() => this.log.error('Could not update vehicle access or tyre setting.'),
			);
			return;
		}
		for (const vehicle of this.vehicles) {
			const control = climateControlKeys.find(
				key => eventId === `${this.namespace}.${this.climateControlId(vehicle.vin, key)}`,
			);
			if (control) {
				void this.executeClimateControl(vehicle, control, state.val).catch(() =>
					this.log.error('Could not complete climate state handling.'),
				);
				return;
			}
		}
		const batteryVehicle = this.vehicles.find(({ vin }) => {
			const ids = this.batteryStateIds.get(vin.toLowerCase());
			return (
				ids &&
				[ids.grossOverride, ids.netOverride, ids.overridesCommit].some(
					id => eventId === `${this.namespace}.${id}`,
				)
			);
		});
		if (batteryVehicle) {
			const ids = this.batteryStateIds.get(batteryVehicle.vin.toLowerCase())!;
			void this.enqueueBatteryWork(batteryVehicle.vin, () => {
				if (eventId === `${this.namespace}.${ids.overridesCommit}`) {
					return this.handleBatteryCapacityPairCommit(batteryVehicle.vin, state);
				}
				const kind = eventId === `${this.namespace}.${ids.grossOverride}` ? 'gross' : 'net';
				return this.handleBatteryCapacityOverride(batteryVehicle.vin, state, kind);
			}).catch(() => this.log.error('Could not process battery capacity override'));
			return;
		}
		const settingAction = settingActions.find(({ id: actionId }) =>
			this.vehicles.some(
				({ vin }) => eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, actionId)}`,
			),
		);
		const settingVehicle = this.vehicles.find(
			({ vin }) =>
				settingAction && eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, settingAction.id)}`,
		);
		if (settingAction && settingVehicle) {
			if (state.val === true) {
				void this.executeVehicleSetting(settingVehicle.vin, settingAction.id).catch(() =>
					this.log.error('Could not complete vehicle setting state handling.'),
				);
			}
			return;
		}
		const settingInput = this.vehicles
			.flatMap(({ vin }) =>
				Object.keys(settingGroups)
					.filter(stateId => stateId !== 'driverSeatHeatLevel' && stateId !== 'passengerSeatHeatLevel')
					.map(stateId => ({ vin, stateId })),
			)
			.find(({ vin, stateId }) => eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, stateId)}`);
		if (settingInput) {
			const stateId = this.vehicleCommandStatePath(settingInput.vin, settingInput.stateId);
			this.pendingSettingEdits.set(stateId, ++this.settingEditSequence);
			void this.acknowledgeSettingEdit(stateId, state.val);
			return;
		}
		const seatHeating = this.vehicles
			.flatMap(({ vin }) =>
				(['driverSeatHeatLevel', 'passengerSeatHeatLevel'] as const).map(stateId => ({ vin, stateId })),
			)
			.find(({ vin, stateId }) => eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, stateId)}`);
		if (seatHeating) {
			const seat = seatHeating.stateId === 'driverSeatHeatLevel' ? 'driver' : 'passenger';
			void this.executeSeatHeating(seatHeating.vin, seat, state.val).catch(() =>
				this.log.error('Could not complete seat heating state handling.'),
			);
			return;
		}
		if (state.val !== true) {
			return;
		}
		const commandEntry = vehicleCommands.find(({ id: commandId }) =>
			this.vehicles.some(
				({ vin }) => eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, commandId)}`,
			),
		);
		const vehicle = this.vehicles.find(
			({ vin }) =>
				commandEntry && eventId === `${this.namespace}.${this.vehicleCommandStatePath(vin, commandEntry.id)}`,
		);
		if (!commandEntry || !vehicle) {
			return;
		}
		void this.executeVehicleCommand(vehicle.vin, commandEntry.id).catch(() =>
			this.log.error('Could not complete vehicle command state handling.'),
		);
	}

	private async acknowledgeSettingEdit(stateId: string, value: ioBroker.StateValue): Promise<void> {
		try {
			await this.persistPendingSettingEdits();
			await this.setStateAsync(stateId, { val: value, ack: true });
		} catch (error) {
			const details = error instanceof Error ? error.message : 'Unknown state error';
			this.log.error(`Could not persist pending setting ${stateId}: ${details}`);
		}
	}

	private async persistPendingSettingEdits(): Promise<void> {
		const write = this.pendingSettingEditsWrite
			.catch(() => undefined)
			.then(async () => {
				await this.writePendingSettingEditsFile(serializePendingSettingEdits(this.pendingSettingEdits.keys()));
			});
		this.pendingSettingEditsWrite = write;
		await write;
	}

	private async migrateLegacyPendingSettingEdits(): Promise<void> {
		const legacyObject = await this.getObjectAsync('internal.pendingSettingEdits');
		if (legacyObject) {
			const legacyState = await this.getStateAsync('internal.pendingSettingEdits');
			const savedFileValue = await this.readPendingSettingEditsFile();
			await migrateLegacyPendingSettingEdits(
				savedFileValue,
				{ exists: true, value: legacyState?.val },
				serialized => this.writePendingSettingEditsFile(serialized),
				() => this.delObjectAsync('internal.pendingSettingEdits'),
			);
		}

		const internalObject = await this.getObjectAsync('internal');
		if (!internalObject) {
			return;
		}
		const children = await this.getObjectListAsync({
			startkey: `${this.namespace}.internal.`,
			endkey: `${this.namespace}.internal.\u9999`,
		});
		if (children.rows.length === 0) {
			await this.delObjectAsync('internal');
		}
	}

	private async readPendingSettingEditsFile(): Promise<string | undefined> {
		try {
			return await readFile(this.getPendingSettingEditsFilePath(), 'utf8');
		} catch (error) {
			if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
				return undefined;
			}
			throw error;
		}
	}

	private async writePendingSettingEditsFile(serialized: string): Promise<void> {
		const target = this.getPendingSettingEditsFilePath();
		await mkdir(dirname(target), { recursive: true });
		const temporary = `${target}.${randomUUID()}.tmp`;
		try {
			await writeFile(temporary, serialized, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
			await rename(temporary, target);
		} finally {
			await rm(temporary, { force: true }).catch(() => undefined);
		}
	}

	private getPendingSettingEditsFilePath(): string {
		return join(utils.getAbsoluteInstanceDataDir(this), PENDING_SETTING_EDITS_FILE);
	}

	private async restorePendingSettingEdits(): Promise<void> {
		const validStateIds = new Set(
			this.vehicles.flatMap(({ vin }) =>
				Object.keys(settingGroups)
					.filter(stateId => stateId !== 'driverSeatHeatLevel' && stateId !== 'passengerSeatHeatLevel')
					.map(stateId => this.vehicleCommandStatePath(vin, stateId)),
			),
		);
		const savedFileValue = await this.readPendingSettingEditsFile();
		for (const stateId of parsePendingSettingEdits(savedFileValue, validStateIds)) {
			this.pendingSettingEdits.set(stateId, ++this.settingEditSequence);
		}
		for (const stateId of validStateIds) {
			const currentState = await this.getStateAsync(stateId);
			if (currentState && !currentState.ack && !this.pendingSettingEdits.has(stateId)) {
				this.pendingSettingEdits.set(stateId, ++this.settingEditSequence);
			}
		}
		await this.persistPendingSettingEdits();
	}

	private async loadVehicleObjectIds(): Promise<void> {
		const objects = await this.getObjectListAsync({
			startkey: `${this.namespace}.vehicles.`,
			endkey: `${this.namespace}.vehicles.\u9999`,
		});
		const namespacePrefix = `${this.namespace}.`;
		const existingDeviceIds = objects.rows
			.filter(row => row.value.type === 'device' && row.id.startsWith(namespacePrefix))
			.map(row => row.id.slice(namespacePrefix.length));
		const existingVehicleObjectIds = indexExistingVehicleObjectIds(existingDeviceIds);
		this.vehicleObjectIds = new Map();
		for (const { vin } of this.vehicles) {
			this.vehicleObjectIds.set(vin.toLowerCase(), resolveVehicleObjectId(existingVehicleObjectIds, vin));
		}
	}

	private getVehicleObjectId(vin: string): string {
		return this.vehicleObjectIds.get(vin.toLowerCase()) ?? vin;
	}

	private vehicleCommandStatePath(vin: string, id: string): string {
		return vehicleCommandPath(this.getVehicleObjectId(vin), id);
	}

	private async writeCommandFeedbackStates(commandsPath: string, text: string, succeeded: boolean): Promise<void> {
		const writes = await Promise.allSettled([
			Promise.resolve().then(() => this.setStateAsync(`${commandsPath}.lastCommand`, { val: text, ack: true })),
			Promise.resolve().then(() =>
				this.setStateAsync(`${commandsPath}.lastCommandSucceeded`, { val: succeeded, ack: true }),
			),
		]);
		const failedWrite = writes.find(write => write.status === 'rejected');
		if (failedWrite?.status === 'rejected') {
			throw failedWrite.reason;
		}
	}

	private async recoverInterruptedCommandFeedback(): Promise<void> {
		const namespacePrefix = `${this.namespace}.`;
		try {
			const objects = await this.getObjectListAsync({
				startkey: `${namespacePrefix}vehicles.`,
				endkey: `${namespacePrefix}vehicles.\u9999`,
			});
			for (const row of objects.rows) {
				if (this.stopping) {
					return;
				}
				if (row.value.type !== 'state' || !row.id.endsWith('.commands.lastCommand')) {
					continue;
				}
				const stateId = row.id.slice(namespacePrefix.length);
				try {
					const state = await this.getStateAsync(stateId);
					const commandId = findInProgressCommandFeedback(state?.val, commandFeedbackCommandIds);
					if (!commandId) {
						continue;
					}
					const commandsPath = stateId.slice(0, -'.lastCommand'.length);
					await this.writeCommandFeedbackStates(
						commandsPath,
						formatCommandFeedback(commandId, 'interrupted', this.runtimeLanguage),
						false,
					);
				} catch (error) {
					const details = error instanceof Error ? error.message : 'Unknown state error';
					this.log.warn(`Could not recover interrupted command feedback for ${stateId}: ${details}`);
				}
			}
		} catch (error) {
			const details = error instanceof Error ? error.message : 'Unknown object-list error';
			this.log.warn(`Could not scan for interrupted command feedback: ${details}`);
		}
	}

	private async setLastCommandFeedback(
		vin: string,
		commandId: string,
		status: CommandFeedbackStatus,
		attempt: number,
	): Promise<void> {
		const commandsPath = `vehicles.${this.getVehicleObjectId(vin)}.commands`;
		try {
			await this.commandFeedbackSequence.writeIfCurrent(vin, attempt, async () => {
				if (this.stopping) {
					return;
				}
				await this.writeCommandFeedbackStates(
					commandsPath,
					formatCommandFeedback(commandId, status, this.runtimeLanguage),
					isCommandSuccessful(status),
				);
			});
		} catch {
			this.log.warn('Could not update last API command feedback');
		}
	}

	private async markPersistedClimateUnavailable(): Promise<void> {
		const prefix = `${this.namespace}.vehicles.`;
		const objects = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\u9999` });
		for (const row of objects.rows) {
			if (this.stopping) {
				return;
			}
			if (
				row.value.type === 'state' &&
				row.id.startsWith(prefix) &&
				(row.value.native?.climateCapability === true ||
					/^vehicles\.[^.]+\.status\.(?:climate\.climateMode|charging\.session\.batteryHeating(?:Active|StopReason))$/.test(
						row.id.slice(this.namespace.length + 1),
					))
			) {
				await this.setStateAsync(row.id.slice(this.namespace.length + 1), { val: null, ack: true });
			}
		}
	}

	/** Clear derived values at the ordinary polling cadence without waking the car. */
	private async expireClimateObservations(vin: string): Promise<void> {
		if (this.stopping) {
			return;
		}
		const key = vin.toLowerCase();
		const observation = this.lastClimateStatus?.get(key);
		const timestamp = observation?.status.statusTime;
		if (
			observation &&
			(typeof timestamp !== 'number' ||
				!Number.isFinite(timestamp) ||
				Date.now() - timestamp * 1000 > 900_000 ||
				timestamp * 1000 > Date.now())
		) {
			this.lastClimateStatus?.delete(key);
			for (const id of [
				`vehicles.${this.getVehicleObjectId(vin)}.status.climate.climateMode`,
				...climateControlKeys.map(control => this.climateControlId(vin, control)),
			]) {
				const current = await this.getStateAsync(id);
				if (current?.ack && current.val !== null) {
					await this.setStateAsync(id, { val: null, ack: true });
				}
			}
		}
		const chargingAt = this.batteryHeatingObservedAt.get(key);
		if (chargingAt !== undefined && (Date.now() - chargingAt > 900_000 || chargingAt > Date.now())) {
			await this.writeBatteryHeatingStatus(vin);
		}
	}

	private climateControlId(vin: string, key: ClimateControl): string {
		const group =
			key === 'climateMode' || key === 'airConditioning' || key === 'frontDefrostSwitch' ? 'climate' : 'heating';
		return `vehicles.${this.getVehicleObjectId(vin)}.commands.${group}.${key}`;
	}

	private async writeClimateControls(vin: string, status: SaicVehicleStatus): Promise<void> {
		const vehicle = this.vehicles.find(item => item.vin.toLowerCase() === vin.toLowerCase());
		const series = vehicle?.series;
		const map = (this.lastClimateStatus ??= new Map());
		map.set(vin.toLowerCase(), { status, receivedAt: Date.now() });
		const timestamp = status.statusTime;
		const fresh =
			typeof timestamp === 'number' &&
			Number.isFinite(timestamp) &&
			timestamp * 1000 <= Date.now() &&
			Date.now() - timestamp * 1000 <= 900_000;
		const mode = fresh ? decodeClimateMode(status.basicVehicleStatus.remoteClimateStatus, series) : null;
		const modeId = `vehicles.${this.getVehicleObjectId(vin)}.status.climate.climateMode`;
		if (mode !== null || (await this.getObjectAsync(modeId))) {
			await this.setObjectNotExistsAsync(modeId, {
				type: 'state',
				common: { name: getRuntimeName('climateMode'), type: 'string', role: 'text', read: true, write: false },
				native: {},
			});
			await this.setStateAsync(modeId, { val: mode, ack: true });
		}
		for (const key of climateControlKeys) {
			if (this.stopping) {
				return;
			}
			const id = this.climateControlId(vin, key);
			const existing = await this.getObjectAsync(id);
			if (
				!fresh ||
				!supportsClimateControl(
					key,
					status,
					series,
					this.effectivePollingConfig?.region,
					existing?.native?.climateCapability === true,
				)
			) {
				if (existing) {
					const current = await this.getStateAsync(id);
					if (!current || current.ack) {
						await this.setStateAsync(id, { val: null, ack: true });
					}
				}
				continue;
			}
			const common: ioBroker.StateCommon = {
				name: getRuntimeName(key),
				type: key === 'climateMode' ? 'string' : 'boolean',
				role: key === 'climateMode' ? 'text' : 'switch',
				read: true,
				write: true,
				...(key === 'climateMode'
					? {
							states: climateModes(series),
						}
					: {}),
			};
			await this.setObjectNotExistsAsync(id, { type: 'state', common, native: { climateCapability: true } });
			const current = await this.getStateAsync(id);
			if (!current || current.ack) {
				const feedback = fresh ? climateControlFeedback(key, status, series) : null;
				await this.setStateAsync(id, {
					val:
						key === 'climateMode' && typeof feedback === 'string' && !(feedback in climateModes(series))
							? null
							: feedback,
					ack: true,
				});
			}
		}
	}

	/** A paired-seat write may change both seats; do not reuse cached pre-command telemetry. */
	private pairedSeatStatusPending(vin: string): boolean {
		const time = this.pairedSeatCommandTimes.get(vin.toLowerCase());
		if (time === undefined) {
			return false;
		}
		const statusTime = this.lastClimateStatus?.get(vin.toLowerCase())?.status.statusTime;
		return (
			typeof statusTime !== 'number' ||
			!Number.isFinite(statusTime) ||
			statusTime <= time ||
			statusTime * 1000 > Date.now()
		);
	}

	private async executeClimateControl(
		vehicle: SaicVehicle,
		key: ClimateControl,
		requested: ioBroker.StateValue,
	): Promise<void> {
		const vin = vehicle.vin;
		const id = this.climateControlId(vin, key);
		const attempt = this.commandFeedbackSequence.beginAttempt(vin);
		const observation = this.lastClimateStatus?.get(vin.toLowerCase());
		const feedback = (): ioBroker.StateValue => {
			const latest = this.lastClimateStatus?.get(vin.toLowerCase());
			const timestamp = latest?.status.statusTime;
			const value =
				latest &&
				typeof timestamp === 'number' &&
				Number.isFinite(timestamp) &&
				timestamp * 1000 <= Date.now() &&
				Date.now() - timestamp * 1000 <= 900_000
					? climateControlFeedback(key, latest.status, vehicle.series)
					: null;
			return key === 'climateMode' && typeof value === 'string' && !(value in climateModes(vehicle.series))
				? null
				: value;
		};
		if (this.vehicleCommandsInProgress.has(vin)) {
			await this.setLastCommandFeedback(vin, key, 'failed', attempt);
			await this.setStateAsync(id, { val: feedback(), ack: true });
			return;
		}
		this.vehicleCommandsInProgress.add(vin);
		let sentPairedSeat = false;
		try {
			const existing = await this.getObjectAsync(id);
			if (
				existing?.native?.climateCapability !== true ||
				!observation ||
				Date.now() - observation.receivedAt > 900_000 ||
				!supportsClimateControl(
					key,
					observation.status,
					vehicle.series,
					this.effectivePollingConfig?.region,
					existing?.native?.climateCapability === true,
				)
			) {
				throw new Error('Climate capability or current status not confirmed');
			}
			if (
				typeof observation.status.statusTime !== 'number' ||
				!Number.isFinite(observation.status.statusTime) ||
				Date.now() - observation.status.statusTime * 1000 > 900_000 ||
				observation.status.statusTime * 1000 > Date.now()
			) {
				throw new Error('Climate status is too old');
			}
			const pairedSeat =
				climateProfile(vehicle.series) === 'EH32' &&
				(key === 'frontLeftSeatSwitch' || key === 'frontRightSeatSwitch');
			if (pairedSeat && this.pairedSeatStatusPending(vin)) {
				throw new Error('Waiting for newer vehicle status after paired seat heating command');
			}
			if (requested !== null && feedback() === requested) {
				this.log.debug(`Climate command ${key} skipped: requested state is already reported by vehicle`);
				return;
			}
			let index: number | undefined;
			if (key === 'climateMode' || key === 'airConditioning') {
				const temp = (await this.getStateAsync(this.vehicleCommandStatePath(vin, 'climateTemperature')))?.val;
				index = climateTargetIndex(vehicle.series, temp);
			}
			const action = resolveClimateAction(key, requested, observation.status, vehicle.series, index);
			if (!action || !this.client || !this.loginOptions) {
				throw new Error('Unsupported or unavailable climate action');
			}
			await this.setLastCommandFeedback(vin, key, 'inProgress', attempt);
			if (!this.accessToken || this.accessTokenExpiresAt <= Date.now() + 30_000) {
				await this.authenticate();
			}
			sentPairedSeat = action.kind === 'frontSeats';
			await this.client.sendClimateControl(
				this.loginOptions,
				this.accessToken!,
				vin,
				action,
				this.abortController.signal,
			);
			await this.setLastCommandFeedback(vin, key, 'apiConfirmed', attempt);
			this.triggerPostCommandRefresh(vin);
		} catch (error) {
			if (!this.stopping) {
				await this.setLastCommandFeedback(vin, key, 'failed', attempt);
				this.log.warn(
					`Climate command ${key} failed: ${error instanceof Error ? error.message : 'Unknown command error'}`,
				);
			}
		} finally {
			if (sentPairedSeat) {
				this.pairedSeatCommandTimes.set(vin.toLowerCase(), Math.floor(Date.now() / 1000));
			}
			this.vehicleCommandsInProgress.delete(vin);
			if (!this.stopping) {
				await this.setStateAsync(id, { val: feedback(), ack: true });
			}
		}
	}

	private async executeSeatHeating(
		vin: string,
		seat: 'driver' | 'passenger',
		value: ioBroker.StateValue,
	): Promise<void> {
		const stateId = this.vehicleCommandStatePath(vin, `${seat}SeatHeatLevel`);
		const commandId = `${seat}SeatHeatLevel`;
		const attempt = this.commandFeedbackSequence.beginAttempt(vin);
		if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 3) {
			const feedbackUpdate = this.setLastCommandFeedback(vin, commandId, 'failed', attempt);
			await this.setStateAsync(stateId, { ack: true });
			await feedbackUpdate;
			this.log.warn(`Ignored ${seat} seat heating level for ${vin}: expected an integer from 0 to 3`);
			return;
		}
		if (this.vehicleCommandsInProgress.has(vin)) {
			const feedbackUpdate = this.setLastCommandFeedback(vin, commandId, 'failed', attempt);
			await this.setStateAsync(stateId, { ack: true });
			await feedbackUpdate;
			this.log.warn(`Ignored ${seat} seat heating for ${vin}: another vehicle command is still running`);
			return;
		}
		const levelCommandId = `${seat}SeatHeat${(['Off', 'Low', 'Medium', 'High'] as const)[value]}`;
		this.vehicleCommandsInProgress.add(vin);
		await this.setLastCommandFeedback(vin, levelCommandId, 'inProgress', attempt);
		let apiAccepted = false;
		let sentPairedSeat = false;
		const vehicle = this.vehicles.find(item => item.vin.toLowerCase() === vin.toLowerCase());
		const pairedSeat = climateProfile(vehicle?.series) === 'EH32';
		try {
			if (pairedSeat && this.pairedSeatStatusPending(vin)) {
				throw new Error('Waiting for newer vehicle status after paired seat heating command');
			}
			if (!this.client || !this.loginOptions) {
				throw new Error('SAIC client is not initialized');
			}
			if (!this.accessToken || this.accessTokenExpiresAt <= Date.now() + 30_000) {
				await this.authenticate();
			}
			sentPairedSeat = pairedSeat;
			await this.client.sendVehicleSeatHeating(
				this.loginOptions,
				this.accessToken!,
				vin,
				seat,
				value,
				this.abortController.signal,
			);
			apiAccepted = true;
			await this.setLastCommandFeedback(vin, levelCommandId, 'apiConfirmed', attempt);
			this.triggerPostCommandRefresh(vin);
			await this.setStateAsync(stateId, { val: value, ack: true });
			this.log.info(`SAIC ${seat} seat heating level ${value} completed for ${vin}`);
		} catch (error) {
			if (!this.stopping) {
				if (!apiAccepted) {
					await this.setLastCommandFeedback(vin, levelCommandId, 'failed', attempt);
				}
				const observedLevel = this.lastClimateStatus?.get(vin.toLowerCase())?.status.basicVehicleStatus[
					seat === 'driver' ? 'frontLeftSeatHeatLevel' : 'frontRightSeatHeatLevel'
				];
				await this.setStateAsync(stateId, { val: pairedSeat ? seatLevel(observedLevel) : value, ack: true });
				const details = error instanceof Error ? error.message : 'Unknown command error';
				this.log.warn(`SAIC ${seat} seat heating failed for ${vin}: ${details}`);
			}
		} finally {
			if (sentPairedSeat) {
				this.pairedSeatCommandTimes.set(vin.toLowerCase(), Math.floor(Date.now() / 1000));
			}
			this.vehicleCommandsInProgress.delete(vin);
		}
	}

	private async executeVehicleSetting(vin: string, action: SettingAction): Promise<void> {
		const stateId = this.vehicleCommandStatePath(vin, action);
		const editVersions = new Map(
			settingInputsByAction[action]
				.map(settingId => this.vehicleCommandStatePath(vin, settingId))
				.filter(settingId => this.pendingSettingEdits.has(settingId))
				.map(settingId => [settingId, this.pendingSettingEdits.get(settingId)!]),
		);
		const attempt = this.commandFeedbackSequence.beginAttempt(vin);
		if (this.vehicleCommandsInProgress.has(vin)) {
			const feedbackUpdate = this.setLastCommandFeedback(vin, action, 'failed', attempt);
			await this.setStateAsync(stateId, { val: false, ack: true });
			await feedbackUpdate;
			this.log.warn(`Ignored ${action} for ${vin}: another vehicle command is still running`);
			return;
		}
		this.vehicleCommandsInProgress.add(vin);
		try {
			await this.setStateAsync(stateId, { val: false, ack: true });
			await this.setLastCommandFeedback(vin, action, 'inProgress', attempt);
			if (!this.client || !this.loginOptions) {
				throw new Error('SAIC client is not initialized');
			}
			const setting = await this.readVehicleSetting(vin, action);
			if (!this.accessToken || this.accessTokenExpiresAt <= Date.now() + 30_000) {
				await this.authenticate();
			}
			await this.client.sendVehicleSetting(
				this.loginOptions,
				this.accessToken!,
				vin,
				setting,
				this.abortController.signal,
			);
			await this.setLastCommandFeedback(vin, action, 'apiConfirmed', attempt);
			this.triggerPostCommandRefresh(vin);
			const clearedEdits: Array<[string, number]> = [];
			for (const [settingId, version] of editVersions) {
				if (this.pendingSettingEdits.get(settingId) === version) {
					this.pendingSettingEdits.delete(settingId);
					clearedEdits.push([settingId, version]);
				}
			}
			try {
				await this.persistPendingSettingEdits();
			} catch (error) {
				for (const [settingId, version] of clearedEdits) {
					if (!this.pendingSettingEdits.has(settingId)) {
						this.pendingSettingEdits.set(settingId, version);
					}
				}
				const details = error instanceof Error ? error.message : 'Unknown state error';
				this.log.warn(
					`SAIC ${action} completed for ${vin}, but pending edits could not be persisted: ${details}`,
				);
			}
			this.log.info(`SAIC ${action} completed for ${vin}`);
		} catch (error) {
			if (!this.stopping) {
				await this.setLastCommandFeedback(vin, action, 'failed', attempt);
				const details = error instanceof Error ? error.message : 'Unknown settings error';
				this.log.warn(`SAIC ${action} failed for ${vin}: ${details}`);
			}
		} finally {
			this.vehicleCommandsInProgress.delete(vin);
		}
	}

	private async readVehicleSetting(vin: string, action: SettingAction): Promise<SaicVehicleSetting> {
		const readNumber = async (id: string): Promise<number> => {
			const state = await this.getStateAsync(this.vehicleCommandStatePath(vin, id));
			if (!state || typeof state.val !== 'number' || !Number.isFinite(state.val)) {
				throw new Error(`Setting ${id} must contain a finite number`);
			}
			return state.val;
		};
		const readString = async (id: string): Promise<string> => {
			const state = await this.getStateAsync(this.vehicleCommandStatePath(vin, id));
			if (!state || typeof state.val !== 'string') {
				throw new Error(`Setting ${id} must contain a time in HH:MM format`);
			}
			return state.val;
		};
		if (action === 'climateTemperatureApply') {
			const vehicle = this.vehicles.find(item => item.vin === vin);
			return {
				type: 'climateTemperature',
				value: climateTemperatureToIndex(await readNumber('climateTemperature'), vehicle?.series),
			};
		}
		if (action === 'chargingSettingsApply') {
			return {
				type: 'chargingSettings',
				targetSoc: targetSocPercentToCode(await readNumber('chargeTargetSoc')),
				currentLimit: await readNumber('chargingCurrentLimit'),
			};
		}
		if (action === 'chargingScheduleApply') {
			return {
				type: 'chargingSchedule',
				start: await readString('chargingScheduleStart'),
				end: await readString('chargingScheduleEnd'),
				mode: await readNumber('chargingScheduleMode'),
			};
		}
		const enabled = await this.getStateAsync(this.vehicleCommandStatePath(vin, 'batteryHeatingScheduleEnabled'));
		if (!enabled || typeof enabled.val !== 'boolean') {
			throw new Error('Battery heating schedule enabled must be boolean');
		}
		return {
			type: 'batteryHeatingSchedule',
			enabled: enabled.val,
			start: await readString('batteryHeatingScheduleStart'),
		};
	}

	private async executeVehicleCommand(vin: string, command: SaicVehicleCommand): Promise<void> {
		const stateId = this.vehicleCommandStatePath(vin, command);
		const attempt = this.commandFeedbackSequence.beginAttempt(vin);
		if (this.vehicleCommandsInProgress.has(vin)) {
			const feedbackUpdate = this.setLastCommandFeedback(vin, command, 'failed', attempt);
			await this.setStateAsync(stateId, { val: false, ack: true });
			await feedbackUpdate;
			this.log.warn(`Ignored ${command} command for ${vin}: another vehicle command is still running`);
			return;
		}
		this.vehicleCommandsInProgress.add(vin);
		try {
			await this.setStateAsync(stateId, { val: false, ack: true });
			await this.setLastCommandFeedback(vin, command, 'inProgress', attempt);
			if (!this.client || !this.loginOptions) {
				throw new Error('SAIC client is not initialized');
			}
			if (isAccessCommand(command)) {
				const vehicle = this.vehicles.find(item => item.vin.toLowerCase() === vin.toLowerCase());
				const setting = command === 'closeBoot' ? 'powerTailgateEnabled' : 'windowControlEnabled';
				const enabled = await this.getStateAsync(
					`vehicles.${this.getVehicleObjectId(vin)}.commands.access.${setting}`,
				);
				if (
					!supportsAccessCommands(this.effectivePollingConfig?.region, vehicle?.series) ||
					enabled?.val !== true ||
					enabled.ack !== true
				) {
					throw new Error('Remote access command not enabled for this verified vehicle model');
				}
			}
			if (!this.accessToken || this.accessTokenExpiresAt <= Date.now() + 30_000) {
				await this.authenticate();
			}
			await this.client.sendVehicleCommand(
				this.loginOptions,
				this.accessToken!,
				vin,
				command,
				this.abortController.signal,
			);
			await this.setLastCommandFeedback(vin, command, 'apiConfirmed', attempt);
			if (command === 'ventilateWindows' || command === 'openWindows' || command === 'closeWindows') {
				if (command === 'ventilateWindows') {
					this.ventilationObservations.set(vin.toLowerCase(), { requestedAt: Date.now(), sawOpen: false });
				} else {
					this.ventilationObservations.delete(vin.toLowerCase());
				}
				await this.setStateAsync(
					`vehicles.${this.getVehicleObjectId(vin)}.status.access.ventilationRequested`,
					{ val: command === 'ventilateWindows', ack: true },
				).catch(() => this.log.warn('Could not update ventilation request indicator'));
			}
			this.triggerPostCommandRefresh(vin);
			this.log.info(`SAIC ${command} command completed for ${vin}`);
		} catch (error) {
			if (!this.stopping) {
				await this.setLastCommandFeedback(vin, command, 'failed', attempt);
				const details = error instanceof Error ? error.message : 'Unknown command error';
				this.log.warn(`SAIC ${command} command failed for ${vin}: ${details}`);
			}
		} finally {
			this.vehicleCommandsInProgress.delete(vin);
		}
	}

	private async getVehicleStatusFieldIds(channelId: string): Promise<Map<string, string>> {
		const cachedIds = this.vehicleStatusFieldIds.get(channelId);
		if (cachedIds) {
			return cachedIds;
		}
		const objectIdPrefix = `${this.namespace}.${channelId}.`;
		const objects = await this.getObjectListAsync({
			startkey: objectIdPrefix,
			endkey: `${objectIdPrefix}\u9999`,
		});
		const stateIds = objects.rows
			.filter(row => row.value.type === 'state' && row.id.startsWith(`${this.namespace}.`))
			.map(row => row.id.slice(this.namespace.length + 1));
		const fieldIds = indexVehicleStatusFieldIds(stateIds, channelId);
		this.vehicleStatusFieldIds.set(channelId, fieldIds);
		return fieldIds;
	}

	private async createVehicleStatusObjects(
		vin: string,
		status: SaicVehicleStatus,
		channel = 'status',
		channelName = 'currentStatus',
		options: { includeBatteryVoltageWhenMissing?: boolean } = {},
	): Promise<void> {
		if (this.stopping) {
			return;
		}
		if (!EXPOSE_SOURCE_STATUS_DATAPOINTS && (channel === 'liveStatus' || channel === 'cachedStatus')) {
			return;
		}
		const vehicleObjectId = this.getVehicleObjectId(vin);
		const vehicleSeries = this.vehicles.find(item => item.vin.toLowerCase() === vin.toLowerCase())?.series;
		const statusId = `vehicles.${vehicleObjectId}.${channel}`;
		await this.setObjectNotExistsAsync(statusId, {
			type: 'channel',
			common: { name: getRuntimeName(channelName) },
			native: {},
		});
		await this.extendObjectAsync(statusId, { common: { name: getRuntimeName(channelName) } });
		if (this.stopping) {
			return;
		}
		const fieldIds = await this.getVehicleStatusFieldIds(statusId);
		for (const key of excludedVehicleStatusFields) {
			const stateId = resolveVehicleStatusFieldId(fieldIds, statusId, getVehicleStatusGroup(key), key);
			await this.delObjectAsync(stateId);
		}

		const values: Record<string, number | null | undefined> = { ...status.basicVehicleStatus };
		const batteryVoltageField = Object.keys(values).find(field => field.toLowerCase() === 'batteryvoltage');
		if (channel === 'status' && options.includeBatteryVoltageWhenMissing !== false) {
			const field = batteryVoltageField ?? 'batteryVoltage';
			if (values[field] === undefined) {
				values[field] = null;
			}
		}
		if (status.statusTime !== undefined) {
			values.statusTime = status.statusTime;
		}
		if (status.onlineStatus !== undefined) {
			values.onlineStatus = status.onlineStatus;
		}
		this.log.debug(`Writing ${Object.keys(values).length} values under ${statusId}`);
		for (const [key, value] of Object.entries(values)) {
			if (derivedAccessFieldNames.some(field => field.toLowerCase() === key.toLowerCase())) {
				continue;
			}
			if (this.stopping) {
				return;
			}
			const stateId = resolveVehicleStatusFieldId(fieldIds, statusId, getVehicleStatusGroup(key), key);
			const separator = stateId.lastIndexOf('.');
			const fieldName = stateId.slice(separator + 1);
			const groupId = stateId.slice(0, separator);
			const group = groupId.slice(statusId.length + 1);
			if (
				excludedVehicleStatusFields.some(excludedKey => excludedKey.toLowerCase() === fieldName.toLowerCase())
			) {
				await this.delObjectAsync(stateId);
				continue;
			}
			if (value === undefined) {
				const cachedElectricRange =
					channel === 'status' && fieldName.toLowerCase() === 'fuelrangeelec'
						? this.vehicleElectricRanges.get(vin.toLowerCase())
						: undefined;
				if (resolveElectricRange(vehicleSeries, undefined, cachedElectricRange) !== undefined) {
					continue;
				}
				if (shouldDeleteUnavailableStatusValue(fieldName)) {
					await this.delObjectAsync(stateId);
				} else {
					const previousState = await this.getStateAsync(stateId);
					if (previousState?.val === null) {
						await this.delObjectAsync(stateId);
					}
				}
				continue;
			}
			const normalizedApiValue =
				value === null ? null : normalizeVehicleStatusValue(fieldName, value, vehicleSeries);
			const normalizedValue =
				channel === 'status' && fieldName.toLowerCase() === 'fuelrangeelec'
					? resolveElectricRange(
							vehicleSeries,
							typeof normalizedApiValue === 'number' ? normalizedApiValue : undefined,
							this.vehicleElectricRanges.get(vin.toLowerCase()),
						)
					: normalizedApiValue;
			if (normalizedValue === undefined) {
				await this.delObjectAsync(stateId);
				continue;
			}
			await this.setObjectNotExistsAsync(groupId, {
				type: 'channel',
				common: { name: getRuntimeName(group) },
				native: {},
			});
			await this.extendObjectAsync(groupId, { common: { name: getRuntimeName(group) } });
			if (this.stopping) {
				return;
			}
			const metadata = getVehicleStatusMetadata(fieldName);
			const common = {
				name: metadata.name,
				type: metadata.type,
				role: metadata.role,
				read: true,
				write: false,
				...(metadata.unit ? { unit: metadata.unit } : {}),
			};
			await this.setObjectNotExistsAsync(stateId, {
				type: 'state',
				common,
				native: {},
			});
			if (this.stopping) {
				return;
			}
			await this.extendObjectAsync(stateId, {
				type: 'state',
				common,
				native: {},
			});
			if (this.stopping) {
				return;
			}
			await this.setStateAsync(stateId, { val: normalizedValue, ack: true });
			if (this.stopping) {
				return;
			}
			const seatSetting =
				fieldName === 'frontLeftSeatHeatLevel'
					? 'driverSeatHeatLevel'
					: fieldName === 'frontRightSeatHeatLevel'
						? 'passengerSeatHeatLevel'
						: undefined;
			if (seatSetting && typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 3) {
				const settingId = this.vehicleCommandStatePath(vin, seatSetting);
				const settingState = await this.getStateAsync(settingId);
				if (!settingState || settingState.ack) {
					await this.setStateAsync(settingId, { val: value, ack: true });
				}
			}
			await this.delObjectAsync(`${statusId}.${fieldName}`);
		}
	}

	private async createVehicleChargingObjects(
		vin: string,
		charging: SaicChargingStatus,
		series?: string,
	): Promise<void> {
		return this.enqueueBatteryWork(vin, async () => {
			const rawCapacity = getRawBatteryCapacity(charging);
			const rawSoc = getChargingFieldValue(charging.chrgMgmtData, 'bmsPackSOCDsp');
			const socResolution = resolveStateOfCharge(rawSoc);
			const receivedAt = Date.now();
			const rawImcuRange = getChargingFieldValue(charging.chrgMgmtData, 'imcuVehElecRng');
			const imcuRange =
				typeof rawImcuRange === 'number'
					? normalizeChargingValue('imcuVehElecRng', rawImcuRange, series)
					: undefined;
			if (typeof imcuRange === 'number' && Number.isFinite(imcuRange) && imcuRange >= 0) {
				this.vehicleElectricRanges.set(vin.toLowerCase(), imcuRange);
			}
			this.batteryRawValues.set(vin.toLowerCase(), rawCapacity);
			if (socResolution.stateOfCharge !== null) {
				await this.acceptSocReading(vin, {
					value: socResolution.stateOfCharge,
					source: 'bmsPackSOCDsp',
					updatedAt: receivedAt,
				});
			} else {
				await this.markSocStaleUnlessFallback(vin);
			}
			await this.writeVehicleChargingObjects(vin, charging, series);
			await this.recordTripCharging(vin, charging, series).catch(() =>
				this.log.warn('Could not update charging trip statistics.'),
			);
			const resolvedElectricRange = resolveElectricRange(
				series,
				undefined,
				typeof imcuRange === 'number' ? imcuRange : undefined,
			);
			if (resolvedElectricRange !== undefined) {
				await this.createVehicleStatusObjects(
					vin,
					{
						basicVehicleStatus: { fuelRangeElec: Math.round(resolvedElectricRange * 10) },
					},
					'status',
					'currentStatus',
					{ includeBatteryVoltageWhenMissing: false },
				);
			}
			await this.reconcileBatteryCapacity(vin);
		});
	}

	private async writeVehicleChargingObjects(
		vin: string,
		charging: SaicChargingStatus,
		series?: string,
	): Promise<void> {
		await this.ensureVehicleChargingGroups(vin);
		await this.ensureChargingDiagnosticStates(vin);
		await this.writeBatteryHeatingStatus(vin, charging.chrgMgmtData);
		const rootId = `vehicles.${this.getVehicleObjectId(vin)}.status.charging`;
		const existingObjects = await this.getObjectListAsync({
			startkey: `${this.namespace}.${rootId}.`,
			endkey: `${this.namespace}.${rootId}.\u9999`,
		});
		const existingFieldIds = new Map<string, string[]>(chargingGroups.map(({ id }) => [id, []]));
		for (const { id: objectId, value: object } of existingObjects.rows) {
			if (object.type !== 'state') {
				continue;
			}
			const group = chargingGroups.find(({ id }) => objectId.startsWith(`${this.namespace}.${rootId}.${id}.`));
			if (!group) {
				continue;
			}
			const prefix = `${this.namespace}.${rootId}.${group.id}.`;
			const fieldId = objectId.slice(prefix.length);
			if (fieldId && !fieldId.includes('.')) {
				existingFieldIds.get(group.id)?.push(fieldId);
			}
		}
		for (const { source, id } of chargingGroups) {
			const groupId = `${rootId}.${id}`;
			const excludedFields = id === 'session' ? excludedChargingSessionFields : excludedChargingStatisticsFields;
			let fields =
				source === 'chrgMgmtData'
					? getChargingManagementFields(charging.chrgMgmtData)
					: getChargingStatisticsFields(charging[source]);
			const currentValidity = getChargingFieldValue(charging.chrgMgmtData, 'bmsPackCrntV');
			if (
				source === 'chrgMgmtData' &&
				getChargingFieldValue(charging.chrgMgmtData, 'bmsPackCrnt') === undefined &&
				(currentValidity === 1 || currentValidity === '1')
			) {
				fields = fields.filter(([field]) => field.toLowerCase() !== 'bmspackcrnt');
				for (const field of existingFieldIds.get(id) ?? []) {
					if (this.stopping) {
						return;
					}
					if (field.toLowerCase() === 'bmspackcrnt') {
						await this.setStateAsync(`${groupId}.${field}`, { val: null, ack: true });
					}
				}
			}
			for (const field of excludedFields) {
				await this.delObjectAsync(`${groupId}.${field}`);
			}
			const valuesByField = new Map(fields);
			const resolvedFieldIds = resolveChargingFieldIds(
				fields.map(([field]) => field),
				existingFieldIds.get(id) ?? [],
			);
			for (const [responseField, field] of resolvedFieldIds) {
				if (this.stopping) {
					return;
				}
				const value = valuesByField.get(responseField);
				const canonicalField = resolveChargingFieldName(field);
				if (
					['totalbatterycapacity', 'batterycapacitysource', 'batterycapacityoverride'].includes(
						canonicalField.toLowerCase(),
					)
				) {
					await this.delObjectAsync(`${groupId}.${field}`);
					continue;
				}
				if (canonicalField === 'batteryAvailableEnergy') {
					continue;
				}
				if (excludedFields.some(excludedField => excludedField === canonicalField)) {
					await this.delObjectAsync(`${groupId}.${field}`);
					continue;
				}
				const stateId = `${groupId}.${field}`;
				if (
					value === undefined &&
					canonicalField !== 'realtimePower' &&
					canonicalField !== 'bmsPackSOCDsp' &&
					canonicalField !== 'batteryAvailableEnergy'
				) {
					await this.delObjectAsync(stateId);
					continue;
				}
				const normalizedValue =
					canonicalField === 'realtimePower'
						? calculateRealtimePower(
								getChargingFieldValue(charging.chrgMgmtData, 'bmsPackCrnt'),
								getChargingFieldValue(charging.chrgMgmtData, 'bmsPackVol'),
								getChargingFieldValue(charging.chrgMgmtData, 'bmsPackCrntV'),
							)
						: canonicalField === 'bmsPackSOCDsp' && value === undefined
							? null
							: value === undefined
								? undefined
								: normalizeChargingValue(
										canonicalField,
										value,
										series,
										canonicalField === 'bmsChrgOtptCrntReq'
											? getChargingFieldValue(charging.chrgMgmtData, 'bmsChrgOtptCrntReqV')
											: canonicalField === 'bmsPackCrnt'
												? getChargingFieldValue(charging.chrgMgmtData, 'bmsPackCrntV')
												: undefined,
									);
				if (normalizedValue === undefined && canonicalField !== 'batteryAvailableEnergy') {
					await this.delObjectAsync(stateId);
					continue;
				}
				const metadata = getChargingFieldMetadata(canonicalField, series);
				const common: ioBroker.StateCommon = {
					name: getChargingFieldName(canonicalField),
					type:
						metadata.type === 'boolean'
							? 'boolean'
							: typeof normalizedValue === 'string'
								? 'string'
								: 'number',
					role: typeof normalizedValue === 'string' ? 'text' : metadata.role,
					read: true,
					write: false,
				};
				if (metadata.unit) {
					common.unit = metadata.unit;
				}
				await this.setObjectNotExistsAsync(stateId, { type: 'state', common, native: {} });
				await this.extendObjectAsync(stateId, { common });
				if (normalizedValue === undefined) {
					continue;
				}
				await this.setStateAsync(stateId, {
					val: normalizedValue,
					ack: true,
				});
				if (
					canonicalField === 'bmsOnBdChrgTrgtSOCDspCmd' &&
					typeof value === 'number' &&
					value >= 1 &&
					value <= 7
				) {
					const targetSocId = this.vehicleCommandStatePath(vin, 'chargeTargetSoc');
					const targetSocState = await this.getStateAsync(targetSocId);
					if (shouldApplySettingFeedback(targetSocState, this.pendingSettingEdits.has(targetSocId))) {
						await this.setStateAsync(targetSocId, {
							val: normalizeChargingValue(field, value, series) as number,
							ack: true,
						});
					}
				}
			}
		}
		for (const [setting, value] of Object.entries(getChargingSettingFeedback(charging.chrgMgmtData))) {
			const stateId = this.vehicleCommandStatePath(vin, setting);
			const state = await this.getStateAsync(stateId);
			if (shouldApplySettingFeedback(state, this.pendingSettingEdits.has(stateId))) {
				await this.setStateAsync(stateId, { val: value, ack: true });
			}
		}
		await this.writeChargingDiagnosticValues(vin, charging.chrgMgmtData);
		await this.delObjectAsync(`vehicles.${this.getVehicleObjectId(vin)}.charging`, { recursive: true });
	}

	private async writeBatteryHeatingStatus(vin: string, fields?: SaicChargingStatus['chrgMgmtData']): Promise<void> {
		const base = `vehicles.${this.getVehicleObjectId(vin)}.status.charging.session`;
		if (fields) {
			this.batteryHeatingObservedAt.set(vin.toLowerCase(), Date.now());
		} else {
			this.batteryHeatingObservedAt.delete(vin.toLowerCase());
		}
		const raw = fields ? getChargingFieldValue(fields, 'bmsPTCHeatReqDspCmd') : undefined;
		const reason = fields ? getChargingFieldValue(fields, 'bmsPTCHeatResp') : undefined;
		for (const [field, value, type, role] of [
			['batteryHeatingActive', batteryHeatingStatus(raw), 'boolean', 'indicator'],
			[
				'batteryHeatingStopReason',
				typeof reason === 'number' && Number.isInteger(reason) && reason >= 0 && reason < 255 ? reason : null,
				'number',
				'value',
			],
		] as const) {
			const id = `${base}.${field}`;
			if (value === null && !(await this.getObjectAsync(id))) {
				continue;
			}
			await this.setObjectNotExistsAsync(id, {
				type: 'state',
				common: {
					name: getRuntimeName(field),
					type,
					role,
					read: true,
					write: false,
					...(field === 'batteryHeatingStopReason'
						? {
								states: {
									0: 'None',
									2: 'Battery too low',
									3: 'Stop condition',
									4: 'Heating not needed',
									5: 'Stop time reached',
									7: 'System fault',
								},
							}
						: {}),
				},
				native: {},
			});
			await this.setStateAsync(id, { val: value, ack: true });
		}
	}

	private async ensureChargingDiagnosticStates(vin: string): Promise<void> {
		const sessionId = `vehicles.${this.getVehicleObjectId(vin)}.status.charging.session`;
		for (const field of ['bmsPackSOCDspRaw', 'bmsPackCrntRaw', 'bmsPackVolRaw']) {
			const id = `${sessionId}.${field}`;
			const common: ioBroker.StateCommon = {
				name: getChargingFieldName(field),
				type: 'number',
				role: 'value',
				read: true,
				write: false,
			};
			await this.setObjectNotExistsAsync(id, { type: 'state', common, native: {} });
			await this.extendObjectAsync(id, { common });
		}
	}

	private async writeChargingDiagnosticValues(
		vin: string,
		fields: Record<string, number | string | undefined>,
	): Promise<void> {
		const sessionId = `vehicles.${this.getVehicleObjectId(vin)}.status.charging.session`;
		for (const [field, rawField] of [
			['bmsPackSOCDspRaw', 'bmsPackSOCDsp'],
			['bmsPackCrntRaw', 'bmsPackCrnt'],
			['bmsPackVolRaw', 'bmsPackVol'],
		] as const) {
			const value = getChargingFieldValue(fields, rawField);
			await this.setStateAsync(`${sessionId}.${field}`, {
				val: typeof value === 'number' && Number.isFinite(value) ? value : null,
				ack: true,
			});
		}
	}

	// Invalidate previously confirmed SoC at startup even if credentials are missing or login fails.
	// Keep the value and provenance; do not delete objects or wake vehicles.
	private async markPersistedSocStale(): Promise<void> {
		const prefix = `${this.namespace}.vehicles.`;
		const objects = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\u9999` });
		const stateIds = new Set(
			objects.rows
				.filter(row => row.value.type === 'state' && row.id.startsWith(prefix))
				.map(row => row.id.slice(this.namespace.length + 1)),
		);
		for (const id of stateIds) {
			if (this.stopping) {
				return;
			}
			if (/^vehicles\.[^.]+\.status\.trips\.tracker$/.test(id)) {
				const saved = await this.getStateAsync(id);
				await this.writeTripStatistics(
					id.slice(0, -'.tracker'.length),
					resetTripObservation(parseTripStatistics(saved?.ack ? saved.val : null)),
					true,
				);
			}
			if (!/^vehicles\.[^.]+\.status\.energy\.stateOfCharge$/.test(id)) {
				continue;
			}
			const staleId = `${id}Stale`;
			const common: ioBroker.StateCommon = {
				name: getChargingFieldName('stateOfChargeStale'),
				type: 'boolean',
				role: 'indicator',
				read: true,
				write: false,
			};
			await this.setObjectNotExistsAsync(staleId, { type: 'state', common, native: {} });
			await this.setStateAsync(staleId, { val: true, ack: true });
			const energyPrefix = `${id.slice(0, -'energy.stateOfCharge'.length)}charging.statistics.`;
			const energyId = [...stateIds].find(
				candidate =>
					candidate.startsWith(energyPrefix) &&
					candidate.slice(energyPrefix.length).toLowerCase() === 'batteryavailableenergy',
			);
			if (energyId) {
				await this.setStateAsync(energyId, { val: null, ack: true });
			}
		}
	}

	private async ensureVehicleEnergyStates(vin: string): Promise<void> {
		const statusId = `vehicles.${this.getVehicleObjectId(vin)}.status`;
		const energyId = `${statusId}.energy`;
		await this.setObjectNotExistsAsync(statusId, {
			type: 'channel',
			common: { name: getRuntimeName('currentStatus') },
			native: {},
		});
		await this.setObjectNotExistsAsync(energyId, {
			type: 'channel',
			common: { name: getRuntimeName('energy') },
			native: {},
		});
		await this.extendObjectAsync(energyId, { common: { name: getRuntimeName('energy') } });
		for (const [field, type, role] of [
			['stateOfCharge', 'number', 'value.battery'],
			['stateOfChargeSource', 'string', 'text'],
			['stateOfChargeUpdatedAt', 'number', 'date'],
			['stateOfChargeStale', 'boolean', 'indicator'],
		] as const) {
			const id = `${energyId}.${field}`;
			const common: ioBroker.StateCommon = {
				name: getChargingFieldName(field),
				type,
				role,
				read: true,
				write: false,
				...(field === 'stateOfCharge' ? { unit: '%' } : {}),
			};
			await this.setObjectNotExistsAsync(id, { type: 'state', common, native: {} });
			await this.extendObjectAsync(id, { common });
		}
	}

	private async writeStateOfCharge(
		vin: string,
		reading: StateOfChargeReading | undefined,
		stale: boolean,
	): Promise<void> {
		await this.ensureVehicleEnergyStates(vin);
		const energyId = `vehicles.${this.getVehicleObjectId(vin)}.status.energy`;
		await this.setStateAsync(`${energyId}.stateOfCharge`, { val: reading?.value ?? null, ack: true });
		await this.setStateAsync(`${energyId}.stateOfChargeSource`, {
			val: reading?.source ?? 'unavailable',
			ack: true,
		});
		await this.setStateAsync(`${energyId}.stateOfChargeUpdatedAt`, { val: reading?.updatedAt ?? null, ack: true });
		await this.setStateAsync(`${energyId}.stateOfChargeStale`, { val: stale, ack: true });
		// Stale percentages remain visible but must not drive live energy estimates.
		this.batterySocValues.set(vin.toLowerCase(), stale ? null : (reading?.value ?? null));
	}

	private async acceptSocReading(vin: string, reading: StateOfChargeReading): Promise<void> {
		const key = vin.toLowerCase();
		const previous = this.lastSocReadings.get(key);
		if (previous && reading.updatedAt < previous.updatedAt) {
			return;
		}
		this.lastSocReadings.set(key, reading);
		this.socReadThisCycle.add(key);
		await this.writeStateOfCharge(vin, reading, false);
	}

	private async beginSocCycle(vin: string): Promise<void> {
		await this.enqueueBatteryWork(vin, async () => {
			const key = vin.toLowerCase();
			this.socReadThisCycle.delete(key);
			const reading = this.lastSocReadings.get(key);
			if (reading && Date.now() - reading.updatedAt > SOC_MAX_AGE_MS && this.batterySocValues.get(key) != null) {
				await this.writeStateOfCharge(vin, reading, true);
				await this.reconcileBatteryCapacity(vin);
			}
		});
	}

	private async markSocIfNoObservation(vin: string): Promise<void> {
		await this.enqueueBatteryWork(vin, async () => {
			const key = vin.toLowerCase();
			if (this.stopping || this.socReadThisCycle.has(key) || this.batterySocValues.get(key) == null) {
				return;
			}
			await this.writeStateOfCharge(vin, this.lastSocReadings.get(key), true);
			await this.reconcileBatteryCapacity(vin);
		});
	}

	private async markSocStaleUnlessFallback(vin: string): Promise<void> {
		const key = vin.toLowerCase();
		const previous = this.lastSocReadings.get(key);
		if (
			previous?.source === 'extendedData1' &&
			this.socReadThisCycle.has(key) &&
			Date.now() - previous.updatedAt <= SOC_MAX_AGE_MS
		) {
			return;
		}
		this.socReadThisCycle.delete(key);
		await this.writeStateOfCharge(vin, previous, true);
	}

	private async updateSocFromStatus(vin: string, status: SaicVehicleStatus): Promise<void> {
		const key = vin.toLowerCase();
		const vehicle = this.vehicles.find(item => item.vin.toLowerCase() === key);
		const region = this.effectivePollingConfig?.region;
		if (!supportsStatusSoc(region, vehicle?.series)) {
			return;
		}
		await this.enqueueBatteryWork(vin, async () => {
			const previous = this.lastSocReadings.get(key);
			if (previous?.source === 'bmsPackSOCDsp' && this.socReadThisCycle.has(key)) {
				return; // A valid BMS reading from this cycle takes priority.
			}
			const reading = resolveStatusSoc(
				getChargingFieldValue(status.basicVehicleStatus, 'extendedData1'),
				status.statusTime,
				region,
				vehicle?.series,
				Date.now(),
			);
			if (reading && (!previous || reading.updatedAt >= previous.updatedAt)) {
				await this.acceptSocReading(
					vin,
					previous?.source === 'extendedData1' && previous.updatedAt === reading.updatedAt
						? previous
						: reading,
				);
			} else if (!this.socReadThisCycle.has(key)) {
				await this.writeStateOfCharge(vin, previous, true);
			}
			await this.reconcileBatteryCapacity(vin);
		});
	}

	private async markStateOfChargeUnavailable(vin: string): Promise<void> {
		await this.enqueueBatteryWork(vin, async () => {
			await this.invalidateTripCharging(vin).catch(() =>
				this.log.warn('Could not mark trip statistics unavailable.'),
			);
			await this.markSocStaleUnlessFallback(vin);
			await this.writeBatteryHeatingStatus(vin);
			const prefix = `vehicles.${this.getVehicleObjectId(vin)}.status.charging.session.`;
			const fullPrefix = `${this.namespace}.${prefix}`;
			const objects = await this.getObjectListAsync({ startkey: fullPrefix, endkey: `${fullPrefix}\u9999` });
			for (const row of objects.rows) {
				if (this.stopping) {
					return;
				}
				if (
					row.value.type === 'state' &&
					row.id.startsWith(fullPrefix) &&
					row.id.slice(fullPrefix.length).toLowerCase() === 'bmspacksocdsp'
				) {
					await this.setStateAsync(`${prefix}${row.id.slice(fullPrefix.length)}`, { val: null, ack: true });
				}
			}
			await this.reconcileBatteryCapacity(vin);
		});
	}

	private async ensureBatteryCapacityStates(vehicle: SaicVehicle): Promise<void> {
		const key = vehicle.vin.toLowerCase();
		const vehicleRootId = `vehicles.${this.getVehicleObjectId(vehicle.vin)}.status.charging`;
		const rootId = `${vehicleRootId}.statistics`;
		const objects = await this.getObjectListAsync({
			startkey: `${this.namespace}.${rootId}.`,
			endkey: `${this.namespace}.${rootId}.\u9999`,
		});
		const existing = new Map<string, string>();
		for (const row of objects.rows) {
			if (row.value.type === 'state' && row.id.startsWith(`${this.namespace}.${rootId}.`)) {
				const leaf = row.id.slice(`${this.namespace}.${rootId}.`.length);
				if (!leaf.includes('.')) {
					existing.set(leaf.toLowerCase(), leaf);
				}
			}
		}
		const legacyNetOverride = `${rootId}.${existing.get('batterycapacityoverride') ?? 'batteryCapacityOverride'}`;
		const sessionPrefix = `${this.namespace}.${vehicleRootId}.session.`;
		const legacySessionCapacityIds = (
			await this.getObjectListAsync({
				startkey: sessionPrefix,
				endkey: `${this.namespace}.${vehicleRootId}.session.\u9999`,
			})
		).rows
			.filter(
				row =>
					row.value.type === 'state' &&
					row.id.startsWith(sessionPrefix) &&
					row.id.slice(sessionPrefix.length).toLowerCase() === 'totalbatterycapacity',
			)
			.map(row => `${vehicleRootId}.session.${row.id.slice(sessionPrefix.length)}`);
		const ids = {
			raw: `${rootId}.${existing.get('totalbatterycapacityraw') ?? 'totalBatteryCapacityRaw'}`,
			grossOverride: `${rootId}.${existing.get('batterycapacitygrossoverride') ?? 'batteryCapacityGrossOverride'}`,
			netOverride: `${rootId}.${existing.get('batterycapacitynetoverride') ?? 'batteryCapacityNetOverride'}`,
			gross: `${rootId}.${existing.get('batterycapacitygross') ?? 'batteryCapacityGross'}`,
			net: `${rootId}.${existing.get('batterycapacitynet') ?? 'batteryCapacityNet'}`,
			grossSource: `${rootId}.${existing.get('batterycapacitygrosssource') ?? 'batteryCapacityGrossSource'}`,
			netSource: `${rootId}.${existing.get('batterycapacitynetsource') ?? 'batteryCapacityNetSource'}`,
			profileCandidates: `${rootId}.${existing.get('batterycapacityprofilecandidates') ?? 'batteryCapacityProfileCandidates'}`,
			overridesCommit: `${rootId}.${existing.get('batterycapacityoverridescommit') ?? 'batteryCapacityOverridesCommit'}`,
			overrideError: `${rootId}.${existing.get('batterycapacityoverrideerror') ?? 'batteryCapacityOverrideError'}`,
			energy: `${rootId}.${existing.get('batteryavailableenergy') ?? 'batteryAvailableEnergy'}`,
		};
		this.batteryStateIds.set(key, ids);

		const existingNetRow = objects.rows.find(row => row.id === `${this.namespace}.${ids.netOverride}`);
		const migrationVersion = (
			existingNetRow?.value.native as { batteryCapacityMigrationVersion?: number } | undefined
		)?.batteryCapacityMigrationVersion;
		const [savedGross, savedNet, savedLegacy, pendingCommit] = await Promise.all([
			this.getStateAsync(ids.grossOverride),
			this.getStateAsync(ids.netOverride),
			this.getStateAsync(legacyNetOverride),
			this.getStateAsync(ids.overridesCommit),
		]);
		let grossOverride = savedGross && validBatteryCapacityOverride(savedGross.val) ? savedGross.val : 0;
		let netOverride = savedNet && validBatteryCapacityOverride(savedNet.val) ? savedNet.val : 0;
		const migrationPending =
			(!savedNet || !validBatteryCapacityOverride(savedNet.val)) &&
			migrationVersion !== 1 &&
			savedLegacy != null &&
			validBatteryCapacityOverride(savedLegacy.val) &&
			savedLegacy.val > 0;
		if (migrationPending) {
			netOverride = savedLegacy.val as number;
		}
		const pendingPair =
			pendingCommit && !pendingCommit.ack ? parseBatteryCapacityOverridesCommit(pendingCommit.val) : undefined;
		if (pendingPair) {
			grossOverride = pendingPair.gross;
			netOverride = pendingPair.net;
		}

		const definitions: Array<{
			id: string;
			name: ReturnType<typeof getChargingFieldName>;
			type: 'number' | 'string';
			role: string;
			write: boolean;
			unit?: string;
			def?: number;
			min?: number;
		}> = [
			{
				id: ids.raw,
				name: getChargingFieldName('totalBatteryCapacityRaw'),
				type: 'number',
				role: 'value.energy',
				write: false,
				unit: 'kWh',
			},
			{
				id: ids.grossOverride,
				name: getChargingFieldName('batteryCapacityGrossOverride'),
				type: 'number',
				role: 'level',
				write: true,
				unit: 'kWh',
				def: 0,
				min: 0,
			},
			{
				id: ids.netOverride,
				name: getChargingFieldName('batteryCapacityNetOverride'),
				type: 'number',
				role: 'level',
				write: true,
				unit: 'kWh',
				def: 0,
				min: 0,
			},
			{
				id: ids.gross,
				name: getChargingFieldName('batteryCapacityGross'),
				type: 'number',
				role: 'value.energy',
				write: false,
				unit: 'kWh',
			},
			{
				id: ids.net,
				name: getChargingFieldName('batteryCapacityNet'),
				type: 'number',
				role: 'value.energy',
				write: false,
				unit: 'kWh',
			},
			{
				id: ids.grossSource,
				name: getChargingFieldName('batteryCapacityGrossSource'),
				type: 'string',
				role: 'text',
				write: false,
			},
			{
				id: ids.netSource,
				name: getChargingFieldName('batteryCapacityNetSource'),
				type: 'string',
				role: 'text',
				write: false,
			},
			{
				id: ids.profileCandidates,
				name: getChargingFieldName('batteryCapacityProfileCandidates'),
				type: 'string',
				role: 'json',
				write: false,
			},
			{
				id: ids.energy,
				name: getChargingFieldName('batteryAvailableEnergy'),
				type: 'number',
				role: 'value.energy',
				write: false,
				unit: 'kWh',
			},
			{
				id: ids.overridesCommit,
				name: getChargingFieldName('batteryCapacityOverridesCommit'),
				type: 'string',
				role: 'json',
				write: true,
			},
			{
				id: ids.overrideError,
				name: getChargingFieldName('batteryCapacityOverrideError'),
				type: 'string',
				role: 'text',
				write: false,
			},
		];
		for (const definition of definitions) {
			const common: ioBroker.StateCommon = {
				name: definition.name,
				type: definition.type,
				role: definition.role,
				read: true,
				write: definition.write,
				...(definition.unit ? { unit: definition.unit } : {}),
				...(definition.def !== undefined ? { def: definition.def } : {}),
				...(definition.min !== undefined ? { min: definition.min } : {}),
			};
			await this.setObjectNotExistsAsync(definition.id, { type: 'state', common, native: {} });
			await this.extendObjectAsync(definition.id, { common });
		}

		this.batteryGrossCapacityOverrides.set(key, grossOverride);
		this.batteryNetCapacityOverrides.set(key, netOverride);
		await this.persistBatteryCapacityOverrides(vehicle.vin);
		await this.extendObjectAsync(ids.netOverride, { native: { batteryCapacityMigrationVersion: 1 } });
		if (existing.has('batterycapacityoverride')) {
			await this.delObjectAsync(legacyNetOverride);
		}
		for (const field of ['totalBatteryCapacity', 'batteryCapacitySource'] as const) {
			const existingField = existing.get(field.toLowerCase());
			if (existingField) {
				await this.delObjectAsync(`${rootId}.${existingField}`);
			}
		}
		for (const legacyCapacityId of legacySessionCapacityIds) {
			await this.delObjectAsync(legacyCapacityId);
		}
		this.batteryRawValues.delete(key);
		await this.ensureVehicleEnergyStates(vehicle.vin);
		const energyId = `vehicles.${this.getVehicleObjectId(vehicle.vin)}.status.energy`;
		const [value, source, updatedAt] = await Promise.all(
			['stateOfCharge', 'stateOfChargeSource', 'stateOfChargeUpdatedAt'].map(field =>
				this.getStateAsync(`${energyId}.${field}`),
			),
		);
		const restored =
			value?.ack && source?.ack && updatedAt?.ack
				? restoreSocReading(value.val, source.val, updatedAt.val, Date.now())
				: undefined;
		const reading =
			restored?.source === 'extendedData1' &&
			!supportsStatusSoc(this.effectivePollingConfig?.region, vehicle.series)
				? undefined
				: restored;
		if (reading) {
			this.lastSocReadings.set(key, reading);
		} else {
			this.lastSocReadings.delete(key);
		}
		this.socReadThisCycle.delete(key);
		await this.writeStateOfCharge(vehicle.vin, reading, true);
		await this.ensureChargingDiagnosticStates(vehicle.vin);
		if (pendingCommit && !pendingCommit.ack) {
			await this.handleBatteryCapacityPairCommit(vehicle.vin, pendingCommit);
		}
		await this.reconcileBatteryCapacity(vehicle.vin);
	}

	private async persistBatteryCapacityOverrides(vin: string): Promise<void> {
		const ids = this.batteryStateIds.get(vin.toLowerCase());
		if (!ids) {
			return;
		}
		const gross = this.batteryGrossCapacityOverrides.get(vin.toLowerCase()) ?? 0;
		const net = this.batteryNetCapacityOverrides.get(vin.toLowerCase()) ?? 0;
		await this.setStateAsync(ids.grossOverride, { val: gross, ack: true });
		await this.setStateAsync(ids.netOverride, { val: net, ack: true });
	}

	private async setBatteryCapacityOverrideError(vin: string, message: string): Promise<void> {
		const ids = this.batteryStateIds.get(vin.toLowerCase());
		if (ids) {
			await this.setStateAsync(ids.overrideError, { val: message, ack: true });
		}
	}

	private async handleBatteryCapacityPairCommit(vin: string, state: ioBroker.State): Promise<void> {
		const ids = this.batteryStateIds.get(vin.toLowerCase());
		if (!ids) {
			return;
		}
		const pair = parseBatteryCapacityOverridesCommit(state.val);
		if (!pair) {
			await this.setBatteryCapacityOverrideError(
				vin,
				'Invalid capacity override pair; previous values were kept.',
			);
			await this.setStateAsync(ids.overridesCommit, { val: state.val, ack: true });
			return;
		}
		this.batteryGrossCapacityOverrides.set(vin.toLowerCase(), pair.gross);
		this.batteryNetCapacityOverrides.set(vin.toLowerCase(), pair.net);
		await this.persistBatteryCapacityOverrides(vin);
		await this.setBatteryCapacityOverrideError(vin, '');
		await this.setStateAsync(ids.overridesCommit, { val: state.val, ack: true });
		await this.extendObjectAsync(ids.netOverride, { native: { batteryCapacityMigrationVersion: 1 } });
		await this.reconcileBatteryCapacity(vin);
	}

	private enqueueBatteryWork(vin: string, work: () => Promise<void>): Promise<void> {
		const key = vin.toLowerCase();
		const next = (this.batteryWork.get(key) ?? Promise.resolve()).catch(() => undefined).then(work);
		this.batteryWork.set(key, next);
		return next;
	}

	private async reconcileBatteryCapacity(vin: string): Promise<void> {
		const key = vin.toLowerCase();
		const vehicle = this.vehicles.find(item => item.vin.toLowerCase() === key);
		const ids = this.batteryStateIds.get(key);
		if (!vehicle || !ids || this.stopping) {
			return;
		}
		const raw = this.batteryRawValues.get(key);
		const grossOverride = this.batteryGrossCapacityOverrides.get(key) ?? 0;
		const netOverride = this.batteryNetCapacityOverrides.get(key) ?? 0;
		const resolution = resolveBatteryCapacities(vehicle, grossOverride, netOverride, raw, this.config?.region);
		const conflict = resolution.gross.source === 'conflict' || resolution.net.source === 'conflict';
		const rawKwh = scaleRawCapacityForDisplay(raw);
		const profileCandidates = getBatteryProfileCandidates(vehicle, this.config?.region);
		const profileSource = resolution.profile
			? [
					resolution.profile.id,
					resolution.profile.model,
					resolution.profile.variant,
					resolution.profile.market,
					resolution.profile.modelYear,
					resolution.profile.source,
					resolution.profile.sourceUrl,
				]
					.filter((value): value is string => Boolean(value))
					.join(' — ')
			: undefined;
		const describeSource = (source: string): string => {
			if (source === 'profile' && profileSource) {
				return `profile: ${profileSource}`;
			}
			if (source === 'unknown' && profileSource) {
				return `unresolved profile candidate (not effective): ${profileSource}`;
			}
			return source;
		};
		const energy = calculateUsableEnergy(resolution.net.capacityKwh, this.batterySocValues.get(key));
		const logSignature = [
			resolution.gross.source,
			resolution.gross.capacityKwh ?? 'unknown',
			resolution.net.source,
			resolution.net.capacityKwh ?? 'unknown',
			resolution.profile?.id ?? '',
		].join('|');
		if (this.batteryResolutionLogs.get(key) !== logSignature) {
			this.batteryResolutionLogs.set(key, logSignature);
			if (conflict) {
				this.log.warn(
					'Manual and automatic battery capacity values conflict; effective capacities were withheld.',
				);
			} else if (resolution.gross.source === 'unknown' && resolution.net.source === 'unknown') {
				this.log.debug('Battery capacity is unknown; configure gross and/or net capacity for this vehicle.');
			}
		}
		if (conflict) {
			await this.setBatteryCapacityOverrideError(
				vin,
				'Manual and automatic battery capacities conflict; adjust one override.',
			);
		} else if ((await this.getStateAsync(ids.overrideError))?.val) {
			await this.setBatteryCapacityOverrideError(vin, '');
		}
		await this.setStateAsync(ids.raw, { val: rawKwh, ack: true });
		await this.setStateAsync(ids.gross, { val: resolution.gross.capacityKwh, ack: true });
		await this.setStateAsync(ids.net, { val: resolution.net.capacityKwh, ack: true });
		await this.setStateAsync(ids.grossSource, { val: describeSource(resolution.gross.source), ack: true });
		await this.setStateAsync(ids.netSource, { val: describeSource(resolution.net.source), ack: true });
		await this.setStateAsync(ids.profileCandidates, { val: JSON.stringify(profileCandidates), ack: true });
		await this.setStateAsync(ids.energy, { val: energy ?? null, ack: true });
	}

	private async handleBatteryCapacityOverride(
		vin: string,
		state: ioBroker.State,
		kind: 'gross' | 'net',
	): Promise<void> {
		const ids = this.batteryStateIds.get(vin.toLowerCase());
		if (!ids) {
			return;
		}
		const gross = kind === 'gross' ? state.val : (this.batteryGrossCapacityOverrides.get(vin.toLowerCase()) ?? 0);
		const net = kind === 'net' ? state.val : (this.batteryNetCapacityOverrides.get(vin.toLowerCase()) ?? 0);
		if (
			!validBatteryCapacityOverride(gross) ||
			!validBatteryCapacityOverride(net) ||
			!validBatteryCapacityOverrides(gross, net)
		) {
			await this.persistBatteryCapacityOverrides(vin);
			await this.setBatteryCapacityOverrideError(
				vin,
				'Overrides must be finite positive kWh values or exactly 0; net cannot exceed gross when both are manual.',
			);
			this.log.warn('Ignored invalid battery capacity override');
			return;
		}
		this.batteryGrossCapacityOverrides.set(vin.toLowerCase(), gross);
		this.batteryNetCapacityOverrides.set(vin.toLowerCase(), net);
		await this.persistBatteryCapacityOverrides(vin);
		await this.setBatteryCapacityOverrideError(vin, '');
		await this.extendObjectAsync(ids.netOverride, { native: { batteryCapacityMigrationVersion: 1 } });
		await this.reconcileBatteryCapacity(vin);
	}

	private async ensureVehicleChargingGroups(vin: string): Promise<void> {
		const vehicleObjectId = this.getVehicleObjectId(vin);
		const statusId = `vehicles.${vehicleObjectId}.status`;
		const rootId = `${statusId}.charging`;
		await this.setObjectNotExistsAsync(statusId, {
			type: 'channel',
			common: { name: getRuntimeName('currentStatus') },
			native: {},
		});
		await this.setObjectNotExistsAsync(rootId, {
			type: 'channel',
			common: { name: getRuntimeName('commandGroup_charging') },
			native: {},
		});
		await this.extendObjectAsync(rootId, { common: { name: getRuntimeName('commandGroup_charging') } });
		for (const { source, id, name } of chargingGroups) {
			const groupId = `${rootId}.${id}`;
			const groupName = getRuntimeName(name);
			await this.setObjectNotExistsAsync(groupId, {
				type: 'channel',
				common: { name: groupName },
				native: {},
			});
			await this.extendObjectAsync(groupId, { common: { name: groupName } });
			await this.delObjectAsync(`${rootId}.${source}`, { recursive: true });
		}
	}

	private canAcceptPowerSavingStatus(vin: string, status: SaicVehicleStatus, now = Date.now()): boolean {
		return isPowerSavingStatusNotOlder(status.statusTime, this.lastCanonicalStatusTimes.get(vin), now);
	}

	private async tripTracker(vin: string): Promise<{ root: string; state: TripStatistics }> {
		const root = `vehicles.${this.getVehicleObjectId(vin)}.status.trips`;
		await this.setObjectNotExistsAsync(root, {
			type: 'channel',
			common: { name: tripStatisticsName('trips') },
			native: {},
		});
		await this.setObjectNotExistsAsync(`${root}.tracker`, {
			type: 'state',
			common: {
				name: tripStatisticsName('tracker'),
				type: 'string',
				role: 'json',
				read: true,
				write: false,
				expert: true,
			},
			native: {},
		});
		const state = await this.getStateAsync(`${root}.tracker`);
		return { root, state: parseTripStatistics(state?.ack ? state.val : null) };
	}

	private async recordTripCharging(vin: string, charging: SaicChargingStatus, series?: string): Promise<void> {
		if (this.stopping) {
			return;
		}
		const { root, state } = await this.tripTracker(vin);
		const next = observeTripCharging(state, charging, series, Date.now());
		await this.writeTripStatistics(root, next);
	}

	private async invalidateTripCharging(vin: string): Promise<void> {
		if (this.stopping) {
			return;
		}
		const { root, state } = await this.tripTracker(vin);
		const next = {
			...state,
			charge: null,
			previous: state.previous ? { ...state.previous, counters: null, soc: null } : null,
			open: state.open ? { ...state.open, counters: null, soc: null } : null,
			split: null,
		};
		await this.writeTripStatistics(root, next);
	}

	private async recordTripStatus(vin: string, status: SaicVehicleStatus): Promise<void> {
		if (this.stopping) {
			return;
		}
		const { root, state } = await this.tripTracker(vin);
		const key = vin.toLowerCase();
		const ids = this.batteryStateIds.get(key);
		const capacity = ids ? (await this.getStateAsync(ids.net))?.val : null;
		const vehicle = this.vehicles.find(item => item.vin.toLowerCase() === key);
		const next = observeTripStatus(
			state,
			status,
			Date.now(),
			typeof capacity === 'number' && Number.isFinite(capacity) && capacity > 0 ? capacity : null,
			tripFuelTankLitres(vehicle?.series, this.effectivePollingConfig?.region),
		);
		await this.writeTripStatistics(root, next, next === state && !state.charge);
	}

	private async writeTripStatistics(root: string, state: TripStatistics, forceStale = false): Promise<void> {
		const metadata: Record<string, [string, string?]> = {
			lastTripDistance: ['value.distance', 'km'],
			lastTripEfficiency: ['value', 'km/kWh'],
			lastTripFuelEconomy: ['value', 'L/100 km'],
			lastTripStart: ['date'],
			lastTripEnd: ['date'],
			efficiencySinceLastCharge: ['value', 'km/kWh'],
			drivingEfficiencySinceLastCharge: ['value', 'km/kWh'],
			parkedEnergySinceLastCharge: ['value.energy', 'kWh'],
			sinceChargeUpdatedAt: ['date'],
			sinceChargeStale: ['indicator'],
		};
		await this.setStateAsync(`${root}.tracker`, { val: JSON.stringify(state), ack: true });
		for (const [field, value] of Object.entries(tripStatisticsValues(state, forceStale ? 0 : Date.now()))) {
			if (this.stopping) {
				return;
			}
			const [role, unit] = metadata[field];
			const common: ioBroker.StateCommon = {
				name: tripStatisticsName(field),
				type: typeof value === 'boolean' ? 'boolean' : 'number',
				role,
				read: true,
				write: false,
				...(unit ? { unit } : {}),
			};
			const id = `${root}.${field}`;
			await this.setObjectNotExistsAsync(id, { type: 'state', common, native: {} });
			await this.setStateAsync(id, { val: value, ack: true });
		}
	}

	private async createCanonicalVehicleStatusObjects(
		vin: string,
		status: SaicVehicleStatus,
		source: 'live' | 'cached',
		originalTripStatus: SaicVehicleStatus = status,
	): Promise<void> {
		if (this.stopping || !isVehicleStatusNotOlder(status.statusTime, this.lastCanonicalStatusTimes.get(vin))) {
			return;
		}
		await this.createVehicleStatusObjects(vin, status);
		if (!this.stopping) {
			await this.updateAccessStatus(vin, status);
			await this.writeClimateControls(vin, status);
		}
		if (!this.stopping) {
			await this.updateSocFromStatus(vin, status);
		}
		// Cached status is frequently published before charging and live status in power-saving polling.
		// Only count the live, original report; cache-only periods cannot be reconstructed.
		if (!this.stopping) {
			await this.enqueueBatteryWork(vin, async () => {
				if (source === 'live') {
					await this.recordTripStatus(vin, originalTripStatus);
				} else {
					// Refresh freshness without recording a trip observation or consuming a pending charge sample.
					const { root, state } = await this.tripTracker(vin);
					await this.writeTripStatistics(root, state);
				}
			}).catch(() => this.log.warn('Could not update trip statistics.'));
		}
		if (this.stopping) {
			return;
		}
		const vehicleObjectId = this.getVehicleObjectId(vin);
		const sourceId = `vehicles.${vehicleObjectId}.status.source`;
		await this.setObjectNotExistsAsync(sourceId, {
			type: 'state',
			common: { name: getRuntimeName('statusSource'), type: 'string', role: 'text', read: true, write: false },
			native: {},
		});
		await this.extendObjectAsync(sourceId, { common: { name: getRuntimeName('statusSource') } });
		if (this.stopping) {
			return;
		}
		await this.setStateAsync(sourceId, { val: source, ack: true });
		if (status.statusTime !== undefined) {
			const sourceTimestampId = `vehicles.${vehicleObjectId}.status.sourceTimestamp`;
			await this.setObjectNotExistsAsync(sourceTimestampId, {
				type: 'state',
				common: {
					name: getRuntimeName('statusSourceTimestamp'),
					type: 'number',
					role: 'date',
					read: true,
					write: false,
				},
				native: {},
			});
			await this.extendObjectAsync(sourceTimestampId, {
				common: { name: getRuntimeName('statusSourceTimestamp') },
			});
			await this.setStateAsync(sourceTimestampId, { val: status.statusTime * 1000, ack: true });
			this.lastCanonicalStatusTimes.set(vin, status.statusTime);
		}
	}

	private async createVehicleObjects(vehicle: SaicVehicle): Promise<void> {
		if (this.stopping) {
			return;
		}
		const vehicleObjectId = this.getVehicleObjectId(vehicle.vin);
		this.vehicleObjectIds.set(vehicle.vin.toLowerCase(), vehicleObjectId);
		const deviceId = `vehicles.${vehicleObjectId}`;
		const values: Record<string, string | boolean | undefined> = {
			vin: vehicle.vin,
			brandName: vehicle.brandName,
			modelName: vehicle.modelName,
			series: vehicle.series,
			modelYear: vehicle.modelYear,
			colorName: vehicle.colorName,
			isCurrentVehicle: vehicle.isCurrentVehicle,
			isSubaccount: vehicle.isSubaccount,
		};

		const existingDevice = await this.getObjectAsync(deviceId);
		await this.setObjectNotExistsAsync(deviceId, {
			type: 'device',
			common: { name: getRuntimeName('vehicle') },
			native: {},
		});
		const existingName = existingDevice?.common.name;
		if (typeof existingName === 'string' && [vehicle.name, vehicle.modelName, vehicle.vin].includes(existingName)) {
			await this.extendObjectAsync(deviceId, { common: { name: getRuntimeName('vehicle') } });
		}
		if (this.stopping) {
			return;
		}
		await this.delObjectAsync(`${deviceId}.name`);
		await this.ensureVehicleChargingGroups(vehicle.vin);
		await this.ensureBatteryCapacityStates(vehicle);
		await this.tripTracker(vehicle.vin)
			.then(({ root, state }) => this.writeTripStatistics(root, resetTripObservation(state), true))
			.catch(() => this.log.warn('Could not initialize trip statistics.'));
		const commandsId = `${deviceId}.commands`;
		await this.setObjectNotExistsAsync(commandsId, {
			type: 'channel',
			common: { name: getRuntimeName('commands') },
			native: {},
		});
		await this.extendObjectAsync(commandsId, { common: { name: getRuntimeName('commands') } });
		for (const group of ['access', 'climate', 'heating', 'charging', 'schedules', 'vehicle']) {
			const groupId = `${commandsId}.${group}`;
			const groupName = getRuntimeName(`commandGroup_${group}`);
			await this.setObjectNotExistsAsync(groupId, {
				type: 'channel',
				common: { name: groupName },
				native: {},
			});
			await this.extendObjectAsync(groupId, { common: { name: groupName } });
		}
		const lastCommandId = `${commandsId}.lastCommand`;
		const lastCommandCommon: ioBroker.StateCommon = {
			name: getRuntimeName('lastCommand'),
			type: 'string',
			role: 'text',
			read: true,
			write: false,
		};
		await this.setObjectNotExistsAsync(lastCommandId, {
			type: 'state',
			common: lastCommandCommon,
			native: {},
		});
		await this.extendObjectAsync(lastCommandId, { common: lastCommandCommon });
		const lastCommandState = await this.getStateAsync(lastCommandId);
		if (!lastCommandState || lastCommandState.val === null) {
			await this.setStateAsync(lastCommandId, { val: '', ack: true });
		}
		const lastCommandSucceededId = `${commandsId}.lastCommandSucceeded`;
		const lastCommandSucceededCommon: ioBroker.StateCommon = {
			name: getRuntimeName('lastCommandSucceeded'),
			type: 'boolean',
			role: 'indicator',
			read: true,
			write: false,
		};
		await this.setObjectNotExistsAsync(lastCommandSucceededId, {
			type: 'state',
			common: lastCommandSucceededCommon,
			native: {},
		});
		await this.extendObjectAsync(lastCommandSucceededId, { common: lastCommandSucceededCommon });
		const lastCommandSucceededState = await this.getStateAsync(lastCommandSucceededId);
		if (!lastCommandSucceededState || typeof lastCommandSucceededState.val !== 'boolean') {
			await this.setStateAsync(lastCommandSucceededId, { val: false, ack: true });
		}
		await this.ensureAccessStates(vehicle);
		for (const command of vehicleCommands) {
			if (
				isAccessCommand(command.id) &&
				!supportsAccessCommands(this.effectivePollingConfig?.region, vehicle.series)
			) {
				continue;
			}
			const commandId = this.vehicleCommandStatePath(vehicle.vin, command.id);
			await this.setObjectNotExistsAsync(commandId, {
				type: 'state',
				common: {
					name: getRuntimeName(command.id),
					type: 'boolean',
					role: 'button',
					read: false,
					write: true,
				},
				native: {},
			});
			await this.extendObjectAsync(commandId, {
				common: { name: getRuntimeName(command.id) },
			});
			await this.setStateAsync(commandId, { val: false, ack: true });
		}
		const settingStates: Array<{
			id: string;
			type: 'number' | 'string' | 'boolean';
			role: string;
			def: number | string | boolean;
			min?: number;
			max?: number;
			step?: number;
			unit?: string;
			states?: Record<string, string>;
		}> = [
			{
				id: 'driverSeatHeatLevel',
				type: 'number',
				role: 'level',
				def: 0,
				min: 0,
				max: 3,
				states: { 0: 'Off', 1: 'Low', 2: 'Medium', 3: 'High' },
			},
			{
				id: 'passengerSeatHeatLevel',
				type: 'number',
				role: 'level',
				def: 0,
				min: 0,
				max: 3,
				states: { 0: 'Off', 1: 'Low', 2: 'Medium', 3: 'High' },
			},
			{
				id: 'climateTemperature',
				type: 'number',
				role: 'level.temperature',
				def: 22,
				min: getClimateTemperatureRange(vehicle.series).min,
				max: getClimateTemperatureRange(vehicle.series).max,
				unit: '°C',
			},
			{
				id: 'chargeTargetSoc',
				type: 'number',
				role: 'level',
				def: 80,
				min: 40,
				max: 100,
				step: 10,
				unit: '%',
				states: { 40: '40%', 50: '50%', 60: '60%', 70: '70%', 80: '80%', 90: '90%', 100: '100%' },
			},
			{
				id: 'chargingCurrentLimit',
				type: 'number',
				role: 'level',
				def: 4,
				min: 1,
				max: 4,
				states: { 1: '6 A', 2: '8 A', 3: '16 A', 4: 'Maximum' },
			},
			{
				id: 'chargingScheduleStart',
				type: 'string',
				role: 'text',
				def: '00:00',
			},
			{
				id: 'chargingScheduleEnd',
				type: 'string',
				role: 'text',
				def: '06:00',
			},
			{
				id: 'chargingScheduleMode',
				type: 'number',
				role: 'level',
				def: 2,
				min: 1,
				max: 3,
				states: { 1: 'Until configured time', 2: 'Disabled', 3: 'Until configured SOC' },
			},
			{
				id: 'batteryHeatingScheduleEnabled',
				type: 'boolean',
				role: 'switch',
				def: false,
			},
			{
				id: 'batteryHeatingScheduleStart',
				type: 'string',
				role: 'text',
				def: '00:00',
			},
		];
		for (const setting of settingStates) {
			const stateId = this.vehicleCommandStatePath(vehicle.vin, setting.id);
			const legacyStateId = `${commandsId}.${setting.id}`;
			const stateObject = await this.getObjectAsync(stateId);
			const legacyState = await this.getStateAsync(legacyStateId);
			const previousScheduleState = setting.id.startsWith('chargingSchedule')
				? await this.getStateAsync(`${commandsId}.schedules.${setting.id}`)
				: null;
			await this.setObjectNotExistsAsync(stateId, {
				type: 'state',
				common: {
					name: getRuntimeName(setting.id),
					type: setting.type,
					role: setting.role,
					read: true,
					write: true,
					def: setting.def,
					...(setting.min === undefined ? {} : { min: setting.min }),
					...(setting.max === undefined ? {} : { max: setting.max }),
					...(setting.step === undefined ? {} : { step: setting.step }),
					...(setting.unit === undefined ? {} : { unit: setting.unit }),
					...(setting.states ? { states: setting.states } : {}),
				},
				native: {},
			});
			const currentState = await this.getStateAsync(stateId);
			if (!currentState || currentState.val === null) {
				await this.setStateAsync(stateId, {
					val: legacyState?.val ?? previousScheduleState?.val ?? setting.def,
					ack: true,
				});
			} else if (typeof currentState.val === 'number' && stateObject?.common.unit !== setting.unit) {
				if (setting.id === 'chargeTargetSoc' && currentState.val >= 1 && currentState.val <= 7) {
					await this.setStateAsync(stateId, { val: (currentState.val + 3) * 10, ack: true });
				}
			}
			await this.extendObjectAsync(stateId, {
				common: {
					name: getRuntimeName(setting.id),
					type: setting.type,
					role: setting.role,
					read: true,
					write: true,
					def: setting.def,
					...(setting.min === undefined ? {} : { min: setting.min }),
					...(setting.max === undefined ? {} : { max: setting.max }),
					...(setting.step === undefined ? {} : { step: setting.step }),
					...(setting.unit === undefined ? {} : { unit: setting.unit }),
					...(setting.states ? { states: setting.states } : {}),
				},
			});
			await this.delObjectAsync(legacyStateId);
		}
		for (const action of settingActions) {
			const actionId = this.vehicleCommandStatePath(vehicle.vin, action.id);
			await this.setObjectNotExistsAsync(actionId, {
				type: 'state',
				common: { name: getRuntimeName(action.id), type: 'boolean', role: 'button', read: false, write: true },
				native: {},
			});
			await this.extendObjectAsync(actionId, {
				common: { name: getRuntimeName(action.id) },
			});
			await this.setStateAsync(actionId, { val: false, ack: true });
			await this.delObjectAsync(`${commandsId}.${action.id}`);
		}
		for (const id of [
			'chargingScheduleStart',
			'chargingScheduleEnd',
			'chargingScheduleMode',
			'chargingScheduleApply',
		]) {
			await this.delObjectAsync(`${commandsId}.schedules.${id}`);
		}
		for (const command of vehicleCommands) {
			await this.delObjectAsync(`${commandsId}.${command.id}`);
		}
		this.subscribeStates(`${commandsId}.*`);
		if (this.stopping) {
			return;
		}
		for (const [key, value] of Object.entries(values)) {
			if (this.stopping) {
				return;
			}
			if (value === undefined) {
				continue;
			}
			const isBoolean = typeof value === 'boolean';
			const name = getRuntimeName(key);
			await this.setObjectNotExistsAsync(`${deviceId}.${key}`, {
				type: 'state',
				common: {
					name,
					type: isBoolean ? 'boolean' : 'string',
					role: isBoolean ? 'indicator' : key === 'vin' ? 'text' : 'info.name',
					read: true,
					write: false,
				},
				native: {},
			});
			await this.extendObjectAsync(`${deviceId}.${key}`, { common: { name } });
			if (this.stopping) {
				return;
			}
			await this.setStateAsync(`${deviceId}.${key}`, { val: value, ack: true });
		}
		await this.createVehiclePollingObjects(vehicle.vin);
	}

	private async ensureAccessStates(vehicle: SaicVehicle): Promise<void> {
		const root = `vehicles.${this.getVehicleObjectId(vehicle.vin)}`;
		for (const group of ['status', 'status.tires']) {
			await this.setObjectNotExistsAsync(`${root}.${group}`, {
				type: 'channel',
				common: { name: getRuntimeName(group === 'status' ? 'currentStatus' : 'tires') },
				native: {},
			});
		}
		const ensure = async (
			id: string,
			common: ioBroker.StateCommon,
			initial: ioBroker.StateValue,
			reset = false,
		): Promise<void> => {
			await this.setObjectNotExistsAsync(id, { type: 'state', common, native: {} });
			if (reset || !(await this.getStateAsync(id))) {
				await this.setStateAsync(id, { val: initial, ack: true });
			}
		};
		await ensure(
			`${root}.status.tires.tyrePressureLowThreshold`,
			{
				name: getRuntimeName('tyrePressureLowThreshold'),
				role: 'level',
				type: 'number',
				read: true,
				write: true,
				unit: 'bar',
				min: 0.1,
				max: 8,
				def: defaultTyreThreshold,
			},
			defaultTyreThreshold,
		);
		const thresholdId = `${root}.status.tires.tyrePressureLowThreshold`;
		const configured = await this.getStateAsync(thresholdId);
		const threshold = configured?.ack && validTyreThreshold(configured.val) ? configured.val : defaultTyreThreshold;
		this.tyreThresholds.set(vehicle.vin.toLowerCase(), threshold);
		if (!configured?.ack || configured.val !== threshold) {
			await this.setStateAsync(thresholdId, { val: threshold, ack: true });
		}
		await ensure(
			`${root}.status.tires.tyrePressureLow`,
			{ name: getRuntimeName('tyrePressureLow'), role: 'indicator', type: 'boolean', read: true, write: false },
			null,
			true,
		);
		await ensure(
			`${root}.status.tires.tyrePressureLowWheels`,
			{ name: getRuntimeName('tyrePressureLowWheels'), role: 'json', type: 'string', read: true, write: false },
			null,
			true,
		);
		this.subscribeStates(`${root}.status.tires.tyrePressureLowThreshold`);
		if (!supportsAccessCommands(this.effectivePollingConfig?.region, vehicle.series)) {
			return;
		}
		for (const setting of ['windowControlEnabled', 'powerTailgateEnabled']) {
			await ensure(
				`${root}.commands.access.${setting}`,
				{ name: getRuntimeName(setting), role: 'switch', type: 'boolean', read: true, write: true, def: false },
				false,
			);
			const id = `${root}.commands.access.${setting}`;
			const stored = await this.getStateAsync(id);
			if (!stored?.ack || typeof stored.val !== 'boolean') {
				await this.setStateAsync(id, { val: false, ack: true });
			}
		}
		await this.setObjectNotExistsAsync(`${root}.status.access`, {
			type: 'channel',
			common: { name: getRuntimeName('access') },
			native: {},
		});
		await ensure(
			`${root}.status.access.ventilationRequested`,
			{
				name: getRuntimeName('ventilationRequested'),
				role: 'indicator',
				type: 'boolean',
				read: true,
				write: false,
			},
			null,
			true,
		);
	}

	private async handleAccessSetting(vehicle: SaicVehicle, id: string, state: ioBroker.State): Promise<void> {
		if (id.endsWith('.tyrePressureLowThreshold')) {
			const key = vehicle.vin.toLowerCase();
			const value = validTyreThreshold(state.val)
				? state.val
				: (this.tyreThresholds.get(key) ?? defaultTyreThreshold);
			this.tyreThresholds.set(key, value);
			await this.setStateAsync(id, { val: value, ack: true });
			const status = this.tyreStatusSnapshots.get(vehicle.vin.toLowerCase());
			if (status) {
				await this.updateTyreWarning(vehicle.vin);
			}
			return;
		}
		const enabled =
			supportsAccessCommands(this.effectivePollingConfig?.region, vehicle.series) && state.val === true;
		await this.setStateAsync(id, { val: enabled, ack: true });
	}

	private async updateTyreWarning(vin: string): Promise<void> {
		const key = vin.toLowerCase();
		const previous = this.tyreWork.get(key) ?? Promise.resolve();
		const work = previous.catch(() => undefined).then(() => this.writeTyreWarning(vin));
		this.tyreWork.set(key, work);
		try {
			await work;
		} finally {
			if (this.tyreWork.get(key) === work) {
				this.tyreWork.delete(key);
			}
		}
	}

	private async writeTyreWarning(vin: string): Promise<void> {
		const status = this.tyreStatusSnapshots.get(vin.toLowerCase());
		if (this.stopping || !status) {
			return;
		}
		const root = `vehicles.${this.getVehicleObjectId(vin)}.status.tires`;
		const configured = this.tyreThresholds.get(vin.toLowerCase());
		const series = this.vehicles.find(item => item.vin.toLowerCase() === vin.toLowerCase())?.series;
		const warning = tyrePressureWarning(
			status.basicVehicleStatus,
			validTyreThreshold(configured) ? configured : defaultTyreThreshold,
			series,
		);
		await this.setStateAsync(`${root}.tyrePressureLow`, { val: warning.low, ack: true });
		await this.setStateAsync(`${root}.tyrePressureLowWheels`, {
			val: warning.wheels === null ? null : JSON.stringify(warning.wheels),
			ack: true,
		});
	}

	private async updateAccessStatus(vin: string, status: SaicVehicleStatus): Promise<void> {
		const key = vin.toLowerCase();
		this.tyreStatusSnapshots.set(key, status);
		await this.updateTyreWarning(vin);
		const observation = this.ventilationObservations.get(key);
		if (!observation) {
			return;
		}
		const updated = observeVentilation(observation, status.basicVehicleStatus, status.statusTime);
		if (updated) {
			this.ventilationObservations.set(key, updated);
		} else {
			this.ventilationObservations.delete(key);
			await this.setStateAsync(`vehicles.${this.getVehicleObjectId(vin)}.status.access.ventilationRequested`, {
				val: false,
				ack: true,
			});
		}
	}

	private async createVehiclePollingObjects(vin: string): Promise<void> {
		const rootId = `vehicles.${this.getVehicleObjectId(vin)}.polling`;
		await this.setObjectNotExistsAsync(rootId, {
			type: 'channel',
			common: { name: getRuntimeName('polling') },
			native: {},
		});
		const definitions: Array<{
			id: string;
			name: string;
			type: 'string' | 'number';
			role: string;
			unit?: string;
			states?: Record<string, string>;
		}> = [
			{
				id: 'vehicleState',
				name: 'vehicleState',
				type: 'string',
				role: 'text',
				states: {
					unknown: 'Unknown',
					active: 'Active',
					driving: 'Driving',
					charging: 'Charging',
					afterShutdown: 'After shutdown',
					parked: 'Parked',
					unreachable: 'Unreachable',
				},
			},
			{
				id: 'stateSource',
				name: 'stateSource',
				type: 'string',
				role: 'text',
				states: { live: 'Live', cache: 'Cache', event: 'Event', unknown: 'Unknown' },
			},
			{ id: 'stateSince', name: 'stateSince', type: 'number', role: 'value.time' },
			{ id: 'lastActivity', name: 'lastActivity', type: 'number', role: 'value.time' },
			{ id: 'effectiveMode', name: 'effectiveMode', type: 'string', role: 'text' },
			{
				id: 'effectiveLiveInterval',
				name: 'effectiveLiveInterval',
				type: 'number',
				role: 'value.interval',
				unit: 's',
			},
			{ id: 'lastLiveAttempt', name: 'lastLiveAttempt', type: 'number', role: 'value.time', unit: 'ms' },
			{ id: 'lastLiveUpdate', name: 'lastLiveUpdate', type: 'number', role: 'value.time', unit: 'ms' },
			{ id: 'lastCacheUpdate', name: 'lastCacheUpdate', type: 'number', role: 'value.time' },
			{ id: 'lastChargingUpdate', name: 'lastChargingUpdate', type: 'number', role: 'value.time', unit: 'ms' },
			{ id: 'nextLiveUpdate', name: 'nextLiveUpdate', type: 'number', role: 'value.time' },
			{ id: 'nextCacheUpdate', name: 'nextCacheUpdate', type: 'number', role: 'value.time' },
			{ id: 'dataAge', name: 'dataAge', type: 'number', role: 'value.interval', unit: 's' },
			{ id: 'lastLiveReason', name: 'lastLiveReason', type: 'string', role: 'text' },
			{ id: 'liveRequestsToday', name: 'liveRequestsToday', type: 'number', role: 'value' },
			{ id: 'chargingRequestsToday', name: 'chargingRequestsToday', type: 'number', role: 'value' },
			{ id: 'cacheRequestsToday', name: 'cacheRequestsToday', type: 'number', role: 'value' },
			{ id: 'consecutiveFailures', name: 'consecutiveFailures', type: 'number', role: 'value' },
			{ id: 'backoffUntil', name: 'backoffUntil', type: 'number', role: 'value.time' },
			{ id: 'lastSkipReason', name: 'lastSkipReason', type: 'string', role: 'text' },
			{ id: 'counterDate', name: 'counterDate', type: 'string', role: 'text' },
		];
		for (const definition of definitions) {
			const common: ioBroker.StateCommon = {
				name: getRuntimeName(definition.name),
				type: definition.type,
				role: definition.role,
				read: true,
				write: false,
				...(definition.unit ? { unit: definition.unit } : {}),
				...(definition.states ? { states: definition.states } : {}),
			};
			const stateId = `${rootId}.${definition.id}`;
			await this.setObjectNotExistsAsync(stateId, { type: 'state', common, native: {} });
			await this.extendObjectAsync(stateId, { common });
			if (VEHICLE_POLLING_TIMESTAMP_STATES_WITHOUT_UNIT.has(definition.id)) {
				await this.removeStateUnit(stateId);
			}
			const existing = await this.getStateAsync(stateId);
			if (!existing) {
				const initial: string | number | null = definition.type === 'string' ? '' : null;
				await this.setStateAsync(stateId, { val: initial, ack: true });
			}
		}
	}

	private async initializePowerSavingVehicles(): Promise<void> {
		if (!this.effectivePollingConfig) {
			return;
		}
		const now = Date.now();
		const settings = this.pollingSettings();
		for (const vehicle of this.vehicles) {
			const objectId = this.getVehicleObjectId(vehicle.vin);
			const timestampState = await this.getStateAsync(`vehicles.${objectId}.status.sourceTimestamp`);
			const previousStatusTime =
				typeof timestampState?.val === 'number' && Number.isFinite(timestampState.val)
					? timestampState.val / 1000
					: undefined;
			if (previousStatusTime !== undefined) {
				this.lastStatusTimes.set(vehicle.vin, previousStatusTime);
				this.lastCanonicalStatusTimes.set(vehicle.vin, previousStatusTime);
			}
			this.pollingCoordinator.initialize(vehicle.vin, now, settings, previousStatusTime);
			await this.restorePollingCounters(vehicle.vin, now);
			await this.updateVehiclePollingDiagnostics(vehicle.vin, now);
		}
	}

	private async restorePollingCounters(vin: string, now: number): Promise<void> {
		const rootId = `vehicles.${this.getVehicleObjectId(vin)}.polling`;
		const today = new Date(now).toISOString().slice(0, 10);
		const [dateState, liveState, chargingState, cacheState] = await Promise.all([
			this.getStateAsync(`${rootId}.counterDate`),
			this.getStateAsync(`${rootId}.liveRequestsToday`),
			this.getStateAsync(`${rootId}.chargingRequestsToday`),
			this.getStateAsync(`${rootId}.cacheRequestsToday`),
		]);
		const date = typeof dateState?.val === 'string' ? dateState.val : '';
		const count = (state: ioBroker.State | null | undefined): number =>
			typeof state?.val === 'number' && Number.isInteger(state.val) && state.val >= 0 ? state.val : 0;
		this.pollingCoordinator.restoreDailyCounters(
			vin,
			date,
			{ live: count(liveState), charging: count(chargingState), cache: count(cacheState) },
			today,
		);
	}

	private async updateVehiclePollingDiagnostics(vin: string, now = Date.now()): Promise<void> {
		const progress = this.pollingCoordinator.get(vin);
		if (!progress) {
			return;
		}
		const rootId = `vehicles.${this.getVehicleObjectId(vin)}.polling`;
		const today = new Date(now).toISOString().slice(0, 10);
		this.pollingCoordinator.resetDailyCounters(vin, today);
		const current = this.pollingCoordinator.get(vin)!;
		const settings = this.pollingSettings();
		const effectiveLiveInterval =
			current.state === 'active' || current.state === 'driving' || current.state === 'charging'
				? settings.activeIntervalSeconds
				: current.state === 'afterShutdown'
					? settings.afterShutdownGraceSeconds > 0
						? settings.afterShutdownIntervalSeconds
						: 0
					: settings.parkedIntervalMinutes * 60;
		const values: Record<string, string | number | null> = {
			vehicleState: current.state,
			stateSource: current.source,
			stateSince: current.stateSince,
			lastActivity: current.lastActivity ?? null,
			effectiveMode: this.effectivePollingConfig?.pollingMode ?? 'standard',
			effectiveLiveInterval,
			lastLiveAttempt: current.lastLiveAttempt ?? null,
			lastLiveUpdate: current.lastLiveUpdate ?? null,
			lastCacheUpdate: current.lastCacheUpdate ?? null,
			lastChargingUpdate: current.lastChargingUpdate ?? null,
			nextLiveUpdate: current.nextLiveAt ?? null,
			nextCacheUpdate: current.nextCacheAt,
			dataAge: this.pollingCoordinator.dataAgeSeconds(vin, now) ?? null,
			lastLiveReason: current.lastLiveReason ?? '',
			liveRequestsToday: current.liveRequestsToday,
			chargingRequestsToday: current.chargingRequestsToday,
			cacheRequestsToday: current.cacheRequestsToday,
			consecutiveFailures: current.consecutiveFailures,
			backoffUntil: current.backoffUntil ?? null,
			lastSkipReason: current.lastSkipReason ?? '',
			counterDate: today,
		};
		for (const [id, value] of Object.entries(values)) {
			await this.setStateChangedAsync(`${rootId}.${id}`, { val: value, ack: true });
		}
	}

	private async recordPollingError(message: string): Promise<void> {
		if (this.stopping) {
			return;
		}
		await this.setStateChangedAsync('polling.lastError', { val: message, ack: true });
	}

	private onUnload(callback: () => void): void {
		if (this.unloadCallbackCalled) {
			return;
		}
		this.unloadCallbackCalled = true;
		this.stopping = true;
		this.abortController.abort(new DOMException('Adapter is stopping', 'AbortError'));
		this.refreshPollQueue.clearQueuedRefresh();
		this.pollTimer.clear();
		if (this.initializationRetryTimer !== undefined) {
			this.clearTimeout(this.initializationRetryTimer);
			this.initializationRetryTimer = undefined;
		}
		callback();
	}
}
if (require.main !== module) {
	// Export the constructor in compact mode
	module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new MgSaic(options);
} else {
	// otherwise start the instance directly
	(() => new MgSaic())();
}
