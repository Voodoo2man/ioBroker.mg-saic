import { expect } from 'chai';
import { normalizeConfig } from './config';
import {
	executePowerSavingRequestCycle,
	PowerSavingPollingCoordinator,
	requestPowerSavingLiveStatus,
	type PowerSavingPollingSettings,
} from './power-saving-polling';
import { SaicApiClient, type SaicLoginOptions, type SaicVehicleStatus } from './saic-client';

const settings: PowerSavingPollingSettings = {
	cacheIntervalSeconds: 60,
	activeIntervalSeconds: 60,
	afterShutdownIntervalSeconds: 120,
	afterShutdownGraceSeconds: 0,
	parkedIntervalMinutes: 0,
};

function status(statusTime: number, powerMode: number): SaicVehicleStatus {
	return { statusTime, basicVehicleStatus: { powerMode } };
}

const loginOptions: SaicLoginOptions = {
	baseUrl: 'https://gateway-mg-eu.soimt.com/api.app/v1/',
	regionCode: 'eu',
	tenantId: '459771',
	accountType: 'email',
	accountIdentifier: 'test@example.com',
	password: 'test-password',
};

function createMockedApiClient(respond: (url: URL, requestNumber: number) => Response, paths: string[]): SaicApiClient {
	const fetchFunction: typeof fetch = input => {
		const url = input instanceof URL ? input : new URL(input instanceof Request ? input.url : input);
		paths.push(url.pathname);
		return Promise.resolve(respond(url, paths.length));
	};
	return new SaicApiClient(fetchFunction, () => 1_700_000_000_123);
}

describe('power-saving request cycle', () => {
	it('starts no live or charging request when policy denies automatic polling', async () => {
		let callCount = 0;
		const result = await executePowerSavingRequestCycle(
			{ manualRefresh: false, commandRefresh: false, liveAllowed: false, liveReason: 'parkedDisabled' },
			{
				requestCharging: () => {
					callCount += 1;
				},
				requestLive: () => {
					callCount += 1;
					return 'status';
				},
			},
		);

		expect(result).to.deep.equal({ liveStarted: false, chargingStarted: false });
		expect(callCount).to.equal(0);
	});

	it('keeps command refresh targeted to live status', async () => {
		const calls: string[] = [];
		const result = await executePowerSavingRequestCycle(
			{ manualRefresh: false, commandRefresh: true, liveAllowed: false, liveReason: 'command' },
			{
				requestCharging: () => {
					calls.push('charging');
				},
				requestLive: () => {
					calls.push('live');
					return 'status';
				},
			},
		);

		expect(result).to.deep.equal({ liveStarted: true, chargingStarted: false, status: 'status' });
		expect(calls).to.deep.equal(['live']);
	});

	it('continues an active live cycle after charging data fails', async () => {
		const calls: string[] = [];
		const result = await executePowerSavingRequestCycle(
			{ manualRefresh: false, commandRefresh: false, liveAllowed: true, liveReason: 'charging' },
			{
				requestCharging: () => {
					calls.push('charging');
					throw new Error('charging unavailable');
				},
				onChargingError: () => {
					calls.push('chargingError');
				},
				requestLive: () => {
					calls.push('live');
					return 'status';
				},
			},
		);

		expect(result.liveStarted).to.equal(true);
		expect(result.chargingStarted).to.equal(true);
		expect(calls).to.deep.equal(['charging', 'chargingError', 'live']);
	});

	it('requests charging data only for active or explicit manual cycles', async () => {
		const activeCalls: string[] = [];
		await executePowerSavingRequestCycle(
			{ manualRefresh: false, commandRefresh: false, liveAllowed: true, liveReason: 'active' },
			{
				requestCharging: () => {
					activeCalls.push('charging');
				},
				requestLive: () => {
					activeCalls.push('live');
					return 'status';
				},
			},
		);
		const commandCalls: string[] = [];
		await executePowerSavingRequestCycle(
			{ manualRefresh: false, commandRefresh: true, liveAllowed: false, liveReason: 'command' },
			{
				requestCharging: () => {
					commandCalls.push('charging');
				},
				requestLive: () => {
					commandCalls.push('live');
					return 'status';
				},
			},
		);
		const manualCalls: string[] = [];
		await executePowerSavingRequestCycle(
			{ manualRefresh: true, commandRefresh: false, liveAllowed: false, liveReason: 'manual' },
			{
				requestCharging: () => {
					manualCalls.push('charging');
				},
				requestLive: () => {
					manualCalls.push('live');
					return 'status';
				},
			},
		);

		expect(activeCalls).to.deep.equal(['charging', 'live']);
		expect(commandCalls).to.deep.equal(['live']);
		expect(manualCalls).to.deep.equal(['charging', 'live']);
	});
});

