import { getRuntimeName, supportedLanguages, type SupportedLanguage } from './runtime-translations';

export type CommandFeedbackStatus = 'inProgress' | 'apiConfirmed' | 'failed' | 'interrupted';

const feedbackTranslationKeys: Record<CommandFeedbackStatus, string> = {
	inProgress: 'commandFeedbackInProgress',
	apiConfirmed: 'commandFeedbackApiConfirmed',
	failed: 'commandFeedbackFailed',
	interrupted: 'commandFeedbackInterrupted',
};

const commandSucceeded: Record<CommandFeedbackStatus, boolean> = {
	inProgress: false,
	apiConfirmed: true,
	failed: false,
	interrupted: false,
};

/** Tracks and serializes per-vehicle command feedback attempts. */
export class CommandFeedbackSequence {
	private readonly currentAttemptByVehicle = new Map<string, number>();
	private readonly pendingWritesByVehicle = new Map<string, Promise<void>>();

	/**
	 * Starts a new feedback generation for a vehicle.
	 *
	 * @param vin Vehicle identifier.
	 */
	public beginAttempt(vin: string): number {
		const key = vin.toLowerCase();
		const attempt = (this.currentAttemptByVehicle.get(key) ?? 0) + 1;
		this.currentAttemptByVehicle.set(key, attempt);
		return attempt;
	}

	/**
	 * Serializes state writes and skips feedback from superseded attempts.
	 *
	 * @param vin Vehicle identifier.
	 * @param attempt Generation returned by {@link beginAttempt}.
	 * @param write Asynchronous state-write operation.
	 */
	public writeIfCurrent(vin: string, attempt: number, write: () => Promise<void>): Promise<void> {
		const key = vin.toLowerCase();
		const previous = this.pendingWritesByVehicle.get(key) ?? Promise.resolve();
		const next = previous
			.catch(() => undefined)
			.then(async () => {
				if (this.currentAttemptByVehicle.get(key) === attempt) {
					await write();
				}
			});
		this.pendingWritesByVehicle.set(key, next);
		return next;
	}
}

/**
 * Returns whether SAIC confirmed the command API action.
 *
 * @param status Feedback status.
 */
export function isCommandSuccessful(status: CommandFeedbackStatus): boolean {
	return commandSucceeded[status];
}

/**
 * Formats command feedback from trusted translation keys, without including API response content.
 *
 * @param commandId Runtime translation key for the command or action.
 * @param status Feedback status.
 * @param language Configured ioBroker language.
 */
export function formatCommandFeedback(commandId: string, status: CommandFeedbackStatus, language: string): string {
	const selectedLanguage: SupportedLanguage = supportedLanguages.find(item => item === language) ?? 'en';
	const commandName = getRuntimeName(commandId)[selectedLanguage];
	return getRuntimeName(feedbackTranslationKeys[status])[selectedLanguage].replace('%s', commandName);
}

/**
 * Finds an unfinished feedback value regardless of the language used when it was written.
 *
 * @param feedbackValue Persisted last-command text.
 * @param commandIds Runtime translation keys that can identify a command attempt.
 */
export function findInProgressCommandFeedback(
	feedbackValue: unknown,
	commandIds: readonly string[],
): string | undefined {
	if (typeof feedbackValue !== 'string') {
		return undefined;
	}
	for (const commandId of commandIds) {
		if (
			supportedLanguages.some(
				language => formatCommandFeedback(commandId, 'inProgress', language) === feedbackValue,
			)
		) {
			return commandId;
		}
	}
	return undefined;
}
