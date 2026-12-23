const path = require('path');
const assert = require('node:assert/strict');
const { tests } = require('@iobroker/testing');

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('Device Manager message box', getHarness => {
            it('responds to Device Manager instance discovery before vehicle login', async function () {
                this.timeout(60_000);
                const harness = getHarness();
                await harness.startAdapterAndWait();
                const result = await new Promise(resolve => {
                    harness.sendTo('mg-saic.0', 'dm:instanceInfo', null, resolve);
                });
                assert.equal(result.apiVersion, 'v3');
                const list = await new Promise(resolve => {
                    harness.sendTo('mg-saic.0', 'dm:loadDevices', null, resolve);
                });
                assert.deepEqual(list.add, []);
                assert.equal(list.total, 0);
            });
        });
    },
});
