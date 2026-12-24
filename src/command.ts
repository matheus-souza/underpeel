export interface Command {
  /** One usage line per form, without the program name. */
  usage: string[];
  /** Runs with the arguments after the command name. Returns the text for stdout. */
  run(args: string[]): Promise<string>;
}

/** Wrong arguments: the CLI prints the message and the usage, and exits with code 2. */
export class UsageError extends Error {}
