import { expect } from 'chai';
import { resolveStateOfCharge } from './state-of-charge';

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
