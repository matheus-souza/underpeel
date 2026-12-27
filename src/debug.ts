/**
 * The steps of a run on stderr, with `UNDERPEEL_DEBUG=1`. Only numbers and words of underpeel: no path, no name of a
 * layer and no text of the design.
 */
export function debug(line: string): void {
  if (process.env['UNDERPEEL_DEBUG'] === '1') console.error(`underpeel debug: ${line}`);
}
