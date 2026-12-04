/** ioBroker metadata for one vehicle status value. */
import { resolveStateOfCharge } from './state-of-charge';

/** Metadata for the ioBroker state created from a vehicle status value. */
export interface VehicleStatusMetadata {
	/** State value type. */
	type: 'number' | 'boolean';
	/** Semantic ioBroker state role. */
	role: string;
	/** Localized state name. */
	name: LocalizedStatusName;
	/** Physical unit, when known. */
	unit?: string;
}

/** ioBroker metadata and optional scaling for one SAIC charging field. */
export interface ChargingFieldMetadata {
	/** State value type. */
	type: 'number' | 'boolean';
	/** Semantic ioBroker state role. */
	role: string;
	/** Physical unit, when known. */
	unit?: string;
	/** Multiplier applied to the raw SAIC value. */
	factor?: number;
	/** Additive adjustment applied after scaling. */
	offset?: number;
	/** Decimal places retained after scaling. */
	precision?: number;
}

type LocalizedStatusName = {
	en: string;
	de: string;
	ru: string;
	pt: string;
	nl: string;
	fr: string;
	it: string;
	es: string;
	pl: string;
	uk: string;
	'zh-cn': string;
};

export type VehicleStatusGroup = 'driving' | 'access' | 'climate' | 'tires' | 'lighting' | 'energy' | 'general';
export const excludedVehicleStatusFields = [
	'steeringWheelHeatFailureReason',
	'canBusActive',
	'extendedData2',
	'extendedData1',
	'vehElecRngDsp',
	'gpsHdop',
	'lastKeySeen',
] as const;

export const excludedChargingSessionFields = [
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
] as const;

export const excludedChargingStatisticsFields = ['fuelRangeElec', 'mileage'] as const;

/**
 * Index existing status state IDs by case-insensitive field name.
 *
 * @param stateIds Existing instance-relative status state IDs.
 * @param channelId The status channel containing the state IDs.
 */
export function indexVehicleStatusFieldIds(stateIds: Iterable<string>, channelId: string): Map<string, string> {
	const prefix = `${channelId}.`;
	const result = new Map<string, string>();
	for (const stateId of stateIds) {
		if (!stateId.startsWith(prefix)) {
			continue;
		}
		const parts = stateId.slice(prefix.length).split('.');
		if (parts.length !== 2) {
			continue;
		}
		const key = parts[1].toLowerCase();
		const existing = result.get(key);
		if (existing === undefined || stateId < existing) {
			result.set(key, stateId);
		}
	}
	return result;
}

/**
 * Resolve a field to its existing ID, or cache a new ID using the API's first-seen casing.
 *
 * @param fieldIds Case-insensitive map of existing status field IDs.
 * @param channelId The status channel containing the state.
 * @param group The fallback functional group for new fields.
 * @param field The API field name.
 */
export function resolveVehicleStatusFieldId(
	fieldIds: Map<string, string>,
	channelId: string,
	group: VehicleStatusGroup,
	field: string,
): string {
	const key = field.toLowerCase();
	let stateId = fieldIds.get(key);
	if (stateId === undefined) {
		stateId = `${channelId}.${group}.${field}`;
		fieldIds.set(key, stateId);
	}
	return stateId;
}

/**
 * Map confirmed SAIC charging fields to writable adapter setting values.
 *
 * @param fields Raw charging management fields returned by SAIC.
 */
export function getChargingSettingFeedback(
	fields: Record<string, number | string | undefined>,
): Record<string, number | string> {
	const feedback: Record<string, number | string> = {};
	const currentLimit = fields.bmsAltngChrgCrntDspCmd;
	const scheduleMode = fields.bmsReserCtrlDspCmd;
	if (typeof currentLimit === 'number' && Number.isInteger(currentLimit) && currentLimit >= 1 && currentLimit <= 4) {
		feedback.chargingCurrentLimit = currentLimit;
	}
	if (typeof scheduleMode === 'number' && Number.isInteger(scheduleMode) && [1, 2, 3].includes(scheduleMode)) {
		feedback.chargingScheduleMode = scheduleMode;
	}
	const scheduleStart = getTimeValue(fields.bmsReserStHourDspCmd, fields.bmsReserStMintueDspCmd);
	const scheduleEnd = getTimeValue(fields.bmsReserSpHourDspCmd, fields.bmsReserSpMintueDspCmd);
	if (scheduleStart !== undefined) {
		feedback.chargingScheduleStart = scheduleStart;
	}
	if (scheduleEnd !== undefined) {
		feedback.chargingScheduleEnd = scheduleEnd;
	}
	const targetSoc = fields.bmsOnBdChrgTrgtSOCDspCmd;
	if (typeof targetSoc === 'number' && Number.isInteger(targetSoc) && targetSoc >= 1 && targetSoc <= 7) {
		feedback.chargeTargetSoc = (targetSoc + 3) * 10;
	}
	return feedback;
}

/**
 * Determine whether cloud feedback may update a local setting state.
 *
 * @param state Current adapter state.
 * @param hasPendingEdit Whether a saved local edit is waiting for Apply.
 */
export function shouldApplySettingFeedback(state: ioBroker.State | null | undefined, hasPendingEdit: boolean): boolean {
	return !hasPendingEdit && (!state || state.ack);
}

function getTimeValue(hour: number | string | undefined, minute: number | string | undefined): string | undefined {
	if (typeof hour !== 'number' || typeof minute !== 'number') {
		return undefined;
	}
	if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
		return undefined;
	}
	return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Return the functional channel for a vehicle status field.
 *
 * @param key SAIC vehicle status field name.
 */
export function getVehicleStatusGroup(key: string): VehicleStatusGroup {
	if (['currentJourneyDistance', 'engineStatus', 'handBrake', 'mileage', 'speed'].includes(key)) {
		return 'driving';
	}
	if (/Door|Window|bonnetStatus|bootStatus|lockStatus/.test(key)) {
		return 'access';
	}
	if (/Temperature|Climate|SeatHeat|steeringHeat|steeringWheelHeat/.test(key)) {
		return 'climate';
	}
	if (/Tyre|wheelTyre/.test(key)) {
		return 'tires';
	}
	if (/Beam|Light/.test(key)) {
		return 'lighting';
	}
	if (
		key === 'extendedData1' ||
		/battery|Battery|fuel|Fuel|Range|range|Soc|SOC|Charging|charging|ElecRng|elecRng/i.test(key)
	) {
		return 'energy';
	}
	return 'general';
}

