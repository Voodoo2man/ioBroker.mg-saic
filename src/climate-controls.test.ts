import { expect } from 'chai';
import {
	batteryHeatingStatus,
	climateControlFeedback,
	climateModes,
	climateTargetIndex,
	decodeClimateMode,
	resolveClimateAction,
	supportsClimateControl,
} from './climate-controls';
import { getRuntimeName, supportedLanguages } from './runtime-translations';

describe('model-gated climate controls', () => {
	const status = (
		fields: Record<string, number | undefined>,
	): { basicVehicleStatus: Record<string, number | undefined> } => ({ basicVehicleStatus: fields });
	const off = status({ remoteClimateStatus: 0 });
	it('does not guess ambiguous, local or missing readings', () => {
		expect(decodeClimateMode(2, 'EH32 S')).to.equal('heat');
		expect(decodeClimateMode(2, 'MIS3E S')).to.equal('heat_cool');
		expect(decodeClimateMode(4, 'EH32 S')).to.equal('unknown');
		expect(decodeClimateMode(3, 'unknown')).to.equal('unknown');
		expect(decodeClimateMode(undefined, 'EH32 S')).to.equal(null);
		expect(climateControlFeedback('airConditioning', status({ remoteClimateStatus: 6 }), 'EH32 S')).to.equal(null);
		expect(batteryHeatingStatus(1)).to.equal(true);
		expect(batteryHeatingStatus(2)).to.equal(false);
		expect(batteryHeatingStatus(1023)).to.equal(null);
	});
	it('offers only proven EU hardware and model controls', () => {
		expect(supportsClimateControl('climateMode', off, 'EH32', 'EU')).to.equal(true);
		expect(supportsClimateControl('climateMode', off, 'EH32', 'AU')).to.equal(false);
		expect(supportsClimateControl('climateMode', off, 'OTHER', 'EU')).to.equal(false);
		expect(
			supportsClimateControl('rearLeftSeatSwitch', status({ secondRowLeftSeatHeatLevel: 0 }), 'MIS3E', 'EU'),
		).to.equal(false);
		expect(
			supportsClimateControl('rearLeftSeatSwitch', status({ secondRowLeftSeatHeatLevel: 1 }), 'MIS3E', 'EU'),
		).to.equal(true);
		expect(
			supportsClimateControl(
				'rearLeftSeatSwitch',
				status({ secondRowLeftSeatHeatLevel: 0 }),
				'MIS3E',
				'EU',
				true,
			),
		).to.equal(true);
		expect(supportsClimateControl('steeringHeatSwitch', status({ steeringHeatLevel: 3 }), 'EH32', 'EU')).to.equal(
			false,
		);
	});
	it('resolves known exact command parameters and refuses local control and unsupported modes', () => {
		expect(Object.keys(climateModes('EH32'))).to.deep.equal(['off', 'cool', 'heat']);
		expect(resolveClimateAction('airConditioning', true, off, 'EH32', 8)).to.deep.equal({
			kind: 'climate',
			mode: 3,
			temperatureIndex: 8,
			ac: true,
		});
		expect(resolveClimateAction('climateMode', 'heat', off, 'EH32')).to.deep.equal({
			kind: 'climate',
			mode: 2,
			temperatureIndex: 19,
			ac: false,
		});
		expect(resolveClimateAction('climateMode', 'fan_only', off, 'EH32', 8)).to.equal(undefined);
		expect(resolveClimateAction('climateMode', 'fan_only', off, 'MIS3E', 8)).to.deep.equal({
			kind: 'climate',
			mode: 1,
			temperatureIndex: 8,
			ac: true,
		});
		expect(resolveClimateAction('climateMode', 'off', off, 'EH32')).to.deep.equal({ kind: 'climateStop' });
		expect(resolveClimateAction('frontDefrostSwitch', true, off, 'MIS3E')).to.deep.equal({
			kind: 'climate',
			mode: 5,
			temperatureIndex: 8,
			ac: false,
		});
		expect(resolveClimateAction('frontDefrostSwitch', true, status({ remoteClimateStatus: 3 }), 'EH32')).to.equal(
			undefined,
		);
		expect(resolveClimateAction('climateMode', 'cool', status({ remoteClimateStatus: 6 }), 'EH32', 8)).to.equal(
			undefined,
		);
		expect(resolveClimateAction('rearDefrostSwitch', true, off, 'EH32')).to.deep.equal({
			kind: 'rearDefrost',
			enabled: true,
		});
		expect(resolveClimateAction('steeringHeatSwitch', true, off, 'MIS3E')).to.deep.equal({
			kind: 'steering',
			enabled: true,
		});
		expect(resolveClimateAction('rearRightSeatSwitch', false, off, 'MIS3E')).to.deep.equal({
			kind: 'rearSeat',
			side: 'right',
			enabled: false,
		});
	});
	it('preserves the other front-seat level rather than turning it off', () => {
		expect(
			resolveClimateAction(
				'frontLeftSeatSwitch',
				true,
				status({ frontLeftSeatHeatLevel: 0, frontRightSeatHeatLevel: 3 }),
				'EH32',
			),
		).to.deep.equal({ kind: 'frontSeats', left: 1, right: 3 });
		expect(
			resolveClimateAction('frontRightSeatSwitch', false, status({ frontRightSeatHeatLevel: 1 }), 'EH32'),
		).to.equal(undefined);
	});
	it('uses exact MGS6 temperature indexes and one-seat requests', () => {
		expect(climateTargetIndex('MIS3E', 16)).to.equal(1);
		expect(climateTargetIndex('MIS3E', 22)).to.equal(8);
		expect(climateTargetIndex('MIS3E', 29)).to.equal(undefined);
		expect(climateTargetIndex('EH32', 22)).to.equal(8);
		expect(climateTargetIndex('EH32', 32)).to.equal(undefined);
		expect(climateTargetIndex('MIS3E', 30)).to.equal(undefined);
		expect(resolveClimateAction('airConditioning', false, status({ remoteClimateStatus: 5 }), 'EH32')).to.equal(
			undefined,
		);
		expect(resolveClimateAction('airConditioning', false, status({ remoteClimateStatus: 1 }), 'MIS3E')).to.equal(
			undefined,
		);
		expect(
			resolveClimateAction('frontRightSeatSwitch', true, status({ frontRightSeatHeatLevel: 0 }), 'MIS3E'),
		).to.deep.equal({ kind: 'frontSeat', side: 'right', level: 1 });
	});

	it('localizes all newly exposed state labels', () => {
		for (const id of [
			'climateMode',
			'airConditioning',
			'frontDefrostSwitch',
			'rearDefrostSwitch',
			'steeringHeatSwitch',
			'frontLeftSeatSwitch',
			'frontRightSeatSwitch',
			'rearLeftSeatSwitch',
			'rearRightSeatSwitch',
			'batteryHeatingActive',
			'batteryHeatingStopReason',
		]) {
			for (const language of supportedLanguages) {
				expect(getRuntimeName(id)[language]).to.be.a('string').and.not.empty;
			}
		}
	});
});
