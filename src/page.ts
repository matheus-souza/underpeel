/** The file that the page script gives. Its texts come from the screen: they are data, and only serve to find a layer. */
import type { Side } from './measure.ts';

/** Left, top, width and height, in px of the page. */
export type Rect = [number, number, number, number];
export interface Item {
  kind: 'text' | 'image' | 'box';
  box: Rect;
  /** What an icon draws, inside its box. */
  ink?: Rect;
  text?: string;
  /** The axes where the box does not say where the element is. Only the tree of an app has it. */
  loose?: ('x' | 'y')[];
  /** True when the element can have a padding of its own inside the box. */
  inset?: true;
}
export interface Page {
  root: Rect;
  items: Item[];
  /** True for the tree of an app: an image can have a padding inside its box. */
  native?: true;
  /** The sides where the screen can go on, or where a bar can be. */
  open?: Side[];
}

/** The start of a text tells it from the others. A reader keeps no more of it. */
export const MAX_TEXT = 200;
/** No page is larger, in px. */
const MAX_PX = 1e6;
/** Above this, the search for the layers takes too much memory and time. */
const MAX_ITEMS = 5000;
const HOW = 'Run the script of `underpeel review --page-script` in the page, and save what it returns.';
const KINDS = new Set(['text', 'image', 'box']);

const isRect = (value: unknown): value is Rect => Array.isArray(value) && value.length === 4
  && value.every(n => typeof n === 'number' && Math.abs(n) <= MAX_PX) && value[2] >= 0 && value[3] >= 0;

export function parsePage(json: string, path: string): Page {
  let data: { underpeel?: unknown; root?: unknown; items?: unknown } | string | null;
  try {
    data = JSON.parse(json);
    // A tool that prints the returned text as JSON quotes it once more.
    if (typeof data === 'string') data = JSON.parse(data) as typeof data;
  } catch {
    throw new Error(`${path} is not JSON.\n${HOW}`);
  }
  if (typeof data !== 'object' || data?.underpeel !== 'page' || !isRect(data.root) || !Array.isArray(data.items)) throw new Error(`${path} is not the tree of a page.\n${HOW}`);
  if (data.items.length > MAX_ITEMS) {
    throw new Error(`${path} has ${data.items.length} elements, and the limit is ${MAX_ITEMS}.\nGive the script the CSS selector of the part to review: \`underpeel review --page-script '<selector>'\`.`);
  }
  const items = data.items.map((item: Partial<Item> | null, i): Item => {
    if (!item || !KINDS.has(item.kind!) || !isRect(item.box) || (item.ink !== undefined && !isRect(item.ink))
      || (item.kind === 'text') !== (typeof item.text === 'string')) throw new Error(`${path}: element ${i + 1} is not valid.\n${HOW}`);
    const { kind, box, ink, text } = item as Item;
    return { kind, box, ...(ink && { ink }), ...(text !== undefined && { text }) };
  });
  return { root: data.root, items };
}
