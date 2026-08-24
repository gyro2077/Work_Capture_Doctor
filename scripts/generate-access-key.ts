import { randomBytes } from 'node:crypto';
import { hashAccessKey } from '../src/lib/server/access-key';

const accessKey = randomBytes(24).toString('base64url');
const hash = await hashAccessKey(accessKey);

process.stdout.write(`Generated access key: ${accessKey}\n`);
process.stdout.write(`APP_ACCESS_KEY_HASH=${hash}\n`);
process.stdout.write('Store the access key securely.\n');
process.stdout.write('Only the hash belongs in Vercel.\n');
