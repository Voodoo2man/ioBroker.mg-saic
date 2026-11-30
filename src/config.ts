import { isIndiaRegion, resolveSaicRegion } from './regions';

export type PollingMode =
	| 'standard'
	| 'powerSaving'
	| 'powerSavingLevel1'
	| 'powerSavingLevel2'
	| 'powerSavingLevel3'
	| 'powerSavingLevel4'
	| 'powerSavingLevel5';

type PowerSavingProfile = Exclude<PollingMode, 'standard' | 'powerSaving'>;

/** Settings entered for one iSmart account and backend. */
export interface MgSaicConfig {
	/** Automatic status polling interval in seconds. */
	pollIntervalSeconds?: number;
	/** Polling behavior. Missing values preserve the legacy standard mode. */
	pollingMode?: PollingMode;
	/** Cache polling interval in power-saving mode, in seconds. */
	powerSavingCacheIntervalSeconds?: number;
	/** Active-vehicle live polling interval in power-saving mode, in seconds. */
	powerSavingActiveIntervalSeconds?: number;
	/** Live polling interval during the optional after-shutdown grace period, in seconds. */
	powerSavingAfterShutdownIntervalSeconds?: number;
	/** Duration of the optional after-shutdown grace period, in seconds. */
	powerSavingAfterShutdownGraceSeconds?: number;
	/** Parked live polling interval in minutes; 0 disables periodic parked live polling. */
	powerSavingParkedIntervalMinutes?: number;
	/** Maximum number of live requests started per refresh, including the first attempt. */
	powerSavingMaxLiveAttempts?: number;
	/** Whether event polling is enabled when supported by the backend. */
	powerSavingEventsEnabled?: boolean;
	/** Event polling interval in seconds. */
	powerSavingEventIntervalSeconds?: number;
	/** Whether to request an additional live refresh after a successful user command. */
	powerSavingRefreshAfterCommand?: boolean;
	/** Backend region code. */
	region?: string;
	/** Whether the account identifier is an email address or phone number. */
	accountType?: string;
	/** Selected custom Login/Password credential in ioBroker's credential store. */
	credentialId?: string;
	/** International calling code when using a phone account. */
	phoneCountryCode?: string;
}

export const DEFAULT_POLL_INTERVAL_SECONDS = 1800;
export const MAX_POLL_INTERVAL_SECONDS = 2_147_483;
export const DEFAULT_POWER_SAVING_CONFIG = {
	pollingMode: 'standard',
	powerSavingCacheIntervalSeconds: 60,
	powerSavingActiveIntervalSeconds: 60,
	powerSavingAfterShutdownIntervalSeconds: 120,
	powerSavingAfterShutdownGraceSeconds: 0,
	powerSavingParkedIntervalMinutes: 0,
	powerSavingMaxLiveAttempts: 1,
	powerSavingEventsEnabled: true,
	powerSavingEventIntervalSeconds: 60,
	powerSavingRefreshAfterCommand: true,
} as const;

export type NormalizedMgSaicConfig = Omit<MgSaicConfig, 'pollingMode'> &
	Required<
		Pick<
			MgSaicConfig,
			| 'powerSavingCacheIntervalSeconds'
			| 'powerSavingActiveIntervalSeconds'
			| 'powerSavingAfterShutdownIntervalSeconds'
			| 'powerSavingAfterShutdownGraceSeconds'
			| 'powerSavingParkedIntervalMinutes'
			| 'powerSavingMaxLiveAttempts'
			| 'powerSavingEventsEnabled'
			| 'powerSavingEventIntervalSeconds'
			| 'powerSavingRefreshAfterCommand'
		>
	> & {
		/** Runtime mode after normalizing any power-saving profile to powerSaving. */
		pollingMode: 'standard' | 'powerSaving';
	};

type PowerSavingProfileSettings = Pick<
	NormalizedMgSaicConfig,
	| 'powerSavingCacheIntervalSeconds'
	| 'powerSavingActiveIntervalSeconds'
	| 'powerSavingAfterShutdownIntervalSeconds'
	| 'powerSavingAfterShutdownGraceSeconds'
	| 'powerSavingParkedIntervalMinutes'
	| 'powerSavingMaxLiveAttempts'
	| 'powerSavingEventsEnabled'
	| 'powerSavingRefreshAfterCommand'
>;

