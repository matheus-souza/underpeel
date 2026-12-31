/** The Kiwi format of the .fig: the schema and a walk through the values, which builds no objects. */
import { bad } from './error.ts';

/** The primitive types of a field. A type of zero or more is the index of a definition. */
export const BOOL = -1, BYTE = -2, INT = -3, UINT = -4, FLOAT = -5, STRING = -6, INT64 = -7, UINT64 = -8;

export const ENUM = 0, STRUCT = 1, MESSAGE = 2;

/** Values inside values: the limit of the engine. The real schemas need less than 20, but each expression of a prototype adds three. */
const MAX_DEPTH = 384;

export interface Field { name: string; type: number; array: boolean; value: number }
export interface Definition { name: string; kind: number; fields: Field[]; byValue: Map<number, Field> }
export type Schema = Definition[];

export class Reader {
  readonly buffer: Buffer;
  at: number;

  constructor(buffer: Buffer, at = 0) {
    this.buffer = buffer;
    this.at = at;
  }

  get left(): number { return this.buffer.length - this.at; }

  byte(): number {
    if (this.at >= this.buffer.length) bad('it ends in the middle of a value');
    return this.buffer[this.at++]!;
  }

  skip(length: number): void {
    if (length > this.left) bad('it ends in the middle of a value');
    this.at += length;
  }

  uint(): number {
    let value = 0, shift = 0, byte: number;
    do {
      byte = this.byte();
      value |= (byte & 127) << shift;
      shift += 7;
    } while (byte & 128 && shift < 35);
    return value >>> 0;
  }

  int(): number {
    const value = this.uint();
    return value & 1 ? ~(value >>> 1) : value >>> 1;
  }

  /** The number of items of an array, or of a list of definitions or fields. Each item takes a byte or more. */
  count(): number {
    const count = this.uint();
    if (count > this.left) bad('a list is longer than what is left');
    return count;
  }

  private end(): number {
    const end = this.buffer.indexOf(0, this.at);
    if (end < 0) bad('a text has no end');
    return end;
  }

  string(): string {
    const end = this.end();
    const text = this.buffer.toString('utf8', this.at, end);
    this.at = end + 1;
    return text;
  }

  skipString(): void { this.at = this.end() + 1; }

  /** Zero takes one byte, and the other floats take four. */
  skipFloat(): void {
    if (this.byte() !== 0) this.skip(3);
  }

  /** Up to 8 bytes with a flag of continuation, and a ninth one that is all value. */
  skip64(): void {
    for (let i = 0; i < 8; i++) if (!(this.byte() & 128)) return;
    this.byte();
  }
}

export function parseSchema(buffer: Buffer): Schema {
  const reader = new Reader(buffer);
  const schema: Schema = Array.from({ length: reader.count() }, () => {
    const name = reader.string();
    const kind = reader.byte();
    if (kind > MESSAGE) bad('the schema has a definition of an unknown kind');
    const fields = Array.from({ length: reader.count() }, (): Field =>
      ({ name: reader.string(), type: reader.int(), array: reader.byte() !== 0, value: reader.uint() }));
    // A struct without fields takes no bytes: an array of it would have no limit.
    if (kind === STRUCT && !fields.length) bad('the schema has an empty struct');
    return { name, kind, fields, byValue: new Map(fields.map(f => [f.value, f])) };
  });
  for (const { kind, fields } of schema) {
    if (kind !== ENUM && fields.some(f => f.type < UINT64 || f.type >= schema.length)) bad('the schema has an unknown type');
  }
  return schema;
}

/** The field of the number that was just read in a message. */
export const fieldOf = (definition: Definition, value: number): Field =>
  definition.byValue.get(value) ?? bad(`${definition.name} has no field ${value}`);

/** What a walk reports. */
export interface Sink {
  guid(session: number, local: number): void;
  key(key: string): void;
  blob(index: number): void;
  /** True when the sink reads or skips the field by itself. */
  field?(field: Field, reader: Reader, depth: number): boolean;
}

/** A field named as a blob holds the position of one in the list of blobs. */
const BLOB = /blob/i;

/** Reads past values. With a sink, it reports the GUIDs, the keys and the blob positions in them. */
export class Walker {
  readonly schema: Schema;
  private readonly guidType: number;

  constructor(schema: Schema) {
    this.schema = schema;
    this.guidType = schema.findIndex(d => d.name === 'GUID');
  }

  field(reader: Reader, field: Field, sink?: Sink, depth = 0): void {
    if (sink?.field?.(field, reader, depth)) return;
    if (!field.array) return this.value(reader, field.type, field.name, sink, depth);
    const count = reader.count();
    if (field.type === BYTE) return reader.skip(count);
    for (let i = 0; i < count; i++) this.value(reader, field.type, field.name, sink, depth);
  }

  private value(reader: Reader, type: number, name: string, sink: Sink | undefined, depth: number): void {
    if (type < 0) return this.primitive(reader, type, name, sink);
    if (depth >= MAX_DEPTH) bad('its values are too deep');
    const definition = this.schema[type]!;
    if (definition.kind === ENUM) {
      reader.uint();
    } else if (type === this.guidType && sink) {
      const session = reader.uint();
      sink.guid(session, reader.uint());
    } else if (definition.kind === STRUCT) {
      for (const field of definition.fields) this.field(reader, field, sink, depth + 1);
    } else {
      for (let id = reader.uint(); id; id = reader.uint()) this.field(reader, fieldOf(definition, id), sink, depth + 1);
    }
  }

  private primitive(reader: Reader, type: number, name: string, sink: Sink | undefined): void {
    if (type === BOOL || type === BYTE) reader.byte();
    else if (type === FLOAT) reader.skipFloat();
    else if (type === INT64 || type === UINT64) reader.skip64();
    else if (type === STRING) {
      if (sink && name === 'key') sink.key(reader.string());
      else reader.skipString();
    } else {
      const value = type === INT ? reader.int() : reader.uint();
      if (sink && BLOB.test(name)) sink.blob(value);
    }
  }
}
