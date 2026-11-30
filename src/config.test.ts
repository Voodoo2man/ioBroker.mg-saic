import { expect } from 'chai';
import {
	DEFAULT_POWER_SAVING_CONFIG,
	MAX_POLL_INTERVAL_SECONDS,
	normalizeConfig,
	validateConfig,
	type MgSaicConfig,
	type PollingMode,
} from './config';

const validConfig: MgSaicConfig = {
	region: 'EU',
	accountType: 'email',
	credentialId: 'system.credentials.mg-saic_0',
};

function withInvalidValue(field: string, value: unknown): MgSaicConfig {
	return { ...validConfig, pollingMode: 'powerSaving', [field]: value };
}

const profiles: ReadonlyArray<{
	mode: PollingMode;
	settings: Pick<
		MgSaicConfig,
		| 'powerSavingCacheIntervalSeconds'
		| 'powerSavingActiveIntervalSeconds'
		| 'powerSavingAfterShutdownIntervalSeconds'
		| 'powerSavingAfterShutdownGraceSeconds'
		| 'powerSavingParkedIntervalMinutes'
		| 'powerSavingMaxLiveAttempts'
		| 'powerSavingEventsEnabled'
		| 'powerSavingRefreshAfterCommand'
	>;
}> = [
	{
		mode: 'powerSavingLevel1',
		settings: {
			powerSavingCacheIntervalSeconds: 300,
			powerSavingActiveIntervalSeconds: 300,
			powerSavingAfterShutdownIntervalSeconds: 120,
			powerSavingAfterShutdownGraceSeconds: 0,
			powerSavingParkedIntervalMinutes: 0,
			powerSavingMaxLiveAttempts: 1,
			powerSavingRefreshAfterCommand: false,
			powerSavingEventsEnabled: false,
		},
	},
	{
		mode: 'powerSavingLevel2',
		settings: {
			powerSavingCacheIntervalSeconds: 180,
			powerSavingActiveIntervalSeconds: 180,
			powerSavingAfterShutdownIntervalSeconds: 120,
			powerSavingAfterShutdownGraceSeconds: 120,
			powerSavingParkedIntervalMinutes: 0,
			powerSavingMaxLiveAttempts: 1,
			powerSavingRefreshAfterCommand: false,
			powerSavingEventsEnabled: false,
		},
	},
	{
		mode: 'powerSavingLevel3',
		settings: {
			powerSavingCacheIntervalSeconds: 120,
			powerSavingActiveIntervalSeconds: 120,
			powerSavingAfterShutdownIntervalSeconds: 120,
			powerSavingAfterShutdownGraceSeconds: 300,
			powerSavingParkedIntervalMinutes: 0,
			powerSavingMaxLiveAttempts: 1,
			powerSavingRefreshAfterCommand: true,
			powerSavingEventsEnabled: false,
		},
	},
	{
		mode: 'powerSavingLevel4',
		settings: {
			powerSavingCacheIntervalSeconds: 60,
			powerSavingActiveIntervalSeconds: 60,
			powerSavingAfterShutdownIntervalSeconds: 120,
			powerSavingAfterShutdownGraceSeconds: 300,
			powerSavingParkedIntervalMinutes: 1440,
			powerSavingMaxLiveAttempts: 1,
			powerSavingRefreshAfterCommand: true,
			powerSavingEventsEnabled: false,
		},
	},
	{
		mode: 'powerSavingLevel5',
		settings: {
			powerSavingCacheIntervalSeconds: 60,
			powerSavingActiveIntervalSeconds: 60,
			powerSavingAfterShutdownIntervalSeconds: 60,
			powerSavingAfterShutdownGraceSeconds: 600,
			powerSavingParkedIntervalMinutes: 60,
			powerSavingMaxLiveAttempts: 2,
			powerSavingRefreshAfterCommand: true,
			powerSavingEventsEnabled: false,
		},
	},
];

