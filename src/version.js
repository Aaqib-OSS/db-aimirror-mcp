import { createRequire } from 'node:module';

export const VERSION = createRequire(import.meta.url)('../package.json').version;

// Imported first by server.js, before settings or any database module load,
// so reporting a bug never needs a database (or any settings) to work.
if (process.argv.includes('--version')) {
  console.log(VERSION);
  process.exit(0);
}