const statusNames: Record<string, LocalizedStatusName> = {
	extendedData1: {
		en: 'Battery state of charge',
		de: 'Batterie-Ladezustand',
		ru: 'Уровень заряда батареи',
		pt: 'Nível de carga da bateria',
		nl: 'Batterijlading',
		fr: 'Niveau de charge de la batterie',
		it: 'Livello di carica della batteria',
		es: 'Nivel de carga de la batería',
		pl: 'Poziom naładowania baterii',
		uk: 'Рівень заряду батареї',
		'zh-cn': '电池电量',
	},
	gpsLatitude: {
		en: 'GPS latitude',
		de: 'GPS-Breitengrad',
		ru: 'Широта GPS',
		pt: 'Latitude GPS',
		nl: 'GPS-breedtegraad',
		fr: 'Latitude GPS',
		it: 'Latitudine GPS',
		es: 'Latitud GPS',
		pl: 'Szerokość geograficzna GPS',
		uk: 'Широта GPS',
		'zh-cn': 'GPS 纬度',
	},
	gpsLongitude: {
		en: 'GPS longitude',
		de: 'GPS-Längengrad',
		ru: 'Долгота GPS',
		pt: 'Longitude GPS',
		nl: 'GPS-lengtegraad',
		fr: 'Longitude GPS',
		it: 'Longitudine GPS',
		es: 'Longitud GPS',
		pl: 'Długość geograficzna GPS',
		uk: 'Довгота GPS',
		'zh-cn': 'GPS 经度',
	},
	batteryVoltage: {
		en: 'Auxiliary battery voltage',
		de: 'Spannung der 12-V-Batterie',
		ru: 'Напряжение вспомогательной батареи',
		pt: 'Tensão da bateria auxiliar',
		nl: 'Spanning van de hulpaccu',
		fr: 'Tension de la batterie auxiliaire',
		it: 'Tensione della batteria ausiliaria',
		es: 'Voltaje de la batería auxiliar',
		pl: 'Napięcie akumulatora pomocniczego',
		uk: 'Напруга допоміжної батареї',
		'zh-cn': '辅助电池电压',
	},
	bonnetStatus: {
		en: 'Bonnet',
		de: 'Motorhaube',
		ru: 'Капот',
		pt: 'Capô',
		nl: 'Motorkap',
		fr: 'Capot',
		it: 'Cofano',
		es: 'Capó',
		pl: 'Maska',
		uk: 'Капот',
		'zh-cn': '引擎盖',
	},
	bootStatus: {
		en: 'Boot',
		de: 'Kofferraum',
		ru: 'Багажник',
		pt: 'Porta-malas',
		nl: 'Kofferbak',
		fr: 'Coffre',
		it: 'Bagagliaio',
		es: 'Maletero',
		pl: 'Bagażnik',
		uk: 'Багажник',
		'zh-cn': '后备箱',
	},
	canBusActive: {
		en: 'CAN bus active',
		de: 'CAN-Bus aktiv',
		ru: 'Шина CAN активна',
		pt: 'Barramento CAN ativo',
		nl: 'CAN-bus actief',
		fr: 'Bus CAN actif',
		it: 'Bus CAN attivo',
		es: 'Bus CAN activo',
		pl: 'Magistrala CAN aktywna',
		uk: 'Шина CAN активна',
		'zh-cn': 'CAN 总线已激活',
	},
	Charging_Port_Lock_Set_Off: {
		en: 'Charging port lock set off',
		de: 'Ladeanschluss entriegelt',
		ru: 'Блокировка зарядного порта отключена',
		pt: 'Bloqueio da porta de carregamento desativado',
		nl: 'Laadpoortvergrendeling uitgeschakeld',
		fr: 'Verrouillage du port de recharge désactivé',
		it: 'Blocco della presa di ricarica disattivato',
		es: 'Bloqueo del puerto de carga desactivado',
		pl: 'Blokada portu ładowania wyłączona',
		uk: 'Блокування зарядного порту вимкнено',
		'zh-cn': '充电口锁已关闭',
	},
	currentJourneyDistance: {
		en: 'Current journey distance',
		de: 'Strecke der aktuellen Fahrt',
		ru: 'Расстояние текущей поездки',
		pt: 'Distância da viagem atual',
		nl: 'Afstand van huidige rit',
		fr: 'Distance du trajet actuel',
		it: 'Distanza del viaggio attuale',
		es: 'Distancia del viaje actual',
		pl: 'Dystans bieżącej podróży',
		uk: 'Відстань поточної поїздки',
		'zh-cn': '当前行驶里程',
	},
	dippedBeamStatus: {
		en: 'Dipped beam',
		de: 'Abblendlicht',
		ru: 'Ближний свет',
		pt: 'Farol baixo',
		nl: 'Dimlicht',
		fr: 'Feux de croisement',
		it: 'Anabbaglianti',
		es: 'Luces de cruce',
		pl: 'Światła mijania',
		uk: 'Ближнє світло',
		'zh-cn': '近光灯',
	},
	driverDoor: {
		en: 'Door driver',
		de: 'Fahrertür',
		ru: 'Дверь водителя',
		pt: 'Porta do motorista',
		nl: 'Bestuurdersdeur',
		fr: 'Porte conducteur',
		it: 'Porta del conducente',
		es: 'Puerta del conductor',
		pl: 'Drzwi kierowcy',
		uk: 'Двері водія',
		'zh-cn': '驾驶员车门',
	},
	driverWindow: {
		en: 'Window driver',
		de: 'Fahrerfenster',
		ru: 'Окно водителя',
		pt: 'Janela do motorista',
		nl: 'Bestuurdersraam',
		fr: 'Vitre conducteur',
		it: 'Finestrino del conducente',
		es: 'Ventana del conductor',
		pl: 'Szyba kierowcy',
		uk: 'Вікно водія',
		'zh-cn': '驾驶员车窗',
	},
	engineStatus: {
		en: 'Engine running',
		de: 'Motor läuft',
		ru: 'Двигатель работает',
		pt: 'Motor ligado',
		nl: 'Motor draait',
		fr: 'Moteur en marche',
		it: 'Motore acceso',
		es: 'Motor en marcha',
		pl: 'Silnik pracuje',
		uk: 'Двигун працює',
		'zh-cn': '发动机运行中',
	},
	exteriorTemperature: {
		en: 'Exterior temperature',
		de: 'Außentemperatur',
		ru: 'Температура снаружи',
		pt: 'Temperatura externa',
		nl: 'Buitentemperatuur',
		fr: 'Température extérieure',
		it: 'Temperatura esterna',
		es: 'Temperatura exterior',
		pl: 'Temperatura zewnętrzna',
		uk: 'Зовнішня температура',
		'zh-cn': '车外温度',
	},
	frontLeftTyrePressure: {
		en: 'Tyre pressure front left',
		de: 'Reifendruck vorne links',
		ru: 'Давление в шине спереди слева',
		pt: 'Pressão do pneu dianteiro esquerdo',
		nl: 'Bandenspanning linksvoor',
		fr: 'Pression du pneu avant gauche',
		it: 'Pressione pneumatico anteriore sinistro',
		es: 'Presión del neumático delantero izquierdo',
		pl: 'Ciśnienie w lewej przedniej oponie',
		uk: 'Тиск у шині спереду ліворуч',
		'zh-cn': '左前轮胎压',
	},
	frontRightTyrePressure: {
		en: 'Tyre pressure front right',
		de: 'Reifendruck vorne rechts',
		ru: 'Давление в шине спереди справа',
		pt: 'Pressão do pneu dianteiro direito',
		nl: 'Bandenspanning rechtsvoor',
		fr: 'Pression du pneu avant droit',
		it: 'Pressione pneumatico anteriore destro',
		es: 'Presión del neumático delantero derecho',
		pl: 'Ciśnienie w prawej przedniej oponie',
		uk: 'Тиск у шині спереду праворуч',
		'zh-cn': '右前轮胎压',
	},
	fuelLevelPrc: {
		en: 'Fossil fuel level',
		de: 'Kraftstoffstand',
		ru: 'Уровень топлива',
		pt: 'Nível de combustível',
		nl: 'Brandstofniveau',
		fr: 'Niveau de carburant',
		it: 'Livello carburante',
		es: 'Nivel de combustible',
		pl: 'Poziom paliwa',
		uk: 'Рівень пального',
		'zh-cn': '燃油液位',
	},
	fuelRange: {
		en: 'Fossil fuel range',
		de: 'Kraftstoffreichweite',
		ru: 'Запас хода на топливе',
		pt: 'Autonomia com combustível',
		nl: 'Actieradius op brandstof',
		fr: 'Autonomie au carburant',
		it: 'Autonomia a carburante',
		es: 'Autonomía con combustible',
		pl: 'Zasięg na paliwie',
		uk: 'Запас ходу на пальному',
		'zh-cn': '燃油续航里程',
	},
	fuelRangeElec: {
		en: 'Electric range',
		de: 'Elektrische Reichweite',
		ru: 'Запас хода на электротяге',
		pt: 'Autonomia elétrica',
		nl: 'Elektrische actieradius',
		fr: 'Autonomie électrique',
		it: 'Autonomia elettrica',
		es: 'Autonomía eléctrica',
		pl: 'Zasięg elektryczny',
		uk: 'Запас ходу на електротязі',
		'zh-cn': '纯电续航里程',
	},
	handBrake: {
		en: 'Handbrake',
		de: 'Handbremse',
		ru: 'Стояночный тормоз',
		pt: 'Freio de mão',
		nl: 'Handrem',
		fr: 'Frein à main',
		it: 'Freno a mano',
		es: 'Freno de mano',
		pl: 'Hamulec ręczny',
		uk: 'Стоянкове гальмо',
		'zh-cn': '手刹',
	},
	interiorTemperature: {
		en: 'Interior temperature',
		de: 'Innenraumtemperatur',
		ru: 'Температура в салоне',
		pt: 'Temperatura interna',
		nl: 'Binnentemperatuur',
		fr: 'Température intérieure',
		it: 'Temperatura interna',
		es: 'Temperatura interior',
		pl: 'Temperatura wewnątrz',
		uk: 'Температура в салоні',
		'zh-cn': '车内温度',
	},
	lockStatus: {
		en: 'Doors locked',
		de: 'Türen verriegelt',
		ru: 'Двери заперты',
		pt: 'Portas trancadas',
		nl: 'Deuren vergrendeld',
		fr: 'Portes verrouillées',
		it: 'Porte bloccate',
		es: 'Puertas bloqueadas',
		pl: 'Drzwi zablokowane',
		uk: 'Двері замкнені',
		'zh-cn': '车门已锁',
	},
	mileage: {
		en: 'Mileage',
		de: 'Kilometerstand',
		ru: 'Пробег',
		pt: 'Quilometragem',
		nl: 'Kilometerstand',
		fr: 'Kilométrage',
		it: 'Chilometraggio',
		es: 'Kilometraje',
		pl: 'Przebieg',
		uk: 'Пробіг',
		'zh-cn': '里程',
	},
	onlineStatus: {
		en: 'Online status',
		de: 'Online-Status',
		ru: 'Сетевой статус',
		pt: 'Status online',
		nl: 'Onlinestatus',
		fr: 'Statut en ligne',
		it: 'Stato online',
		es: 'Estado en línea',
		pl: 'Status online',
		uk: 'Мережевий статус',
		'zh-cn': '在线状态',
	},
	passengerDoor: {
		en: 'Door passenger',
		de: 'Beifahrertür',
		ru: 'Дверь пассажира',
		pt: 'Porta do passageiro',
		nl: 'Passagiersdeur',
		fr: 'Porte passager',
		it: 'Porta del passeggero',
		es: 'Puerta del pasajero',
		pl: 'Drzwi pasażera',
		uk: 'Двері пасажира',
		'zh-cn': '乘客车门',
	},
	passengerWindow: {
		en: 'Window passenger',
		de: 'Beifahrerfenster',
		ru: 'Окно пассажира',
		pt: 'Janela do passageiro',
		nl: 'Passagiersraam',
		fr: 'Vitre passager',
		it: 'Finestrino del passeggero',
		es: 'Ventana del pasajero',
		pl: 'Szyba pasażera',
		uk: 'Вікно пасажира',
		'zh-cn': '乘客车窗',
	},
	rearLeftDoor: {
		en: 'Door rear left',
		de: 'Hintere Tür links',
		ru: 'Задняя левая дверь',
		pt: 'Porta traseira esquerda',
		nl: 'Linker achterportier',
		fr: 'Porte arrière gauche',
		it: 'Porta posteriore sinistra',
		es: 'Puerta trasera izquierda',
		pl: 'Lewe tylne drzwi',
		uk: 'Задні ліві двері',
		'zh-cn': '左后车门',
	},
	rearLeftTyrePressure: {
		en: 'Tyre pressure rear left',
		de: 'Reifendruck hinten links',
		ru: 'Давление в шине сзади слева',
		pt: 'Pressão do pneu traseiro esquerdo',
		nl: 'Bandenspanning linksachter',
		fr: 'Pression du pneu arrière gauche',
		it: 'Pressione pneumatico posteriore sinistro',
		es: 'Presión del neumático trasero izquierdo',
		pl: 'Ciśnienie w lewej tylnej oponie',
		uk: 'Тиск у шині ззаду ліворуч',
		'zh-cn': '左后轮胎压',
	},
	rearLeftWindow: {
		en: 'Window rear left',
		de: 'Hinteres Fenster links',
		ru: 'Заднее левое окно',
		pt: 'Janela traseira esquerda',
		nl: 'Linker achterraam',
		fr: 'Vitre arrière gauche',
		it: 'Finestrino posteriore sinistro',
		es: 'Ventana trasera izquierda',
		pl: 'Lewa tylna szyba',
		uk: 'Заднє ліве вікно',
		'zh-cn': '左后车窗',
	},
	rearRightDoor: {
		en: 'Door rear right',
		de: 'Hintere Tür rechts',
		ru: 'Задняя правая дверь',
		pt: 'Porta traseira direita',
		nl: 'Rechter achterportier',
		fr: 'Porte arrière droite',
		it: 'Porta posteriore destra',
		es: 'Puerta trasera derecha',
		pl: 'Prawe tylne drzwi',
		uk: 'Задні праві двері',
		'zh-cn': '右后车门',
	},
	rearRightTyrePressure: {
		en: 'Tyre pressure rear right',
		de: 'Reifendruck hinten rechts',
		ru: 'Давление в шине сзади справа',
		pt: 'Pressão do pneu traseiro direito',
		nl: 'Bandenspanning rechtsachter',
		fr: 'Pression du pneu arrière droit',
		it: 'Pressione pneumatico posteriore destro',
		es: 'Presión del neumático trasero derecho',
		pl: 'Ciśnienie w prawej tylnej oponie',
		uk: 'Тиск у шині ззаду праворуч',
		'zh-cn': '右后轮胎压',
	},
	rearRightWindow: {
		en: 'Window rear right',
		de: 'Hinteres Fenster rechts',
		ru: 'Заднее правое окно',
		pt: 'Janela traseira direita',
		nl: 'Rechter achterraam',
		fr: 'Vitre arrière droite',
		it: 'Finestrino posteriore destro',
		es: 'Ventana trasera derecha',
		pl: 'Prawa tylna szyba',
		uk: 'Заднє праве вікно',
		'zh-cn': '右后车窗',
	},
	remoteClimateStatus: {
		en: 'Remote climate state',
		de: 'Klimatisierung per Fernsteuerung',
		ru: 'Состояние дистанционного климат-контроля',
		pt: 'Estado do climatizador remoto',
		nl: 'Status klimaatregeling op afstand',
		fr: 'État de la climatisation à distance',
		it: 'Stato climatizzazione remota',
		es: 'Estado de la climatización remota',
		pl: 'Stan zdalnej klimatyzacji',
		uk: 'Стан дистанційного клімат-контролю',
		'zh-cn': '远程空调状态',
	},
	secondRowLeftSeatHeatLevel: {
		en: 'Heated seat rear left',
		de: 'Sitzheizung hinten links',
		ru: 'Обогрев заднего левого сиденья',
		pt: 'Aquecimento do banco traseiro esquerdo',
		nl: 'Stoelverwarming linksachter',
		fr: 'Siège arrière gauche chauffant',
		it: 'Riscaldamento sedile posteriore sinistro',
		es: 'Calefacción del asiento trasero izquierdo',
		pl: 'Ogrzewanie lewego tylnego siedzenia',
		uk: 'Обігрів заднього лівого сидіння',
		'zh-cn': '左后座椅加热',
	},
	secondRowRightSeatHeatLevel: {
		en: 'Heated seat rear right',
		de: 'Sitzheizung hinten rechts',
		ru: 'Обогрев заднего правого сиденья',
		pt: 'Aquecimento do banco traseiro direito',
		nl: 'Stoelverwarming rechtsachter',
		fr: 'Siège arrière droit chauffant',
		it: 'Riscaldamento sedile posteriore destro',
		es: 'Calefacción del asiento trasero derecho',
		pl: 'Ogrzewanie prawego tylnego siedzenia',
		uk: 'Обігрів заднього правого сидіння',
		'zh-cn': '右后座椅加热',
	},
	sideLightStatus: {
		en: 'Side light',
		de: 'Standlicht',
		ru: 'Габаритные огни',
		pt: 'Luz de posição',
		nl: 'Stadslicht',
		fr: 'Feux de position',
		it: 'Luci di posizione',
		es: 'Luz de posición',
		pl: 'Światła pozycyjne',
		uk: 'Габаритні вогні',
		'zh-cn': '示宽灯',
	},
	steeringHeatLevel: {
		en: 'Steering wheel heating',
		de: 'Lenkradheizung',
		ru: 'Обогрев рулевого колеса',
		pt: 'Aquecimento do volante',
		nl: 'Stuurwielverwarming',
		fr: 'Chauffage du volant',
		it: 'Riscaldamento del volante',
		es: 'Calefacción del volante',
		pl: 'Podgrzewanie kierownicy',
		uk: 'Обігрів керма',
		'zh-cn': '方向盘加热',
	},
	speed: {
		en: 'Speed',
		de: 'Geschwindigkeit',
		ru: 'Скорость',
		pt: 'Velocidade',
		nl: 'Snelheid',
		fr: 'Vitesse',
		it: 'Velocità',
		es: 'Velocidad',
		pl: 'Prędkość',
		uk: 'Швидкість',
		'zh-cn': '车速',
	},
	vehicleAlarmStatus: {
		en: 'Vehicle alarm status',
		de: 'Fahrzeugalarmstatus',
		ru: 'Состояние сигнализации автомобиля',
		pt: 'Estado do alarme do veículo',
		nl: 'Voertuigalarmstatus',
		fr: "État de l'alarme du véhicule",
		it: "Stato dell'allarme del veicolo",
		es: 'Estado de la alarma del vehículo',
		pl: 'Stan alarmu pojazdu',
		uk: 'Стан сигналізації автомобіля',
		'zh-cn': '车辆警报状态',
	},
	wheelTyreMonitorStatus: {
		en: 'Wheel tyre monitor status',
		de: 'Reifendruckkontrollsystem',
		ru: 'Состояние контроля давления в шинах',
		pt: 'Estado do monitor de pneus',
		nl: 'Bandenspanningscontrolesysteem',
		fr: 'État du contrôle de pression des pneus',
		it: 'Stato del monitoraggio pneumatici',
		es: 'Estado del monitor de neumáticos',
		pl: 'Stan monitorowania ciśnienia w oponach',
		uk: 'Стан контролю тиску в шинах',
		'zh-cn': '轮胎监测状态',
	},
	statusTime: {
		en: 'Status time',
		de: 'Zeitstempel des Status',
		ru: 'Время получения статуса',
		pt: 'Horário do status',
		nl: 'Statustijd',
		fr: 'Heure du statut',
		it: 'Orario dello stato',
		es: 'Hora del estado',
		pl: 'Czas statusu',
		uk: 'Час отримання статусу',
		'zh-cn': '状态时间',
	},
	sunroofStatus: {
		en: 'Sun roof',
		de: 'Schiebedach',
		ru: 'Люк',
		pt: 'Teto solar',
		nl: 'Schuifdak',
		fr: 'Toit ouvrant',
		it: 'Tetto apribile',
		es: 'Techo solar',
		pl: 'Szyberdach',
		uk: 'Люк',
		'zh-cn': '天窗',
	},
	vehElecRngDsp: {
		en: 'Electric range display',
		de: 'Anzeige der elektrischen Reichweite',
		ru: 'Отображаемый запас хода на электротяге',
		pt: 'Autonomia elétrica exibida',
		nl: 'Weergave elektrische actieradius',
		fr: 'Autonomie électrique affichée',
		it: 'Autonomia elettrica visualizzata',
		es: 'Autonomía eléctrica mostrada',
		pl: 'Wyświetlany zasięg elektryczny',
		uk: 'Відображуваний запас ходу на електротязі',
		'zh-cn': '显示的电动续航里程',
	},
	clstrDspdFuelLvlSgmt: {
		en: 'Displayed fuel level segment',
		de: 'Angezeigtes Kraftstoffsegment',
		ru: 'Отображаемый сегмент уровня топлива',
		pt: 'Segmento exibido do nível de combustível',
		nl: 'Weergegeven brandstofniveausegment',
		fr: 'Segment affiché du niveau de carburant',
		it: 'Segmento visualizzato del livello carburante',
		es: 'Segmento mostrado del nivel de combustible',
		pl: 'Wyświetlany segment poziomu paliwa',
		uk: 'Відображуваний сегмент рівня пального',
		'zh-cn': '显示的燃油液位区段',
	},
	currentJourneyId: {
		en: 'Current journey ID',
		de: 'ID der aktuellen Fahrt',
		ru: 'Идентификатор текущей поездки',
		pt: 'ID da viagem atual',
		nl: 'ID van huidige rit',
		fr: 'Identifiant du trajet actuel',
		it: 'ID del viaggio attuale',
		es: 'ID del viaje actual',
		pl: 'Identyfikator bieżącej podróży',
		uk: 'Ідентифікатор поточної поїздки',
		'zh-cn': '当前行程 ID',
	},
	extendedData2: {
		en: 'Additional status data 2',
		de: 'Zusätzliche Statusdaten 2',
		ru: 'Дополнительные данные состояния 2',
		pt: 'Dados adicionais de status 2',
		nl: 'Aanvullende statusgegevens 2',
		fr: 'Données de statut supplémentaires 2',
		it: 'Dati di stato aggiuntivi 2',
		es: 'Datos de estado adicionales 2',
		pl: 'Dodatkowe dane statusu 2',
		uk: 'Додаткові дані стану 2',
		'zh-cn': '附加状态数据 2',
	},
	frontLeftSeatHeatLevel: {
		en: 'Heated seat front left',
		de: 'Sitzheizung vorne links',
		ru: 'Обогрев переднего левого сиденья',
		pt: 'Aquecimento do banco dianteiro esquerdo',
		nl: 'Stoelverwarming linksvoor',
		fr: 'Siège avant gauche chauffant',
		it: 'Riscaldamento sedile anteriore sinistro',
		es: 'Calefacción del asiento delantero izquierdo',
		pl: 'Ogrzewanie lewego przedniego siedzenia',
		uk: 'Обігрів переднього лівого сидіння',
		'zh-cn': '左前座椅加热',
	},
	frontRightSeatHeatLevel: {
		en: 'Heated seat front right',
		de: 'Sitzheizung vorne rechts',
		ru: 'Обогрев переднего правого сиденья',
		pt: 'Aquecimento do banco dianteiro direito',
		nl: 'Stoelverwarming rechtsvoor',
		fr: 'Siège avant droit chauffant',
		it: 'Riscaldamento sedile anteriore destro',
		es: 'Calefacción del asiento delantero derecho',
		pl: 'Ogrzewanie prawego przedniego siedzenia',
		uk: 'Обігрів переднього правого сидіння',
		'zh-cn': '右前座椅加热',
	},
	gpsAltitude: {
		en: 'GPS altitude',
		de: 'GPS-Höhe',
		ru: 'Высота GPS',
		pt: 'Altitude GPS',
		nl: 'GPS-hoogte',
		fr: 'Altitude GPS',
		it: 'Altitudine GPS',
		es: 'Altitud GPS',
		pl: 'Wysokość GPS',
		uk: 'Висота GPS',
		'zh-cn': 'GPS 海拔',
	},
	gpsHdop: {
		en: 'GPS horizontal accuracy (HDOP)',
		de: 'GPS-Horizontalgenauigkeit (HDOP)',
		ru: 'Горизонтальная точность GPS (HDOP)',
		pt: 'Precisão horizontal do GPS (HDOP)',
		nl: 'Horizontale GPS-nauwkeurigheid (HDOP)',
		fr: 'Précision horizontale GPS (HDOP)',
		it: 'Precisione orizzontale GPS (HDOP)',
		es: 'Precisión horizontal GPS (HDOP)',
		pl: 'Dokładność pozioma GPS (HDOP)',
		uk: 'Горизонтальна точність GPS (HDOP)',
		'zh-cn': 'GPS 水平精度 (HDOP)',
	},
	gpsHeading: {
		en: 'GPS heading',
		de: 'GPS-Kurs',
		ru: 'Направление GPS',
		pt: 'Direção GPS',
		nl: 'GPS-koers',
		fr: 'Cap GPS',
		it: 'Direzione GPS',
		es: 'Rumbo GPS',
		pl: 'Kierunek GPS',
		uk: 'Напрямок GPS',
		'zh-cn': 'GPS 航向',
	},
	gpsSatellites: {
		en: 'GPS satellites',
		de: 'GPS-Satelliten',
		ru: 'Спутники GPS',
		pt: 'Satélites GPS',
		nl: 'GPS-satellieten',
		fr: 'Satellites GPS',
		it: 'Satelliti GPS',
		es: 'Satélites GPS',
		pl: 'Satelity GPS',
		uk: 'Супутники GPS',
		'zh-cn': 'GPS 卫星数',
	},
	lastKeySeen: {
		en: 'Last key detected',
		de: 'Zuletzt erkannter Schlüssel',
		ru: 'Последний обнаруженный ключ',
		pt: 'Última chave detectada',
		nl: 'Laatst gedetecteerde sleutel',
		fr: 'Dernière clé détectée',
		it: 'Ultima chiave rilevata',
		es: 'Última llave detectada',
		pl: 'Ostatni wykryty kluczyk',
		uk: 'Останній виявлений ключ',
		'zh-cn': '最近检测到的钥匙',
	},
	mainBeamStatus: {
		en: 'Main beam',
		de: 'Fernlicht',
		ru: 'Дальний свет',
		pt: 'Farol alto',
		nl: 'Grootlicht',
		fr: 'Feux de route',
		it: 'Abbaglianti',
		es: 'Luces largas',
		pl: 'Światła drogowe',
		uk: 'Дальнє світло',
		'zh-cn': '远光灯',
	},
	powerMode: {
		en: 'Power mode',
		de: 'Betriebsmodus',
		ru: 'Режим питания',
		pt: 'Modo de energia',
		nl: 'Vermogensmodus',
		fr: 'Mode de puissance',
		it: 'Modalità di alimentazione',
		es: 'Modo de alimentación',
		pl: 'Tryb zasilania',
		uk: 'Режим живлення',
		'zh-cn': '电源模式',
	},
	rmtHtdRrWndSt: {
		en: 'Rear window heating',
		de: 'Heckscheibenheizung',
		ru: 'Обогрев заднего стекла',
		pt: 'Aquecimento do vidro traseiro',
		nl: 'Achterruitverwarming',
		fr: 'Dégivrage de la lunette arrière',
		it: 'Riscaldamento del lunotto posteriore',
		es: 'Calefacción de la luneta trasera',
		pl: 'Ogrzewanie tylnej szyby',
		uk: 'Обігрів заднього скла',
		'zh-cn': '后窗加热',
	},
	steeringWheelHeatFailureReason: {
		en: 'Steering wheel heating failure reason',
		de: 'Fehlergrund der Lenkradheizung',
		ru: 'Причина неисправности обогрева рулевого колеса',
		pt: 'Motivo da falha do aquecimento do volante',
		nl: 'Reden voor storing in stuurwielverwarming',
		fr: 'Cause de panne du chauffage du volant',
		it: 'Causa del guasto del riscaldamento del volante',
		es: 'Motivo del fallo de la calefacción del volante',
		pl: 'Przyczyna awarii podgrzewania kierownicy',
		uk: 'Причина несправності обігріву керма',
		'zh-cn': '方向盘加热故障原因',
	},
};

