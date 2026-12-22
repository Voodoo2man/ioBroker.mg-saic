const LOGIN_REJECTION_GRACE_MS = 60_000;

/** Minimal Admin getHealth contract; the adapter still supports older ioBroker typings. */
interface LoginHealthFinding {
	check: 'loginRejected';
	severity: 'error';
	lens: 'running';
	title: { en: string; de: string };
	message: { en: string; de: string };
}

/** A response explicitly rejected by the SAIC login endpoint, not a transport failure. */
export class SaicLoginRejectedError extends Error {
	/**
	 * @param code A numeric SAIC response code, or undefined if the response did not contain a usable code.
	 */
	public constructor(public readonly code: number | undefined) {
		super(`SAIC login was rejected with code ${code ?? 'unknown'}`);
		this.name = 'SaicLoginRejectedError';
	}
}

/** Tracks only the outcomes of existing login calls; reporting never initiates a request. */
export class LoginHealth {
	private attempt = 0;
	private latestOutcome = 0;
	private rejection?: { code: number; since: number; confirmed: boolean };

	/** Order overlapping login attempts so stale replies cannot supersede newer outcomes. */
	public begin(): number {
		return ++this.attempt;
	}

	/**
	 * @param attempt Identifier returned by begin.
	 * @param now Current time in milliseconds.
	 * @param error Optional failure. No failure marks a successful login.
	 */
	public finish(attempt: number, now: number, error?: unknown): void {
		if (attempt <= this.latestOutcome) {
			return;
		}
		this.latestOutcome = attempt;
		const code = error instanceof SaicLoginRejectedError ? error.code : undefined;
		if (code === undefined || code === 0 || code === 429) {
			this.rejection = undefined;
			return;
		}
		if (this.rejection?.code !== code) {
			this.rejection = { code, since: now, confirmed: false };
		} else if (now - this.rejection.since >= LOGIN_REJECTION_GRACE_MS) {
			this.rejection.confirmed = true;
		}
	}

	/** Return current findings without embedding any provider response or account data. */
	public findings(): LoginHealthFinding[] {
		if (!this.rejection?.confirmed) {
			return [];
		}
		return [
			{
				check: 'loginRejected',
				severity: 'error',
				lens: 'running',
				title: { en: 'iSmart login rejected', de: 'iSmart-Anmeldung abgelehnt' },
				message: {
					en: 'SAIC repeatedly rejected the login. Check whether you can sign in to the iSmart app, then verify the region, login method and selected credential in the adapter settings.',
					de: 'SAIC hat die Anmeldung wiederholt abgelehnt. Prüfe den Login in der iSmart-App und danach Region, Anmeldeart und ausgewählte Zugangsdaten in den Adaptereinstellungen.',
				},
			},
		];
	}
}
