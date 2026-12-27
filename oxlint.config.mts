import config from '@iobroker/ox-config';

export default {
	...config,
	ignorePatterns: [
		'.dev-server/',
		'.vscode/',
		'*.test.js',
		'test/**/*.js',
		'*.config.mjs',
		'build/',
		'dist/',
		'admin/custom/',
		'admin/words.js',
		'admin/admin.d.ts',
		'admin/blockly.js',
		'**/adapter-config.d.ts',
		'widgets/**/*.js',
	],
};