const booleanStatusFields = new Set([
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
]);

const statusRoles: Record<string, string> = {
	batteryVoltage: 'value.voltage',
	currentJourneyDistance: 'value.distance',
	exteriorTemperature: 'value.temperature',
	extendedData1: 'value.battery',
	frontLeftTyrePressure: 'value.pressure',
	frontRightTyrePressure: 'value.pressure',
	fuelRange: 'value.distance',
	fuelRangeElec: 'value.distance',
	fuelLevelPrc: 'value.fill',
	gpsAltitude: 'value.gps.elevation',
	gpsLatitude: 'value.gps.latitude',
	gpsLongitude: 'value.gps.longitude',
	interiorTemperature: 'value.temperature',
	mileage: 'value.distance',
	rearLeftTyrePressure: 'value.pressure',
	rearRightTyrePressure: 'value.pressure',
	speed: 'value.speed',
	statusTime: 'date',
	vehElecRngDsp: 'value.distance',
};

const statusUnits: Record<string, string> = {
	batteryVoltage: 'V',
	currentJourneyDistance: 'km',
	exteriorTemperature: '°C',
	extendedData1: '%',
	gpsAltitude: 'm',
	gpsHeading: '°',
	gpsLatitude: '°',
	gpsLongitude: '°',
	frontLeftTyrePressure: 'bar',
	frontRightTyrePressure: 'bar',
	fuelLevelPrc: '%',
	fuelRange: 'km',
	fuelRangeElec: 'km',
	interiorTemperature: '°C',
	mileage: 'km',
	rearLeftTyrePressure: 'bar',
	rearRightTyrePressure: 'bar',
	vehElecRngDsp: 'km',
	speed: 'km/h',
};

