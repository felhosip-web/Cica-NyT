import assert from 'node:assert/strict';
import {
  VALID_TIERS,
  DEFAULT_SECRET_SALT,
  resolveSecretSalt,
  generateRandomPayload,
  generateLicenseKey,
  parseCount,
  runCli,
} from '../license-generator/index.js';
import { validateLicenseKey } from '../src/lib/licenseCrypto.ts';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (error) {
    console.error(`  FAIL - ${name}`);
    throw error;
  }
}

console.log('License generator <-> client compatibility');

test('generator keys validate with the client implementation for every tier', () => {
  for (const tier of VALID_TIERS) {
    for (let i = 0; i < 25; i++) {
      const payload = generateRandomPayload(8);
      const key = generateLicenseKey(tier, payload, DEFAULT_SECRET_SALT);
      const result = validateLicenseKey(key);
      assert.equal(result.valid, true, `${tier} key should validate: ${key} (${result.reason || ''})`);
      assert.equal(result.tier, tier);
    }
  }
});

test('client still validates a historically formatted FULL key with the default salt', () => {
  const key = generateLicenseKey('FULL', 'ABCD1234', DEFAULT_SECRET_SALT);
  assert.match(key, /^CICA-FULL-ABCD1234-[0-9A-F]{8}$/);
  assert.equal(validateLicenseKey(key).valid, true);
});

test('payload is 8 chars from the expected alphabet', () => {
  for (let i = 0; i < 100; i++) {
    const payload = generateRandomPayload(8);
    assert.match(payload, /^[A-Z0-9]{8}$/);
  }
});

test('parseCount rejects 0, negatives, decimals and non-numeric input', () => {
  for (const bad of ['0', '-1', '1.5', 'abc', '5abc', '', ' ', '1e3']) {
    assert.throws(() => parseCount(bad), /COUNT must be/, `should reject ${JSON.stringify(bad)}`);
  }
});

test('parseCount defaults to 1 and accepts positive integers', () => {
  assert.equal(parseCount(undefined), 1);
  assert.equal(parseCount('1'), 1);
  assert.equal(parseCount('25'), 25);
});

test('privileged tiers require --allow-privileged', () => {
  for (const tier of ['ROOT', 'SERVICE']) {
    assert.equal(runCli([tier]), 2, `${tier} without flag should be rejected`);
    assert.equal(runCli([tier, '1', '--allow-privileged']), 0, `${tier} with flag should be allowed`);
  }
});

test('client default salt matches generator default salt', () => {
  const envResolved = resolveSecretSalt({});
  assert.equal(envResolved.salt, DEFAULT_SECRET_SALT);
});

test('salt resolution prefers VITE_LICENSE_SECRET and rejects conflicting secrets', () => {
  assert.equal(resolveSecretSalt({ VITE_LICENSE_SECRET: 'abc' }).salt, 'abc');
  assert.equal(resolveSecretSalt({ VITE_LICENSE_SECRET: 'abc', LICENSE_SECRET: 'abc' }).salt, 'abc');
  assert.throws(
    () => resolveSecretSalt({ VITE_LICENSE_SECRET: 'abc', LICENSE_SECRET: 'def' }),
    /differ/
  );
});

console.log(`\n${passed} tests passed.`);
