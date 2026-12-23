import type { ClimateWireAction } from './climate-controls';
import { createHash } from 'node:crypto';
import { clearTimeout as cancelTimeout, setTimeout as scheduleTimeout } from 'node:timers';
import {
	createSaicRequestSignature,
	decryptSaicResponseBody,
	encryptSaicRequestBody,
	sha1PasswordDigest,
} from './saic-crypto';
import { SaicLoginRejectedError } from './login-health';
import { resolveChargingFieldName, resolveVehicleStatusFieldName } from './status-metadata';

const EVENT_POLL_INTERVAL_MS = 10_000;

/** Options required to sign in to the global SAIC API. */
export interface SaicLoginOptions {
	/** Regional API base URL. */
	baseUrl: string;
	/** Region code sent in the request header. */
	regionCode: string;
	/** Tenant identifier used in request signing. */
	tenantId: string;
	/** Whether the account identifier is an email or phone number. */
	accountType: 'email' | 'phone';
	/** Email address or phone number. */
	accountIdentifier: string;
	/** International calling code required for phone accounts. */
	phoneCountryCode?: string;
	/** Account password. */
	password: string;
}

/** Token values returned by the SAIC OAuth endpoint. */
export interface SaicLoginResult {
	/** Bearer token for subsequent API requests. */
	accessToken: string;
	/** Token validity in seconds. */
	expiresIn: number;
}

/** Basic vehicle information returned by the SAIC vehicle list endpoint. */
export interface SaicVehicle {
	/** Vehicle identification number used as the object ID. */
	vin: string;
	/** User-assigned vehicle name. */
	name?: string;
	/** Vehicle brand returned by the account API. */
	brandName?: string;
	/** Vehicle model name. */
	modelName?: string;
	/** Model series. */
	series?: string;
	/** Model year. */
	modelYear?: string;
	/** Vehicle color name. */
	colorName?: string;
	/** Model identifier returned by the vehicle-list API. */
	model?: string;
	/** Bounded model configuration discriminator pairs returned by the vehicle-list API. */
	vehicleModelConfiguration?: Array<{ itemCode: string; itemValue: string }>;
	/** BType discriminator when supplied in model configuration. */
	bType?: string;
	/** Whether this is the account's currently selected vehicle. */
	isCurrentVehicle?: boolean;
	/** Whether this vehicle is shared from another account. */
	isSubaccount?: boolean;
}

/**
 * Climate setpoint range exposed by the SAIC gateway for a vehicle series.
 *
 * @param series SAIC vehicle series identifier.
 */
export function getClimateTemperatureRange(series?: string): { min: number; max: number } {
	if (series?.startsWith('EH32')) {
		return { min: 17, max: 31 };
	}
	if (series?.startsWith('MZS3E')) {
		return { min: 16, max: 31 };
	}
	return { min: 16, max: 28 };
}

/**
 * Convert the user-facing Celsius setpoint to the raw SAIC climate index.
 *
 * @param temperature Climate setpoint in Celsius.
 * @param series SAIC vehicle series identifier.
 */
export function climateTemperatureToIndex(temperature: number, series?: string): number {
	const { min, max } = getClimateTemperatureRange(series);
	if (!Number.isInteger(temperature) || temperature < min || temperature > max) {
		throw new Error(`Climate temperature must be an integer from ${min} to ${max} C`);
	}
	return (series?.startsWith('EH32') ? 3 : 2) + temperature - min;
}

/**
 * Convert an HA-style SoC percentage to the SAIC target battery code.
 *
 * @param percentage Target state of charge from 40 to 100 percent.
 */
export function targetSocPercentToCode(percentage: number): number {
	if (!Number.isInteger(percentage) || percentage < 40 || percentage > 100 || percentage % 10 !== 0) {
		throw new Error('Charge target must be 40 to 100 percent in 10 percent steps');
	}
	return percentage / 10 - 3;
}

/** Vehicle status values returned by the SAIC vehicle status endpoint. */
export interface SaicVehicleStatus {
	/** Raw status timestamp returned by the service. */
	statusTime?: number;
	/** Online flag returned by SAIC's cached status endpoint. */
	onlineStatus?: number;
	/** Numeric basic vehicle status values, including fields added by SAIC. */
	basicVehicleStatus: Record<string, number | undefined>;
}

/** Raw charging data returned by SAIC's charging-management endpoint. */
export interface SaicChargingStatus {
	/** Numeric or textual fields returned in chrgMgmtData. */
	chrgMgmtData: Record<string, number | string | undefined>;
	/** Numeric or textual fields returned in rvsChargeStatus. */
	rvsChargeStatus: Record<string, number | string | undefined>;
}

/** Optional limits and hooks for newly initiated live vehicle-status requests. */
export interface VehicleStatusRequestOptions {
	/** Maximum number of live requests, including the first attempt. Defaults to five. */
	maxAttempts?: number;
	/** Checked before and after the async attempt hook, but not during event-id polling. */
	canStartAttempt?: () => boolean;
	/** Asynchronous preparation before each new live request. */
	onAttempt?: (attempt: number) => void | Promise<void>;
	/** Synchronously called after the final policy check and before each live request. */
	onAttemptStarted?: (attempt: number) => void;
}

/** Supported remote actions exposed by this adapter. */
export type SaicVehicleCommand =
	| 'lock'
	| 'unlock'
	| 'openBoot'
	| 'closeBoot'
	| 'ventilateWindows'
	| 'openWindows'
	| 'closeWindows'
	| 'climateStart'
	| 'climateStop'
	| 'frontDefrost'
	| 'rearWindowHeatStart'
	| 'rearWindowHeatStop'
	| 'driverSeatHeatOff'
	| 'driverSeatHeatLow'
	| 'driverSeatHeatMedium'
	| 'driverSeatHeatHigh'
	| 'passengerSeatHeatOff'
	| 'passengerSeatHeatLow'
	| 'passengerSeatHeatMedium'
	| 'passengerSeatHeatHigh'
	| 'batteryHeatStart'
	| 'batteryHeatStop'
	| 'chargingStart'
	| 'chargingStop'
	| 'chargingPortLock'
	| 'chargingPortUnlock'
	| 'findMyCar';

interface SaicVehicleCommandRequest {
	path: string;
	body: Record<string, unknown>;
	method?: 'POST';
	eventPolling?: boolean;
}

export type SaicVehicleSetting =
	| {
			/** Climate fan/temperature control request. */
			type: 'climateTemperature';
			/** Raw SAIC climate temperature index. */
			value: number;
	  }
	| {
			/** On-board charger target SOC and current limit. */
			type: 'chargingSettings';
			/** SAIC target-SOC code from 1 through 7. */
			targetSoc: number;
			/** SAIC current-limit code from 1 through 4. */
			currentLimit: number;
	  }
	| {
			/** Scheduled charging time window and mode. */
			type: 'chargingSchedule';
			/** Local schedule start in HH:MM format. */
			start: string;
			/** Local schedule end in HH:MM format. */
			end: string;
			/** SAIC schedule mode code. */
			mode: number;
	  }
	| {
			/** Daily battery-heating start schedule. */
			type: 'batteryHeatingSchedule';
			/** Whether the daily schedule is enabled. */
			enabled: boolean;
			/** Local scheduled start in HH:MM format. */
			start: string;
	  };

/** HTTP transport type used for injectable API requests. */
type FetchFunction = typeof fetch;
type WaitFunction = (milliseconds: number, signal?: AbortSignal) => Promise<void>;
type TimerFunctions = {
	setTimeout: (callback: () => void, milliseconds: number) => () => void;
};

const defaultTimerFunctions: TimerFunctions = {
	setTimeout: (callback, milliseconds) => {
		const timer = scheduleTimeout(callback, milliseconds);
		return () => cancelTimeout(timer);
	},
};

