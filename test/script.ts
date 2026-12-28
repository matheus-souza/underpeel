import { spawnSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';

/**
 * Writes a shell program that a test uses as the engine. macOS checks each new program at its first run, which took up
 * to 1.1 s. So there the first run is here, and does nothing: a test with a short time limit measures only its program.
 */
export function writeScript(path: string, body: string): string {
  const mac = process.platform === 'darwin';
  writeFileSync(path, `#!/bin/sh\n${mac ? '[ "$1" = --first-run ] && exit 0\n' : ''}${body}\n`);
  chmodSync(path, 0o755);
  if (mac) spawnSync(path, ['--first-run']);
  return path;
}
