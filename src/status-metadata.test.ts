import { expect } from 'chai';
import {
	getVehicleStatusGroup,
	getVehicleStatusMetadata,
	getChargingSettingFeedback,
	excludedChargingSessionFields,
	excludedChargingStatisticsFields,
	excludedVehicleStatusFields,
	getChargingFieldMetadata,
	getChargingManagementFields,
	getChargingFieldValue,
	resolveChargingFieldIds,
	getChargingStatisticsFields,
	calculateRealtimePower,
	normalizeChargingValue,
	normalizeVehicleStatusValue,
	resolveElectricRange,
	resolveVehicleStatusFieldName,
	resolveOdometerValue,
	shouldApplySettingFeedback,
	shouldDeleteUnavailableStatusValue,
	indexVehicleStatusFieldIds,
	resolveVehicleStatusFieldId,
} from './status-metadata';

describe('vehicle status field IDs', () => {
	const statusId = 'vehicles.LSJWH4095RN166487.status';

	it('reuses existing object IDs when API field casing changes', () => {
		const fieldIds = indexVehicleStatusFieldIds(
			[`${statusId}.driving.speed`, `${statusId}.general.SPEED`, `${statusId}.driving`],
			statusId,
		);

		expect(resolveVehicleStatusFieldId(fieldIds, statusId, 'general', 'SPEED')).to.equal(
			`${statusId}.driving.speed`,
		);
		expect(fieldIds.get('speed')).to.equal(`${statusId}.driving.speed`);
	});

	it('keeps first-seen casing stable for successive API responses', () => {
		const fieldIds = indexVehicleStatusFieldIds([], statusId);
		const firstId = resolveVehicleStatusFieldId(fieldIds, statusId, 'general', 'newField');

		expect(resolveVehicleStatusFieldId(fieldIds, statusId, 'general', 'NEWFIELD')).to.equal(firstId);
		expect([...fieldIds.keys()]).to.deep.equal(['newfield']);
	});
});

