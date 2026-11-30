import { expect } from 'chai';
import {
	calculateLiveBackoffMs,
	decideAutomaticLivePolling,
	deriveVehicleActivity,
	isPowerSavingStatusNotOlder,
	type VehicleActivityEvidence,
} from './vehicle-polling-policy';

const baseEvidence: VehicleActivityEvidence = {
	now: 1_800_000_000_000,
	previousState: 'unknown',
	activeIntervalSeconds: 60,
	afterShutdownGraceSeconds: 0,
};

describe('vehicle polling policy', () => {
	it('keeps startup, stale, unchanged, invalid, and future cache evidence conservative', () => {
		const now = baseEvidence.now;
		for (const statusTime of [undefined, now / 1000 - 300, now / 1000 + 60]) {
			const result = deriveVehicleActivity({
				...baseEvidence,
				statusTime,
				powerMode: 3,
				previousStatusTime: statusTime,
			});
			expect(result.state).to.equal('unknown');
			expect(result.statusTimeAdvanced).to.equal(false);
		}
		expect(deriveVehicleActivity({ ...baseEvidence, statusTime: now / 1000, powerMode: 3 }).state).to.equal(
			'unknown',
		);
	});

	it('recognizes only fresh advancing power evidence', () => {
		const now = baseEvidence.now;
		const common = {
			...baseEvidence,
			statusTime: now / 1000,
			previousStatusTime: now / 1000 - 30,
		};
		expect(deriveVehicleActivity({ ...common, powerMode: 2 }).state).to.equal('active');
		expect(deriveVehicleActivity({ ...common, powerMode: 3, speed: 12 }).state).to.equal('driving');
		expect(deriveVehicleActivity({ ...common, powerMode: 2, speed: 0 }).state).to.equal('active');
		expect(deriveVehicleActivity({ ...common, powerMode: 9, speed: 100 }).state).to.equal('unknown');
		expect(deriveVehicleActivity({ ...common, powerMode: 0 }).state).to.equal('parked');
		expect(deriveVehicleActivity({ ...common, powerMode: 1 }).state).to.equal('unknown');
	});

	it('rejects unstamped or invalid snapshots after a timestamped baseline exists', () => {
		const now = baseEvidence.now;
		expect(isPowerSavingStatusNotOlder(undefined, undefined, now)).to.equal(true);
		expect(isPowerSavingStatusNotOlder(undefined, now / 1000 - 60, now)).to.equal(false);
		expect(isPowerSavingStatusNotOlder(now / 1000 - 24 * 60 * 60 - 1, undefined, now)).to.equal(false);
		expect(isPowerSavingStatusNotOlder(now / 1000 + 5 * 60 + 1, undefined, now)).to.equal(false);
		expect(isPowerSavingStatusNotOlder(now / 1000, now / 1000 - 30, now)).to.equal(true);
		expect(isPowerSavingStatusNotOlder(now / 1000 - 30, now / 1000, now)).to.equal(false);
	});

	it('expires positive evidence and limits a shutdown grace to a new confirmed transition', () => {
		const now = baseEvidence.now;
		const stillActive = deriveVehicleActivity({
			...baseEvidence,
			previousState: 'active',
			previousActivityAt: now - 60_000,
			statusTime: now / 1000 - 60,
		});
		expect(stillActive.state).to.equal('active');
		const expired = deriveVehicleActivity({
			...baseEvidence,
			previousState: 'driving',
			previousActivityAt: now - 121_000,
			statusTime: now / 1000 - 121,
		});
		expect(expired.state).to.equal('unknown');
		const afterShutdown = deriveVehicleActivity({
			...baseEvidence,
			previousState: 'charging',
			previousActivityAt: now - 30_000,
			previousStatusTime: now / 1000 - 30,
			statusTime: now / 1000,
			powerMode: 0,
			afterShutdownGraceSeconds: 600,
		});
		expect(afterShutdown.state).to.equal('afterShutdown');
		expect(afterShutdown.afterShutdownUntil).to.equal(now + 600_000);
	});

	it('permits automatic live requests only at due intervals and after backoff', () => {
		const settings = {
			activeIntervalSeconds: 60,
			afterShutdownIntervalSeconds: 120,
			afterShutdownUntil: baseEvidence.now + 600_000,
			parkedIntervalMinutes: 0,
		};
		expect(
			decideAutomaticLivePolling('unknown', baseEvidence.now, baseEvidence.now, undefined, settings),
		).to.include({
			allowed: false,
			reason: 'parkedDisabled',
		});
		expect(
			decideAutomaticLivePolling('parked', baseEvidence.now, baseEvidence.now, undefined, {
				...settings,
				parkedIntervalMinutes: 1440,
			}),
		).to.include({ allowed: true, reason: 'parkedInterval', intervalSeconds: 86_400 });
		expect(
			decideAutomaticLivePolling('active', baseEvidence.now, baseEvidence.now, undefined, settings),
		).to.include({
			allowed: true,
			reason: 'active',
			intervalSeconds: 60,
		});
		expect(
			decideAutomaticLivePolling('active', baseEvidence.now, baseEvidence.now, baseEvidence.now + 1, settings)
				.reason,
		).to.equal('backoff');
		expect(
			decideAutomaticLivePolling('afterShutdown', baseEvidence.now, baseEvidence.now, undefined, settings).reason,
		).to.equal('afterShutdown');
		expect(
			decideAutomaticLivePolling(
				'afterShutdown',
				baseEvidence.now + 700_000,
				baseEvidence.now,
				undefined,
				settings,
			),
		).to.include({
			allowed: false,
			reason: 'staleEvidence',
		});
	});

	it('calculates a bounded exponential failure backoff', () => {
		expect(calculateLiveBackoffMs(0)).to.equal(0);
		expect([1, 2, 3, 4, 5, 6].map(calculateLiveBackoffMs)).to.deep.equal([
			300_000, 600_000, 1_200_000, 2_400_000, 3_600_000, 3_600_000,
		]);
	});
});