const UNSAFE_API_ID_SEGMENT_CHARACTER = /[^A-Za-z0-9_-]/;
const UNSAFE_API_ID_SEGMENT_NAMES = new Set(
	[...Object.getOwnPropertyNames(Object.prototype), 'prototype'].map(name => name.toLowerCase()),
);
const CHARGING_IDENTIFIER_FIELDS = new Set([
	'chargingpileid',
	'charginggunid',
	'chargingstationid',
	'pileid',
	'gunid',
	'stationid',
]);
const INVALID_API_FIELD_NAME = '<invalid field name>';

function isSafeApiIdSegment(value: string): boolean {
	return (
		value.length > 0 &&
		value.length <= 64 &&
		!UNSAFE_API_ID_SEGMENT_CHARACTER.test(value) &&
		!UNSAFE_API_ID_SEGMENT_NAMES.has(value.toLowerCase())
	);
}

function formatSaicResponseCode(code: unknown): string {
	if (typeof code === 'number' && Number.isSafeInteger(code)) {
		return String(code);
	}
	if (typeof code === 'string' && /^-?\d{1,15}$/.test(code.trim())) {
		const numericCode = Number(code);
		if (Number.isSafeInteger(numericCode)) {
			return String(numericCode);
		}
	}
	return 'unknown';
}

function formatApiObjectKeys(value: unknown): string {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return 'unavailable';
	}
	return (
		Object.keys(value)
			.map(key => (isSafeApiIdSegment(key) ? key : INVALID_API_FIELD_NAME))
			.join(', ') || 'none'
	);
}

function setOwnRecordField<T>(record: Record<string, T>, field: string, value: T): void {
	Object.defineProperty(record, field, { value, writable: true, enumerable: true, configurable: true });
}

interface SaicApiEnvelope {
	code?: number | string;
	data?: {
		access_token?: string;
		expires_in?: number;
		vinList?: unknown;
		basicVehicleStatus?: unknown;
		chrgMgmtData?: unknown;
		rvsChargeStatus?: unknown;
		gpsPosition?: unknown;
		statusTime?: unknown;
		onlineStatus?: unknown;
	};
}

class RetryableVehicleStatusError extends Error {}
class SaicBodyReadError extends Error {}
/** SAIC code 4 indicates that the remote vehicle instruction could not be executed. */
export class SaicRemoteInstructionError extends Error {}
/** An automatic live request was stopped because its polling policy changed. */
export class SaicVehicleStatusPolicyError extends Error {
	/** Create an error for a request cancelled by a polling-policy change. */
	public constructor() {
		super('Automatic SAIC vehicle status request was cancelled because polling policy changed');
		this.name = 'SaicVehicleStatusPolicyError';
	}
}

/** HTTP status failure returned by SAIC. */
export class SaicHttpError extends Error {
	/**
	 * @param message Bounded request error message.
	 * @param status HTTP status code.
	 */
	public constructor(
		message: string,
		public readonly status: number,
	) {
		super(message);
	}
}

/**
 * Accept missing timestamps, but reject implausibly old or future vehicle data.
 *
 * @param statusTime Vehicle timestamp in epoch seconds.
 * @param now Current time in epoch milliseconds.
 */
export function isVehicleStatusTimestampValid(statusTime: number | undefined, now: number): boolean {
	if (statusTime === undefined) {
		return true;
	}
	const timestampMs = statusTime * 1000;
	return Number.isFinite(timestampMs) && timestampMs <= now + 5 * 60_000 && timestampMs >= now - 24 * 60 * 60_000;
}

/**
 * Compare vehicle timestamps in epoch seconds, allowing missing timestamps.
 *
 * @param statusTime Current response timestamp.
 * @param previousStatusTime Timestamp of the last accepted response.
 */
export function isVehicleStatusNotOlder(
	statusTime: number | undefined,
	previousStatusTime: number | undefined,
): boolean {
	return statusTime === undefined || previousStatusTime === undefined || statusTime >= previousStatusTime;
}

/** Minimal client for the global SAIC OAuth login endpoint. */
export class SaicApiClient {
	private readonly fetchFunction: FetchFunction;
	private readonly now: () => number;
	private readonly monotonicNow: () => number;
	private readonly wait: WaitFunction;
	private readonly timerFunctions: TimerFunctions;

	/**
	 * @param fetchFunction HTTP transport, injectable for tests.
	 * @param now Clock function returning milliseconds since epoch.
	 * @param wait Delay function used between retry attempts.
	 * @param debug Optional debug logger that receives status diagnostics without response values.
	 * @param monotonicNow Monotonic clock used to bound live event polling.
	 * @param timerFunctions Optional timer functions used for HTTP request timeouts.
	 */
	public constructor(
		fetchFunction: FetchFunction = fetch,
		now: () => number = Date.now,
		wait: WaitFunction | undefined = undefined,
		debug: (message: string) => void = () => undefined,
		monotonicNow: () => number = () => performance.now(),
		timerFunctions: TimerFunctions = defaultTimerFunctions,
	) {
		this.fetchFunction = fetchFunction;
		this.now = now;
		this.wait =
			wait ??
			((milliseconds, signal) =>
				new Promise((resolve, reject) => {
					if (signal?.aborted) {
						reject(signal.reason instanceof Error ? signal.reason : new Error('Request was aborted'));
						return;
					}
					const timerHandle: { cancel?: () => void } = {};
					const onAbort = (): void => {
						timerHandle.cancel?.();
						reject(signal?.reason instanceof Error ? signal.reason : new Error('Request was aborted'));
					};
					timerHandle.cancel = this.timerFunctions.setTimeout(() => {
						signal?.removeEventListener('abort', onAbort);
						resolve();
					}, milliseconds);
					signal?.addEventListener('abort', onAbort, { once: true });
				}));
		this.monotonicNow = monotonicNow;
		this.timerFunctions = timerFunctions;
		this.debug = debug;
	}

	private readonly debug: (message: string) => void;

