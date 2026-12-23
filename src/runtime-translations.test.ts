import { expect } from 'chai';
import { getChargingFieldName, getPollingModeStates, getRuntimeName, supportedLanguages } from './runtime-translations';
import type { VehicleStatusGroup } from './status-metadata';

describe('runtime command translations', () => {
	it('provides localized labels for every runtime polling mode', () => {
		const modes = [
			'standard',
			'powerSaving',
			'powerSavingLevel1',
			'powerSavingLevel2',
			'powerSavingLevel3',
			'powerSavingLevel4',
			'powerSavingLevel5',
		] as const;
		for (const language of supportedLanguages) {
			const states = getPollingModeStates(language);
			expect(Object.keys(states)).to.deep.equal(modes);
			for (const mode of modes) {
				expect(states[mode], `${mode} (${language})`).to.be.a('string').and.not.empty;
				expect(states[mode], `${mode} (${language})`).not.to.equal(mode);
			}
		}
		expect(getPollingModeStates('de')).to.include({
			standard: 'Standard',
			powerSaving: 'Erweitert (manuell)',
			powerSavingLevel1: 'Stufe 1',
			powerSavingLevel5: 'Stufe 5',
		});
	});

	it('provides separate translation keys for status and command groups', () => {
		const statusGroups: VehicleStatusGroup[] = [
			'driving',
			'access',
			'climate',
			'tires',
			'lighting',
			'energy',
			'general',
		];
		const commandGroups = ['access', 'climate', 'heating', 'charging', 'schedules', 'vehicle'];

		for (const group of statusGroups) {
			expect(getRuntimeName(group), `status group ${group}`).to.be.an('object');
		}
		for (const group of commandGroups) {
			expect(getRuntimeName(`commandGroup_${group}`), `command group ${group}`).to.be.an('object');
		}
	});

	it('provides localized labels for every exposed command and action', () => {
		const commandIds = [
			'info',
			'backend',
			'connection',
			'lastError',
			'refresh',
			'commands',
			'lastCommand',
			'lastCommandSucceeded',
			'commandFeedbackInProgress',
			'commandFeedbackApiConfirmed',
			'commandFeedbackFailed',
			'commandFeedbackInterrupted',
			'commandGroup_access',
			'commandGroup_climate',
			'commandGroup_heating',
			'commandGroup_charging',
			'chargingManagement',
			'chargeStatus',
			'commandGroup_schedules',
			'commandGroup_vehicle',
			'vehicle',
			'currentStatus',
			'liveStatus',
			'cachedStatus',
			'statusSource',
			'statusSourceTimestamp',
			'driving',
			'access',
			'climate',
			'tires',
			'lighting',
			'energy',
			'general',
			'brandName',
			'modelName',
			'series',
			'modelYear',
			'colorName',
			'isCurrentVehicle',
			'isSubaccount',
			'vin',
			'climateTemperature',
			'chargeTargetSoc',
			'chargingCurrentLimit',
			'chargingScheduleStart',
			'chargingScheduleEnd',
			'chargingScheduleMode',
			'batteryHeatingScheduleEnabled',
			'batteryHeatingScheduleStart',
			'driverSeatHeatLevel',
			'passengerSeatHeatLevel',
			'driverSeatHeatOff',
			'driverSeatHeatLow',
			'driverSeatHeatMedium',
			'driverSeatHeatHigh',
			'passengerSeatHeatOff',
			'passengerSeatHeatLow',
			'passengerSeatHeatMedium',
			'passengerSeatHeatHigh',
			'lock',
			'unlock',
			'openBoot',
			'closeBoot',
			'ventilateWindows',
			'openWindows',
			'closeWindows',
			'windowControlEnabled',
			'powerTailgateEnabled',
			'ventilationRequested',
			'tyrePressureLowThreshold',
			'tyrePressureLow',
			'tyrePressureLowWheels',
			'climateStart',
			'climateStop',
			'frontDefrost',
			'rearWindowHeatStart',
			'rearWindowHeatStop',
			'batteryHeatStart',
			'batteryHeatStop',
			'chargingStart',
			'chargingStop',
			'chargingPortLock',
			'chargingPortUnlock',
			'findMyCar',
			'climateTemperatureApply',
			'chargingSettingsApply',
			'chargingScheduleApply',
			'batteryHeatingScheduleApply',
		];

		for (const id of commandIds) {
			const name = getRuntimeName(id);
			for (const language of supportedLanguages) {
				expect(name[language], `${id} (${language})`).to.be.a('string').and.not.empty;
				expect(name[language], `${id} (${language})`).not.to.equal(id);
			}
		}
	});

	it('uses distinct names for the charging session and charging statistics groups', () => {
		expect(getRuntimeName('chargingManagement').de).to.equal('Ladevorgang');
		expect(getRuntimeName('chargingManagement').en).to.equal('Charging session');
		expect(getRuntimeName('chargeStatus').de).to.equal('Ladestatistik');
		expect(getRuntimeName('chargeStatus').en).to.equal('Charging statistics');
		expect(getRuntimeName('commandGroup_access')['zh-cn']).to.equal('访问');
	});

	it('provides display names for charging API datapoints', () => {
		const fields = [
			'bmsAdpPubChrgSttnDspCmd',
			'bmsAltngChrgCrntDspCmd',
			'bmsChrgCtrlDspCmd',
			'bmsChrgOtptCrntReq',
			'bmsChrgOtptCrntReqV',
			'bmsChrgSpRsn',
			'bmsChrgSts',
			'bmsDsChrgSpRsn',
			'bmsEstdElecRng',
			'bmsOnBdChrgTrgtSOCDspCmd',
			'bmsPTCHeatReqDspCmd',
			'bmsPTCHeatResp',
			'bmsPackCrnt',
			'bmsPackCrntV',
			'bmsPackSOCDsp',
			'bmsPackVol',
			'bmsReserCtrlDspCmd',
			'bmsReserSpHourDspCmd',
			'bmsReserSpMintueDspCmd',
			'bmsReserStHourDspCmd',
			'bmsReserStMintueDspCmd',
			'ccuEleccLckCtrlDspCmd',
			'ccuOffBdChrgrPlugOn',
			'ccuOnbdChrgrPlugOn',
			'chrgngAddedElecRng',
			'chrgngAddedElecRngV',
			'chrgngDoorOpenCnd',
			'chrgngDoorPosSts',
			'chrgngRmnngTime',
			'chrgngRmnngTimeV',
			'chrgngSpdngTime',
			'chrgngSpdngTimeV',
			'clstrElecRngToEPT',
			'disChrgngRmnngTime',
			'disChrgngRmnngTimeV',
			'imcuChrgngEstdElecRng',
			'imcuChrgngEstdElecRngV',
			'imcuDschrgngEstdElecRng',
			'imcuDschrgngEstdElecRngV',
			'imcuVehElecRng',
			'imcuVehElecRngV',
			'onBdChrgrAltrCrntInptCrnt',
			'onBdChrgrAltrCrntInptVol',
			'chargingDuration',
			'chargingGunState',
			'chargingType',
			'endTime',
			'lastChargeEndingPower',
			'batteryAvailableEnergy',
			'stateOfCharge',
			'stateOfChargeSource',
			'stateOfChargeUpdatedAt',
			'stateOfChargeStale',
			'bmsPackSOCDspRaw',
			'bmsPackCrntRaw',
			'bmsPackVolRaw',
			'fuelRangeElec',
			'mileage',
			'mileageOfDay',
			'mileageSinceLastCharge',
			'powerUsageOfDay',
			'powerUsageSinceLastCharge',
			'realtimePower',
			'startTime',
			'totalBatteryCapacity',
			'totalBatteryCapacityRaw',
			'batteryCapacityOverride',
			'batteryCapacityGrossOverride',
			'batteryCapacityNetOverride',
			'batteryCapacityGross',
			'batteryCapacityNet',
			'batteryCapacityGrossSource',
			'batteryCapacityNetSource',
			'batteryCapacityProfileCandidates',
			'batteryCapacityOverrideError',
			'batteryCapacityOverridesCommit',
			'batteryCapacitySource',
			'workingCurrent',
			'workingVoltage',
		];
		for (const field of fields) {
			const name = getChargingFieldName(field);
			for (const language of supportedLanguages) {
				expect(name[language], `${field} (${language})`).to.be.a('string').and.not.empty;
				expect(name[language], `${field} (${language})`).not.to.equal(field);
			}
		}
	});

	it('rejects missing translation keys instead of showing an unrelated label', () => {
		expect(() => getRuntimeName('unknownCommand')).to.throw('Missing runtime translation: unknownCommand');
	});

	it('labels realtimePower as current DC battery charging power in every supported language', () => {
		expect(getChargingFieldName('realtimePower')).to.deep.equal({
			en: 'Current charging power (battery, DC)',
			de: 'Aktuelle Ladeleistung (Batterie, DC)',
			ru: 'Текущая мощность зарядки (аккумулятор, постоянный ток)',
			pt: 'Potência de carregamento atual (bateria, CC)',
			nl: 'Actueel laadvermogen (accu, DC)',
			fr: 'Puissance de recharge actuelle (batterie, CC)',
			it: 'Potenza di ricarica attuale (batteria, CC)',
			es: 'Potencia de carga actual (batería, CC)',
			pl: 'Aktualna moc ładowania (akumulator, DC)',
			uk: 'Поточна потужність заряджання (акумулятор, постійний струм)',
			'zh-cn': '当前充电功率（电池，直流）',
		});
	});
});