const statusScales: Record<string, { factor: number; precision: number }> = {
	batteryVoltage: { factor: 0.1, precision: 1 },
	currentJourneyDistance: { factor: 0.1, precision: 1 },
	fuelRange: { factor: 0.1, precision: 1 },
	fuelRangeElec: { factor: 0.1, precision: 1 },
	frontLeftTyrePressure: { factor: 0.04, precision: 2 },
	frontRightTyrePressure: { factor: 0.04, precision: 2 },
	gpsLatitude: { factor: 0.000001, precision: 6 },
	gpsLongitude: { factor: 0.000001, precision: 6 },
	mileage: { factor: 0.1, precision: 1 },
	rearLeftTyrePressure: { factor: 0.04, precision: 2 },
	rearRightTyrePressure: { factor: 0.04, precision: 2 },
	speed: { factor: 0.1, precision: 1 },
};

const canonicalStatusFieldNames = new Map<string, string>();
for (const field of new Set([
	...Object.keys(statusNames),
	...excludedVehicleStatusFields,
	...booleanStatusFields,
	...Object.keys(statusRoles),
	...Object.keys(statusUnits),
	...Object.keys(statusScales),
])) {
	canonicalStatusFieldNames.set(field.toLowerCase(), field);
}

const chargingBooleanFields = new Set([
	'ccuEleccLckCtrlDspCmd',
	'ccuOffBdChrgrPlugOn',
	'ccuOnbdChrgrPlugOn',
	'chargingGunState',
]);

