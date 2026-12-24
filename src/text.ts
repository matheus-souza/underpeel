/** Text from a .fig stays on one line, so that it cannot imitate other lines of the output. */
export const oneLine = (text: string): string => text.replace(/[\s\p{Cc}]+/gu, ' ').trim() || '""';
