'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CryptoPayButton = require('../cryptopay-button.js');

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok -', name); }

check('Ethereum Mainnet only constant', () => {
  assert.equal(CryptoPayButton.SUPPORTED_CHAIN_ID, 1);
});
check('honest language counts in code', () => {
  assert.equal(CryptoPayButton.LANGUAGES.length, 91);
  assert.deepEqual(Object.keys(CryptoPayButton.I18N).sort(),
    ['ar','de','en','es','fr','hi','it','nl','pt','zh']);
});
check('QR encoder returns square matrix', () => {
  const qr = CryptoPayButton.encodeQR('ethereum:0x264FA871D82443E92f7cc99E1759395441Be6E20?value=10000000000000000');
  assert.ok(qr.size >= 21);
  assert.equal(qr.modules.length, qr.size);
  assert.ok(qr.modules.every(row => row.length === qr.size));
});
check('QR encoder rejects empty and overlong text', () => {
  assert.throws(() => CryptoPayButton.encodeQR(''), /non-empty/);
  assert.throws(() => CryptoPayButton.encodeQR('x'.repeat(500)), /too long/);
});
check('exact EIP-681 payment link and BigInt math', () => {
  const btn = Object.create(CryptoPayButton.prototype);
  btn.config = {
    recipientAddress: '0x264FA871D82443E92f7cc99E1759395441Be6E20',
    ethPerToken: '0.001'
  };
  assert.equal(btn.ethCostWei('10'), 10000000000000000n);
  assert.equal(btn.paymentLink('10'),
    'ethereum:0x264FA871D82443E92f7cc99E1759395441Be6E20?value=10000000000000000');
  assert.equal(btn.paymentLink('0'), null);
  assert.equal(btn.paymentLink('not-a-number'), null);
});
check('source refuses non-mainnet and validates addresses', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'cryptopay-button.js'), 'utf8');
  assert.match(src, /config\.chainId !== 1/);
  assert.match(src, /tokenAddress must be a valid Ethereum address/);
  assert.match(src, /recipientAddress must be a valid Ethereum address/);
  assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|sendBeacon/);
});
check('README honest 200 planned / 10 done, no invented usage', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.match(readme, /200 planned, 10 done/);
  assert.match(readme, /No outside website or project is known/);
  assert.doesNotMatch(readme, /widely used|thousands of users|millions of downloads/i);
});
console.log(`\n${passed} tests passed`);