const chargingFieldMetadata: Record<string, ChargingFieldMetadata> = {
	bmsPackCrntV: { type: 'number', role: 'value' },
	bmsPackSOCDsp: { type: 'number', role: 'value.battery', unit: '%', factor: 0.1, precision: 1 },
	bmsPackCrnt: { type: 'number', role: 'value.current', unit: 'A', factor: -0.05, offset: 1000, precision: 2 },
	bmsPackVol: { type: 'number', role: 'value.voltage', unit: 'V', factor: 0.25, precision: 1 },
	bmsChrgOtptCrntReq: { type: 'number', role: 'value' },
	bmsEstdElecRng: { type: 'number', role: 'value.distance', unit: 'km' },
	bmsOnBdChrgTrgtSOCDspCmd: { type: 'number', role: 'value.battery', unit: '%' },
	chrgngAddedElecRng: { type: 'number', role: 'value.distance', unit: 'km' },
	chrgngRmnngTime: { type: 'number', role: 'value.interval', unit: 'm' },
	clstrElecRngToEPT: { type: 'number', role: 'value.distance', unit: 'km' },
	disChrgngRmnngTime: { type: 'number', role: 'value.interval', unit: 'm' },
	imcuChrgngEstdElecRng: { type: 'number', role: 'value.distance', unit: 'km' },
	imcuDschrgngEstdElecRng: { type: 'number', role: 'value.distance', unit: 'km' },
	imcuVehElecRng: { type: 'number', role: 'value.distance', unit: 'km' },
	onBdChrgrAltrCrntInptCrnt: { type: 'number', role: 'value' },
	onBdChrgrAltrCrntInptVol: { type: 'number', role: 'value' },
	chargingDuration: { type: 'number', role: 'value.interval', unit: 'm', factor: 1 / 60, precision: 1 },
	endTime: { type: 'number', role: 'date', factor: 1000 },
	fuelRangeElec: { type: 'number', role: 'value.distance', unit: 'km', factor: 0.1, precision: 1 },
	batteryAvailableEnergy: { type: 'number', role: 'value.energy', unit: 'kWh', precision: 2 },
	lastChargeEndingPower: { type: 'number', role: 'value.energy', unit: 'kWh', factor: 0.1, precision: 1 },
	mileage: { type: 'number', role: 'value.distance', unit: 'km', factor: 0.1, precision: 1 },
	mileageOfDay: { type: 'number', role: 'value.distance', unit: 'km', factor: 0.1, precision: 1 },
	mileageSinceLastCharge: { type: 'number', role: 'value.distance', unit: 'km', factor: 0.1, precision: 1 },
	powerUsageOfDay: { type: 'number', role: 'value.energy', unit: 'kWh', factor: 0.1, precision: 1 },
	powerUsageSinceLastCharge: { type: 'number', role: 'value.energy', unit: 'kWh', factor: 0.1, precision: 1 },
	realtimePower: { type: 'number', role: 'value.power', unit: 'kW', precision: 2 },
	startTime: { type: 'number', role: 'date', factor: 1000 },
	totalBatteryCapacity: { type: 'number', role: 'value.energy', unit: 'kWh', factor: 0.1, precision: 1 },
	workingCurrent: { type: 'number', role: 'value.current', unit: 'A', factor: 0.01, precision: 2 },
	workingVoltage: { type: 'number', role: 'value.voltage', unit: 'V', factor: 0.01, precision: 2 },
};

