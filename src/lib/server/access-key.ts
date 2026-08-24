import { randomBytes, scrypt as nodeScrypt, timingSafeEqual } from 'node:crypto';
import { getEnv } from './env';

const DEFAULT_N = 16_384;
const DEFAULT_R = 8;
const DEFAULT_P = 1;
const KEY_LENGTH = 64;
const MAX_INPUT_BYTES = 1024;

export async function hashAccessKey(
  accessKey: string,
  salt = randomBytes(16),
  parameters = { N: DEFAULT_N, r: DEFAULT_R, p: DEFAULT_P },
): Promise<string> {
  if (!accessKey || Buffer.byteLength(accessKey, 'utf8') > MAX_INPUT_BYTES) {
    throw new Error('Access key must be between 1 and 1024 bytes.');
  }
  const derived = await new Promise<Buffer>((resolve, reject) => {
    nodeScrypt(accessKey, salt, KEY_LENGTH, {
      ...parameters,
      maxmem: 64 * 1024 * 1024,
    }, (error, result) => error ? reject(error) : resolve(result));
  });
  return [
    'scrypt',
    parameters.N,
    parameters.r,
    parameters.p,
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$');
}

export async function verifyAccessKey(
  input: string,
  encodedHash = getEnv().APP_ACCESS_KEY_HASH,
): Promise<boolean> {
  if (!input || Buffer.byteLength(input, 'utf8') > MAX_INPUT_BYTES) return false;
  const [algorithm, nValue, rValue, pValue, saltValue, expectedValue, ...extra] = encodedHash.split('$');
  if (algorithm !== 'scrypt' || extra.length > 0 || !saltValue || !expectedValue) return false;

  const parameters = {
    N: Number(nValue),
    r: Number(rValue),
    p: Number(pValue),
  };
  if (
    !Number.isInteger(parameters.N) || parameters.N < 2 || parameters.N > 1_048_576
    || !Number.isInteger(parameters.r) || parameters.r < 1 || parameters.r > 32
    || !Number.isInteger(parameters.p) || parameters.p < 1 || parameters.p > 16
  ) return false;

  try {
    const salt = Buffer.from(saltValue, 'base64url');
    const expected = Buffer.from(expectedValue, 'base64url');
    if (salt.length < 16 || expected.length !== KEY_LENGTH) return false;
    const actualEncoded = await hashAccessKey(input, salt, parameters);
    const actual = Buffer.from(actualEncoded.split('$').at(-1) ?? '', 'base64url');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
