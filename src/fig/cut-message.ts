/**
 * Cuts the message of a .fig to some nodes and what they use. Pure: no file, process or network. The records that
 * stay are copies of bytes, so the engine reads them as before.
 */
import { bad } from './error.ts';
import { BOOL, BYTE, ENUM, fieldOf, MESSAGE, Reader, STRING, STRUCT, UINT, Walker, type Definition, type Field, type Schema, type Sink } from './kiwi.ts';

/** Fields that point to other nodes and that a response does not show. */
const NOT_FOLLOWED = new Set(['handoffStatusMap', 'ancestorPathBeforeDeletion', 'detachedSymbolId', 'hyperlink', 'editInfo']);
/** A response names the destination of an interaction: the node stays, without its children. */
const INTERACTIONS = 'prototypeInteractions';

export interface Kept { kept: number; total: number }
export type Cut = { cut: true; message: Buffer; nodes: Kept; blobs: Kept } | { cut: false; reason: string };

/** A node id of the engine, as `12:34`, or `I12:34;56:78` for a layer inside an instance. */
export const NODE_ID = /^I?\d+[:-]\d+(;\d+[:-]\d+)*$/;

/**
 * In place of node ids, for the reads of the whole file that need little of it: the pages alone, or the variables,
 * their collections and the styles.
 */
export const PAGES = '@pages', VARIABLES = '@variables';
/** In place of an id: the variables without the ones that a person deleted in Figma, as its panel lists them. The engine does not tell them. */
export const LISTED = '@listed';

const guidKey = (session: number, local: number): string => `${session}:${local}`;

const add = <K>(map: Map<K, number[]>, key: K, value: number): void => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

interface Types { message: Definition; node: Definition; emptyBlob: Buffer; walker: Walker }

const varUint = (value: number): Buffer => {
  const bytes = [];
  do {
    const byte = value & 127;
    value >>>= 7;
    bytes.push(value ? byte | 128 : byte);
  } while (value);
  return Buffer.from(bytes);
};

/** The definitions that the cut needs, or the reason why this schema cannot be cut. */
function typesOf(schema: Schema): Types | string {
  const named = (name: string): Definition | undefined => schema.find(d => d.name === name);
  const fieldNamed = (definition: Definition | undefined, name: string): Field | undefined =>
    definition?.fields.find(f => f.name === name);
  const message = named('Message'), node = named('NodeChange'), guid = named('GUID'), blob = named('Blob');
  if (message?.kind !== MESSAGE || node?.kind !== MESSAGE) return 'the schema has no Message or NodeChange';
  if (guid?.kind !== STRUCT || guid.fields.length !== 2 || guid.fields.some(f => f.type !== UINT || f.array)) {
    return 'the schema has another GUID';
  }
  const own = fieldNamed(node, 'guid'), parent = fieldNamed(node, 'parentIndex');
  if (own?.type !== schema.indexOf(guid) || own.array) return 'NodeChange has no guid';
  if (!parent || parent.array || fieldNamed(schema[parent.type], 'guid')?.type !== own.type) return 'NodeChange has no parentIndex';
  const type = fieldNamed(node, 'type');
  if (!type || type.array || schema[type.type]?.kind !== ENUM) return 'NodeChange has no type';
  const key = fieldNamed(node, 'key');
  if (key && (key.type !== STRING || key.array)) return 'NodeChange has another key';
  const nodes = fieldNamed(message, 'nodeChanges'), blobs = fieldNamed(message, 'blobs');
  if (nodes?.type !== schema.indexOf(node) || !nodes.array) return 'Message has no nodeChanges';
  const bytes = blob?.fields[0];
  if (blobs && (!blob || blobs.type !== schema.indexOf(blob) || !blobs.array || blob.fields.length !== 1
    || bytes?.type !== BYTE || !bytes.array)) return 'the schema has another Blob';
  // An empty list of bytes, and in a message the end of the message.
  const emptyBlob = blob?.kind === MESSAGE ? Buffer.concat([varUint(bytes!.value), Buffer.from([0, 0])]) : Buffer.from([0]);
  return { message, node, emptyBlob, walker: new Walker(schema) };
}