const canonicalChargingFieldNames = new Map<string, string>();
for (const field of new Set([
	...Object.keys(chargingFieldMetadata),
	...chargingBooleanFields,
	...excludedChargingSessionFields,
	...excludedChargingStatisticsFields,
	'bmsReserCtrlDspCmd',
	'bmsReserStHourDspCmd',
	'bmsReserStMintueDspCmd',
	'bmsReserSpHourDspCmd',
	'bmsReserSpMintueDspCmd',
	'packEnergyKwh',
])) {
	canonicalChargingFieldNames.set(field.toLowerCase(), field);
}

/**
 * Return the canonical spelling for a known SAIC charging field.
 *
 * @param key SAIC charging field name.
 */
export function resolveChargingFieldName(key: string): string {
	return canonicalChargingFieldNames.get(key.toLowerCase()) ?? key;
}

/**
 * Read a raw charging value without depending on the API's field-name casing.
 *
 * @param fields Raw fields from one SAIC charging response section.
 * @param key Canonical field name to find.
 */
export function getChargingFieldValue(
	fields: Record<string, number | string | undefined>,
	key: string,
): number | string | undefined {
	return Object.entries(fields).find(([field]) => field.toLowerCase() === key.toLowerCase())?.[1];
}

/**
 * Return known semantics and engineering units for a raw charging field.
 *
 * @param key SAIC charging field name.
 * @param series SAIC vehicle series, when known.
 */
