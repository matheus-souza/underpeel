import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The program to run with Node to cut a file: `main.ts` in the sources, `main.js` in a build or a package. */
export const CUT_ENTRY = fileURLToPath(new URL(`./main${extname(import.meta.url)}`, import.meta.url));
