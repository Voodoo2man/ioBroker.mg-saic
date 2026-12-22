import { expect } from 'chai';
import { resolveStateOfCharge, resolveStatusSoc, restoreSocReading, SOC_MAX_AGE_MS } from './state-of-charge';

describe('state-of-charge resolution', () => {
	it('scales the BMS signal and accepts the full 0–100 percent range', () => {
		expect(resolveStateOfCharge(0)).to.deep.equal({
			stateOfCharge: 0,
			rawValue: 0,
			source: 'bmsPackSOCDsp',
		});
		expect(resolveStateOfCharge(860)).to.deep.equal({
			stateOfCharge: 86,
			rawValue: 860,
			source: 'bmsPackSOCDsp',
		});
		expect(resolveStateOfCharge(1000).stateOfCharge).to.equal(100);
	});

	it('rejects out-of-range, sentinel, missing, non-finite, and non-numeric inputs without fallback', () => {
		for (const rawValue of [1023, 1001, -1, -128, undefined, null, Number.NaN, Number.POSITIVE_INFINITY, '860']) {
			expect(resolveStateOfCharge(rawValue)).to.include({ stateOfCharge: null, source: 'unavailable' });
		}
		expect(resolveStateOfCharge(1023).rawValue).to.equal(1023);
	});
});

describe('timestamped MG4 status fallback', () => {
	const now = 1_800_000_000_000;
	it('accepts 0 and 100 percent for the European MG4 with fresh source timestamps', () => {
		for (const value of [0, 64, 100]) {
			expect(resolveStatusSoc(value, now / 1000 - 20, 'EU', 'EH32MCE S', now)).to.deep.equal({
				value,
				source: 'extendedData1',
				updatedAt: now - 20_000,
			});
		}
	});
	it('rejects unknown models, other regions, missing/future/old times and invalid readings', () => {
		for (const value of [null, undefined, -128, -1, 101, 1023, '64', 1.5, NaN, Infinity]) {
			expect(resolveStatusSoc(value, now / 1000, 'EU', 'EH32', now)).to.equal(undefined);
		}
		for (const stamp of [undefined, NaN, now / 1000 + 1, (now - SOC_MAX_AGE_MS - 1) / 1000]) {
			expect(resolveStatusSoc(64, stamp, 'EU', 'EH32', now)).to.equal(undefined);
		}
		for (const [region, series] of [
			['India', 'EH32'],
			['Rest of World', 'EH32'],
			['EU', 'MZS3E'],
			['EU', undefined],
		]) {
			expect(resolveStatusSoc(64, now / 1000, region, series, now)).to.equal(undefined);
		}
	});
	it('restores valid last-known zero and rejects incomplete or implausible records', () => {
		expect(restoreSocReading(0, 'bmsPackSOCDsp', now - 24 * 60 * 60_000, now)).to.deep.equal({
			value: 0,
			source: 'bmsPackSOCDsp',
			updatedAt: now - 24 * 60 * 60_000,
		});
		for (const [value, source, stamp] of [
			[null, 'bmsPackSOCDsp', now],
			[50, 'unavailable', now],
			[50, 'extendedData1', null],
			[101, 'bmsPackSOCDsp', now],
			[50, 'extendedData1', now + 1],
		]) {
			expect(restoreSocReading(value, source, stamp, now)).to.equal(undefined);
		}
	});
});