export function getChargingFieldMetadata(key: string, series?: string): ChargingFieldMetadata {
	const canonicalKey = resolveChargingFieldName(key);
	if (chargingBooleanFields.has(canonicalKey)) {
		return { type: 'boolean', role: canonicalKey === 'ccuEleccLckCtrlDspCmd' ? 'indicator' : 'sensor' };
	}
	const profile = series?.toUpperCase() ?? '';
	if (canonicalKey === 'onBdChrgrAltrCrntInptCrnt' && /EH32|MIS3E/.test(profile)) {
		return { type: 'number', role: 'value.current', unit: 'A', factor: 0.2, precision: 2 };
	}
	if (canonicalKey === 'onBdChrgrAltrCrntInptVol' && /EH32|MIS3E/.test(profile)) {
		return { type: 'number', role: 'value.voltage', unit: 'V', factor: 2, precision: 1 };
	}
	if (canonicalKey === 'bmsChrgOtptCrntReq' && profile.includes('MIS3E')) {
		return { type: 'number', role: 'value.current', unit: 'A', factor: 0.05, precision: 2 };
	}
	if (['lastChargeEndingPower', 'powerUsageSinceLastCharge'].includes(canonicalKey) && profile.includes('AS33P')) {
		return { type: 'number', role: 'value.energy', unit: 'kWh', factor: 1 / 30, precision: 2 };
	}
	return chargingFieldMetadata[canonicalKey] ?? { type: 'number', role: 'value' };
}

/**
 * Normalize a known charging measurement from its SAIC wire scale.
 *
 * @param key SAIC charging field name.
 * @param value Raw field value.
 * @param series SAIC vehicle series, when known.
 * @param validityFlag SAIC field-validity flag, when available.
 */
export function normalizeChargingValue(
	key: string,
	value: number | string,
	series?: string,
	validityFlag?: number | string,
): number | string | boolean | null {
	const canonicalKey = resolveChargingFieldName(key);
	const metadata = getChargingFieldMetadata(canonicalKey, series);
	if (canonicalKey === 'bmsChrgOtptCrntReq') {
		const rawValue = typeof value === 'number' ? value : Number(value);
		if (
			!Number.isFinite(rawValue) ||
			(typeof value === 'string' && value.trim() === '') ||
			rawValue < 0 ||
			rawValue === 1023 ||
			(validityFlag !== undefined && Number(validityFlag) !== 0)
		) {
			return null;
		}
	}
	if (metadata.type === 'boolean') {
		return value === 1 || value === '1';
	}
	if (canonicalKey === 'bmsPackSOCDsp') {
		return resolveStateOfCharge(value).stateOfCharge;
	}
	if (canonicalKey === 'bmsPackCrnt' || canonicalKey === 'bmsPackVol') {
		if (
			typeof value !== 'number' ||
			!Number.isFinite(value) ||
			value < 0 ||
			value > 65_535 ||
			(canonicalKey === 'bmsPackCrnt' && (validityFlag === 1 || validityFlag === '1'))
		) {
			return null;
		}
	}
	if (canonicalKey === 'bmsOnBdChrgTrgtSOCDspCmd' && typeof value === 'number') {
		return value >= 1 && value <= 7 ? (value + 3) * 10 : value;
	}
	if (typeof value !== 'number' || value === -128 || metadata.factor === undefined) {
		return value;
	}
	const normalized = value * metadata.factor + (metadata.offset ?? 0);
	return metadata.precision === undefined ? normalized : Number(normalized.toFixed(metadata.precision));
}

/**
 * Calculate pack-side charging power using the SAIC pack current and voltage scales.
 *
 * @param rawCurrent Raw bmsPackCrnt value.
 * @param rawVoltage Raw bmsPackVol value.
 * @param currentValidityFlag Optional SAIC flag indicating whether the current is valid.
 */
