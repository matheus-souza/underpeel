/** A small Kiwi writer and a made-up schema, to build the .fig files of the tests. */
import { closeSync, openSync, writeFileSync } from 'node:fs';
import { crc32, deflateRawSync, zstdCompressSync } from 'node:zlib';
import { writeCanvas } from '../src/fig/canvas.ts';
import { ENUM, MESSAGE, STRUCT } from '../src/fig/kiwi.ts';
import { DEFLATED, STORED, writeZip, type Output } from '../src/fig/zip.ts';

const PRIMITIVES = ['bool', 'byte', 'int', 'uint', 'float', 'string', 'int64', 'uint64'];

/** `[name, kind, fields]`, and each field `name:type`, with `[]` for an array. The number of a field is its place. */
export type Spec = [string, number, string[]][];

export const SPEC: Spec = [
  ['GUID', STRUCT, ['sessionID:uint', 'localID:uint']],
  ['NodeType', ENUM, ['DOCUMENT', 'CANVAS', 'FRAME', 'SYMBOL', 'INSTANCE', 'TEXT']],
  ['ParentIndex', STRUCT, ['guid:GUID', 'position:string']],
  ['Blob', MESSAGE, ['bytes:byte[]']],
  ['Ref', MESSAGE, ['guid:GUID', 'key:string', 'styleBlob:uint']],
  ['Interaction', MESSAGE, ['destination:Ref', 'hyperlink:Ref']],
  ['NodeChange', MESSAGE, [
    'guid:GUID', 'parentIndex:ParentIndex', 'type:NodeType', 'name:string', 'key:string', 'symbol:Ref', 'refs:Ref[]',
    'commandsBlob:uint', 'glyphBlobs:uint[]', 'detachedSymbolId:GUID', 'handoffStatusMap:Ref[]',
    'prototypeInteractions:Interaction[]', 'editInfo:Ref', 'visible:bool', 'phase:byte', 'x:float', 'y:float', 'delta:int',
    'big:int64', 'huge:uint64', 'mask:byte[]', 'deeper:NodeChange',
  ]],
  ['Message', MESSAGE, ['sessionID:uint', 'nodeChanges:NodeChange[]', 'blobs:Blob[]', 'blobBaseIndex:uint', 'pasteKey:string']],
];

export const uint = (value: number): number[] => value > 127 ? [(value & 127) | 128, ...uint(value >>> 7)] : [value];
const int = (value: number): number[] => uint(((value << 1) ^ (value >> 31)) >>> 0);
export const text = (value: string): number[] => [...Buffer.from(value), 0];

function typeOf(spec: Spec, name: string): number {
  const primitive = PRIMITIVES.indexOf(name);
  if (primitive >= 0) return -primitive - 1;
  const at = spec.findIndex(d => d[0] === name);
  // A name that is in neither list is a type that the schema does not have.
  return at < 0 ? spec.length : at;
}

/** `numberOf` gives the number of a field, in place of its position. */
export function schemaBytes(spec: Spec = SPEC, numberOf = (_definition: string, position: number): number => position): Buffer {
  return Buffer.from([...uint(spec.length), ...spec.flatMap(([name, kind, fields]) => [
    ...text(name), kind, ...uint(fields.length), ...fields.flatMap((field, i) => {
      const [own, type = 'uint'] = field.split(':');
      return [...text(own!), ...int(typeOf(spec, type.replace('[]', ''))), type.endsWith('[]') ? 1 : 0, ...uint(numberOf(name, i + 1))];
    }),
  ])]);
}

function bytesOf(spec: Spec, type: string, data: unknown): number[] {
  if (type === 'bool' || type === 'byte') return [Number(data)];
  if (type === 'uint') return uint(data as number);
  if (type === 'int') return int(data as number);
  if (type === 'float') {
    if (data === 0) return [0];
    const bytes = Buffer.alloc(4);
    bytes.writeFloatLE(data as number);
    const bits = bytes.readUInt32LE();
    bytes.writeUInt32LE(((bits >>> 23) | (bits << 9)) >>> 0);
    return [...bytes];
  }
  if (type === 'string') return text(data as string);
  // The longest value: eight bytes with a flag, and a ninth that has its high bit.
  if (type === 'int64' || type === 'uint64') return [255, 255, 255, 255, 255, 255, 255, 255, 255];
  const [, kind, fields] = spec.find(d => d[0] === type)!;
  if (kind === ENUM) return uint(fields.indexOf(data as string) + 1);
  const object = data as Record<string, unknown>;
  const bytes = fields.flatMap((field, i) => {
    const [name, of = ''] = field.split(':');
    const own = object[name!];
    if (own === undefined) return [];
    const one = of.replace('[]', '');
    const list = own as unknown[];
    const encoded = !of.endsWith('[]') ? bytesOf(spec, one, own)
      : [...uint(list.length), ...list.flatMap(item => bytesOf(spec, one, item))];
    return kind === MESSAGE ? [...uint(i + 1), ...encoded] : encoded;
  });
  return kind === MESSAGE ? [...bytes, 0] : bytes;
}

export const encode = (data: object, spec: Spec = SPEC): Buffer => Buffer.from(bytesOf(spec, 'Message', data));

/** `0:1` as a GUID. */
export const guid = (id: string): { sessionID: number; localID: number } => {
  const [sessionID, localID] = id.split(':').map(Number) as [number, number];
  return { sessionID, localID };
};

export const node = (id: string, type: string, parent?: string, more: object = {}): object => ({
  guid: guid(id), type, name: `node ${id}`, ...(parent !== undefined && { parentIndex: { guid: guid(parent), position: 'a' } }),
  ...more,
});

export function canvasBytes(message: Buffer, { zstd = true, spec = SPEC, schema = schemaBytes(spec), extra = [] as Buffer[] } = {}): Buffer {
  const header = Buffer.alloc(12);
  header.write('fig-kiwi');
  header.writeUInt32LE(101, 8);
  return writeCanvas({ header, chunks: [deflateRawSync(schema), (zstd ? zstdCompressSync : deflateRawSync)(message), ...extra] });
}

export const entry = (name: string, data: Buffer, deflate = false): Output => {
  const stored = deflate ? deflateRawSync(data) : data;
  return {
    // Bit 3: a .fig has the sizes after the data too.
    name: Buffer.from(name), flags: 8, method: deflate ? DEFLATED : STORED, time: 0, crc: crc32(data),
    compressed: stored.length, size: data.length, at: 0, data: stored,
  };
};

export function writeFig(path: string, entries: Output[]): string {
  writeFileSync(path, '');
  const fd = openSync(path, 'w');
  writeZip(fd, fd, entries);
  closeSync(fd);
  return path;
}
