import { reactConfig, esmConfig } from '@iobroker/ox-config';

export default {
	...reactConfig,
	options: undefined,
	extends: [...esmConfig.extends, ...reactConfig.extends],
	ignorePatterns: ['build/', 'dist/'],
	rules: { 'react/react-in-jsx-scope': 'off' },
};
