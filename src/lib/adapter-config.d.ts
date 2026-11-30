// This file extends the AdapterConfig type from "@iobroker/types"

import type { PollingMode } from '../config';

// Augment the globally declared type ioBroker.AdapterConfig
declare global {
	namespace ioBroker {
		interface AdapterConfig {
			region?: string;
			pollIntervalSeconds?: number;
			pollingMode?: PollingMode;
			powerSavingCacheIntervalSeconds?: number;
			powerSavingActiveIntervalSeconds?: number;
			powerSavingAfterShutdownIntervalSeconds?: number;
			powerSavingAfterShutdownGraceSeconds?: number;
			powerSavingParkedIntervalMinutes?: number;
			powerSavingMaxLiveAttempts?: number;
			powerSavingEventsEnabled?: boolean;
			powerSavingEventIntervalSeconds?: number;
			powerSavingRefreshAfterCommand?: boolean;
			accountType?: 'email' | 'phone';
			credentialId?: string;
			phoneCountryCode?: string;
		}
	}
}

// this is required so the above AdapterConfig is found by TypeScript / type checking
export {};