import { expect } from 'chai';
import {
	emptyTripStatistics,
	observeTripCharging,
	observeTripStatus,
	parseTripStatistics,
	tripFuelTankLitres,
	tripStatisticsValues,
} from './trip-statistics';

describe('Trip statistics', () => {
	const now = 1_800_000_000_000;
	function sample(
		state: ReturnType<typeof emptyTripStatistics>,
		s: number,
		powerMode: number,
		km: number,
		energy: number,
		fuel = 50,
		status = 0,
	): ReturnType<typeof emptyTripStatistics> {
		const at = now + s * 1000;
		const charge = observeTripCharging(
			state,
			{
				chrgMgmtData: { bmsChrgSts: status, bmsPackSOCDsp: 700 },
				rvsChargeStatus: { mileageSinceLastCharge: km * 10, powerUsageSinceLastCharge: energy * 10 },
			},
			'EH32',
			at,
		);
		return observeTripStatus(
			charge,
			{ statusTime: at / 1000, basicVehicleStatus: { powerMode, mileage: 10000 + km * 10, fuelLevelPrc: fuel } },
			at,
			60,
			36,
		);
	}

	it('computes observed trip, aggregate efficiency and split; restores tracker across restart', () => {
		let state = sample(emptyTripStatistics(), 0, 0, 0, 0, 60);
		state = sample(state, 60, 2, 1, 0.2, 60);
		state = parseTripStatistics(JSON.stringify(state));
		state = sample(state, 120, 0, 10, 2, 59);
		state = sample(state, 180, 0, 10, 2.5, 59);
		expect(tripStatisticsValues(state, now + 180000)).to.include({
			lastTripDistance: 10,
			lastTripEfficiency: 5,
			lastTripFuelEconomy: 3.6,
			efficiencySinceLastCharge: 4,
			drivingEfficiencySinceLastCharge: 5,
			parkedEnergySinceLastCharge: 0.5,
			sinceChargeStale: false,
		});
		expect(tripStatisticsValues(state, now + 1000000)).to.include({
			lastTripDistance: 10,
			sinceChargeStale: true,
			efficiencySinceLastCharge: null,
		});
	});
	it('never invents a completed trip or split from the first mid-drive observation', () => {
		let state = sample(emptyTripStatistics(), 0, 2, 10, 2);
		state = sample(state, 60, 0, 11, 3);
		expect(tripStatisticsValues(state, now + 60000)).to.include({
			lastTripDistance: null,
			parkedEnergySinceLastCharge: null,
			drivingEfficiencySinceLastCharge: null,
		});
	});
	it('does not trust reset counters across a trip or out of order observations', () => {
		let state = sample(emptyTripStatistics(), 0, 0, 0, 0);
		state = sample(state, 60, 2, 1, 1);
		state = sample(state, 120, 2, 2, 0.5);
		expect(tripStatisticsValues(state, now + 120000).drivingEfficiencySinceLastCharge).to.equal(null);
		const older = observeTripStatus(
			state,
			{ statusTime: now / 1000, basicVehicleStatus: { powerMode: 0, mileage: 10000 } },
			now + 120000,
			60,
			null,
		);
		expect(older).to.equal(state);
	});
	it('suppresses charging data while charging or unknown and rejects malformed persisted data', () => {
		const state = sample(emptyTripStatistics(), 0, 0, 10, 5, 50, 1);
		expect(tripStatisticsValues(state, now)).to.include({
			efficiencySinceLastCharge: null,
			sinceChargeStale: true,
		});
		expect(parseTripStatistics('{"version":1}')).to.deep.equal(emptyTripStatistics());
		expect(tripFuelTankLitres('ZP22 EU', 'EU')).to.equal(36);
		expect(tripFuelTankLitres('AS33P', 'EU')).to.equal(null);
		expect(tripFuelTankLitres('ZP22 EU', 'AU')).to.equal(null);
	});
});