describe('power-saving configuration', () => {
	it('defaults missing settings to the unchanged standard mode and documented power-saving defaults', () => {
		expect(normalizeConfig(validConfig)).to.include(DEFAULT_POWER_SAVING_CONFIG);
		expect(normalizeConfig(validConfig).pollingMode).to.equal('standard');
		expect(validateConfig(validConfig)).to.deep.equal([]);
	});

	for (const { mode, settings } of profiles) {
		it(`normalizes ${mode} to the matching effective power-saving settings`, () => {
			const normalized = normalizeConfig({ ...validConfig, pollingMode: mode });
			expect(normalized.pollingMode).to.equal('powerSaving');
			expect(normalized).to.include({ ...settings, powerSavingEventIntervalSeconds: 60 });
			expect(validateConfig({ ...validConfig, pollingMode: mode })).to.deep.equal([]);
		});
	}

	it('preserves manually configured values for the legacy powerSaving Advanced mode', () => {
		const manualConfig: MgSaicConfig = {
			...validConfig,
			pollingMode: 'powerSaving',
			powerSavingCacheIntervalSeconds: 300,
			powerSavingActiveIntervalSeconds: 240,
			powerSavingAfterShutdownIntervalSeconds: 600,
			powerSavingAfterShutdownGraceSeconds: 600,
			powerSavingParkedIntervalMinutes: 180,
			powerSavingMaxLiveAttempts: 3,
			powerSavingEventsEnabled: false,
			powerSavingEventIntervalSeconds: 90,
			powerSavingRefreshAfterCommand: false,
		};
		const normalized = normalizeConfig(manualConfig);
		expect(normalized.pollingMode).to.equal('powerSaving');
		expect(normalized).to.include(manualConfig);
		expect(validateConfig(manualConfig)).to.deep.equal([]);
	});

	it('ignores invalid hidden manual settings in preset modes', () => {
		const presetConfig: MgSaicConfig = {
			...validConfig,
			pollingMode: 'powerSavingLevel4',
			powerSavingCacheIntervalSeconds: 'invalid' as unknown as number,
			powerSavingActiveIntervalSeconds: -1,
			powerSavingAfterShutdownIntervalSeconds: Number.NaN,
			powerSavingAfterShutdownGraceSeconds: 3601,
			powerSavingParkedIntervalMinutes: 1,
			powerSavingMaxLiveAttempts: 0,
			powerSavingEventsEnabled: 1 as unknown as boolean,
			powerSavingEventIntervalSeconds: 'invalid' as unknown as number,
			powerSavingRefreshAfterCommand: 0 as unknown as boolean,
		};
		const normalized = normalizeConfig(presetConfig);
		expect(normalized.pollingMode).to.equal('powerSaving');
		expect(normalized).to.include({
			...profiles.find(profile => profile.mode === presetConfig.pollingMode)!.settings,
			powerSavingEventIntervalSeconds: 60,
		});
		expect(validateConfig(presetConfig)).to.deep.equal([]);
	});

	it('rejects unknown modes and does not coerce explicitly supplied values', () => {
		expect(validateConfig({ ...validConfig, pollingMode: 'unknown' as MgSaicConfig['pollingMode'] })).to.include(
			'Polling mode must be standard, powerSaving, or powerSavingLevel1 through powerSavingLevel5',
		);
		expect(
			validateConfig({ ...validConfig, pollingMode: null as unknown as MgSaicConfig['pollingMode'] }),
		).to.include('Polling mode must be standard, powerSaving, or powerSavingLevel1 through powerSavingLevel5');
		expect(validateConfig(withInvalidValue('powerSavingCacheIntervalSeconds', '60'))).to.include(
			`Power-saving intervals must be integers between 60 and ${MAX_POLL_INTERVAL_SECONDS} seconds`,
		);
		expect(validateConfig(withInvalidValue('powerSavingEventsEnabled', 0))).to.include(
			'Power-saving events enabled must be a boolean',
		);
	});

	it('validates the standard polling interval in preset modes because it remains configurable', () => {
		expect(
			validateConfig({ ...validConfig, pollingMode: 'powerSavingLevel4', pollIntervalSeconds: -1 }),
		).to.include(`Polling interval must be an integer between 60 and ${MAX_POLL_INTERVAL_SECONDS} seconds`);
	});

	it('does not let invalid inactive power-saving options block standard mode', () => {
		expect(
			validateConfig({
				...validConfig,
				pollingMode: 'standard',
				powerSavingCacheIntervalSeconds: -1,
				powerSavingParkedIntervalMinutes: 1,
				powerSavingEventsEnabled: 0 as unknown as boolean,
			}),
		).to.deep.equal([]);
	});

	it('accepts zero and false where they are explicitly valid', () => {
		expect(
			validateConfig({
				...validConfig,
				pollingMode: 'powerSaving',
				powerSavingAfterShutdownGraceSeconds: 0,
				powerSavingParkedIntervalMinutes: 0,
				powerSavingEventsEnabled: false,
				powerSavingRefreshAfterCommand: false,
			}),
		).to.deep.equal([]);
	});

	it('validates active power-saving fields against their specified limits', () => {
		for (const [field, value] of [
			['powerSavingCacheIntervalSeconds', 59],
			['powerSavingActiveIntervalSeconds', MAX_POLL_INTERVAL_SECONDS + 1],
			['powerSavingAfterShutdownIntervalSeconds', 60.5],
			['powerSavingAfterShutdownGraceSeconds', 3601],
			['powerSavingParkedIntervalMinutes', 59],
			['powerSavingParkedIntervalMinutes', 35_792],
			['powerSavingMaxLiveAttempts', 0],
			['powerSavingMaxLiveAttempts', 6],
			['powerSavingEventIntervalSeconds', 1.5],
		] as const) {
			expect(validateConfig(withInvalidValue(field, value)), `${field}=${value}`).to.not.deep.equal([]);
		}
	});
});
