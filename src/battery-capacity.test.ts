import { expect } from 'chai';
import {
	calculateUsableEnergy,
	getRawBatteryCapacity,
	normalizeRawCapacity,
	resolveBatteryCapacity,
	scaleRawCapacityForDisplay,
} from './battery-capacity';
import type { SaicVehicle } from './saic-client';
import { resolveBatteryProfile, type BatteryProfile } from './battery-profiles';

const vehicle = (fields: Partial<SaicVehicle> = {}): SaicVehicle => ({ vin: 'opaque-test-vin', ...fields });

describe('battery capacity resolution', () => {
	it('uses exact supported model profiles and requires variant evidence', () => {
		expect(
			resolveBatteryCapacity(vehicle({ series: 'EH32', modelName: ' eh32 x3 long range' }), 0, 725).capacityKwh,
		).to.equal(77);
		expect(resolveBatteryCapacity(vehicle({ series: 'EH32' }), 0, 725).source).to.equal('unknown');
		expect(resolveBatteryCapacity(vehicle({ series: 'EH32MCE S' }), 0, 725).capacityKwh).to.equal(64);
		expect(resolveBatteryCapacity(vehicle({ series: 'EH32MCE S', bType: '0' }), 0, 725).capacityKwh).to.equal(64);
		expect(resolveBatteryCapacity(vehicle({ series: 'EH32', bType: ' 1 ' }), 0, 725).capacityKwh).to.equal(64);
		expect(resolveBatteryCapacity(vehicle({ series: 'EH32', bType: '0' }), 0, 725).capacityKwh).to.equal(51);
		expect(
			resolveBatteryCapacity(
				vehicle({ series: 'EH32', vehicleModelConfiguration: [{ itemCode: 'btype', itemValue: '1' }] }),
				0,
				725,
			).capacityKwh,
		).to.equal(64);
		expect(resolveBatteryCapacity(vehicle({ series: 'OTHER', modelName: 'EH32 X3' }), 0, 725).source).to.equal(
			'unknown',
		);
		expect(resolveBatteryCapacity(vehicle({ series: 'MZS3E', bType: '0' }), 0, 725).capacityKwh).to.equal(49);
		const lr = resolveBatteryCapacity(vehicle({ series: 'MZS3E', bType: '1' }), 0, 725);
		expect(lr.capacityKwh).to.equal(64);
		expect(lr.usableCapacityKwh).to.equal(62.1);
		expect(resolveBatteryCapacity(vehicle({ series: 'EP2CP3AB' }), 0, 725).capacityKwh).to.equal(50.3);
		expect(resolveBatteryCapacity(vehicle({ series: 'EP2DP3AB' }), 0, 725).capacityKwh).to.equal(61.1);
		expect(resolveBatteryCapacity(vehicle({ series: 'EC32' }), 0, 725).capacityKwh).to.equal(72.5);
		expect(resolveBatteryCapacity(vehicle({ series: 'MIS3E S' }), 0, 725).usableCapacityKwh).to.equal(74.3);
		expect(resolveBatteryCapacity(vehicle({ series: 'AS33P S' }), 0, 725).usableCapacityKwh).to.equal(23.2);
	});

	it('keeps EH32MCE S gross and usable capacity distinct for energy estimates', () => {
		const resolution = resolveBatteryCapacity(vehicle({ series: 'EH32MCE S' }), 0, 725);
		expect(resolution).to.include({ capacityKwh: 64, source: 'profile', usableCapacityKwh: 59.5 });
		expect(resolution.profile).to.include({ basis: 'gross', nominalCapacityKwh: 64 });
		expect(calculateUsableEnergy(resolution.usableCapacityKwh, 50)).to.equal(29.75);
	});

	it('matches the EP21 usable-capacity profile only for the EU backend region', () => {
		const ep21 = vehicle({ series: 'EP21' });
		const euResolution = resolveBatteryCapacity(ep21, 0, 725, 'EU');
		expect(euResolution).to.include({ capacityKwh: 69.9, source: 'profile', usableCapacityKwh: 69.9 });
		expect(resolveBatteryCapacity(ep21, 0, 725, 'eu').source).to.equal('profile');
		expect(resolveBatteryCapacity(ep21, 0, 725, 'US')).to.include({ capacityKwh: null, source: 'unknown' });
		expect(resolveBatteryCapacity(ep21, 0, 725)).to.include({ capacityKwh: null, source: 'unknown' });
	});

	it('does not make unsupported variants or API placeholders authoritative', () => {
		expect(resolveBatteryCapacity(vehicle({ series: 'AH4EM' }), 0, 0).capacityKwh).to.equal(null);
		expect(resolveBatteryCapacity(vehicle({ series: 'ZS EV' }), 0, 725).source).to.equal('unknown');
		expect(resolveBatteryCapacity(vehicle({ series: 'ZS EV', bType: '2' }), 0, 725).source).to.equal('unknown');
		expect(resolveBatteryCapacity(vehicle(), 0, 725).source).to.equal('unknown');
		expect(resolveBatteryCapacity(vehicle(), 0, 610).capacityKwh).to.equal(61);
		expect(resolveBatteryCapacity(vehicle(), 50, 725).source).to.equal('manual');
	});

	it('keeps profiles and overrides when the current API capacity is missing', () => {
		expect(resolveBatteryCapacity(vehicle({ series: 'EC32' }), 0, undefined).source).to.equal('profile');
		expect(resolveBatteryCapacity(vehicle(), 50, undefined)).to.include({ capacityKwh: 50, source: 'manual' });
		expect(resolveBatteryCapacity(vehicle(), 0, undefined)).to.include({ capacityKwh: null, source: 'unknown' });
	});

	it('keeps per-vehicle overrides isolated', () => {
		const first = resolveBatteryCapacity(vehicle({ vin: 'first' }), 50, 610);
		const second = resolveBatteryCapacity(vehicle({ vin: 'second' }), 0, 610);
		expect(first).to.include({ capacityKwh: 50, source: 'manual' });
		expect(second).to.include({ capacityKwh: 61, source: 'api' });
	});

	it('uses a manual override above profile and API, then resets to the automatic profile', () => {
		const mgs5 = vehicle({ series: 'MZS3E', bType: '1' });
		const overridden = resolveBatteryCapacity(mgs5, 50, 610);
		expect(overridden).to.include({ capacityKwh: 50, source: 'manual', usableCapacityKwh: 50 });
		const reset = resolveBatteryCapacity(mgs5, 0, 610);
		expect(reset).to.include({ capacityKwh: 64, source: 'profile', usableCapacityKwh: 62.1 });
		const api = resolveBatteryCapacity(vehicle(), 0, 610);
		expect(api).to.include({ capacityKwh: 61, source: 'api' });
	});

	it('matches urban variants exactly and honors model-specific precedence', () => {
		expect(resolveBatteryCapacity(vehicle({ series: ' ah4em l ' }), 0, 0).capacityKwh).to.equal(43);
		expect(resolveBatteryCapacity(vehicle({ series: 'AH4EM S' }), 0, 0).capacityKwh).to.equal(54);
		expect(resolveBatteryCapacity(vehicle({ series: 'AH4EM S LONG' }), 0, 0).source).to.equal('unknown');
		expect(
			resolveBatteryCapacity(vehicle({ series: 'EH32', modelName: 'EH32 X3', bType: '0' }), 0, 0).capacityKwh,
		).to.equal(77);
	});

	it('reads the raw capacity from either SAIC charging section without replacing sentinels', () => {
		expect(
			getRawBatteryCapacity({
				rvsChargeStatus: { totalBatteryCapacity: 725 },
				chrgMgmtData: { totalBatteryCapacity: 640 },
			}),
		).to.equal(725);
		expect(getRawBatteryCapacity({ rvsChargeStatus: {}, chrgMgmtData: { totalBatteryCapacity: 640 } })).to.equal(
			640,
		);
		expect(
			getRawBatteryCapacity({
				rvsChargeStatus: { totalBatteryCapacity: -128 },
				chrgMgmtData: { totalBatteryCapacity: 640 },
			}),
		).to.equal(-128);
	});

	it('validates raw API capacity and keeps sentinel scaling separate from effective resolution', () => {
		expect(normalizeRawCapacity(725)).to.equal(72.5);
		expect(normalizeRawCapacity(-128)).to.equal(undefined);
		expect(scaleRawCapacityForDisplay(725)).to.equal(72.5);
		expect(scaleRawCapacityForDisplay(-128)).to.equal(-12.8);
		expect(scaleRawCapacityForDisplay(undefined)).to.equal(null);
		for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, null, '64', undefined]) {
			expect(normalizeRawCapacity(value)).to.equal(undefined);
		}
		expect(resolveBatteryCapacity(vehicle(), 0, Number.NaN).source).to.equal('unknown');
	});

	it('treats equal-priority conflicting profile matches as ambiguous and prefers higher priority', () => {
		const match = (id: string, capacityKwh: number, priority = 0): BatteryProfile => ({
			id,
			match: {},
			capacityKwh,
			basis: 'unknown',
			source: id,
			priority,
		});
		const candidate = vehicle();
		expect(resolveBatteryProfile(candidate, [match('a', 50), match('b', 60)])).to.equal(undefined);
		expect(resolveBatteryProfile(candidate, [match('generic', 50), match('specific', 60, 1)])?.id).to.equal(
			'specific',
		);
	});

	it('computes energy only from a verified usable value', () => {
		expect(calculateUsableEnergy(50, 80)).to.equal(40);
		expect(calculateUsableEnergy(undefined, 80)).to.equal(undefined);
		expect(calculateUsableEnergy(64, 101)).to.equal(undefined);
	});
});
