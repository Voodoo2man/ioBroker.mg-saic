import { expect } from 'chai';
import { SaicApiClient } from './saic-client';
import { observeVentilation, supportsAccessCommands, tyrePressureWarning, validTyreThreshold } from './access-features';

describe('vehicle access features', () => {
	it('limits verified controls to EU MIS3E', () => {
		expect(supportsAccessCommands('EU', 'MIS3E S')).to.equal(true);
		expect(supportsAccessCommands('EU', 'EH32')).to.equal(false);
		expect(supportsAccessCommands('Australia', 'MIS3E S')).to.equal(false);
	});
	it('constructs the exact reference payloads without network requests', () => {
		const client = new SaicApiClient(() => Promise.reject(new Error('Network forbidden')));
		const request = (
			client as unknown as {
				vehicleCommandRequest(
					command: string,
					vin: string,
				): {
					path: string;
					body: { rvcReqType: string; rvcParams: Array<{ paramId: number; paramValue: string }> };
				};
			}
		).vehicleCommandRequest.bind(client);
		for (const [command, value] of [
			['closeWindows', 0],
			['ventilateWindows', 1],
			['openWindows', 2],
		] as const) {
			const { path, body } = request(command, 'OFFLINE0000000000');
			expect(path).to.equal('/vehicle/control');
			expect(body.rvcReqType).to.equal('3');
			expect(body.rvcParams.map(p => [p.paramId, [...Buffer.from(p.paramValue, 'base64')]])).to.deep.equal([
				[8, [0]],
				[9, [1]],
				[10, [1]],
				[11, [1]],
				[12, [1]],
				[13, [value]],
			]);
		}
		const { body } = request('closeBoot', 'OFFLINE0000000000');
		expect(body.rvcReqType).to.equal('9');
		expect(body.rvcParams).to.deep.equal([{ paramId: 31, paramValue: 'Ag==' }]);
	});

	it('detects individual low tyres while unknown readings stay unknown', () => {
		expect(tyrePressureWarning({ frontLeftTyrePressure: 60 }, 2.34)).to.deep.equal({ low: null, wheels: null });
		expect(tyrePressureWarning({ frontLeftTyrePressure: 58 }, 2.34)).to.deep.equal({
			low: true,
			wheels: ['frontLeftTyrePressure'],
		});
		expect(tyrePressureWarning({ frontLeftTyrePressure: 0, frontRightTyrePressure: 0 }, 2.34).low).to.equal(null);
		expect(tyrePressureWarning({ frontLeftTyrePressure: 0, frontRightTyrePressure: 65 }, 2.34).low).to.equal(true);
		expect(
			tyrePressureWarning(
				{
					frontLeftTyrePressure: 55,
					frontRightTyrePressure: 55,
					rearLeftTyrePressure: 55,
					rearRightTyrePressure: 55,
				},
				2.34,
				'EP21',
			).low,
		).to.equal(null);
		expect(validTyreThreshold('2.34')).to.equal(false);
		expect(validTyreThreshold(2.34)).to.equal(true);
	});
	it('clears only after a newer open then entirely closed reading', () => {
		const request = { requestedAt: 1500, sawOpen: false };
		const closed = { driverWindow: 0, passengerWindow: 0, rearLeftWindow: 0, rearRightWindow: 0 };
		expect(observeVentilation(request, { driverWindow: 1 }, 1)).to.equal(request);
		expect(observeVentilation(request, closed, 2)).to.equal(request);
		const open = observeVentilation(request, { driverWindow: 1 }, 2)!;
		expect(open.sawOpen).to.equal(true);
		expect(observeVentilation(open, { driverWindow: 0 }, 3)).to.equal(open);
		expect(observeVentilation(open, closed, 3)).to.equal(null);
	});
});
