const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');

function readScript(name, variable) {
  const script = fs.readFileSync('web/' + name + '.js', 'utf8');
  return vm.runInNewContext(script + '\n' + variable, {
    Uint8Array,
    Int16Array,
    TextEncoder,
    setTimeout: resolve => resolve(),
  });
}

function fixture(name) {
  return fs.readFileSync('tests/fixtures/' + name);
}

function mockHid(size = 64, failAt = -1) {
  const reports = [];
  const device = {
    vendorId: 0x416,
    productId: 0x5020,
    productName: 'CH583',
    collections: [
      {
        usagePage: 0xff00,
        usage: 1,
        outputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: size }] }],
      },
    ],
    async open() {
      this.opened = true;
    },
    async close() {
      this.opened = false;
    },
    async forget() {
      this.forgotten = true;
    },
    async sendReport(id, buf) {
      if (reports.length === failAt) throw Error('Disconnected');
      assert.equal(id, 0);
      assert.equal(buf.length, 64);
      reports.push(Buffer.from(buf));
    },
  };
  return {
    device,
    reports,
    addEventListener() {},
    getDevices: async () => [],
    requestDevice: async () => [device],
  };
}

module.exports = { readScript, fixture, mockHid };
