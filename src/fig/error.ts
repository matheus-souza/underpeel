/** The .fig is not what this reader understands. It is untrusted input: a bad file ends in this error. */
export class FigFormatError extends Error {}

export const bad = (what: string): never => {
  throw new FigFormatError(`not a .fig that underpeel can read: ${what}`);
};
