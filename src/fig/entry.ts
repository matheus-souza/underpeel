import { accessSync, constants } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The program to run with Node to cut a file: `main.ts` in the sources, `main.js` in a build or a package. */
export const CUT_ENTRY = fileURLToPath(new URL(`./main${extname(import.meta.url)}`, import.meta.url));

/** The same program in Rust (ADR 0015), which takes a fourth of the memory. It is at the root of the package. */
export const NATIVE = { path: fileURLToPath(new URL(`../../native/bin/${process.platform}-${process.arch}/underpeel-cut`, import.meta.url)) };

/** The Rust program for this computer, when the package has one that can run. */
export function nativeCut(): string | undefined {
  try {
    accessSync(NATIVE.path, constants.X_OK);
    return NATIVE.path;
  } catch {
    return undefined;
  }
}