export function calculateRealtimePower(
	rawCurrent: number | string | undefined,
	rawVoltage: number | string | undefined,
	currentValidityFlag?: number | string,
): number | null {
	if (
		typeof rawCurrent !== 'number' ||
		!Number.isFinite(rawCurrent) ||
		rawCurrent < 0 ||
		rawCurrent > 65_535 ||
		typeof rawVoltage !== 'number' ||
		!Number.isFinite(rawVoltage) ||
		rawVoltage < 0 ||
		rawVoltage > 65_535 ||
		currentValidityFlag === 1 ||
		currentValidityFlag === '1'
	) {
		return null;
	}
	const currentAmps = rawCurrent * -0.05 + 1000;
	const voltageVolts = rawVoltage * 0.25;
	return Number(((currentAmps * voltageVolts) / 1000).toFixed(2));
}

/**
 * Include the derived realtimePower datapoint even when SAIC omits its raw field.
 *
 * @param fields Raw charging management fields.
 */
export function getChargingManagementFields(
	fields: Record<string, number | string | undefined>,
): [string, number | string | undefined][] {
	const entries = Object.entries(fields);
	if (!entries.some(([field]) => field.toLowerCase() === 'bmspacksocdsp')) {
		entries.push(['bmsPackSOCDsp', undefined]);
	}
	if (!entries.some(([field]) => field.toLowerCase() === 'realtimepower')) {
		entries.push(['realtimePower', undefined]);
	}
	return entries;
}

/**
 * Resolve incoming charging field names to matching existing object IDs.
 *
 * @param fieldNames Field names in the current API response.
 * @param existingFieldIds Existing state ID leaf names.
 */
export function resolveChargingFieldIds(
	fieldNames: readonly string[],
	existingFieldIds: readonly string[],
): [string, string][] {
	const existingIdsByName = new Map<string, string>();
	for (const fieldId of existingFieldIds) {
		const name = fieldId.toLowerCase();
		if (!existingIdsByName.has(name)) {
			existingIdsByName.set(name, fieldId);
		}
	}

	const seenNames = new Set<string>();
	const resolvedIds: [string, string][] = [];
	for (const fieldName of fieldNames) {
		const name = fieldName.toLowerCase();
		if (seenNames.has(name)) {
			continue;
		}
		seenNames.add(name);
		resolvedIds.push([fieldName, existingIdsByName.get(name) ?? fieldName]);
	}
	return resolvedIds;
}

/**
 * Include the derived battery-available-energy field for runtime recomputation.
 *
 * @param fields Raw charging statistics fields.
 */
export function getChargingStatisticsFields(
	fields: Record<string, number | string | undefined>,
): [string, number | string | undefined][] {
	const entries = Object.entries(fields).filter(([key]) => key !== 'batteryAvailableEnergy');
	entries.push(['batteryAvailableEnergy', undefined]);
	return entries;
}

/**
 * Return the canonical spelling for a known SAIC status field.
 *
 * @param key SAIC status field name.
 */
export function resolveVehicleStatusFieldName(key: string): string {
	return canonicalStatusFieldNames.get(key.toLowerCase()) ?? key;
}

/**
 * Returns the ioBroker metadata for a vehicle status field.
 *
 * @param key SAIC status field name.
 */
export function getVehicleStatusMetadata(key: string): VehicleStatusMetadata {
	const canonicalKey = resolveVehicleStatusFieldName(key);
	const name =
		statusNames[canonicalKey] ??
		(Object.fromEntries(
			(['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'] as const).map(language => [
				language,
				canonicalKey,
			]),
		) as LocalizedStatusName);
	if (canonicalKey === 'statusTime') {
		return { type: 'number', role: 'date', name };
	}
	if (booleanStatusFields.has(canonicalKey)) {
		return {
			type: 'boolean',
			role: canonicalKey.endsWith('Door')
				? 'sensor.door'
				: canonicalKey.endsWith('Window')
					? 'sensor.window'
					: 'indicator',
			name,
		};
	}
	return {
		type: 'number',
		role: statusRoles[canonicalKey] ?? 'value',
		name,
		...(statusUnits[canonicalKey] ? { unit: statusUnits[canonicalKey] } : {}),
	};
}

/**
 * Converts numeric API values to normalized status values.
 *
 * @param key SAIC status field name.
 * @param value Numeric value returned by the API.
 * @param series SAIC vehicle series for documented model-specific corrections.
 */
export function normalizeVehicleStatusValue(key: string, value: number, series?: string): number | boolean | undefined {
	const canonicalKey = resolveVehicleStatusFieldName(key);
	if (canonicalKey === 'statusTime') {
		return value * 1000;
	}
	if (booleanStatusFields.has(canonicalKey)) {
		return value === 0 ? false : value === 1 ? true : undefined;
	}
	if (canonicalKey === 'gpsLatitude' || canonicalKey === 'gpsLongitude') {
		if (value === -128) {
			return undefined;
		}
		const coordinate = value * statusScales[canonicalKey].factor;
		const maximum = canonicalKey === 'gpsLatitude' ? 90 : 180;
		if (!Number.isFinite(coordinate) || coordinate < -maximum || coordinate > maximum) {
			return undefined;
		}
		return Number(coordinate.toFixed(statusScales[canonicalKey].precision));
	}
	const scale = statusScales[canonicalKey];
	const normalizedValue = scale ? Number((value * scale.factor).toFixed(scale.precision)) : value;
	if (canonicalKey === 'batteryVoltage' && series?.trim().replace(/\s+/g, ' ').toUpperCase() === 'AH4EM L') {
		// Apply the measured AH4EM L correction after converting the API's 0.1 V scale.
		return Number((normalizedValue * 0.82 + 4.85).toFixed(1));
	}
	return normalizedValue;
}

/**
 * Resolve the displayed electric range, using the AS33P live estimate when available.
 *
 * @param series SAIC vehicle series identifier.
 * @param reportedRange Electric range from basic vehicle status in km.
 * @param imcuVehicleRange Live IMCU electric range from charging management in km.
 */
export function resolveElectricRange(
	series: string | undefined,
	reportedRange: number | undefined,
	imcuVehicleRange: number | undefined,
): number | undefined {
	const isValidRange = (value: number | undefined): value is number =>
		typeof value === 'number' && Number.isFinite(value) && value >= 0;
	if (series?.trim().replace(/\s+/g, ' ').toUpperCase().startsWith('AS33P')) {
		return isValidRange(imcuVehicleRange) ? imcuVehicleRange : undefined;
	}
	return isValidRange(reportedRange) ? reportedRange : undefined;
}

/**
 * Keep the last known odometer when SAIC temporarily omits its value.
 *
 * @param key SAIC vehicle status field name.
 */
export function shouldDeleteUnavailableStatusValue(key: string): boolean {
	return key !== 'mileage';
}

/**
 * Prefer live odometer and use the cached value only when live status omits it.
 *
 * @param liveValue Odometer from the live status response.
 * @param cachedValue Odometer from the cached status response.
 */
export function resolveOdometerValue(
	liveValue: number | undefined,
	cachedValue: number | undefined,
): number | undefined {
	return liveValue !== undefined ? liveValue : cachedValue;
}
