import { expect } from 'chai';
import { LoginHealth, SaicLoginRejectedError } from './login-health';

describe('LoginHealth', () => {
	it('requires the same explicit rejection after the retry grace period', () => {
		const health = new LoginHealth();
		const rejected = new SaicLoginRejectedError(15033);
		health.finish(health.begin(), 0, rejected);
		health.finish(health.begin(), 59_999, rejected);
		expect(health.findings()).to.deep.equal([]);
		health.finish(health.begin(), 60_000, rejected);
		const [finding] = health.findings();
		expect(health.findings()).to.have.lengthOf(1);
		expect(finding).to.include({ check: 'loginRejected', severity: 'error', lens: 'running' });
		expect(finding.message.de).to.include('iSmart-App');
		expect(JSON.stringify(finding)).not.to.include('15033');
	});

	it('clears a confirmed finding immediately on a successful login', () => {
		const health = new LoginHealth();
		const rejected = new SaicLoginRejectedError(15033);
		health.finish(health.begin(), 0, rejected);
		health.finish(health.begin(), 60_000, rejected);
		expect(health.findings()).to.have.lengthOf(1);
		health.finish(health.begin(), 60_001);
		expect(health.findings()).to.deep.equal([]);
	});

	it('does not convert transient, malformed, or throttled requests into a finding', () => {
		const health = new LoginHealth();
		for (const error of [
			new Error('SAIC login failed with HTTP status 503'),
			new Error('SAIC login request timed out'),
			new SaicLoginRejectedError(undefined),
			new SaicLoginRejectedError(429),
		]) {
			health.finish(health.begin(), 0, error);
			health.finish(health.begin(), 60_000, error);
			expect(health.findings()).to.deep.equal([]);
		}
	});

	it('restarts its grace period when the failure evidence changes', () => {
		const health = new LoginHealth();
		health.finish(health.begin(), 0, new SaicLoginRejectedError(15033));
		health.finish(health.begin(), 60_000, new SaicLoginRejectedError(1001));
		expect(health.findings()).to.deep.equal([]);
		health.finish(health.begin(), 120_000, new SaicLoginRejectedError(1001));
		expect(health.findings()).to.have.lengthOf(1);
	});

	it('does not allow a stale rejection to overwrite a newer successful attempt', () => {
		const health = new LoginHealth();
		const rejected = new SaicLoginRejectedError(15033);
		health.finish(health.begin(), 0, rejected);
		const older = health.begin();
		health.finish(health.begin(), 60_000);
		health.finish(older, 60_001, rejected);
		expect(health.findings()).to.deep.equal([]);
		health.finish(health.begin(), 60_002, rejected);
		expect(health.findings()).to.deep.equal([]);
	});
});
