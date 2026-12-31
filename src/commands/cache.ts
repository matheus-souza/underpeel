import { parseArgs } from 'node:util';
import { answersEnabled, answersFolder, answersSize, clearAnswers, MAX_DAYS, MAX_FOLDER } from '../answers.ts';
import { UsageError, type Command } from '../command.ts';
import { oneLine } from '../text.ts';

const MB = 1024 * 1024;
const amount = ({ count, bytes }: { count: number; bytes: number }): string =>
  `${count} saved answer${count === 1 ? '' : 's'}, ${(bytes / MB).toFixed(1)} MB`;

export const cacheCommand: Command<string> = {
  usage: ['cache [--clear]'],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { clear: { type: 'boolean' } } });
    if (positionals.length) throw new UsageError('cache takes only --clear');
    if (values.clear) return `removed ${amount(clearAnswers())}`;
    return [
      `${oneLine(answersFolder())}: ${amount(answersSize())}${answersEnabled() ? '' : ', off by UNDERPEEL_CACHE'}`,
      `limit: ${MAX_FOLDER / MB} MB, and ${MAX_DAYS} days without use. Remove all: underpeel cache --clear`,
    ].join('\n');
  },
};
