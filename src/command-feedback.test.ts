import { expect } from 'chai';
import {
	CommandFeedbackSequence,
	findInProgressCommandFeedback,
	formatCommandFeedback,
	isCommandSuccessful,
} from './command-feedback';
import { getRuntimeName, supportedLanguages } from './runtime-translations';

describe('command API feedback', () => {
	it('maps only API-confirmed actions to success', () => {
		expect(isCommandSuccessful('inProgress')).to.equal(false);
		expect(isCommandSuccessful('apiConfirmed')).to.equal(true);
		expect(isCommandSuccessful('failed')).to.equal(false);
		expect(isCommandSuccessful('interrupted')).to.equal(false);
	});

	it('keeps the latest attempted command after a stale API completion and asynchronous writes', async () => {
		const sequence = new CommandFeedbackSequence();
		const originalAttempt = sequence.beginAttempt('VIN-123');
		let startOriginalWrite!: () => void;
		const started = new Promise<void>(resolve => {
			startOriginalWrite = resolve;
		});
		let releaseOriginalWrite!: () => void;
		const originalWriteGate = new Promise<void>(resolve => {
			releaseOriginalWrite = resolve;
		});
		const persisted: string[] = [];

		const originalWrite = sequence.writeIfCurrent('VIN-123', originalAttempt, async () => {
			persisted.push('original in-progress text started');
			startOriginalWrite();
			await originalWriteGate;
			persisted.push('original in-progress success flag');
		});
		await started;

		const rejectedAttempt = sequence.beginAttempt('vin-123');
		const rejectedWrite = sequence.writeIfCurrent('vin-123', rejectedAttempt, () => {
			persisted.push('newer rejected request text');
			persisted.push('newer rejected request success flag');
			return Promise.resolve();
		});
		const staleCompletion = sequence.writeIfCurrent('VIN-123', originalAttempt, () => {
			persisted.push('stale API completion');
			return Promise.resolve();
		});
		releaseOriginalWrite();
		await Promise.all([originalWrite, rejectedWrite, staleCompletion]);

		expect(persisted).to.deep.equal([
			'original in-progress text started',
			'original in-progress success flag',
			'newer rejected request text',
			'newer rejected request success flag',
		]);
	});

	it('recognizes persisted in-progress feedback across language changes without rewriting terminal results', () => {
		const commandIds = ['lock', 'climateTemperatureApply'];
		const germanProgress = formatCommandFeedback('lock', 'inProgress', 'de');

		expect(findInProgressCommandFeedback(germanProgress, commandIds)).to.equal('lock');
		expect(formatCommandFeedback('lock', 'interrupted', 'en')).to.equal(
			'No result before shutdown; API outcome unknown: Lock doors',
		);
		for (const status of ['apiConfirmed', 'failed', 'interrupted'] as const) {
			expect(findInProgressCommandFeedback(formatCommandFeedback('lock', status, 'de'), commandIds)).to.equal(
				undefined,
			);
		}
	});

	it('formats each feedback status using the configured language and translated command name', () => {
		const statuses = [
			['inProgress', 'commandFeedbackInProgress'],
			['apiConfirmed', 'commandFeedbackApiConfirmed'],
			['failed', 'commandFeedbackFailed'],
			['interrupted', 'commandFeedbackInterrupted'],
		] as const;

		for (const language of supportedLanguages) {
			for (const [status, translationKey] of statuses) {
				const template = getRuntimeName(translationKey)[language];
				const commandName = getRuntimeName('climateStart')[language];
				expect(formatCommandFeedback('climateStart', status, language)).to.equal(
					template.replace('%s', commandName),
				);
			}
		}
	});

	it('falls back to English for unsupported languages and describes API acceptance, not execution', () => {
		const feedback = formatCommandFeedback('lock', 'apiConfirmed', 'unsupported');

		expect(feedback).to.equal('SAIC API accepted Lock doors');
		expect(feedback).not.to.match(/executed|physically/i);
	});
});
