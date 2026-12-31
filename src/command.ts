/** A response that has a map to show in its place when it is larger than the cap. */
export type Reply = string | { full: string; map: string };

export interface Command<R extends Reply = Reply> {
  /** One usage line per form, without the program name. */
  usage: string[];
  /** Runs with the arguments after the command name. Call it through `respond`, which holds the cap. */
  run(args: string[]): Promise<R>;
  /** Writes files or serves a protocol: it has no response to divide, so no --from and no --out. */
  plain?: true;
  /** The arguments that give a long response also in a plain command: they take `--from` and `--out`. */
  long?: (args: string[]) => boolean;
}

/** Options that every command with a response takes. */
export const COMMON_USAGE = '[--from N] the next part of a long response   [--out FILE] all of it in a new file';

export const usageOf = (command: Command): string => [
  ...command.usage.map(line => `  underpeel ${line}`),
  ...(command.plain ? [] : ['', `  ${COMMON_USAGE}`]),
  '',
  '  <node> is a node id (12:34) or a Figma link with node-id',
  '  <link> alone replaces <file.fig> <node>, with "files" in underpeel.json',
].join('\n');

/** Wrong arguments: the CLI prints the message and the usage, and exits with code 2. */
export class UsageError extends Error {}