	/**
	 * Sign in and return a validated access token.
	 *
	 * @param options Account and regional API settings.
	 * @param signal Optional caller cancellation signal.
	 */
	public async login(options: SaicLoginOptions, signal?: AbortSignal): Promise<SaicLoginResult> {
		const requestTime = this.now();
		const timestamp = String(requestTime);
		const contentType = 'application/x-www-form-urlencoded';
		const form = new URLSearchParams({
			grant_type: 'password',
			username: options.accountIdentifier,
			password: sha1PasswordDigest(options.password),
			scope: 'all',
			deviceId: `simulator*********************************************${Math.floor(requestTime / 1000)}###com.saicmotor.europecar`,
			deviceType: '0',
			language: 'EN',
			loginType: options.accountType === 'email' ? '2' : '1',
		});

		if (options.accountType === 'phone') {
			if (!options.phoneCountryCode) {
				throw new Error('Phone country calling code is required');
			}
			form.set('countryCode', options.phoneCountryCode);
		}

		const requestPath = '/oauth/token';
		const requestBody = form.toString();
		const encryptedBody = encryptSaicRequestBody(
			requestPath,
			options.tenantId,
			'',
			timestamp,
			contentType,
			requestBody,
		);
		const headers: Record<string, string> = {
			Authorization: 'Basic c3dvcmQ6c3dvcmRfc2VjcmV0',
			Accept: 'application/json',
			'Accept-Encoding': 'gzip',
			'Content-Type': `${contentType};charset=utf-8`,
			'ORIGINAL-CONTENT-TYPE': contentType,
			'APP-SEND-DATE': timestamp,
			'APP-CONTENT-ENCRYPTED': '1',
			'APP-LANGUAGE-TYPE': 'en',
			'APP-VERIFICATION-STRING': createSaicRequestSignature(
				requestPath,
				options.tenantId,
				'',
				timestamp,
				contentType,
				encryptedBody,
			),
			REGION: options.regionCode,
			'tenant-id': options.tenantId,
			'User-Type': 'app',
			'User-Agent': 'Europe/2.1.0 (iPad; iOS 18.5; Scale/2.00)',
		};

		let result: { response: Response; body: string };
		try {
			const baseUrl = options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`;
			const requestUrl = new URL(requestPath.replace(/^\/+/, ''), baseUrl);
			result = await this.fetchResponse(
				requestUrl,
				{ method: 'POST', headers, body: encryptedBody },
				15_000,
				signal,
			);
		} catch (error) {
			if (signal?.aborted) {
				throw signal.reason;
			}
			if (error instanceof SaicBodyReadError) {
				throw new Error(`SAIC login response body could not be read: ${error.message}`);
			}
			throw new Error(`SAIC login request failed before a response was received: ${this.errorMessage(error)}`);
		}

		const { response, body: responseText } = result;
		if (!response.ok) {
			throw new Error(`SAIC login failed with HTTP status ${response.status}`);
		}

		const decodedBody = this.decodeResponseBody(response, responseText, 'login');

		let envelope: SaicApiEnvelope;
		try {
			envelope = JSON.parse(decodedBody) as SaicApiEnvelope;
		} catch {
			throw new Error('SAIC login returned an invalid response');
		}

		if (Number(envelope.code) !== 0) {
			const code = Number(formatSaicResponseCode(envelope.code));
			throw new SaicLoginRejectedError(Number.isSafeInteger(code) ? code : undefined);
		}

		const accessToken = envelope.data?.access_token;
		const expiresIn = envelope.data?.expires_in;
		if (!accessToken || !Number.isFinite(expiresIn) || !expiresIn) {
			throw new Error('SAIC login response did not contain a valid access token');
		}

		return { accessToken, expiresIn };
	}

	/**
	 * Retrieve vehicles linked to the authenticated account.
	 *
	 * @param options Account region and tenant settings.
	 * @param accessToken Token returned by {@link login}.
	 * @param signal Optional caller cancellation signal.
	 */
	public async listVehicles(
		options: SaicLoginOptions,
		accessToken: string,
		signal?: AbortSignal,
	): Promise<SaicVehicle[]> {
		const timestamp = String(this.now());
		const requestPath = '/vehicle/list';
		const contentType = 'application/json';
		const encryptedBody = '';
		const headers: Record<string, string> = {
			Accept: 'application/json',
			'Accept-Encoding': 'gzip',
			'Content-Type': `${contentType};charset=utf-8`,
			'ORIGINAL-CONTENT-TYPE': contentType,
			'APP-SEND-DATE': timestamp,
			'APP-CONTENT-ENCRYPTED': '1',
			'APP-LANGUAGE-TYPE': 'en',
			'APP-VERIFICATION-STRING': createSaicRequestSignature(
				requestPath,
				options.tenantId,
				accessToken,
				timestamp,
				contentType,
				encryptedBody,
			),
			REGION: options.regionCode,
			'tenant-id': options.tenantId,
			'User-Type': 'app',
			'User-Agent': 'Europe/2.1.0 (iPad; iOS 18.5; Scale/2.00)',
			'blade-auth': accessToken,
		};

		let result: { response: Response; body: string };
		try {
			const baseUrl = options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`;
			const requestUrl = new URL(requestPath.replace(/^\/+/, ''), baseUrl);
			result = await this.fetchResponse(requestUrl, { method: 'GET', headers }, 15_000, signal);
		} catch (error) {
			if (signal?.aborted) {
				throw signal.reason;
			}
			if (error instanceof SaicBodyReadError) {
				throw new Error(`SAIC vehicle list response body could not be read: ${error.message}`);
			}
			throw new Error(
				`SAIC vehicle list request failed before a response was received: ${this.errorMessage(error)}`,
			);
		}

		const { response, body: responseText } = result;
		if (!response.ok) {
			throw new Error(`SAIC vehicle list failed with HTTP status ${response.status}`);
		}

		const decodedBody = this.decodeResponseBody(response, responseText, 'vehicle list');

		let envelope: SaicApiEnvelope;
		try {
			envelope = JSON.parse(decodedBody) as SaicApiEnvelope;
		} catch {
			throw new Error('SAIC vehicle list returned an invalid response');
		}

		if (Number(envelope.code) !== 0) {
			throw new Error(
				`SAIC vehicle list request was rejected with code ${formatSaicResponseCode(envelope.code)}`,
			);
		}
		if (!Array.isArray(envelope.data?.vinList)) {
			throw new Error('SAIC vehicle list response did not contain a vehicle list');
		}

		const seenVins = new Set<string>();
		return envelope.data.vinList.flatMap((item): SaicVehicle[] => {
			if (!item || typeof item !== 'object' || Array.isArray(item)) {
				return [];
			}
			const record = item as Record<string, unknown>;
			if (typeof record.vin !== 'string' || !isSafeApiIdSegment(record.vin)) {
				return [];
			}
			const canonicalVin = record.vin.toLowerCase();
			if (seenVins.has(canonicalVin)) {
				return [];
			}
			seenVins.add(canonicalVin);

			const vehicle: SaicVehicle = { vin: record.vin };
			for (const key of [
				'name',
				'brandName',
				'modelName',
				'series',
				'modelYear',
				'colorName',
				'model',
			] as const) {
				if (typeof record[key] === 'string' && record[key].length <= 256) {
					vehicle[key] = record[key];
				}
			}
			if (Array.isArray(record.vehicleModelConfiguration)) {
				vehicle.vehicleModelConfiguration = record.vehicleModelConfiguration
					.slice(0, 100)
					.flatMap(configuration => {
						if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) {
							return [];
						}
						const pair = configuration as Record<string, unknown>;
						const itemCode = pair.itemCode;
						const itemValue = pair.itemValue;
						const safeValue =
							typeof itemValue === 'string'
								? itemValue
								: typeof itemValue === 'number' && Number.isFinite(itemValue)
									? String(itemValue)
									: undefined;
						return typeof itemCode === 'string' &&
							itemCode.length <= 128 &&
							safeValue !== undefined &&
							safeValue.length <= 128
							? [{ itemCode, itemValue: safeValue }]
							: [];
					});
				const bType = vehicle.vehicleModelConfiguration.find(
					pair => pair.itemCode.trim().toLowerCase() === 'btype',
				)?.itemValue;
				if (bType !== undefined) {
					vehicle.bType = bType;
				}
			}
			const topLevelBType = Object.entries(record).find(([key]) => key.toLowerCase() === 'btype')?.[1];
			if (
				vehicle.bType === undefined &&
				(typeof topLevelBType === 'string' ||
					(typeof topLevelBType === 'number' && Number.isFinite(topLevelBType)))
			) {
				vehicle.bType = String(topLevelBType);
			}
			for (const key of ['isCurrentVehicle', 'isSubaccount'] as const) {
				if (typeof record[key] === 'boolean') {
					vehicle[key] = record[key];
				}
			}
			return [vehicle];
		});
	}

	/**
	 * Retrieve the latest reported status for one vehicle.
	 *
	 * @param options Account region and tenant settings.
	 * @param accessToken Token returned by {@link login}.
	 * @param vin Vehicle identification number.
	 * @param signal Optional caller cancellation signal.
	 * @param requestOptions Optional retry and per-attempt policy.
	 */
	public async getVehicleStatus(
		options: SaicLoginOptions,
		accessToken: string,
		vin: string,
		signal?: AbortSignal,
		requestOptions?: VehicleStatusRequestOptions,
	): Promise<SaicVehicleStatus> {
		const maxAttempts = requestOptions?.maxAttempts ?? 5;
		if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
			throw new Error('Maximum live status attempts must be an integer between 1 and 5');
		}
		let lastError: unknown;
		for (let attempt = 1; attempt <= maxAttempts; attempt++) {
			if (signal?.aborted) {
				throw signal.reason;
			}
			if (requestOptions?.canStartAttempt && !requestOptions.canStartAttempt()) {
				throw new SaicVehicleStatusPolicyError();
			}
			if (requestOptions?.onAttempt) {
				await requestOptions.onAttempt(attempt);
			}
			if (requestOptions?.canStartAttempt && !requestOptions.canStartAttempt()) {
				throw new SaicVehicleStatusPolicyError();
			}
			requestOptions?.onAttemptStarted?.(attempt);
			try {
				this.debug(`Live status request for ${vin}: attempt ${attempt}/${maxAttempts}`);
				return await this.requestVehicleStatus(options, accessToken, vin, '/vehicle/status', true, signal);
			} catch (error) {
				if (signal?.aborted) {
					throw signal.reason;
				}
				if (!(error instanceof RetryableVehicleStatusError)) {
					throw error;
				}
				lastError = error;
				this.debug(
					`Live status request for ${vin} failed on attempt ${attempt}/${maxAttempts}: ${this.errorMessage(error)}`,
				);
				if (attempt < maxAttempts) {
					this.debug(`Retrying live status request for ${vin} in 15 seconds`);
					await this.wait(15_000, signal);
				}
			}
		}
		throw lastError;
	}

	/**
	 * Retrieve the last status stored by SAIC without requesting a live vehicle response.
	 *
	 * @param options Account region and tenant settings.
	 * @param accessToken Token returned by {@link login}.
	 * @param vin Vehicle identification number.
	 * @param signal Optional caller cancellation signal.
	 */
	public async getCachedVehicleStatus(
		options: SaicLoginOptions,
		accessToken: string,
		vin: string,
		signal?: AbortSignal,
	): Promise<SaicVehicleStatus> {
		this.debug(`Cached status request for ${vin}`);
		return this.requestVehicleStatus(options, accessToken, vin, '/vehicle/status/cache', false, signal);
	}

	/**
	 * Retrieve charging-management values reported by SAIC.
	 *
	 * @param options Account region and tenant settings.
	 * @param accessToken Token returned by {@link login}.
	 * @param vin Vehicle identification number.
	 * @param signal Optional caller cancellation signal.
	 */
	public async getVehicleChargingStatus(
		options: SaicLoginOptions,
		accessToken: string,
		vin: string,
		signal?: AbortSignal,
	): Promise<SaicChargingStatus> {
		const requestPath = '/vehicle/charging/mgmtData';
		const query = new URLSearchParams({ vin: createHash('sha256').update(vin, 'utf8').digest('hex') });
		const pathAndQuery = `${requestPath}?${query.toString()}`;
		const contentType = 'application/json';
		const baseUrl = options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`;
		const requestUrl = new URL(`${requestPath.slice(1)}?${query.toString()}`, baseUrl);
		const deadline = this.monotonicNow() + 30_000;
		let eventId = '0';
		for (let requestCount = 0; requestCount < 11; requestCount++) {
			if (signal?.aborted) {
				throw signal.reason;
			}
			if (this.monotonicNow() >= deadline) {
				throw new Error('SAIC charging status timed out while waiting for vehicle data');
			}
			const timestamp = String(this.now());
			const headers: Record<string, string> = {
				Accept: 'application/json',
				'Accept-Encoding': 'gzip',
				'Content-Type': `${contentType};charset=utf-8`,
				'ORIGINAL-CONTENT-TYPE': contentType,
				'APP-CONTENT-ENCRYPTED': '1',
				'APP-LANGUAGE-TYPE': 'en',
				'APP-SEND-DATE': timestamp,
				'APP-VERIFICATION-STRING': createSaicRequestSignature(
					pathAndQuery,
					options.tenantId,
					accessToken,
					timestamp,
					contentType,
					'',
				),
				REGION: options.regionCode,
				'tenant-id': options.tenantId,
				'User-Type': 'app',
				'User-Agent': 'Europe/2.1.0 (iPad; iOS 18.5; Scale/2.00)',
				'blade-auth': accessToken,
				'event-id': eventId,
			};
			const result = await this.fetchResponse(
				requestUrl,
				{ method: 'GET', headers },
				Math.max(1, Math.min(5_000, deadline - this.monotonicNow())),
				signal,
			);
			if (!result.response.ok) {
				throw new SaicHttpError(
					`SAIC charging status failed with HTTP status ${result.response.status}`,
					result.response.status,
				);
			}
			const decodedBody = this.decodeResponseBody(result.response, result.body, 'charging status');
			let envelope: SaicApiEnvelope;
			try {
				envelope = JSON.parse(decodedBody) as SaicApiEnvelope;
			} catch {
				throw new Error('SAIC charging status returned an invalid response');
			}
			const returnCode = Number(envelope.code);
			const nextEventId = result.response.headers.get('event-id');
			this.debug(
				`GET ${requestPath} for ${vin} returned SAIC code ${formatSaicResponseCode(envelope.code)}, data keys: ${formatApiObjectKeys(envelope.data)}, next event-id: ${nextEventId ?? 'none'}`,
			);
			if (returnCode === 401 || returnCode === 403) {
				throw new SaicHttpError(`SAIC rejected charging status with code ${returnCode}`, returnCode);
			}
			if (
				![2, 3, 7].includes(returnCode) &&
				((Boolean(nextEventId) && envelope.data === undefined) || (returnCode !== 0 && eventId !== '0'))
			) {
				const remainingMs = deadline - this.monotonicNow();
				if (remainingMs < EVENT_POLL_INTERVAL_MS) {
					throw new Error(
						`SAIC charging status timed out while waiting for vehicle data (code ${formatSaicResponseCode(envelope.code)})`,
					);
				}
				await this.wait(EVENT_POLL_INTERVAL_MS, signal);
				if (nextEventId) {
					eventId = nextEventId;
				}
				continue;
			}
			if (returnCode !== 0) {
				throw new Error(`SAIC charging status failed with code ${formatSaicResponseCode(envelope.code)}`);
			}
			const chargingData = envelope.data;
			if (!chargingData || typeof chargingData !== 'object' || Array.isArray(chargingData)) {
				throw new Error(
					`SAIC charging status response did not contain data (code: ${formatSaicResponseCode(envelope.code)}, event-id: ${nextEventId ?? 'none'})`,
				);
			}
			const parseFields = (
				value: unknown,
				reservedFields: readonly string[],
			): Record<string, number | string | undefined> => {
				if (!value || typeof value !== 'object' || Array.isArray(value)) {
					return {};
				}
				const fields: Record<string, number | string | undefined> = {};
				const seenFields = new Set(reservedFields.map(field => field.toLowerCase()));
				for (const [field, raw] of Object.entries(value as Record<string, unknown>)) {
					const fieldName = resolveChargingFieldName(field);
					const canonicalKey = fieldName.toLowerCase();
					if (!isSafeApiIdSegment(field) || seenFields.has(canonicalKey)) {
						continue;
					}
					seenFields.add(canonicalKey);
					const numericString = typeof raw === 'string' && /^-?\d+(?:\.\d+)?$/.test(raw.trim());
					const identifier = typeof raw === 'string' && CHARGING_IDENTIFIER_FIELDS.has(canonicalKey);
					const numericValue =
						typeof raw === 'number'
							? raw
							: numericString && typeof raw === 'string'
								? Number(raw)
								: undefined;
					const value =
						identifier && typeof raw === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw)
							? raw
							: numericValue !== undefined &&
								  Number.isFinite(numericValue) &&
								  (numericValue !== -128 || canonicalKey === 'totalbatterycapacity')
								? numericValue
								: undefined;
					setOwnRecordField(fields, fieldName, value);
				}
				return fields;
			};
			const chrgMgmtData = parseFields(chargingData.chrgMgmtData, ['realtimePower']);
			const rvsChargeStatus = parseFields(chargingData.rvsChargeStatus, ['batteryAvailableEnergy']);
			if (Object.keys(chrgMgmtData).length === 0 && Object.keys(rvsChargeStatus).length === 0) {
				throw new Error('SAIC charging status response contained no charging fields');
			}
			return { chrgMgmtData, rvsChargeStatus };
		}
		throw new Error('SAIC charging status event polling exceeded its request limit');
	}

	/**
	 * Execute a verified SAIC vehicle-control action.
	 *
	 * @param options Account region and tenant settings.
	 * @param accessToken Token returned by {@link login}.
	 * @param vin Vehicle identification number.
	 * @param command Action to execute.
	 * @param signal Optional caller cancellation signal.
	 */
	public async sendVehicleCommand(
		options: SaicLoginOptions,
		accessToken: string,
		vin: string,
		command: SaicVehicleCommand,
		signal?: AbortSignal,
	): Promise<void> {
		const commandRequest = this.vehicleCommandRequest(command, vin);
		await this.sendSignedVehiclePost(options, accessToken, commandRequest, signal);
	}

	/**
	 * Set a seat-heating level using SAIC's vehicle-control parameters.
	 *
	 * @param options Account region and tenant settings.
	 * @param accessToken Token returned by {@link login}.
	 * @param vin Vehicle identification number.
	 * @param seat Seat to control.
	 * @param level Heating level from 0 (off) to 3 (high).
	 * @param signal Optional caller cancellation signal.
	 */
	public async sendVehicleSeatHeating(
		options: SaicLoginOptions,
		accessToken: string,
		vin: string,
		seat: 'driver' | 'passenger',
		level: number,
		signal?: AbortSignal,
	): Promise<void> {
		if (!Number.isInteger(level) || level < 0 || level > 3) {
			throw new Error('Seat heating level must be an integer from 0 to 3');
		}
		const param = (paramId: number, value: number): { paramId: number; paramValue: string } => ({
			paramId,
			paramValue: Buffer.from([value]).toString('base64'),
		});
		const hashedVin = createHash('sha256').update(vin, 'utf8').digest('hex');
		await this.sendSignedVehiclePost(
			options,
			accessToken,
			{
				path: '/vehicle/control',
				body: {
					rvcReqType: '5',
					rvcParams: [
						param(17, seat === 'driver' ? level : 0),
						param(18, seat === 'passenger' ? level : 0),
						{ paramId: 255, paramValue: Buffer.from([0, 0, 0, 0]).toString('base64') },
					],
					vin: hashedVin,
				},
			},
			signal,
		);
	}

	/**
	 * Apply a supported vehicle setting using the documented SAIC request format.
	 *
	 * @param options Account region and tenant settings.
	 * @param accessToken Token returned by {@link login}.
	 * @param vin Vehicle identification number.
	 * @param setting Setting values to apply.
	 * @param signal Optional caller cancellation signal.
	 */
	public async sendVehicleSetting(
		options: SaicLoginOptions,
		accessToken: string,
		vin: string,
		setting: SaicVehicleSetting,
		signal?: AbortSignal,
	): Promise<void> {
		const request = this.vehicleSettingRequest(setting, vin);
		await this.sendSignedVehiclePost(options, accessToken, request, signal);
	}

	/** Send an already model-validated climate action; no new API paths are guessed. */
	public async sendClimateControl(
		options: SaicLoginOptions,
		accessToken: string,
		vin: string,
		action: ClimateWireAction,
		signal?: AbortSignal,
	): Promise<void> {
		const param = (paramId: number, value: number | number[]): { paramId: number; paramValue: string } => ({
			paramId,
			paramValue: Buffer.from(Array.isArray(value) ? value : [value]).toString('base64'),
		});
		let type: string;
		let params: Array<{ paramId: number; paramValue: string }>;
		switch (action.kind) {
			case 'climateStop':
				await this.sendVehicleCommand(options, accessToken, vin, 'climateStop', signal);
				return;
			case 'rearDefrost':
				await this.sendVehicleCommand(
					options,
					accessToken,
					vin,
					action.enabled ? 'rearWindowHeatStart' : 'rearWindowHeatStop',
					signal,
				);
				return;
			case 'climate':
				if (
					![1, 2, 3, 5].includes(action.mode) ||
					!Number.isInteger(action.temperatureIndex) ||
					action.temperatureIndex < 1 ||
					action.temperatureIndex > 19
				) {
					throw new Error('Unsupported climate request');
				}
				type = '6';
				params = [
					param(19, action.mode),
					param(20, action.temperatureIndex),
					param(22, action.ac ? 1 : 0),
					param(255, [0, 0, 0, 0]),
				];
				break;
			case 'steering':
				type = '8';
				params = [param(24, action.enabled ? 1 : 0)];
				break;
			case 'frontSeats':
				if (![action.left, action.right].every(level => Number.isInteger(level) && level >= 0 && level <= 3)) {
					throw new Error('Unsupported seat level');
				}
				type = '5';
				params = [param(17, action.left), param(18, action.right), param(255, [0, 0, 0, 0])];
				break;
			case 'frontSeat':
				if (!Number.isInteger(action.level) || action.level < 0 || action.level > 3) {
					throw new Error('Unsupported seat level');
				}
				type = '5';
				params = [param(action.side === 'left' ? 17 : 18, action.level)];
				break;
			case 'rearSeat':
				type = '5';
				params = [param(action.side === 'left' ? 25 : 26, action.enabled ? 3 : 0)];
				break;
		}
		await this.sendSignedVehiclePost(
			options,
			accessToken,
			{
				path: '/vehicle/control',
				body: {
					rvcReqType: type,
					rvcParams: params,
					vin: createHash('sha256').update(vin, 'utf8').digest('hex'),
				},
			},
			signal,
		);
	}

	private async sendSignedVehiclePost(
		options: SaicLoginOptions,
		accessToken: string,
		commandRequest: SaicVehicleCommandRequest,
		signal?: AbortSignal,
	): Promise<void> {
		const body = JSON.stringify(commandRequest.body);
		const requestPath = commandRequest.path;
		const eventPolling = commandRequest.eventPolling !== false;
		const contentType = 'application/json';
		const baseUrl = options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`;
		const requestUrl = new URL(requestPath.replace(/^\/+/, ''), baseUrl);
		const deadline = this.monotonicNow() + 30_000;
		let eventId = '0';
		for (let requestCount = 0; requestCount < (eventPolling ? 11 : 1); requestCount++) {
			if (signal?.aborted) {
				throw signal.reason;
			}
			if (this.monotonicNow() >= deadline) {
				throw new Error('SAIC vehicle command timed out while waiting for confirmation');
			}
			const timestamp = String(this.now());
			const encryptedBody = encryptSaicRequestBody(
				requestPath,
				options.tenantId,
				accessToken,
				timestamp,
				contentType,
				body,
			);
			const headers: Record<string, string> = {
				Accept: 'application/json',
				'Accept-Encoding': 'gzip',
				'Content-Type': `${contentType};charset=utf-8`,
				'ORIGINAL-CONTENT-TYPE': contentType,
				'APP-CONTENT-ENCRYPTED': '1',
				'APP-LANGUAGE-TYPE': 'en',
				'APP-SEND-DATE': timestamp,
				'APP-VERIFICATION-STRING': createSaicRequestSignature(
					requestPath,
					options.tenantId,
					accessToken,
					timestamp,
					contentType,
					encryptedBody,
				),
				REGION: options.regionCode,
				'tenant-id': options.tenantId,
				'User-Type': 'app',
				'User-Agent': 'Europe/2.1.0 (iPad; iOS 18.5; Scale/2.00)',
				'blade-auth': accessToken,
				...(eventPolling ? { 'event-id': eventId } : {}),
			};
			const { response, body: responseText } = await this.fetchResponse(
				requestUrl,
				{ method: 'POST', headers, body: encryptedBody },
				Math.max(1, Math.min(5_000, deadline - this.monotonicNow())),
				signal,
			);
			if (!response.ok) {
				throw new SaicHttpError(
					`SAIC vehicle command failed with HTTP status ${response.status}`,
					response.status,
				);
			}
			if (!eventPolling && responseText.trim() === '') {
				return;
			}
			const decodedBody = this.decodeResponseBody(response, responseText, 'vehicle command');
			let envelope: SaicApiEnvelope;
			try {
				envelope = JSON.parse(decodedBody) as SaicApiEnvelope;
			} catch {
				throw new Error('SAIC vehicle command returned an invalid response');
			}
			const returnCode = Number(envelope.code);
			const nextEventId = response.headers.get('event-id');
			if (returnCode === 401 || returnCode === 403) {
				throw new SaicHttpError(`SAIC rejected vehicle command with code ${returnCode}`, returnCode);
			}
			if (!eventPolling) {
				if (returnCode !== 0) {
					throw new Error(`SAIC rejected vehicle command with code ${formatSaicResponseCode(envelope.code)}`);
				}
				return;
			}
			if ([2, 3, 7].includes(returnCode)) {
				throw new Error(`SAIC rejected vehicle command with code ${formatSaicResponseCode(envelope.code)}`);
			}
			if (nextEventId && envelope.data === undefined) {
				eventId = nextEventId;
			} else if (returnCode !== 0 && eventId !== '0') {
				eventId = nextEventId ?? eventId;
			} else if (returnCode !== 0) {
				throw new Error(`SAIC rejected vehicle command with code ${formatSaicResponseCode(envelope.code)}`);
			} else if (envelope.data !== undefined) {
				return;
			} else if (!nextEventId) {
				throw new Error('SAIC vehicle command response contained neither data nor an event id');
			}
			const remainingMs = deadline - this.monotonicNow();
			if (remainingMs < EVENT_POLL_INTERVAL_MS) {
				throw new Error('SAIC vehicle command timed out while waiting for confirmation');
			}
			await this.wait(EVENT_POLL_INTERVAL_MS, signal);
		}
		throw new Error('SAIC vehicle command exceeded its event polling limit');
	}

	private vehicleSettingRequest(setting: SaicVehicleSetting, vin: string): SaicVehicleCommandRequest {
		const hashedVin = createHash('sha256').update(vin, 'utf8').digest('hex');
		if (setting.type === 'climateTemperature') {
			if (!Number.isInteger(setting.value) || setting.value < 0 || setting.value > 255) {
				throw new Error('Climate temperature index must be an integer from 0 to 255');
			}
			return {
				path: '/vehicle/control',
				body: {
					rvcParams: [
						{ paramId: 19, paramValue: Buffer.from([2]).toString('base64') },
						{ paramId: 20, paramValue: Buffer.from([setting.value]).toString('base64') },
						{ paramId: 255, paramValue: Buffer.from([0, 0, 0, 0]).toString('base64') },
					],
					rvcReqType: '6',
					vin: hashedVin,
				},
			};
		}
		if (setting.type === 'chargingSettings') {
			if (!Number.isInteger(setting.targetSoc) || setting.targetSoc < 1 || setting.targetSoc > 7) {
				throw new Error('Charge target code must be an integer from 1 to 7');
			}
			if (!Number.isInteger(setting.currentLimit) || setting.currentLimit < 1 || setting.currentLimit > 4) {
				throw new Error('Charge current limit code must be an integer from 1 to 4');
			}
			return {
				path: '/vehicle/charging/setting',
				body: {
					onBdChrgTrgtSOCReq: setting.targetSoc,
					altngChrgCrntReq: setting.currentLimit,
					tboxV2XSpSOCReq: 0,
					vin: hashedVin,
				},
			};
		}
		if (setting.type === 'chargingSchedule') {
			const start = this.parseTime(setting.start);
			const end = this.parseTime(setting.end);
			if (![1, 2, 3].includes(setting.mode)) {
				throw new Error('Charging schedule mode must be 1, 2, or 3');
			}
			return {
				path: '/vehicle/charging/reservation',
				body: {
					rsvanStHour: start.hour,
					rsvanStMintue: start.minute,
					rsvanSpHour: end.hour,
					rsvanSpMintue: end.minute,
					tboxAdpPubChrgSttnReq: 1,
					tboxReserCtrlReq: setting.mode,
					vin: hashedVin,
				},
			};
		}
		const parsedStart = this.parseTime(setting.start);
		const currentTime = this.now();
		const now = new Date(currentTime);
		now.setHours(parsedStart.hour, parsedStart.minute, 0, 0);
		if (now.getTime() < currentTime) {
			now.setDate(now.getDate() + 1);
		}
		return {
			path: '/charging/batteryHeating',
			eventPolling: false,
			body: {
				startTime: setting.enabled ? now.getTime() : 0,
				status: setting.enabled ? 1 : 0,
				vin: hashedVin,
			},
		};
	}

	private parseTime(value: string): { hour: number; minute: number } {
		const match = /^(?:([01]?[0-9]|2[0-3]):([0-5][0-9]))$/.exec(value);
		if (!match) {
			throw new Error(`Invalid time value: ${value}`);
		}
		return { hour: Number(match[1]), minute: Number(match[2]) };
	}

	private vehicleCommandRequest(command: SaicVehicleCommand, vin: string): SaicVehicleCommandRequest {
		const hashedVin = createHash('sha256').update(vin, 'utf8').digest('hex');
		if (command === 'batteryHeatStart' || command === 'batteryHeatStop') {
			return {
				path: '/vehicle/charging/ptcHeat',
				body: { ptcHeatReq: command === 'batteryHeatStart' ? 1 : 2, vin: hashedVin },
			};
		}
		if (command === 'chargingStart' || command === 'chargingStop') {
			return {
				path: '/vehicle/charging/control',
				body: {
					chrgCtrlReq: command === 'chargingStart' ? 1 : 2,
					tboxV2XReq: 0,
					tboxEleccLckCtrlReq: 0,
					vin: hashedVin,
				},
			};
		}
		if (command === 'chargingPortLock' || command === 'chargingPortUnlock') {
			return {
				path: '/vehicle/charging/control',
				body: {
					chrgCtrlReq: 0,
					tboxV2XReq: 0,
					tboxEleccLckCtrlReq: command === 'chargingPortUnlock' ? 2 : 1,
					vin: hashedVin,
				},
			};
		}
		if (command === 'closeBoot') {
			return {
				path: '/vehicle/control',
				body: { rvcReqType: '9', rvcParams: [{ paramId: 31, paramValue: 'Ag==' }], vin: hashedVin },
			};
		}
		if (command === 'ventilateWindows' || command === 'openWindows' || command === 'closeWindows') {
			return {
				path: '/vehicle/control',
				body: {
					rvcReqType: '3',
					rvcParams: [8, 9, 10, 11, 12, 13].map(paramId => ({
						paramId,
						paramValue: Buffer.from([
							paramId === 8
								? 0
								: paramId === 13
									? command === 'ventilateWindows'
										? 1
										: command === 'openWindows'
											? 2
											: 0
									: 1,
						]).toString('base64'),
					})),
					vin: hashedVin,
				},
			};
		}
		const rvcReqType =
			command === 'lock'
				? '1'
				: command === 'unlock' || command === 'openBoot'
					? '2'
					: command.startsWith('driverSeatHeat') || command.startsWith('passengerSeatHeat')
						? '5'
						: command === 'rearWindowHeatStart' || command === 'rearWindowHeatStop'
							? '32'
							: command === 'findMyCar'
								? '0'
								: '6';
		return {
			path: '/vehicle/control',
			body: { rvcParams: this.vehicleCommandParams(command), rvcReqType, vin: hashedVin },
		};
	}

	private vehicleCommandParams(command: SaicVehicleCommand): Array<{ paramId: number; paramValue: string }> | null {
		const param = (paramId: number, value: number | number[]): { paramId: number; paramValue: string } => ({
			paramId,
			paramValue: Buffer.from(Array.isArray(value) ? value : [value]).toString('base64'),
		});
		if (command === 'lock') {
			return null;
		}
		if (command === 'unlock' || command === 'openBoot') {
			return [
				param(4, 0),
				param(5, 0),
				param(6, 0),
				param(7, command === 'openBoot' ? 2 : 3),
				param(255, [0, 0, 0, 0]),
			];
		}
		if (command === 'climateStart') {
			return [param(19, 2), param(20, 8), param(255, [0, 0, 0, 0])];
		}
		if (command === 'climateStop') {
			return [param(19, 0), param(22, 0), param(255, [0, 0, 0, 0])];
		}
		if (command === 'frontDefrost') {
			return [param(19, 5), param(20, 8), param(22, 1), param(255, [0, 0, 0, 0])];
		}
		if (command === 'rearWindowHeatStart' || command === 'rearWindowHeatStop') {
			return [param(23, command === 'rearWindowHeatStart' ? 1 : 0), param(255, [0, 0, 0, 0])];
		}
		if (command.startsWith('driverSeatHeat') || command.startsWith('passengerSeatHeat')) {
			const driver = command.startsWith('driver');
			const level = command.endsWith('Low')
				? 1
				: command.endsWith('Medium')
					? 2
					: command.endsWith('High')
						? 3
						: 0;
			return [param(17, driver ? level : 0), param(18, driver ? 0 : level), param(255, [0, 0, 0, 0])];
		}
		if (command === 'findMyCar') {
			return [param(1, 1), param(2, 1), param(3, 1), param(255, [0, 0, 0, 0])];
		}
		return [];
	}

	private async fetchResponse(
		url: URL,
		init: RequestInit,
		timeoutMs: number,
		signal?: AbortSignal,
	): Promise<{ response: Response; body: string }> {
		const controller = new AbortController();
		const clearTimer = this.timerFunctions.setTimeout(
			() => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
			timeoutMs,
		);
		const abort = (): void => controller.abort(signal?.reason);
		if (signal?.aborted) {
			abort();
		} else if (signal) {
			signal.addEventListener('abort', abort, { once: true });
		}
		try {
			const response = await this.fetchFunction(url, { ...init, signal: controller.signal });
			try {
				return { response, body: await response.text() };
			} catch (error) {
				throw new SaicBodyReadError(this.errorMessage(error));
			}
		} finally {
			clearTimer();
			signal?.removeEventListener('abort', abort);
		}
	}

	private errorMessage(error: unknown): string {
		return error instanceof Error ? error.message : 'Unknown error';
	}

	private decodeResponseBody(response: Response, responseText: string, context: string): string {
		const responseTimestamp = response.headers.get('APP-SEND-DATE');
		const responseContentType = response.headers.get('ORIGINAL-CONTENT-TYPE');
		if (!responseTimestamp || !responseContentType) {
			return responseText;
		}
		try {
			return decryptSaicResponseBody(responseText, responseTimestamp, responseContentType);
		} catch (error) {
			throw new Error(`SAIC ${context} response could not be decrypted: ${this.errorMessage(error)}`);
		}
	}

	/**
	 * Send a status request and normalize its response.
	 *
	 * @param options Account region and tenant settings.
	 * @param accessToken Token returned by {@link login}.
	 * @param vin Vehicle identification number.
	 * @param requestPath SAIC status endpoint path.
	 * @param useEventId Whether this request asks the vehicle for a live response.
	 * @param signal Optional caller cancellation signal.
	 */
	private async requestVehicleStatus(
		options: SaicLoginOptions,
		accessToken: string,
		vin: string,
		requestPath: string,
		useEventId: boolean,
		signal?: AbortSignal,
	): Promise<SaicVehicleStatus> {
		const contentType = 'application/json';
		const query = new URLSearchParams({
			vin: createHash('sha256').update(vin, 'utf8').digest('hex'),
			vehStatusReqType: '2',
		});
		const baseHeaders: Record<string, string> = {
			Accept: 'application/json',
			'Accept-Encoding': 'gzip',
			'Content-Type': `${contentType};charset=utf-8`,
			'ORIGINAL-CONTENT-TYPE': contentType,
			'APP-CONTENT-ENCRYPTED': '1',
			'APP-LANGUAGE-TYPE': 'en',
			REGION: options.regionCode,
			'tenant-id': options.tenantId,
			'User-Type': 'app',
			'User-Agent': 'Europe/2.1.0 (iPad; iOS 18.5; Scale/2.00)',
			'blade-auth': accessToken,
		};
		const baseUrl = options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`;
		const requestUrl = new URL(`${requestPath.replace(/^\/+/, '')}?${query.toString()}`, baseUrl);
		const deadline = this.monotonicNow() + (useEventId ? 30_000 : 15_000);
		let eventId = '0';
		let requestCount = 0;
		let envelope: SaicApiEnvelope;
		let responseHeaders: Headers;
		while (true) {
			if (signal?.aborted) {
				throw signal.reason;
			}
			if (useEventId && this.monotonicNow() >= deadline) {
				throw new RetryableVehicleStatusError('SAIC vehicle status timed out while waiting for vehicle data');
			}
			if (requestCount >= 11) {
				throw new RetryableVehicleStatusError('SAIC vehicle status event polling exceeded its request limit');
			}
			const timestamp = String(this.now());
			const headers = { ...baseHeaders };
			headers['APP-SEND-DATE'] = timestamp;
			headers['APP-VERIFICATION-STRING'] = createSaicRequestSignature(
				`${requestPath}?${query.toString()}`,
				options.tenantId,
				accessToken,
				timestamp,
				contentType,
				'',
			);
			if (useEventId) {
				headers['event-id'] = eventId;
			}
			let result: { response: Response; body: string };
			let requestStartedAt = this.now();
			try {
				requestCount++;
				const requestTimeoutMs = Math.ceil(
					Math.max(1, Math.min(useEventId ? 5_000 : 15_000, deadline - this.monotonicNow())),
				);
				requestStartedAt = this.now();
				this.debug(
					`GET ${requestPath} for ${vin}, request ${requestCount}, timeout ${requestTimeoutMs}ms, event-id ${useEventId ? eventId : 'none'}`,
				);
				result = await this.fetchResponse(requestUrl, { method: 'GET', headers }, requestTimeoutMs, signal);
				this.debug(
					`GET ${requestPath} for ${vin} received response and body after ${this.now() - requestStartedAt}ms`,
				);
			} catch (error) {
				if (signal?.aborted) {
					throw signal.reason;
				}
				if (error instanceof SaicBodyReadError) {
					throw new RetryableVehicleStatusError(
						`SAIC vehicle status response could not be read: ${error.message}`,
					);
				}
				const details = error instanceof Error ? error.message : 'Unknown network error';
				this.debug(
					`GET ${requestPath} for ${vin} failed after ${this.now() - requestStartedAt}ms before response: ${details}`,
				);
				throw new RetryableVehicleStatusError(
					`SAIC vehicle status request failed before a response was received: ${details}`,
				);
			}

			const { response, body: responseText } = result;
			this.debug(
				`GET ${requestPath} for ${vin} returned HTTP ${response.status}, ${responseText.length} response characters`,
			);
			if (!response.ok) {
				if (response.status === 429 || response.status >= 500) {
					throw new RetryableVehicleStatusError(
						`SAIC vehicle status failed with HTTP status ${response.status}`,
					);
				}
				throw new SaicHttpError(
					`SAIC vehicle status failed with HTTP status ${response.status}`,
					response.status,
				);
			}

			const decodedBody = this.decodeResponseBody(response, responseText, 'vehicle status');

			try {
				envelope = JSON.parse(decodedBody) as SaicApiEnvelope;
			} catch {
				this.debug(`GET ${requestPath} for ${vin} returned invalid JSON`);
				throw new Error('SAIC vehicle status returned an invalid response');
			}
			responseHeaders = response.headers;
			const nextEventId = response.headers.get('event-id');
			this.debug(
				`GET ${requestPath} for ${vin} returned SAIC code ${formatSaicResponseCode(envelope.code)}, data keys: ${formatApiObjectKeys(envelope.data)}, next event-id: ${nextEventId ?? 'none'}`,
			);
			const returnCode = Number(envelope.code);
			if (returnCode === 401 || returnCode === 403) {
				throw new SaicHttpError(`SAIC rejected vehicle status with code ${returnCode}`, returnCode);
			}
			if (
				useEventId &&
				![2, 3, 7].includes(returnCode) &&
				((Boolean(nextEventId) && envelope.data === undefined) || (returnCode !== 0 && eventId !== '0'))
			) {
				const remainingMs = deadline - this.monotonicNow();
				if (remainingMs < EVENT_POLL_INTERVAL_MS) {
					throw new RetryableVehicleStatusError(
						`SAIC vehicle status timed out while waiting for vehicle data (code ${formatSaicResponseCode(envelope.code)})`,
					);
				}
				await this.wait(EVENT_POLL_INTERVAL_MS, signal);
				if (nextEventId) {
					eventId = nextEventId;
				}
				continue;
			}
			if (returnCode === 4) {
				throw new SaicRemoteInstructionError('SAIC could not execute the remote vehicle request (code 4)');
			}
			if (useEventId && returnCode === 0 && envelope.data === undefined && this.monotonicNow() >= deadline) {
				throw new RetryableVehicleStatusError('SAIC vehicle status timed out while waiting for vehicle data');
			}
			break;
		}

		if (Number(envelope.code) !== 0) {
			const responseCode = formatSaicResponseCode(envelope.code);
			if (Number(envelope.code) === 1) {
				throw new Error(`SAIC vehicle status request timed out with code ${responseCode}`);
			}
			throw new Error(`SAIC vehicle status request was rejected with code ${responseCode}`);
		}
		if (
			!envelope.data?.basicVehicleStatus ||
			typeof envelope.data.basicVehicleStatus !== 'object' ||
			Array.isArray(envelope.data.basicVehicleStatus)
		) {
			const responseKeys = formatApiObjectKeys(envelope);
			const responseEventId = useEventId ? responseHeaders.get('event-id') : null;
			const dataType =
				envelope.data === null ? 'null' : Array.isArray(envelope.data) ? 'array' : typeof envelope.data;
			const dataKeys = formatApiObjectKeys(envelope.data);
			this.debug(
				`GET ${requestPath} for ${vin} status shape invalid: code ${formatSaicResponseCode(envelope.code)}, data type ${dataType}, data keys ${dataKeys}`,
			);
			throw new Error(
				`SAIC vehicle status response did not contain basic status data (code: ${formatSaicResponseCode(envelope.code)}, response keys: ${responseKeys}, data type: ${dataType}, data keys: ${dataKeys}${responseEventId ? `, event-id: ${responseEventId}` : ''})`,
			);
		}
		if (
			envelope.data.statusTime !== undefined &&
			envelope.data.statusTime !== null &&
			(typeof envelope.data.statusTime !== 'number' ||
				!isVehicleStatusTimestampValid(envelope.data.statusTime, this.now()))
		) {
			throw new Error('SAIC vehicle status timestamp is outside the trusted freshness window');
		}

		const rawStatus = envelope.data.basicVehicleStatus as Record<string, unknown>;
		const basicVehicleStatus: Record<string, number | undefined> = {};
		const acceptedFields: string[] = [];
		const ignoredFields: string[] = [];
		const seenStatusFields = new Set(['statusTime', 'onlineStatus'].map(field => field.toLowerCase()));
		const acceptStatusField = (field: string, source: string): boolean => {
			const canonicalField = field.toLowerCase();
			if (!isSafeApiIdSegment(field)) {
				ignoredFields.push(INVALID_API_FIELD_NAME);
				return false;
			}
			if (seenStatusFields.has(canonicalField)) {
				ignoredFields.push(source);
				return false;
			}
			seenStatusFields.add(canonicalField);
			return true;
		};
		for (const [apiField, value] of Object.entries(rawStatus)) {
			if (!acceptStatusField(apiField, apiField)) {
				continue;
			}
			const field = resolveVehicleStatusFieldName(apiField);
			if (typeof value === 'number' && Number.isFinite(value) && value !== -128) {
				setOwnRecordField(basicVehicleStatus, field, value);
				acceptedFields.push(field);
			} else {
				setOwnRecordField(basicVehicleStatus, field, undefined);
				ignoredFields.push(field);
			}
		}
		const gpsPosition = envelope.data.gpsPosition;
		if (gpsPosition && typeof gpsPosition === 'object' && !Array.isArray(gpsPosition)) {
			const wayPoint = (gpsPosition as Record<string, unknown>).wayPoint;
			if (wayPoint && typeof wayPoint === 'object' && !Array.isArray(wayPoint)) {
				const wayPointRecord = wayPoint as Record<string, unknown>;
				for (const [field, value] of Object.entries(wayPointRecord)) {
					const source = `gpsPosition.wayPoint.${field}`;
					if (!isSafeApiIdSegment(field)) {
						ignoredFields.push(INVALID_API_FIELD_NAME);
						continue;
					}
					if (
						field.toLowerCase() === 'position' &&
						value &&
						typeof value === 'object' &&
						!Array.isArray(value)
					) {
						for (const [positionField, positionValue] of Object.entries(value as Record<string, unknown>)) {
							const positionSource = `${source}.${positionField}`;
							if (!isSafeApiIdSegment(positionField)) {
								ignoredFields.push(INVALID_API_FIELD_NAME);
								continue;
							}
							const statusField = resolveVehicleStatusFieldName(
								`gps${positionField[0].toUpperCase()}${positionField.slice(1)}`,
							);
							if (!acceptStatusField(statusField, positionSource)) {
								continue;
							}
							if (
								typeof positionValue === 'number' &&
								Number.isFinite(positionValue) &&
								positionValue !== -128
							) {
								setOwnRecordField(basicVehicleStatus, statusField, positionValue);
								acceptedFields.push(statusField);
							} else {
								setOwnRecordField(basicVehicleStatus, statusField, undefined);
								ignoredFields.push(positionSource);
							}
						}
						continue;
					}
					const statusField = resolveVehicleStatusFieldName(
						field.toLowerCase() === 'speed' ? 'speed' : `gps${field[0].toUpperCase()}${field.slice(1)}`,
					);
					if (!acceptStatusField(statusField, source)) {
						continue;
					}
					if (typeof value === 'number' && Number.isFinite(value) && value !== -128) {
						setOwnRecordField(basicVehicleStatus, statusField, value);
						acceptedFields.push(statusField);
					} else {
						setOwnRecordField(basicVehicleStatus, statusField, undefined);
						ignoredFields.push(source);
					}
				}
			}
		}
		this.debug(
			`GET ${requestPath} for ${vin} parsed ${acceptedFields.length} status fields [${acceptedFields.join(', ')}]; ignored fields [${ignoredFields.join(', ') || 'none'}]`,
		);
		if (acceptedFields.length === 0) {
			throw new Error('SAIC vehicle status response contained no usable vehicle fields');
		}

		return {
			basicVehicleStatus,
			...(typeof envelope.data.statusTime === 'number' && Number.isFinite(envelope.data.statusTime)
				? { statusTime: envelope.data.statusTime }
				: {}),
			...(typeof envelope.data.onlineStatus === 'number' && Number.isFinite(envelope.data.onlineStatus)
				? { onlineStatus: envelope.data.onlineStatus }
				: {}),
		};
	}
}