describe('power-saving live API requests', () => {
	it('re-authenticates once on 401 and uses only the configured attempt budget', async () => {
		const paths: string[] = [];
		const client = createMockedApiClient(
			(_url, requestNumber) =>
				requestNumber === 1
					? new Response('Unauthorized', { status: 401 })
					: new Response('{"code":0,"data":{"basicVehicleStatus":{"lockStatus":1}}}'),
			paths,
		);
		let authenticationCount = 0;
		const result = await requestPowerSavingLiveStatus({
			client,
			loginOptions,
			accessToken: () => 'test-access-token',
			vin: 'TEST-VIN',
			signal: new AbortController().signal,
			maxAttempts: 2,
			canStartAttempt: () => true,
			authenticate: () => {
				authenticationCount += 1;
				return Promise.resolve();
			},
		});

		expect(result.basicVehicleStatus.lockStatus).to.equal(1);
		expect(authenticationCount).to.equal(1);
		expect(paths).to.deep.equal(['/api.app/v1/vehicle/status', '/api.app/v1/vehicle/status']);
	});

	it('refreshes credentials after a single-attempt 401 without exceeding the request limit', async () => {
		const paths: string[] = [];
		const client = createMockedApiClient(() => new Response('Unauthorized', { status: 401 }), paths);
		let authenticationCount = 0;
		try {
			await requestPowerSavingLiveStatus({
				client,
				loginOptions,
				accessToken: () => 'test-access-token',
				vin: 'TEST-VIN',
				signal: new AbortController().signal,
				maxAttempts: 1,
				canStartAttempt: () => true,
				authenticate: () => {
					authenticationCount += 1;
					return Promise.resolve();
				},
			});
			expect.fail('Expected unauthorized response');
		} catch (error) {
			expect((error as { status: number }).status).to.equal(401);
		}

		expect(authenticationCount).to.equal(1);
		expect(paths).to.deep.equal(['/api.app/v1/vehicle/status']);
	});

	it('does not start a live request if policy changes during async preparation', async () => {
		const paths: string[] = [];
		const client = createMockedApiClient(
			() => new Response('{"code":0,"data":{"basicVehicleStatus":{"lockStatus":1}}}'),
			paths,
		);
		let allowed = true;
		let startedAttempts = 0;
		try {
			await requestPowerSavingLiveStatus({
				client,
				loginOptions,
				accessToken: () => 'test-access-token',
				vin: 'TEST-VIN',
				signal: new AbortController().signal,
				maxAttempts: 1,
				canStartAttempt: () => allowed,
				authenticate: () => Promise.resolve(),
				onAttempt: () => {
					allowed = false;
				},
				onAttemptStarted: () => {
					startedAttempts += 1;
				},
			});
			expect.fail('Expected polling policy cancellation');
		} catch (error) {
			expect((error as Error).name).to.equal('SaicVehicleStatusPolicyError');
		}

		expect(paths).to.deep.equal([]);
		expect(startedAttempts).to.equal(0);
	});
});