/** Where each node record is, and what links it to the others. */
interface Nodes {
  guids: string[];
  starts: Uint32Array;
  ends: Uint32Array;
  canvas: Uint8Array;
  /** The name of the type, and `style` for a node that is a style. */
  types: (string | undefined)[];
  styles: Uint8Array;
  /** What a person deleted in Figma: the file keeps it. */
  deleted: Uint8Array;
  /** The collection of a variable. */
  sets: (string | undefined)[];
  parents: (string | undefined)[];
  byGuid: Map<string, number[]>;
  byKey: Map<string, number[]>;
  children: Map<string, number[]>;
}

function indexNodes(reader: Reader, { node, walker }: Types): Nodes {
  const count = reader.count();
  const nodes: Nodes = {
    guids: Array.from({ length: count }), starts: new Uint32Array(count), ends: new Uint32Array(count), canvas: new Uint8Array(count),
    types: Array.from({ length: count }), styles: new Uint8Array(count), deleted: new Uint8Array(count), sets: Array.from({ length: count }),
    parents: Array.from({ length: count }), byGuid: new Map(), byKey: new Map(), children: new Map(),
  };
  const types = walker.schema[node.fields.find(f => f.name === 'type')!.type]!;
  const top = new Set(types.fields.filter(f => f.name === 'DOCUMENT' || f.name === 'CANVAS').map(f => f.value));
  let found: string | undefined;
  const firstGuid: Sink = {
    guid: (session, local) => { found ??= guidKey(session, local); },
    key: () => {},
    blob: () => {},
  };
  for (let i = 0; i < count; i++) {
    nodes.starts[i] = reader.at;
    let guid: string | undefined;
    for (let id = reader.uint(); id; id = reader.uint()) {
      const field = fieldOf(node, id);
      if (field.name === 'guid' || field.name === 'parentIndex' || field.name === 'variableSetID') {
        found = undefined;
        walker.field(reader, field, firstGuid);
        if (field.name === 'guid') guid = found;
        else if (field.name === 'variableSetID') nodes.sets[i] = found;
        else nodes.parents[i] = found;
      } else if (field.name === 'type') {
        const value = reader.uint();
        nodes.canvas[i] = top.has(value) ? 1 : 0;
        nodes.types[i] = types.byValue.get(value)?.name;
      } else if (field.name === 'isSoftDeleted' && field.type === BOOL && !field.array) {
        nodes.deleted[i] = reader.byte() ? 1 : 0;
      } else if (field.name === 'styleType') {
        nodes.styles[i] = 1;
        walker.field(reader, field);
      }
      else if (field.name === 'key') add(nodes.byKey, reader.string(), i);
      else walker.field(reader, field);
    }
    nodes.ends[i] = reader.at;
    if (guid === undefined) bad('a node has no guid');
    nodes.guids[i] = guid!;
    add(nodes.byGuid, guid!, i);
  }
  nodes.parents.forEach((parent, i) => { if (parent !== undefined) add(nodes.children, parent, i); });
  return nodes;
}

