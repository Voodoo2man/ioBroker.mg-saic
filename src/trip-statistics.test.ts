import { expect } from 'chai';
import {
	emptyTripStatistics,
	observeTripCharging,
	observeTripStatus,
	parseTripStatistics,
	resetTripObservation,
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

	it('computes observed trip, aggregate efficiency and split; roundtrips tracker', () => {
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
	it('invalidates split when a trip was missed while parked', () => {
		let state = sample(emptyTripStatistics(), 0, 0, 0, 0);
		state = sample(state, 60, 0, 2, 1);
		expect(tripStatisticsValues(state, now + 60000)).to.include({
			parkedEnergySinceLastCharge: null,
			drivingEfficiencySinceLastCharge: null,
		});
	});
	it('rejects counter distance inconsistent with the odometer during an active interval', () => {
		let state = sample(emptyTripStatistics(), 0, 0, 0, 0);
		state = sample(state, 60, 2, 1, 0.2);
		const at = now + 90000;
		state = observeTripCharging(
			state,
			{
				chrgMgmtData: { bmsChrgSts: 0, bmsPackSOCDsp: 700 },
				rvsChargeStatus: { mileageSinceLastCharge: 100, powerUsageSinceLastCharge: 10 },
			},
			'EH32',
			at,
		);
		state = observeTripStatus(
			state,
			{ statusTime: at / 1000, basicVehicleStatus: { powerMode: 2, mileage: 10020 } },
			at,
			60,
			36,
		);
		// Odometer eventually catches up to the inconsistent counter, so just comparing endpoints would miss it.
		state = sample(state, 120, 0, 10, 2);
		expect(tripStatisticsValues(state, now + 120000)).to.include({
			lastTripDistance: 10,
			lastTripEfficiency: null,
			drivingEfficiencySinceLastCharge: null,
			parkedEnergySinceLastCharge: null,
		});
	});
	it('retains distance but invalidates electric efficiency after a charging observation gap', () => {
		let state = sample(emptyTripStatistics(), 0, 0, 0, 0);
		state = sample(state, 60, 2, 1, 0.2);
		state = observeTripStatus(
			state,
			{ statusTime: now / 1000 + 90, basicVehicleStatus: { powerMode: 2, mileage: 10050, fuelLevelPrc: 50 } },
			now + 90000,
			60,
			36,
		);
		state = sample(state, 120, 0, 10, 2);
		expect(tripStatisticsValues(state, now + 120000)).to.include({
			lastTripDistance: 10,
			lastTripEfficiency: null,
		});
	});
	it('retains completed trip but drops in-progress observations after restart', () => {
		let state = sample(emptyTripStatistics(), 0, 0, 0, 0);
		state = sample(state, 60, 2, 1, 0.2);
		state = sample(state, 120, 0, 10, 2);
		state = sample(state, 180, 2, 11, 2.2);
		state = resetTripObservation(parseTripStatistics(JSON.stringify(state)));
		expect(state).to.include({ previous: null, open: null, split: null, charge: null });
		state = sample(state, 240, 0, 20, 4);
		expect(tripStatisticsValues(state, now + 240000)).to.include({
			lastTripDistance: 10,
			lastTripEfficiency: 5,
			parkedEnergySinceLastCharge: null,
		});
	});
	it('suppresses charging data while charging or unknown and rejects malformed persisted data', () => {
		for (const status of [1, 3, 10, 12, 13, 14, 255]) {
			const state = sample(emptyTripStatistics(), 0, 0, 10, 5, 50, status);
			expect(tripStatisticsValues(state, now)).to.include({
				efficiencySinceLastCharge: null,
				sinceChargeStale: true,
			});
		}
		const finished = sample(emptyTripStatistics(), 0, 0, 10, 5, 50, 5);
		expect(tripStatisticsValues(finished, now).efficiencySinceLastCharge).to.equal(2);
		expect(parseTripStatistics('{"version":1}')).to.deep.equal(emptyTripStatistics());
		expect(tripFuelTankLitres('ZP22 EU', 'EU')).to.equal(36);
		expect(tripFuelTankLitres('AS33P', 'EU')).to.equal(null);
		expect(tripFuelTankLitres('ZP22 EU', 'AU')).to.equal(null);
	});
});
