/**
 * The largest response of a command, in UTF-8 bytes. It is below the smallest limit that an agent documents for what
 * a tool returns: 20,480 bytes, in GitHub Copilot CLI (ADR 0007).
 */
export const MAX_BYTES = 16_000;

/** The CLI ends the text with a line break. */
const ROOM = MAX_BYTES - 1;
/** Kept free for the line or the field that says that the response is incomplete. */
const NOTE = 200;

/**
 * The longest line of a list, and the longest error message. A page holds at most the summary, the line of a group and
 * one line of the list whatever their sizes: three of these and the note stay inside the cap.
 */
const MAX_LINE = MAX_BYTES / 4;

export const bytes = (text: string): number => Buffer.byteLength(text);
export const isOver = (text: string): boolean => bytes(text) > ROOM;

/** The text, or its start and its size when it is too long for one line. No character is cut in the middle. */
export function clip(text: string): string {
  if (bytes(text) <= MAX_LINE) return text;
  const all = Buffer.from(text);
  let end = MAX_LINE - 100;
  // A byte 10xxxxxx continues a character: the cut goes before the first byte of that character.
  while ((all[end]! & 0xc0) === 0x80) end--;
  return `${all.subarray(0, end).toString()} … (cut: ${all.length} bytes in all)`;
}

/** How many of the sizes fit in `room`, from the index `start`. At least one, so that a page always moves on. */
function count(sizes: number[], start: number, room: number): number {
  let used = 0, end = start;
  while (end < sizes.length && used + sizes[end]! <= room) used += sizes[end++]!;
  return Math.max(end - start, start < sizes.length ? 1 : 0);
}

function pastEnd(from: number, total: number, things: string): void {
  if (from > Math.max(total, 1)) throw new Error(`--from is past the end: there are ${total} ${things}`);
}

/** Lines of text, whole. The first line is the summary and is on every page. */
function fitText(text: string, from: number): string {
  const all = text.split('\n');
  // A summary longer than a line is the first line of the list.
  const head = bytes(all[0]!) <= MAX_LINE ? all.slice(0, 1) : [];
  const body = all.slice(head.length).map(clip);
  pastEnd(from, body.length, 'lines');
  const start = from - 1;
  // A page that starts inside a group, as "Name [id]" and its indented lines, repeats the line of the group.
  const group = body[start]?.startsWith('  ') ? body.slice(0, start).findLast(line => !line.startsWith('  ')) : undefined;
  const top = [...head, ...(group === undefined ? [] : [`${group} (continued)`])];
  if (from === 1 && !isOver([...top, ...body].join('\n'))) return [...top, ...body].join('\n');
  const room = ROOM - NOTE - top.reduce((sum, line) => sum + bytes(line) + 1, 0);
  const end = start + count(body.map(line => bytes(line) + 1), start, room);
  const more = end < body.length ? `: add --from ${end + 1}` : '';
  return [...top, ...body.slice(start, end), `incomplete: lines ${from} to ${end} of ${body.length}${more}`].join('\n');
}

/** One list of a JSON value, by items: the value itself, or else the largest list of the object. */
function fitJson(value: unknown, from: number, size: number): string {
  const fields = Array.isArray(value) ? {} : { ...value as Record<string, unknown> };
  const lists = Array.isArray(value)
    ? [['items', value] as const]
    : Object.entries(fields).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]));
  const [key, list] = lists.map(entry => [...entry, JSON.stringify(entry[1]).length] as const)
    .sort((a, b) => b[2] - a[2])[0] ?? [];
  const nothing = JSON.stringify({ incomplete: { bytes: size, reason: 'too large to show: --out writes it all' } });
  if (key === undefined || list === undefined) return nothing;
  delete fields[key];
  // A map says that it is incomplete too: its reason stays.
  const { incomplete: before } = fields;
  delete fields['incomplete'];
  const room = ROOM - NOTE - bytes(JSON.stringify({ before, ...fields }));
  const items = list.map(item => {
    const length = bytes(JSON.stringify(item));
    return length < room ? item : { leftOut: length };
  });
  pastEnd(from, items.length, 'items');
  const start = from - 1;
  const end = start + count(items.map(item => bytes(JSON.stringify(item)) + 1), start, room);
  const incomplete = { ...before as object, from, to: end, of: items.length, ...(end < items.length ? { next: end + 1 } : {}) };
  const text = JSON.stringify({ incomplete, ...fields, [key]: items.slice(start, end) });
  return isOver(text) ? nothing : text;
}

function parse(text: string): { value: unknown } | undefined {
  if (!/^[[{]/.test(text)) return undefined;
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return undefined;
  }
}

/**
 * The text of a response, never longer than the cap. It has whole lines or whole JSON items, but a line too long for
 * one of them shows its start and says that it is cut. `from` is the first line or item to show, from 1. A response
 * that is not complete says so.
 */
export function fit(text: string, from = 1): string {
  if (from === 1 && !isOver(text)) return text;
  const json = parse(text);
  return json ? fitJson(json.value, from, bytes(text)) : fitText(text, from);
}