/** The nodes and the blob positions that stay. */
function choose(message: Buffer, { node, walker }: Types, nodes: Nodes, ids: string[]): { wanted: Uint8Array; blobs: Set<number> } {
  const count = nodes.starts.length;
  const wanted = new Uint8Array(count), expanded = new Uint8Array(count);
  const blobs = new Set<number>(), far = new Set<string>();
  const toRead: number[] = [], toExpand: number[] = [];

  // Many records can have one guid or one key: each list of records is gone through once, so the cost stays linear.
  const climbed = new Set<number[]>(), referred = new Set<number[]>();
  const parentsOf = (i: number): number[] => {
    const parent = nodes.parents[i];
    const found = parent === undefined ? undefined : nodes.byGuid.get(parent);
    if (!found || climbed.has(found)) return [];
    climbed.add(found);
    return found;
  };
  /** Keeps a node and its ancestors, and calls `read` for each one that was not there. A cycle stops at a kept node. */
  const keep = (start: number, read: (i: number) => void): void => {
    const stack = [start];
    while (stack.length) {
      const i = stack.pop()!;
      if (wanted[i]) continue;
      wanted[i] = 1;
      read(i);
      for (const parent of parentsOf(i)) stack.push(parent);
    }
  };
  /** Keeps a node with all of its descendants. A page that is only referred to keeps no child. */
  const subtree = (i: number, asked = false): void => {
    if (expanded[i]) return;
    keep(i, n => toRead.push(n));
    if (!asked && (nodes.canvas[i] || nodes.parents[i] === undefined)) return;
    expanded[i] = 1;
    toExpand.push(i);
  };
  const refer = (indexes: number[] | undefined): void => {
    if (!indexes || referred.has(indexes)) return;
    referred.add(indexes);
    indexes.forEach(i => subtree(i));
  };

  const scan = (i: number, sink: Sink): void => {
    const reader = new Reader(message, nodes.starts[i]!);
    for (let id = reader.uint(); id; id = reader.uint()) {
      const field = fieldOf(node, id);
      // The own guid, the parent and the own key are not references.
      if (field.name === 'guid' || field.name === 'parentIndex' || field.name === 'key') walker.field(reader, field);
      else walker.field(reader, field, sink);
    }
  };

  const notFollowed = (field: Field, reader: Reader, depth: number): boolean => {
    if (!NOT_FOLLOWED.has(field.name)) return false;
    walker.field(reader, field, undefined, depth);
    return true;
  };
  const destination: Sink = {
    field: notFollowed,
    guid: (session, local) => { far.add(guidKey(session, local)); },
    key: () => {},
    blob: index => { blobs.add(index); },
  };
  /** Reads the fields that need a rule of their own. */
  const special = (field: Field, reader: Reader, depth: number): boolean => {
    if (field.name !== INTERACTIONS) return notFollowed(field, reader, depth);
    walker.field(reader, field, destination, depth);
    return true;
  };
  const references: Sink = {
    guid: (session, local) => refer(nodes.byGuid.get(guidKey(session, local))),
    key: key => refer(nodes.byKey.get(key)),
    blob: index => { blobs.add(index); },
    field: special,
  };
  /** Of a destination, only its blobs: what it refers to does not show. */
  const onlyBlobs: Sink = { guid: () => {}, key: () => {}, blob: index => { blobs.add(index); } };

  const isVariable = (i: number): boolean => nodes.types[i] === 'VARIABLE' || nodes.types[i] === 'VARIABLE_SET';

  for (let i = 0; i < count; i++) if (nodes.canvas[i]) keep(i, n => toRead.push(n));
  for (const id of ids) {
    if (id === LISTED) {
      const gone = new Set(nodes.guids.filter((_, i) => nodes.deleted[i]));
      // A variable of a deleted collection has no mark of its own. One that another still points at comes with it.
      for (let i = 0; i < count; i++) if (isVariable(i) && !nodes.deleted[i] && !gone.has(nodes.sets[i] ?? '')) subtree(i);
      continue;
    }
    if (id === VARIABLES) {
      for (let i = 0; i < count; i++) if (nodes.styles[i] || isVariable(i)) subtree(i);
      continue;
    }
    // The pages are always kept.
    if (id === PAGES) continue;
    const [root, ...inside] = id.replace(/^I/, '').replaceAll('-', ':').split(';');
    nodes.byGuid.get(root!)?.forEach(i => subtree(i, true));
    for (const layer of inside) refer(nodes.byGuid.get(layer));
  }
  while (toRead.length || toExpand.length) {
    if (toExpand.length) {
      const i = toExpand.pop()!;
      const guid = nodes.guids[i]!;
      nodes.children.get(guid)?.forEach(child => subtree(child, true));
      nodes.children.delete(guid);
    } else scan(toRead.pop()!, references);
  }
  // A set also gives what enters it during the loop.
  for (const guid of far) nodes.byGuid.get(guid)?.forEach(i => keep(i, n => scan(n, onlyBlobs)));
  return { wanted, blobs };
}