const POWER_SAVING_PROFILES: Record<PowerSavingProfile, PowerSavingProfileSettings> = {
	powerSavingLevel1: {
		powerSavingCacheIntervalSeconds: 300,
		powerSavingActiveIntervalSeconds: 300,
		powerSavingAfterShutdownIntervalSeconds: 120,
		powerSavingAfterShutdownGraceSeconds: 0,
		powerSavingParkedIntervalMinutes: 0,
		powerSavingMaxLiveAttempts: 1,
		powerSavingEventsEnabled: false,
		powerSavingRefreshAfterCommand: false,
	},
	powerSavingLevel2: {
		powerSavingCacheIntervalSeconds: 180,
		powerSavingActiveIntervalSeconds: 180,
		powerSavingAfterShutdownIntervalSeconds: 120,
		powerSavingAfterShutdownGraceSeconds: 120,
		powerSavingParkedIntervalMinutes: 0,
		powerSavingMaxLiveAttempts: 1,
		powerSavingEventsEnabled: false,
		powerSavingRefreshAfterCommand: false,
	},
	powerSavingLevel3: {
		powerSavingCacheIntervalSeconds: 120,
		powerSavingActiveIntervalSeconds: 120,
		powerSavingAfterShutdownIntervalSeconds: 120,
		powerSavingAfterShutdownGraceSeconds: 300,
		powerSavingParkedIntervalMinutes: 0,
		powerSavingMaxLiveAttempts: 1,
		powerSavingEventsEnabled: false,
		powerSavingRefreshAfterCommand: true,
	},
	powerSavingLevel4: {
		powerSavingCacheIntervalSeconds: 60,
		powerSavingActiveIntervalSeconds: 60,
		powerSavingAfterShutdownIntervalSeconds: 120,
		powerSavingAfterShutdownGraceSeconds: 300,
		powerSavingParkedIntervalMinutes: 1440,
		powerSavingMaxLiveAttempts: 1,
		powerSavingEventsEnabled: false,
		powerSavingRefreshAfterCommand: true,
	},
	powerSavingLevel5: {
		powerSavingCacheIntervalSeconds: 60,
		powerSavingActiveIntervalSeconds: 60,
		powerSavingAfterShutdownIntervalSeconds: 60,
		powerSavingAfterShutdownGraceSeconds: 600,
		powerSavingParkedIntervalMinutes: 60,
		powerSavingMaxLiveAttempts: 2,
		powerSavingEventsEnabled: false,
		powerSavingRefreshAfterCommand: true,
	},
};

function isPowerSavingProfile(mode: unknown): mode is PowerSavingProfile {
	return typeof mode === 'string' && Object.prototype.hasOwnProperty.call(POWER_SAVING_PROFILES, mode);
}

/**
 * Adds backwards-compatible defaults without coercing explicitly supplied values.
 *
 * @param config The native adapter configuration.
 */
export function normalizeConfig(config: MgSaicConfig): NormalizedMgSaicConfig {
	const rawPollingMode = config.pollingMode;
	const effectivePollingMode =
		rawPollingMode === undefined || rawPollingMode === 'standard' ? 'standard' : 'powerSaving';
	const profile = isPowerSavingProfile(rawPollingMode) ? POWER_SAVING_PROFILES[rawPollingMode] : undefined;
	const normalized: NormalizedMgSaicConfig = {
		...config,
		pollingMode: effectivePollingMode,
		powerSavingCacheIntervalSeconds:
			config.powerSavingCacheIntervalSeconds === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingCacheIntervalSeconds
				: config.powerSavingCacheIntervalSeconds,
		powerSavingActiveIntervalSeconds:
			config.powerSavingActiveIntervalSeconds === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingActiveIntervalSeconds
				: config.powerSavingActiveIntervalSeconds,
		powerSavingAfterShutdownIntervalSeconds:
			config.powerSavingAfterShutdownIntervalSeconds === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingAfterShutdownIntervalSeconds
				: config.powerSavingAfterShutdownIntervalSeconds,
		powerSavingAfterShutdownGraceSeconds:
			config.powerSavingAfterShutdownGraceSeconds === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingAfterShutdownGraceSeconds
				: config.powerSavingAfterShutdownGraceSeconds,
		powerSavingParkedIntervalMinutes:
			config.powerSavingParkedIntervalMinutes === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingParkedIntervalMinutes
				: config.powerSavingParkedIntervalMinutes,
		powerSavingMaxLiveAttempts:
			config.powerSavingMaxLiveAttempts === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingMaxLiveAttempts
				: config.powerSavingMaxLiveAttempts,
		powerSavingEventsEnabled:
			config.powerSavingEventsEnabled === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingEventsEnabled
				: config.powerSavingEventsEnabled,
		powerSavingEventIntervalSeconds:
			config.powerSavingEventIntervalSeconds === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingEventIntervalSeconds
				: config.powerSavingEventIntervalSeconds,
		powerSavingRefreshAfterCommand:
			config.powerSavingRefreshAfterCommand === undefined
				? DEFAULT_POWER_SAVING_CONFIG.powerSavingRefreshAfterCommand
				: config.powerSavingRefreshAfterCommand,
	};

	return profile
		? {
				...normalized,
				...profile,
				powerSavingEventIntervalSeconds: DEFAULT_POWER_SAVING_CONFIG.powerSavingEventIntervalSeconds,
			}
		: normalized;
}

