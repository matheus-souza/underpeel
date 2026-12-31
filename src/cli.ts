#!/usr/bin/env node
import { createRequire } from 'node:module';
import { COMMON_USAGE, UsageError, type Command } from './command.ts';
import { auditCommand } from './commands/audit.ts';
import { cacheCommand } from './commands/cache.ts';
import { compareCommand } from './commands/compare.ts';
import { doctorCommand } from './commands/doctor.ts';
import { findCommand } from './commands/find.ts';
import { initCommand } from './commands/init.ts';
import { mcpCommand } from './commands/mcp.ts';
import { measureCommand } from './commands/measure.ts';
import { propsCommand } from './commands/props.ts';
import { renderCommand } from './commands/render.ts';
import { reviewCommand } from './commands/review.ts';
import { screensCommand } from './commands/screens.ts';
import { tokensCommand } from './commands/tokens.ts';
import { treeCommand } from './commands/tree.ts';
import { updateCommand } from './commands/update.ts';
import { clip } from './limit.ts';
import { respond } from './reply.ts';

const COMMANDS: Record<string, Command> = {
  tree: treeCommand,
  screens: screensCommand,
  compare: compareCommand,
  measure: measureCommand,
  props: propsCommand,
  tokens: tokensCommand,
  audit: auditCommand,
  find: findCommand,
  render: renderCommand,
  review: reviewCommand,
  mcp: mcpCommand,
  init: initCommand,
  doctor: doctorCommand,
  update: updateCommand,
  cache: cacheCommand,
};

const usage = (): string => [
  'underpeel: screens, components, properties and the real spacing of local .fig files',
  '',
  ...Object.values(COMMANDS).flatMap(c => c.usage.map(line => `  underpeel ${line}`)),
  '',
  `  ${COMMON_USAGE}`,
  '  underpeel <command> --help shows one command, and underpeel --version the version',
  '  <node> is a node id (12:34) or a Figma link with node-id',
  '  <link> alone replaces <file.fig> <node>, with "files" in underpeel.json',
].join('\n');

const isUsageError = (e: unknown): boolean =>
  e instanceof UsageError || String((e as { code?: unknown } | null)?.code).startsWith('ERR_PARSE_ARGS');

async function main([name, ...args]: string[]): Promise<void> {
  if (name === '--help' || name === '-h') return console.log(usage());
  if (name === '--version') return console.log((createRequire(import.meta.url)('../package.json') as { version: string }).version);
  const command = name && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) throw new UsageError(name ? `unknown command: ${name}` : 'a command is needed');
  // A command that serves a protocol returns no text.
  const text = await respond(command, args);
  if (text) console.log(text);
}

main(process.argv.slice(2)).catch((e: unknown) => {
  // An error from before the command, as an unknown name, did not go through `respond`.
  console.error(`underpeel: ${clip(e instanceof Error ? e.message : String(e))}`);
  if (isUsageError(e)) console.error(`\n${usage()}`);
  process.exitCode = isUsageError(e) ? 2 : 1;
});