/** The positions of the blobs: blob `i` goes from `at[i]` to `at[i + 1]`. */
function indexBlobs(reader: Reader, { message, walker }: Types): Uint32Array {
  const field = message.fields.find(f => f.name === 'blobs')!;
  const count = reader.count();
  const at = new Uint32Array(count + 1);
  for (let i = 0; i < count; i++) {
    at[i] = reader.at;
    walker.field(reader, { ...field, array: false });
  }
  at[count] = reader.at;
  return at;
}

/**
 * The message with the nodes of `ids`, their descendants and ancestors, and all that they refer to. A node that is not
 * in the file is not an error: the engine says so, as for the whole file. A blob that nothing uses stays empty in its
 * place, because the nodes give blobs by position.
 */
export function cutMessage(message: Buffer, schema: Schema, ids: string[]): Cut {
  const wrong = ids.find(id => !NODE_ID.test(id) && id !== VARIABLES && id !== LISTED && id !== PAGES);
  if (wrong !== undefined) return { cut: false, reason: 'not a node id' };
  const types = typesOf(schema);
  if (typeof types === 'string') return { cut: false, reason: types };

  // First the parts of the message, in order: bytes to copy, the nodes and the blobs.
  const reader = new Reader(message);
  const parts: ({ id: number; kind: 'nodes' | 'blobs' } | Buffer)[] = [];
  let nodes: Nodes | undefined, blobAt: Uint32Array = new Uint32Array(1), hasBlobs = false;
  for (;;) {
    const start = reader.at;
    const id = reader.uint();
    if (!id) break;
    const field = fieldOf(types.message, id);
    if (field.name === 'nodeChanges') {
      if (nodes) return { cut: false, reason: 'the message has two lists of nodes' };
      nodes = indexNodes(reader, types);
      parts.push({ id, kind: 'nodes' });
    } else if (field.name === 'blobs') {
      if (hasBlobs) return { cut: false, reason: 'the message has two lists of blobs' };
      hasBlobs = true;
      blobAt = indexBlobs(reader, types);
      parts.push({ id, kind: 'blobs' });
    } else {
      // The positions of the blobs would not start at zero.
      if (field.name === 'blobBaseIndex') {
        const base = new Reader(message, reader.at).uint();
        if (base) return { cut: false, reason: 'the blobs of the message have a base position' };
      }
      types.walker.field(reader, field);
      parts.push(message.subarray(start, reader.at));
    }
  }
  if (!nodes) return { cut: false, reason: 'the message has no nodeChanges' };
  // The end of the message, and whatever is after it.
  const tail = message.subarray(reader.at - 1);

  const { wanted, blobs } = choose(message, types, nodes, ids);
  const blobCount = blobAt.length - 1;
  let used = 0;
  const out = parts.flatMap(part => {
    if (Buffer.isBuffer(part)) return [part];
    const head = varUint(part.id);
    if (part.kind === 'blobs') {
      return [head, varUint(blobCount), ...Array.from({ length: blobCount }, (_, i) => {
        if (!blobs.has(i)) return types.emptyBlob;
        used++;
        return message.subarray(blobAt[i], blobAt[i + 1]);
      })];
    }
    const kept: Buffer[] = [];
    for (let i = 0; i < wanted.length; i++) if (wanted[i]) kept.push(message.subarray(nodes.starts[i], nodes.ends[i]));
    return [head, varUint(kept.length), ...kept];
  });
  out.push(tail);
  return {
    cut: true,
    message: Buffer.concat(out),
    nodes: { kept: wanted.reduce((sum, one) => sum + one, 0), total: wanted.length },
    blobs: { kept: used, total: blobCount },
  };
}
