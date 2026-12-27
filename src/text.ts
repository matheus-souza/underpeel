/** Text from a .fig stays on one line, so that it cannot imitate other lines of the output. */
export const oneLine = (text: string): string => text.replace(/[\s\p{Cc}]+/gu, ' ').trim() || '""';

/** A path as it goes in a command that a person or an agent runs. */
export const pathArgument = (path: string): string => {
  const line = path.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ');
  // `~` and `=` expand only at the start of a word.
  return /^(?![~=])[^\s"'$`\\()&;|<>*?#![\]{}^]+$/.test(line) ? line : `'${line.replaceAll("'", `'\\''`)}'`;
};

/** A name between quotes, as it goes in underpeel.json. Characters that break a line are escaped. */
export const quote = (name: string): string =>
  JSON.stringify(name).replace(/[\p{Cc}\u2028\u2029]/gu, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
