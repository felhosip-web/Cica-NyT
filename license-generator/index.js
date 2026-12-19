import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

// Configuration
export const VALID_TIERS = ['TRIAL', 'BASIC', 'FULL', 'ROOT', 'SERVICE'];
export const PRIVILEGED_TIERS = new Set(['ROOT', 'SERVICE']);
export const DEFAULT_SECRET_SALT = 'C1c4-Nyt-S3cr3t-2024';
export const MAX_GENERATE_COUNT = 10000;

/**
 * Resolves the secret salt with the same precedence as the client
 * (`src/lib/licenseCrypto.ts`): VITE_LICENSE_SECRET first, then the default.
 *
 * The legacy `LICENSE_SECRET` variable is still accepted, but the client does
 * not read it. If it differs from `VITE_LICENSE_SECRET`, the generated keys
 * would never validate, so we fail loudly instead of silently producing
 * unusable keys.
 */
export function resolveSecretSalt(env = process.env) {
  const vite = env.VITE_LICENSE_SECRET;
  const legacy = env.LICENSE_SECRET;

  if (vite && legacy && vite !== legacy) {
    throw new Error(
      'VITE_LICENSE_SECRET and LICENSE_SECRET differ. The client only uses VITE_LICENSE_SECRET, so key generation was aborted.'
    );
  }

  if (vite) {
    return { salt: vite, source: 'VITE_LICENSE_SECRET' };
  }

  if (legacy) {
    return {
      salt: legacy,
      source: 'LICENSE_SECRET',
      warning:
        'LICENSE_SECRET is set, but the client only reads VITE_LICENSE_SECRET. Set VITE_LICENSE_SECRET to the same value or the generated keys will be rejected by the app.',
    };
  }

  return { salt: DEFAULT_SECRET_SALT, source: 'default' };
}

/**
 * Synchronous FNV-1a hash algorithm for fast, non-blocking signature generation.
 * This MUST match the implementation in src/lib/licenseCrypto.ts exactly.
 */
export function hashStringFNV1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

/**
 * Generates a random alphanumeric payload of given length using rejection
 * sampling so that every character is uniformly distributed (no modulo bias).
 */
export function generateRandomPayload(length = 8) {
  if (!Number.isInteger(length) || length < 1) {
    throw new Error('Payload length must be a positive integer.');
  }

  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const limit = 256 - (256 % chars.length); // 252: unbiased byte range
  let result = '';

  while (result.length < length) {
    const bytes = crypto.randomBytes(Math.max(16, (length - result.length) * 2));
    for (const byte of bytes) {
      if (byte >= limit) continue;
      result += chars[byte % chars.length];
      if (result.length === length) break;
    }
  }

  return result;
}

/**
 * Generates a full license key string
 */
export function generateLicenseKey(tier, payload, salt = DEFAULT_SECRET_SALT) {
  const baseString = `CICA-${tier}-${payload}-${salt}`;
  const signature = hashStringFNV1a(baseString);
  return `CICA-${tier}-${payload}-${signature}`;
}

/**
 * Strictly parses the COUNT argument. Rejects 0, negatives, decimals and
 * non-numeric values instead of silently falling back to 1.
 */
export function parseCount(raw) {
  if (raw === undefined || raw === null) return 1;

  const str = String(raw).trim();
  if (!/^[1-9]\d*$/.test(str)) {
    throw new Error('COUNT must be a positive integer (>= 1).');
  }

  const count = Number(str);
  if (!Number.isSafeInteger(count) || count > MAX_GENERATE_COUNT) {
    throw new Error(`COUNT must be an integer between 1 and ${MAX_GENERATE_COUNT}.`);
  }

  return count;
}

function printHelp() {
  console.log(`
Cica-NyT License Key Generator
==============================

Usage:
  node index.js <TIER> [COUNT] [--allow-privileged]

Arguments:
  TIER    - The license tier. Must be one of: ${VALID_TIERS.join(', ')}
  COUNT   - Number of keys to generate (positive integer, default: 1)

Flags:
  --allow-privileged  Required to generate ROOT or SERVICE tier keys.

Examples:
  node index.js FULL
  node index.js BASIC 5
  node index.js SERVICE 1 --allow-privileged

Environment Variables:
  VITE_LICENSE_SECRET - Override the default secret salt (must match the client build).
  LICENSE_SECRET      - Legacy server-side fallback; the client does not read it.
`);
}

export function runCli(argv = process.argv.slice(2), env = process.env) {
  const flags = new Set(argv.filter((arg) => arg.startsWith('-')));
  const positional = argv.filter((arg) => !arg.startsWith('-'));

  const knownFlags = new Set(['--help', '-h', '--allow-privileged']);
  const unknownFlags = [...flags].filter((flag) => !knownFlags.has(flag));
  if (unknownFlags.length > 0) {
    console.error(`Error: Unknown option(s): ${unknownFlags.join(', ')}`);
    return 1;
  }

  if (flags.has('--help') || flags.has('-h') || argv.length === 0) {
    printHelp();
    return 0;
  }

  if (positional.length === 0) {
    console.error('Error: Missing license tier.');
    return 1;
  }

  if (positional.length > 2) {
    console.error('Error: Too many arguments. Usage: node index.js <TIER> [COUNT] [--allow-privileged]');
    return 1;
  }

  const tier = positional[0].toUpperCase();

  if (!VALID_TIERS.includes(tier)) {
    console.error(`Error: Invalid tier '${tier}'. Must be one of: ${VALID_TIERS.join(', ')}`);
    return 1;
  }

  const count = parseCount(positional[1]);

  if (PRIVILEGED_TIERS.has(tier) && !flags.has('--allow-privileged')) {
    console.error(
      `Error: Generating ${tier} keys requires the --allow-privileged flag. These tiers grant elevated access.`
    );
    return 2;
  }

  const resolved = resolveSecretSalt(env);
  if (resolved.warning) {
    console.warn(`Warning: ${resolved.warning}`);
  }

  if (tier === 'SERVICE') {
    console.warn(
      'Warning: SERVICE keys are single-use temporary Root auth codes. The client rejects them as a normal stored license.'
    );
  }

  console.log(`Generating ${count} ${tier} key(s) using salt source: ${resolved.source}...\n`);

  for (let i = 0; i < count; i++) {
    const payload = generateRandomPayload(8);
    const key = generateLicenseKey(tier, payload, resolved.salt);
    console.log(key);
  }

  console.log('\nDone.');
  return 0;
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  try {
    process.exitCode = runCli();
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
