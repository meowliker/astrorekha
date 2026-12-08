const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

for (const entry of ['payments/providers/superprofile', 'superprofile-readiness', 'payments/providers']) {
  test(`gateway registry initializes when ${entry} is imported first`, () => {
    const result = spawnSync(process.execPath, ['-e', `
      require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node'}});
      const Module=require('node:module'),path=require('node:path'),resolve=Module._resolveFilename;
      Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.resolve('src',n.slice(2)):n,p,...r)};
      const assert=require('node:assert/strict');
      require('./src/lib/${entry}');
      const {paymentProvider}=require('./src/lib/payments/providers');
      for(const id of ['superprofile','shiprocket','airpay','payu','paytm','pinelabs']) assert.equal(paymentProvider(id).id,id);
      const {existingPaymentProvider}=require('./src/lib/payments/existing-providers');
      assert.throws(()=>existingPaymentProvider('superprofile'));
      assert.throws(()=>existingPaymentProvider('__proto__'));
    `], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
  });
}
