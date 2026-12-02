import { expect } from 'chai';
import {
	calculateUsableEnergy,
	getRawBatteryCapacity,
	resolveBatteryCapacities,
	validBatteryCapacityOverride,
	validBatteryCapacityOverrides,
	parseBatteryCapacityOverridesCommit,
	normalizeRawCapacity,
	resolveBatteryCapacity,
	scaleRawCapacityForDisplay,
} from './battery-capacity';
import type { SaicVehicle } from './saic-client';
import { getBatteryProfileCandidates, resolveBatteryProfile, type BatteryProfile } from './battery-profiles';

const vehicle = (fields: Partial<SaicVehicle> = {}): SaicVehicle => ({ vin: 'opaque-test-vin', ...fields });

describe('battery capacity resolution', () => {
	it('uses exact supported model profiles and requires variant evidence', () => {
		expect(
			resolveBatteryCapacity(
				vehicle({ series: 'EH32', modelName: ' eh32 x3 long range', modelYear: '2024' }),
				0,
				725,
			).capacityKwh,
		).to.equal(77);
		expect(resolveBatteryCapacity(vehicle({ series: 'EH32' }), 0, 725).source).to.equal('unknown');
		expect(resolveBatteryCapacity(vehicle({ series: 'EH32MCE S', modelYear: '2024' }), 0, 725)).to.include({
			capacityKwh: null,
			source: 'unknown',
		});
		expect(
			resolveBatteryCapacity(vehicle({ series: 'EH32', bType: ' 1 ', modelYear: '2024' }), 0, 725).capacityKwh,
		).to.equal(64);
		expect(
			resolveBatteryCapacity(vehicle({ series: 'EH32', bType: '0', modelYear: '2024' }), 0, 725).capacityKwh,
		).to.equal(51);
		expect(
			resolveBatteryCapacity(
				vehicle({
					series: 'EH32',
					modelYear: 'MY24',
					vehicleModelConfiguration: [{ itemCode: 'btype', itemValue: '1' }],
				}),
				0,
				725,
			).capacityKwh,
		).to.equal(64);
		expect(resolveBatteryCapacity(vehicle({ series: 'OTHER', modelName: 'EH32 X3' }), 0, 725).source).to.equal(
			'unknown',
		);
		expect(
			resolveBatteryCapacity(vehicle({ series: 'MZS3E', bType: '0', modelYear: '2025' }), 0, 725).capacityKwh,
		).to.equal(49);
		const lr = resolveBatteryCapacity(vehicle({ series: 'MZS3E', bType: '1', modelYear: '2025' }), 0, 725);
		expect(lr.capacityKwh).to.equal(64);
		expect(lr.usableCapacityKwh).to.equal(62.1);
		expect(resolveBatteryCapacity(vehicle({ series: 'EP2CP3AB', modelYear: '2023' }), 0, 725).capacityKwh).to.equal(
			50.3,
		);
		expect(resolveBatteryCapacity(vehicle({ series: 'EP2CP3AB', modelYear: '2026' }), 0, 725).source).to.equal(
			'unknown',
		);
		expect(
			resolveBatteryCapacity(vehicle({ series: 'ZS EV', bType: '1', modelYear: '2021' }), 0, 725).source,
		).to.equal('unknown');
		expect(resolveBatteryCapacity(vehicle({ series: 'EP2DP3AB', modelYear: '2023' }), 0, 725).capacityKwh).to.equal(
			61.1,
		);
		expect(resolveBatteryCapacity(vehicle({ series: 'EC32', modelYear: '2024' }), 0, 725)).to.include({
			capacityKwh: null,
			source: 'unknown',
		});
		expect(
			resolveBatteryCapacity(vehicle({ series: 'MIS3E S', modelYear: '2025' }), 0, 725).usableCapacityKwh,
		).to.equal(74.3);
	});

	it('offers the confirmed EH32MCE S MG4 profile for explicit selection only', () => {
		const identified = vehicle({ series: 'EH32MCE S', modelYear: '2024' });
		const resolution = resolveBatteryCapacities(identified, 0, 0);
		expect(resolution.gross).to.deep.equal({ capacityKwh: null, source: 'unknown' });
		expect(resolution.net).to.deep.equal({ capacityKwh: null, source: 'unknown' });
		expect(resolution.profile?.id).to.equal('mg4-eh32mce-s-64');
		const [candidate] = getBatteryProfileCandidates(identified);
		expect(candidate).to.include({ id: 'mg4-eh32mce-s-64', grossCapacityKwh: 64, netCapacityKwh: 61.7 });
		expect(candidate.sourceUrl).to.contain('ev-database.org');
		expect(getBatteryProfileCandidates(vehicle({ series: 'EH32MCE S', modelYear: '2021' }))).to.deep.equal([]);
		expect(getBatteryProfileCandidates(vehicle({ series: 'EH32MCE S', modelYear: '2026' }))).to.deep.equal([]);
	});

	it('does not infer an EP21 capacity from a region-specific report', () => {
		const ep21 = vehicle({ series: 'EP21' });
		expect(resolveBatteryCapacity(ep21, 0, 725, 'EU')).to.include({ capacityKwh: null, source: 'unknown' });
		expect(resolveBatteryCapacity(ep21, 0, 725, 'US')).to.include({ capacityKwh: null, source: 'unknown' });
	});

	it('does not make unsupported variants or API placeholders authoritative', () => {
		expect(resolveBatteryCapacity(vehicle({ series: 'AH4EM L', modelYear: '2025' }), 0, 0).capacityKwh).to.equal(
			null,
		);
		expect(resolveBatteryCapacity(vehicle({ series: 'ZS EV' }), 0, 725).source).to.equal('unknown');
		expect(
			resolveBatteryCapacity(vehicle({ series: 'ZS EV', bType: '2', modelYear: '2024' }), 0, 725).source,
		).to.equal('unknown');
		expect(resolveBatteryCapacity(vehicle(), 0, 725).source).to.equal('unknown');
		expect(resolveBatteryCapacity(vehicle(), 0, 610)).to.include({ capacityKwh: null, source: 'unknown' });
		expect(resolveBatteryCapacity(vehicle(), 50, 725).source).to.equal('manual');
	});

	it('keeps profiles and overrides when the current API capacity is missing', () => {
		expect(resolveBatteryCapacity(vehicle({ series: 'EC32', modelYear: '2024' }), 0, undefined).source).to.equal(
			'unknown',
		);
		expect(resolveBatteryCapacity(vehicle(), 50, undefined)).to.include({ capacityKwh: 50, source: 'manual' });
		expect(resolveBatteryCapacity(vehicle(), 0, undefined)).to.include({ capacityKwh: null, source: 'unknown' });
	});

	it('keeps per-vehicle overrides isolated', () => {
		const first = resolveBatteryCapacity(vehicle({ vin: 'first' }), 50, 610);
		const second = resolveBatteryCapacity(vehicle({ vin: 'second' }), 0, 610);
		expect(first).to.include({ capacityKwh: 50, source: 'manual' });
		expect(second).to.include({ capacityKwh: null, source: 'unknown' });
	});

	it('uses a manual override above a verified profile and ignores API capacity semantics', () => {
		const mgs5 = vehicle({ series: 'MZS3E', bType: '1', modelYear: '2025' });
		const overridden = resolveBatteryCapacity(mgs5, 50, 610);
		expect(overridden).to.include({ capacityKwh: 50, source: 'manual', usableCapacityKwh: 50 });
		const reset = resolveBatteryCapacity(mgs5, 0, 610);
		expect(reset).to.include({ capacityKwh: 64, source: 'profile', usableCapacityKwh: 62.1 });
		const api = resolveBatteryCapacity(vehicle(), 0, 610);
		expect(api).to.include({ capacityKwh: null, source: 'unknown' });
	});

	it('matches urban variants exactly and honors model-specific precedence', () => {
		expect(resolveBatteryCapacity(vehicle({ series: ' ah4em l ', modelYear: 'MY26' }), 0, 0).capacityKwh).to.equal(
			42.8,
		);
		expect(resolveBatteryCapacity(vehicle({ series: 'AH4EM S', modelYear: '2026' }), 0, 0).capacityKwh).to.equal(
			53.9,
		);
		expect(resolveBatteryCapacity(vehicle({ series: 'AH4EM S LONG', modelYear: '2026' }), 0, 0).source).to.equal(
			'unknown',
		);
		expect(
			resolveBatteryCapacity(
				vehicle({ series: 'EH32', modelName: 'EH32 X3', bType: '0', modelYear: 'MY24' }),
				0,
				0,
			).capacityKwh,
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

	it('resolves gross and net overrides independently without trusting API capacity semantics', () => {
		const grossOnly = resolveBatteryCapacities(vehicle(), 64, 0, 725);
		expect(grossOnly.gross).to.deep.equal({ capacityKwh: 64, source: 'manual' });
		expect(grossOnly.net).to.deep.equal({ capacityKwh: null, source: 'unknown' });

		const netOnly = resolveBatteryCapacities(vehicle(), 0, 51, 610);
		expect(netOnly.gross).to.deep.equal({ capacityKwh: null, source: 'unknown' });
		expect(netOnly.net).to.deep.equal({ capacityKwh: 51, source: 'manual' });
		expect(resolveBatteryCapacities(vehicle(), 0, 0, 725).gross).to.deep.equal({
			capacityKwh: null,
			source: 'unknown',
		});
		expect(resolveBatteryCapacities(vehicle(), 0, 0, 725).net).to.deep.equal({
			capacityKwh: null,
			source: 'unknown',
		});
	});

	it('maps only explicitly evidenced profile capacities to gross or net', () => {
		const grossAndNet = resolveBatteryCapacities(
			vehicle({ series: 'MZS3E', bType: '1', modelYear: '2025' }),
			0,
			0,
			725,
		);
		expect(grossAndNet.gross).to.deep.equal({ capacityKwh: 64, source: 'profile' });
		expect(grossAndNet.net).to.deep.equal({ capacityKwh: 62.1, source: 'profile' });

		const unresolved = resolveBatteryCapacities(vehicle({ series: 'EC32', modelYear: '2024' }), 0, 0, 725);
		expect(unresolved.gross).to.deep.equal({ capacityKwh: null, source: 'unknown' });
		expect(unresolved.net).to.deep.equal({ capacityKwh: null, source: 'unknown' });
		expect(unresolved.profile?.sourceUrl).to.contain('ev-database.org');

		const unclassified = resolveBatteryCapacities(vehicle({ series: 'EH32', bType: '0' }), 0, 0, 725);
		expect(unclassified.gross.source).to.equal('unknown');
		expect(unclassified.net.source).to.equal('unknown');
	});

	it('marks mixed manual and automatic capacities conflicted rather than adjusting them', () => {
		const mixed = resolveBatteryCapacities(vehicle({ series: 'MZS3E', bType: '1', modelYear: '2025' }), 0, 65);
		expect(mixed.gross).to.deep.equal({ capacityKwh: null, source: 'conflict' });
		expect(mixed.net).to.deep.equal({ capacityKwh: null, source: 'conflict' });

		const bothManual = resolveBatteryCapacities(vehicle(), 50, 51);
		expect(bothManual.gross.source).to.equal('conflict');
		expect(bothManual.net.source).to.equal('conflict');
	});

	it('validates overrides as finite positive values or exact zero', () => {
		for (const value of [0, 0.1, 51]) {
			expect(validBatteryCapacityOverride(value)).to.equal(true);
		}
		for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY, '51', null, undefined]) {
			expect(validBatteryCapacityOverride(value)).to.equal(false);
		}
		expect(validBatteryCapacityOverrides(64, 61)).to.equal(true);
		expect(validBatteryCapacityOverrides(64, 0)).to.equal(true);
		expect(validBatteryCapacityOverrides(0, 65)).to.equal(true);
		expect(validBatteryCapacityOverrides(64, 65)).to.equal(false);
		expect(validBatteryCapacityOverrides('64', 50)).to.equal(false);
		expect(parseBatteryCapacityOverridesCommit('{"gross":51,"net":48}')).to.deep.equal({ gross: 51, net: 48 });
		for (const value of ['not-json', '{"gross":"51","net":48}', '{"gross":51,"net":52}', null]) {
			expect(parseBatteryCapacityOverridesCommit(value)).to.equal(undefined);
		}
	});

	it('calculates energy from an independently resolved net capacity', () => {
		const resolution = resolveBatteryCapacities(vehicle(), 86, 51);
		expect(calculateUsableEnergy(resolution.net.capacityKwh, 86)).to.equal(43.86);
		expect(calculateUsableEnergy(resolveBatteryCapacities(vehicle(), 86, 0).net.capacityKwh, 86)).to.equal(
			undefined,
		);
	});

	it('computes energy only from a verified usable value', () => {
		expect(calculateUsableEnergy(50, 80)).to.equal(40);
		expect(calculateUsableEnergy(undefined, 80)).to.equal(undefined);
		expect(calculateUsableEnergy(64, 101)).to.equal(undefined);
	});

	it('offers plausible profiles when variant and model year are missing', () => {
		const candidates = getBatteryProfileCandidates(vehicle({ series: 'MZS3E' }));
		expect(candidates.map(candidate => candidate.id)).to.deep.equal(['mgs5-mzs3e-btype-0', 'mgs5-mzs3e-btype-1']);
		expect(JSON.parse(JSON.stringify(candidates))).to.deep.equal(candidates);
		expect(
			getBatteryProfileCandidates(vehicle({ series: 'EH32MCE S' })).map(candidate => candidate.id),
		).to.deep.equal(['mg4-eh32mce-s-64']);
	});

	it('excludes profiles contradicted by known vehicle identity data', () => {
		expect(getBatteryProfileCandidates(vehicle({ series: 'MZS3E', bType: '2', modelYear: '2025' }))).to.deep.equal(
			[],
		);
		expect(getBatteryProfileCandidates(vehicle({ series: 'MZS3E', modelYear: '2024' }))).to.deep.equal([]);
		expect(
			getBatteryProfileCandidates(vehicle({ series: 'EH32', modelName: 'EH32 X2', modelYear: '2024' })).map(
				candidate => candidate.id,
			),
		).not.to.include('mg4-eh32-x3');
	});

	it('does not offer a valid automatically resolved profile as a candidate', () => {
		const identified = vehicle({ series: 'MZS3E', bType: '1', modelYear: '2025' });
		expect(resolveBatteryProfile(identified)?.id).to.equal('mgs5-mzs3e-btype-1');
		expect(getBatteryProfileCandidates(identified)).to.deep.equal([]);
		const mg4 = vehicle({ series: 'EH32', modelName: 'EH32 X3 Long Range', modelYear: '2024' });
		expect(getBatteryProfileCandidates(mg4)).to.deep.equal([]);
	});

	it('offers unresolved EC32 EVDB capacities only as an explicit selection', () => {
		const candidates = getBatteryProfileCandidates(vehicle({ series: 'EC32' }));
		expect(candidates).to.have.length(1);
		expect(candidates[0]).to.include({
			id: 'cyberster-ec32-unresolved',
			grossCapacityKwh: 77,
			netCapacityKwh: 74.4,
			sourceUrl: 'https://ev-database.org/car/2202/MG-Cyberster-Trophy',
		});
		expect(resolveBatteryCapacities(vehicle({ series: 'EC32' }), 0, 0).gross).to.deep.equal({
			capacityKwh: null,
			source: 'unknown',
		});
	});
});
