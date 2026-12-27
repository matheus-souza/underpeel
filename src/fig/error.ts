/** The .fig is not what this reader understands. It is untrusted input: a bad file ends in this error. */
export class FigFormatError extends Error {}

/** A part of the file is larger than the memory that the reader can give it. */
export class TooLarge extends FigFormatError {}

export const bad = (what: string): never => {
  throw new FigFormatError(`not a .fig that underpeel can read: ${what}`);
};
