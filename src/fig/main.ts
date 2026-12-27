/**
 * The process that cuts a .fig: `node main <file> <out> [MB]`, with one node id on each line of the input.
 * No part of the file takes more than MB of memory.
 * A process of its own gives its memory back to the system, can be killed, and does not block the MCP server.
 * It writes a `CutResult` as JSON.
 */
import { text } from 'node:stream/consumers';
import { cutFile } from './cut-file.ts';

const [file, out, megabytes] = process.argv.slice(2);
const ids = (await text(process.stdin)).split('\n').map(line => line.trim()).filter(Boolean);
if (!file || !out || !ids.length) {
  console.error('underpeel: the cut needs a file, an output and node ids');
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(cutFile(file, ids, out, megabytes === undefined ? undefined : Number(megabytes) * 1024 * 1024)));
  } catch (error) {
    console.error(`underpeel: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