describe('getVehicleStatusMetadata', () => {
	it('reads confirmed charging settings from SAIC charging fields', () => {
		expect(
			getChargingSettingFeedback({
				bmsAltngChrgCrntDspCmd: 3,
				bmsReserCtrlDspCmd: 1,
				bmsReserStHourDspCmd: 22,
				bmsReserStMintueDspCmd: 5,
				bmsReserSpHourDspCmd: 6,
				bmsReserSpMintueDspCmd: 30,
				bmsOnBdChrgTrgtSOCDspCmd: 5,
			}),
		).to.deep.equal({
			chargingCurrentLimit: 3,
			chargingScheduleMode: 1,
			chargingScheduleStart: '22:05',
			chargingScheduleEnd: '06:30',
			chargeTargetSoc: 80,
		});
		expect(getChargingSettingFeedback({ bmsReserStHourDspCmd: 24, bmsReserStMintueDspCmd: 0 })).to.deep.equal({});
	});
	it('does not overwrite a pending setting edit even after it was acknowledged', () => {
		expect(shouldApplySettingFeedback({ val: 90, ack: true } as ioBroker.State, true)).to.equal(false);
		expect(shouldApplySettingFeedback({ val: 90, ack: false } as ioBroker.State, false)).to.equal(false);
		expect(shouldApplySettingFeedback({ val: 80, ack: true } as ioBroker.State, false)).to.equal(true);
		expect(shouldApplySettingFeedback(null, false)).to.equal(true);
	});

	it('assigns engineering roles and units to known charging measurements', () => {
		expect(getChargingFieldMetadata('bmsChrgOtptCrntReq')).to.deep.equal({ type: 'number', role: 'value' });
		expect(getChargingFieldMetadata('bmsChrgOtptCrntReq', 'MIS3E')).to.include({
			role: 'value.current',
			unit: 'A',
			factor: 0.05,
		});
		expect(getChargingFieldMetadata('bmsPackSOCDsp')).to.include({
			type: 'number',
			role: 'value.battery',
			unit: '%',
		});
		expect(getChargingFieldMetadata('mileageSinceLastCharge')).to.include({
			role: 'value.distance',
			unit: 'km',
		});
		expect(getChargingFieldMetadata('chrgngRmnngTime')).to.include({
			role: 'value.interval',
			unit: 'm',
		});
		expect(getChargingFieldMetadata('disChrgngRmnngTime')).to.include({
			role: 'value.interval',
			unit: 'm',
		});
		expect(getChargingFieldMetadata('chargingDuration')).to.include({ role: 'value.interval', unit: 'm' });
		expect(getChargingFieldMetadata('onBdChrgrAltrCrntInptCrnt')).to.deep.equal({ type: 'number', role: 'value' });
		expect(getChargingFieldMetadata('onBdChrgrAltrCrntInptCrnt', 'MG EH32')).to.include({
			role: 'value.current',
			unit: 'A',
			factor: 0.2,
		});
		expect(getChargingFieldMetadata('onBdChrgrAltrCrntInptVol')).to.deep.equal({ type: 'number', role: 'value' });
		expect(getChargingFieldMetadata('onBdChrgrAltrCrntInptVol', 'MIS3E')).to.include({
			role: 'value.voltage',
			unit: 'V',
			factor: 2,
		});
		expect(getChargingFieldMetadata('workingCurrent')).to.include({ role: 'value.current', unit: 'A' });
		expect(getChargingFieldMetadata('workingVoltage')).to.include({ role: 'value.voltage', unit: 'V' });
		expect(getChargingFieldMetadata('powerUsageSinceLastCharge')).to.include({
			role: 'value.energy',
			unit: 'kWh',
		});
		expect(getChargingFieldMetadata('batteryAvailableEnergy')).to.include({
			role: 'value.energy',
			unit: 'kWh',
		});
		expect(getChargingFieldMetadata('realtimePower')).to.include({
			type: 'number',
			role: 'value.power',
			unit: 'kW',
		});
		expect(getChargingFieldMetadata('BMSPACKSOCDSP')).to.include({
			role: 'value.battery',
			unit: '%',
		});
		expect(normalizeChargingValue('BMSPACKSOCDSP', 850)).to.equal(85);
		expect(getChargingFieldMetadata('lastChargeEndingPower')).to.include({
			role: 'value.energy',
			unit: 'kWh',
		});
		expect(getChargingFieldMetadata('bmsChrgSts')).to.deep.equal({ type: 'number', role: 'value' });
	});

	it('converts scaled and encoded charging values before publishing units', () => {
		expect(normalizeChargingValue('bmsChrgOtptCrntReq', 1234)).to.equal(1234);
		expect(normalizeChargingValue('bmsChrgOtptCrntReq', 1234, 'MIS3E')).to.equal(61.7);
		expect(normalizeChargingValue('bmsChrgOtptCrntReq', 1234, 'EH32')).to.equal(1234);
		expect(normalizeChargingValue('bmsPackSOCDsp', 831)).to.equal(83.1);
		expect(normalizeChargingValue('bmsPackSOCDsp', 1023)).to.equal(null);
		expect(normalizeChargingValue('bmsPackSOCDsp', 0)).to.equal(0);
		expect(normalizeChargingValue('bmsPackCrnt', -128)).to.equal(null);
		expect(normalizeChargingValue('bmsPackVol', 65_536)).to.equal(null);
		expect(normalizeChargingValue('bmsOnBdChrgTrgtSOCDspCmd', 7)).to.equal(100);
		expect(normalizeChargingValue('bmsOnBdChrgTrgtSOCDspCmd', 5)).to.equal(80);
		expect(normalizeChargingValue('bmsPackVol', 1707)).to.equal(426.8);
		expect(normalizeChargingValue('bmsPackCrnt', 19800)).to.equal(10);
		expect(normalizeChargingValue('chargingDuration', 3600)).to.equal(60);
		expect(calculateRealtimePower(19800, 1707)).to.equal(4.27);
		expect(calculateRealtimePower(19665, 1550)).to.equal(6.49);
		expect(calculateRealtimePower(19750, 1600)).to.equal(5);
		expect(calculateRealtimePower(20_000, 1600)).to.equal(0);
		expect(calculateRealtimePower(19_750, 0)).to.equal(0);
		expect(calculateRealtimePower(undefined, 1707)).to.equal(null);
		expect(calculateRealtimePower(19800, -128)).to.equal(null);
		expect(calculateRealtimePower(19750, 1600, 1)).to.equal(null);
		expect(calculateRealtimePower(19750, 1600, 0)).to.equal(5);
		expect(getChargingFieldValue({ BMSPACKCRNT: 19750 }, 'bmsPackCrnt')).to.equal(19750);
		expect(normalizeChargingValue('lastChargeEndingPower', 725)).to.equal(72.5);
		expect(normalizeChargingValue('lastChargeEndingPower', 725, 'AS33P')).to.equal(24.17);
		expect(normalizeChargingValue('powerUsageSinceLastCharge', 725, 'AS33P')).to.equal(24.17);
		expect(normalizeChargingValue('powerUsageSinceLastCharge', 725, 'EH32')).to.equal(72.5);
		expect(normalizeChargingValue('onBdChrgrAltrCrntInptCrnt', 100, 'EH32')).to.equal(20);
		expect(normalizeChargingValue('onBdChrgrAltrCrntInptVol', 100, 'MIS3E')).to.equal(200);
		expect(normalizeChargingValue('onBdChrgrAltrCrntInptCrnt', 100)).to.equal(100);
		expect(normalizeChargingValue('onBdChrgrAltrCrntInptVol', 100, 'unknown')).to.equal(100);
		expect(normalizeChargingValue('workingCurrent', 20003)).to.equal(200.03);
		expect(normalizeChargingValue('workingVoltage', 1776)).to.equal(17.76);
		expect(normalizeChargingValue('chargingGunState', 1)).to.equal(true);
		expect(normalizeChargingValue('unscaledField', 42)).to.equal(42);
		expect(normalizeChargingValue('bmsPackSOCDsp', -128)).to.equal(null);
	});

	it('keeps canonical SOC and realtimePower states present without manufacturing zero values', () => {
		expect(getChargingManagementFields({ bmsPackCrnt: 19800, bmsPackVol: 1707 })).to.deep.equal([
			['bmsPackCrnt', 19800],
			['bmsPackVol', 1707],
			['bmsPackSOCDsp', undefined],
			['realtimePower', undefined],
		]);
		expect(getChargingManagementFields({ realtimePower: 271 })).to.deep.equal([
			['realtimePower', 271],
			['bmsPackSOCDsp', undefined],
		]);
		expect(getChargingManagementFields({ BMSPACKSOCDSP: 860, REALTIMEPOWER: 271 })).to.deep.equal([
			['BMSPACKSOCDSP', 860],
			['REALTIMEPOWER', 271],
		]);
	});

	it('reuses existing charging field IDs and deduplicates response names case-insensitively', () => {
		expect(
			resolveChargingFieldIds(
				['BMSPACKSOCDSP', 'RealtimePower', 'realtimePower', 'newField', 'NEWFIELD'],
				['bmsPackSOCDsp', 'RealtimePower'],
			),
		).to.deep.equal([
			['BMSPACKSOCDSP', 'bmsPackSOCDsp'],
			['RealtimePower', 'RealtimePower'],
			['newField', 'newField'],
		]);
	});

	it('calculates available battery energy from SOC and trusted capacity', () => {
		expect(getChargingStatisticsFields({ packEnergyKwh: 42.3 }).at(-1)).to.deep.equal([
			'batteryAvailableEnergy',
			undefined,
		]);
		expect(getChargingStatisticsFields({ packEnergyKwh: 42.346 }).at(-1)).to.deep.equal([
			'batteryAvailableEnergy',
			undefined,
		]);
	});

	it('keeps battery energy available as a datapoint without valid inputs', () => {
		for (const invalid of [-1, -128, Number.NaN, Number.POSITIVE_INFINITY, true, '40']) {
			const fields = { packEnergyKwh: invalid } as Record<string, number | string | undefined>;
			expect(getChargingStatisticsFields(fields).at(-1)).to.deep.equal(['batteryAvailableEnergy', undefined]);
		}
		expect(getChargingStatisticsFields({ lastChargeEndingPower: 100 }).at(-1)).to.deep.equal([
			'batteryAvailableEnergy',
			undefined,
		]);
		expect(
			getChargingStatisticsFields({ lastChargeEndingPower: 100, powerUsageSinceLastCharge: 200 }).at(-1),
		).to.deep.equal(['batteryAvailableEnergy', undefined]);
	});

	it('groups status datapoints by vehicle function', () => {
		expect(getVehicleStatusGroup('speed')).to.equal('driving');
		expect(getVehicleStatusGroup('driverWindow')).to.equal('access');
		expect(getVehicleStatusGroup('interiorTemperature')).to.equal('climate');
		expect(getVehicleStatusGroup('frontLeftTyrePressure')).to.equal('tires');
		expect(getVehicleStatusGroup('sideLightStatus')).to.equal('lighting');
		expect(getVehicleStatusGroup('batteryVoltage')).to.equal('energy');
		expect(getVehicleStatusGroup('extendedData1')).to.equal('energy');
		expect(getVehicleStatusGroup('gpsLatitude')).to.equal('general');
		expect(getVehicleStatusGroup('wheelTyreMonitorStatus')).to.equal('tires');
		expect(getVehicleStatusGroup('statusTime')).to.equal('general');
	});

	it('marks binary vehicle states as boolean indicators', () => {
		const booleanFields = [
			'bonnetStatus',
			'bootStatus',
			'canBusActive',
			'dippedBeamStatus',
			'driverDoor',
			'driverWindow',
			'engineStatus',
			'handBrake',
			'lockStatus',
			'mainBeamStatus',
			'onlineStatus',
			'passengerDoor',
			'passengerWindow',
			'rearLeftDoor',
			'rearLeftWindow',
			'rearRightDoor',
			'rearRightWindow',
			'rmtHtdRrWndSt',
			'sideLightStatus',
			'sunroofStatus',
		];
		for (const key of booleanFields) {
			const metadata = getVehicleStatusMetadata(key);
			expect(metadata.type).to.equal('boolean');
			expect(metadata.name.en).to.be.a('string').and.not.empty;
			expect(metadata.name.de).to.be.a('string').and.not.empty;
			expect(normalizeVehicleStatusValue(key, 0)).to.equal(false);
			expect(normalizeVehicleStatusValue(key, 1)).to.equal(true);
		}
		expect(getVehicleStatusMetadata('driverDoor').role).to.equal('sensor.door');
		expect(getVehicleStatusMetadata('driverWindow').role).to.equal('sensor.window');
		expect(getVehicleStatusMetadata('remoteClimateStatus')).to.include({ type: 'number', role: 'value' });
	});

	it('assigns units to known measurements', () => {
		expect(getVehicleStatusMetadata('batteryVoltage')).to.include({
			type: 'number',
			role: 'value.voltage',
			unit: 'V',
		});
		expect(getVehicleStatusMetadata('extendedData1')).to.include({
			type: 'number',
			role: 'value.battery',
			unit: '%',
		});
		expect(getVehicleStatusMetadata('gpsAltitude')).to.include({
			type: 'number',
			role: 'value.gps.elevation',
			unit: 'm',
		});
		expect(getVehicleStatusMetadata('gpsHeading').unit).to.equal('°');
		expect(getVehicleStatusMetadata('gpsLatitude')).to.include({
			type: 'number',
			role: 'value.gps.latitude',
			unit: '°',
		});
		expect(getVehicleStatusMetadata('fuelLevelPrc').unit).to.equal('%');
		expect(getVehicleStatusMetadata('interiorTemperature').unit).to.equal('°C');
		expect(getVehicleStatusMetadata('fuelRange').unit).to.equal('km');
		expect(getVehicleStatusMetadata('frontLeftTyrePressure').unit).to.equal('bar');
		expect(getVehicleStatusMetadata('speed').unit).to.equal('km/h');
		expect(getVehicleStatusMetadata('statusTime')).to.include({ type: 'number', role: 'date' });
		expect(getVehicleStatusMetadata('interiorTemperature').role).to.equal('value.temperature');
		expect(getVehicleStatusMetadata('gpsLatitude').role).to.equal('value.gps.latitude');
		expect(getVehicleStatusMetadata('frontLeftTyrePressure').role).to.equal('value.pressure');
		expect(getVehicleStatusMetadata('batteryVoltage').role).to.equal('value.voltage');
		expect(getVehicleStatusMetadata('mileage').role).to.equal('value.distance');
	});

	it('resolves known status field casing before metadata selection and value conversion', () => {
		expect(resolveVehicleStatusFieldName('BATTERYVOLTAGE')).to.equal('batteryVoltage');
		expect(getVehicleStatusMetadata('BATTERYVOLTAGE')).to.include({
			role: 'value.voltage',
			unit: 'V',
		});
		expect(normalizeVehicleStatusValue('BATTERYVOLTAGE', 142)).to.equal(14.2);
		expect(resolveVehicleStatusFieldName('FutureStatusField')).to.equal('FutureStatusField');
		expect(getVehicleStatusMetadata('FutureStatusField').role).to.equal('value');
		expect(getVehicleStatusMetadata('FutureStatusField').name.en).to.equal('FutureStatusField');
		expect(normalizeVehicleStatusValue('FutureStatusField', 42)).to.equal(42);
	});

	it('converts binary numeric status values to booleans', () => {
		expect(normalizeVehicleStatusValue('lockStatus', 0)).to.equal(false);
		expect(normalizeVehicleStatusValue('lockStatus', 1)).to.equal(true);
		expect(normalizeVehicleStatusValue('mileage', 40001)).to.equal(4000.1);
		expect(normalizeVehicleStatusValue('batteryVoltage', 142)).to.equal(14.2);
		expect(normalizeVehicleStatusValue('extendedData1', 63)).to.equal(63);
		expect(normalizeVehicleStatusValue('fuelRangeElec', 3240)).to.equal(324);
		expect(normalizeVehicleStatusValue('currentJourneyDistance', 125)).to.equal(12.5);
		expect(normalizeVehicleStatusValue('frontLeftTyrePressure', 62)).to.equal(2.48);
		expect(normalizeVehicleStatusValue('interiorTemperature', 21)).to.equal(21);
		expect(normalizeVehicleStatusValue('statusTime', 1_792_442_089)).to.equal(1_792_442_089_000);
		expect(normalizeVehicleStatusValue('speed', 425)).to.equal(42.5);
		expect(normalizeVehicleStatusValue('remoteClimateStatus', 2)).to.equal(2);
	});

	it('applies the documented 12 V correction only to AH4EM L', () => {
		expect(normalizeVehicleStatusValue('batteryVoltage', 92, 'AH4EM L')).to.equal(12.4);
		expect(normalizeVehicleStatusValue('batteryVoltage', 92, 'ah4em   l')).to.equal(12.4);
		expect(normalizeVehicleStatusValue('batteryVoltage', 92, 'AH4EM S')).to.equal(9.2);
		expect(normalizeVehicleStatusValue('batteryVoltage', 92)).to.equal(9.2);
	});

	it('uses the AS33P live IMCU range instead of its unreliable reported range', () => {
		expect(resolveElectricRange('AS33P S', 450, 321)).to.equal(321);
		expect(resolveElectricRange('AS33P S', 450, undefined)).to.equal(undefined);
		expect(resolveElectricRange('AS33P S', 450, -128)).to.equal(undefined);
		expect(resolveElectricRange('EH32', 450, 321)).to.equal(450);
		expect(resolveElectricRange('EH32', -12.8, 321)).to.equal(undefined);
	});

	it('rejects undocumented codes for boolean vehicle status fields', () => {
		for (const field of ['driverDoor', 'lockStatus', 'onlineStatus']) {
			for (const invalidCode of [2, -1, 0.5]) {
				expect(normalizeVehicleStatusValue(field, invalidCode), `${field} code ${invalidCode}`).to.equal(
					undefined,
				);
			}
		}
	});

	it('converts scaled GPS coordinates to decimal degrees', () => {
		expect(normalizeVehicleStatusValue('gpsLatitude', 49832397)).to.equal(49.832397);
		expect(normalizeVehicleStatusValue('gpsLongitude', 8504718)).to.equal(8.504718);
		expect(normalizeVehicleStatusValue('gpsLatitude', -128)).to.equal(undefined);
		expect(normalizeVehicleStatusValue('gpsLongitude', -128)).to.equal(undefined);
		expect(normalizeVehicleStatusValue('gpsLatitude', 90000001)).to.equal(undefined);
		expect(normalizeVehicleStatusValue('gpsLongitude', -180000001)).to.equal(undefined);
	});

	it('leaves unknown measurements unchanged', () => {
		expect(getVehicleStatusMetadata('frontLeftTyrePressure')).to.include({
			type: 'number',
			role: 'value.pressure',
			unit: 'bar',
		});
		expect(normalizeVehicleStatusValue('unscaledField', 42)).to.equal(42);
	});

	it('retains the last known odometer when SAIC omits its value', () => {
		expect(shouldDeleteUnavailableStatusValue('mileage')).to.equal(false);
		expect(shouldDeleteUnavailableStatusValue('speed')).to.equal(true);
	});

	it('uses cached odometer only when live status omits mileage', () => {
		expect(resolveOdometerValue(1234, 1230)).to.equal(1234);
		expect(resolveOdometerValue(0, 1230)).to.equal(0);
		expect(resolveOdometerValue(undefined, 1230)).to.equal(1230);
		expect(resolveOdometerValue(undefined, undefined)).to.equal(undefined);
	});

	it('localizes the charging port lock status without changing its raw numeric code', () => {
		const metadata = getVehicleStatusMetadata('Charging_Port_Lock_Set_Off');
		expect(metadata.name.en).to.equal('Charging port lock set off');
		expect(metadata.name.de).to.equal('Ladeanschluss entriegelt');
		expect(metadata.type).to.equal('number');
		expect(normalizeVehicleStatusValue('Charging_Port_Lock_Set_Off', 2)).to.equal(2);
	});

	it('provides localized Home Assistant-style state names', () => {
		const names = getVehicleStatusMetadata('batteryVoltage').name;
		expect(names.en).to.equal('Auxiliary battery voltage');
		expect(names.de).to.equal('Spannung der 12-V-Batterie');
		for (const language of ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'] as const) {
			expect(names[language]).to.be.a('string').and.not.empty;
		}
		expect(getVehicleStatusMetadata('fuelRange').name.en).to.equal('Fossil fuel range');
		expect(getVehicleStatusMetadata('speed').name.en).to.equal('Speed');
		expect(getVehicleStatusMetadata('wheelTyreMonitorStatus').name.en).to.equal('Wheel tyre monitor status');
	});

	it('localizes every status field present in the exported vehicle data', () => {
		const exportedFields = [
			'clstrDspdFuelLvlSgmt',
			'currentJourneyId',
			'extendedData1',
			'extendedData2',
			'frontLeftSeatHeatLevel',
			'frontRightSeatHeatLevel',
			'gpsAltitude',
			'gpsHdop',
			'gpsHeading',
			'gpsLatitude',
			'gpsLongitude',
			'gpsSatellites',
			'lastKeySeen',
			'mainBeamStatus',
			'powerMode',
			'rmtHtdRrWndSt',
			'steeringWheelHeatFailureReason',
			'statusTime',
		];
		const languages = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'] as const;

		for (const key of exportedFields) {
			const name = getVehicleStatusMetadata(key).name;
			for (const language of languages) {
				expect(name[language], `${key} (${language})`).to.be.a('string').and.not.empty;
				expect(name[language], `${key} (${language})`).not.to.equal(key);
			}
		}
		for (const language of languages) {
			expect(getVehicleStatusMetadata('unknownFutureField').name[language]).to.equal('unknownFutureField');
		}
	});

	it('excludes the selected vehicle and charging datapoints', () => {
		expect(excludedVehicleStatusFields).to.deep.equal([
			'steeringWheelHeatFailureReason',
			'canBusActive',
			'extendedData2',
			'extendedData1',
			'vehElecRngDsp',
			'gpsHdop',
			'lastKeySeen',
		]);
		expect(excludedChargingSessionFields).to.deep.equal([
			'bmsAdpPubChrgSttnDspCmd',
			'bmsAltngChrgCrntDspCmd',
			'bmsChrgCtrlDspCmd',
			'bmsChrgOptnCrntReq',
			'bmsChrgOptnCrntReqV',
			'bmsChrgOtptCrntReqV',
			'bmsChrgSpRsn',
			'bmsDsChrgSpRsn',
			'bmsPTCHeatReqDspCmd',
			'bmsPTCHeatResp',
			'clstrElecRngToEPT',
			'chrngAddedElecRngV',
			'disChrgngRmnngTime',
			'disChrgngRmnngTimeV',
			'imcuChrgngEstdElecRng',
			'imcuDschrgngEstdElecRng',
			'imcuChrgngEstdElecRngV',
			'imcuDschrgngEstdElecRngV',
			'imcuVehElecRngV',
		]);
		expect(excludedChargingStatisticsFields).to.deep.equal(['fuelRangeElec', 'mileage']);
	});
});