describe('power-saving polling coordinator', () => {
	it('keeps startup cache baselines from authorizing live requests', () => {
		const coordinator = new PowerSavingPollingCoordinator();
		const now = Date.UTC(2026, 0, 1);
		coordinator.initialize('vin-a', now, settings, now / 1000);
		coordinator.recordCacheStatus('vin-a', status(now / 1000, 2), now, settings);

		expect(coordinator.get('vin-a')?.state).to.equal('unknown');
		expect(coordinator.decideLive('vin-a', now + 60_000, settings).allowed).to.equal(false);
		expect(coordinator.get('vin-a')?.lastSkipReason).to.equal('parkedDisabled');
	});

	it('does not schedule automatic live requests during prolonged cache-only parking', () => {
		const coordinator = new PowerSavingPollingCoordinator();
		const start = Date.UTC(2026, 0, 1);
		coordinator.initialize('vin-a', start, settings, start / 1000);

		for (let minute = 0; minute <= 48 * 60; minute++) {
			const now = start + minute * 60_000;
			if (minute > 0) {
				coordinator.recordCacheStatus('vin-a', status(start / 1000, 1), now, settings);
			}
			coordinator.finishCacheCycle('vin-a', now, settings);
			expect(coordinator.decideLive('vin-a', now, settings).allowed, `minute ${minute}`).to.equal(false);
		}
		expect(coordinator.nextDueAt()).to.equal(start + (48 * 60 + 1) * 60_000);
	});

	it('schedules active live work only after a fresh timestamp advances', () => {
		const coordinator = new PowerSavingPollingCoordinator();
		const now = Date.UTC(2026, 0, 1);
		coordinator.initialize('vin-a', now, settings, now / 1000 - 60);
		coordinator.recordCacheStatus('vin-a', status(now / 1000, 2), now, settings);

		expect(coordinator.get('vin-a')?.state).to.equal('active');
		expect(coordinator.get('vin-a')?.nextLiveAt).to.equal(now + 60_000);
		expect(coordinator.decideLive('vin-a', now, settings).allowed).to.equal(false);
		expect(coordinator.decideLive('vin-a', now + 60_000, settings).allowed).to.equal(true);
	});

	it('does not postpone active live polling when cache timestamps keep advancing', () => {
		const coordinator = new PowerSavingPollingCoordinator();
		const start = Date.UTC(2026, 0, 1);
		coordinator.initialize('vin-a', start, settings, start / 1000 - 60);
		coordinator.recordCacheStatus('vin-a', status(start / 1000, 2), start, settings);

		const dueAt = start + 60_000;
		coordinator.recordCacheStatus('vin-a', status(dueAt / 1000, 2), dueAt, settings);

		expect(coordinator.get('vin-a')?.nextLiveAt).to.equal(dueAt);
		expect(coordinator.decideLive('vin-a', dueAt, settings).allowed).to.equal(true);
	});

	it('schedules one Level 2 after-shutdown poll before expiry without immediate retries', () => {
		const level2 = normalizeConfig({ pollingMode: 'powerSavingLevel2' });
		const level2Settings: PowerSavingPollingSettings = {
			cacheIntervalSeconds: level2.powerSavingCacheIntervalSeconds,
			activeIntervalSeconds: level2.powerSavingActiveIntervalSeconds,
			afterShutdownIntervalSeconds: level2.powerSavingAfterShutdownIntervalSeconds,
			afterShutdownGraceSeconds: level2.powerSavingAfterShutdownGraceSeconds,
			parkedIntervalMinutes: level2.powerSavingParkedIntervalMinutes,
		};
		const coordinator = new PowerSavingPollingCoordinator();
		const start = Date.UTC(2026, 0, 1);
		coordinator.initialize('vin-level-2', start, level2Settings, start / 1000 - 60);
		coordinator.recordCacheStatus('vin-level-2', status(start / 1000, 2), start, level2Settings);

		const shutdownAt = start + 60_000;
		const shutdownStatusTime = shutdownAt / 1000 - 1;
		coordinator.recordCacheStatus('vin-level-2', status(shutdownStatusTime, 0), shutdownAt, level2Settings);
		const progress = coordinator.get('vin-level-2')!;
		const dueAt = progress.nextLiveAt!;
		const expiry = progress.afterShutdownUntil!;
		expect(level2Settings.afterShutdownIntervalSeconds).to.equal(120);
		expect(level2Settings.afterShutdownGraceSeconds).to.equal(120);
		expect(progress.statusTime).to.equal(shutdownStatusTime);
		expect(expiry).to.equal(shutdownStatusTime * 1000 + 120_000);
		expect(dueAt).to.equal(expiry - 1_000);

		const delayedCallbackAt = dueAt + 500;
		coordinator.expireEvidence('vin-level-2', delayedCallbackAt, level2Settings);
		expect(coordinator.get('vin-level-2')?.state).to.equal('afterShutdown');
		expect(coordinator.decideLive('vin-level-2', delayedCallbackAt, level2Settings)).to.include({
			allowed: true,
			reason: 'afterShutdown',
			intervalSeconds: 120,
		});

		coordinator.finishLiveCycle('vin-level-2', delayedCallbackAt, level2Settings);
		expect(coordinator.get('vin-level-2')?.nextLiveAt).to.be.undefined;
		expect(coordinator.decideLive('vin-level-2', delayedCallbackAt, level2Settings).allowed).to.equal(false);

		coordinator.expireEvidence('vin-level-2', expiry + 1, level2Settings);
		expect(coordinator.get('vin-level-2')?.state).to.equal('parked');
		expect(coordinator.decideLive('vin-level-2', expiry + 1, level2Settings)).to.include({
			allowed: false,
			reason: 'parkedDisabled',
			intervalSeconds: 0,
		});
	});

	it('permits a parked live request only at the explicitly configured interval', () => {
		const parkedSettings = { ...settings, parkedIntervalMinutes: 1440 };
		const coordinator = new PowerSavingPollingCoordinator();
		const now = Date.UTC(2026, 0, 1);
		coordinator.initialize('vin-a', now, parkedSettings, now / 1000);

		expect(coordinator.decideLive('vin-a', now + 24 * 60 * 60_000 - 1, parkedSettings).allowed).to.equal(false);
		expect(coordinator.decideLive('vin-a', now + 24 * 60 * 60_000, parkedSettings).allowed).to.equal(true);
	});
});