/**
 * Returns configuration problems without logging any credential values.
 *
 * @param config The instance's native configuration.
 */
export function validateConfig(config: MgSaicConfig): string[] {
	const errors: string[] = [];
	const rawPollingMode = config.pollingMode;
	const isPresetMode = isPowerSavingProfile(rawPollingMode);
	const isSupportedMode =
		rawPollingMode === undefined ||
		rawPollingMode === 'standard' ||
		rawPollingMode === 'powerSaving' ||
		isPresetMode;
	const normalizedConfig = normalizeConfig(config);
	if (!isSupportedMode) {
		errors.push('Polling mode must be standard, powerSaving, or powerSavingLevel1 through powerSavingLevel5');
	}
	if (
		config.pollIntervalSeconds !== undefined &&
		(!Number.isInteger(config.pollIntervalSeconds) ||
			config.pollIntervalSeconds < 60 ||
			config.pollIntervalSeconds > MAX_POLL_INTERVAL_SECONDS)
	) {
		errors.push(`Polling interval must be an integer between 60 and ${MAX_POLL_INTERVAL_SECONDS} seconds`);
	}
	if (rawPollingMode === 'powerSaving') {
		const secondIntervals = [
			normalizedConfig.powerSavingCacheIntervalSeconds,
			normalizedConfig.powerSavingActiveIntervalSeconds,
			normalizedConfig.powerSavingAfterShutdownIntervalSeconds,
			normalizedConfig.powerSavingEventIntervalSeconds,
		];
		if (
			secondIntervals.some(value => !Number.isInteger(value) || value < 60 || value > MAX_POLL_INTERVAL_SECONDS)
		) {
			errors.push(`Power-saving intervals must be integers between 60 and ${MAX_POLL_INTERVAL_SECONDS} seconds`);
		}
		const grace = normalizedConfig.powerSavingAfterShutdownGraceSeconds;
		if (!Number.isInteger(grace) || grace < 0 || grace > 3600) {
			errors.push('Power-saving after-shutdown grace must be an integer between 0 and 3600 seconds');
		}
		const parkedInterval = normalizedConfig.powerSavingParkedIntervalMinutes;
		if (
			!Number.isInteger(parkedInterval) ||
			(parkedInterval !== 0 && (parkedInterval < 60 || parkedInterval > 35_791))
		) {
			errors.push('Power-saving parked interval must be 0 or an integer between 60 and 35791 minutes');
		}
		const maxAttempts = normalizedConfig.powerSavingMaxLiveAttempts;
		if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
			errors.push('Power-saving maximum live attempts must be an integer between 1 and 5');
		}
		if (typeof normalizedConfig.powerSavingEventsEnabled !== 'boolean') {
			errors.push('Power-saving events enabled must be a boolean');
		}
		if (typeof normalizedConfig.powerSavingRefreshAfterCommand !== 'boolean') {
			errors.push('Power-saving refresh after command must be a boolean');
		}
	}
	if (!config.region?.trim()) {
		errors.push('Region/backend code is required');
	} else if (isIndiaRegion(config.region)) {
		errors.push('India TAP connectivity is not implemented yet');
	} else if (!resolveSaicRegion(config.region)) {
		errors.push('Unsupported SAIC region');
	}
	if (config.accountType !== 'email' && config.accountType !== 'phone') {
		errors.push('Login type must be email or phone');
	}
	if (!config.credentialId?.trim()) {
		errors.push('An ioBroker Login/Password credential is required');
	}
	if (config.accountType === 'phone' && !config.phoneCountryCode?.trim()) {
		errors.push('Phone country calling code is required');
	}
	return errors;
}
