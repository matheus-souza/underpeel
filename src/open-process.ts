/**
 * A program that stays open and answers calls of tools over its stdin and stdout, one at a time: the few messages of
 * MCP that a client needs. It ends by itself when its stdin closes, also when underpeel is killed.
 */
import type { EventEmitter } from 'node:events';
import type { Readable, Writable } from 'node:stream';

/** How a program ended, as `execute` of the engine says it. */
export interface Ended { code?: number | string | null; signal?: string | null; late?: number; stderr: string }

export interface Call {
  tool: string;
  input: Record<string, unknown>;
  /** The time that the answer has. */
  seconds: number;
  /** The most characters of the answer. */
  most: number;
}
/** What this module needs of a child process: only the engine module starts one. */
export interface Child extends EventEmitter { stdin: Writable; stdout: Readable; stderr: Readable; kill(signal: 'SIGKILL'): boolean; unref(): void }
export interface OpenProcess {
  /** Rejects with `Ended` when the program ends before it answers. */
  call(call: Call): Promise<{ text: string; failed: boolean }>;
  close(): void;
  /** True after the program ended or was closed. */
  readonly over: boolean;
}

interface Message { id?: number; result?: { content?: { text?: string }[]; isError?: boolean }; error?: { message?: string } }
interface Waiting { id: number; most: number; done: (message: Message) => void; fail: (ended: Ended) => void }

/** Characters of stderr that an error needs. */
const MAX_SAID = 100_000;

export function openProcess(child: Child): OpenProcess {
  // An idle program must not keep underpeel alive. A call has a timer, which does.
  for (const one of [child, child.stdin, child.stdout, child.stderr] as { unref?: () => void }[]) one.unref?.();
  let over = false, ready = false, last = 0, said = '';
  let parts: string[] = [], size = 0;
  let waiting: Waiting | undefined;
  const end = (ended: Omit<Ended, 'stderr'>): void => {
    over = true;
    const one = waiting;
    waiting = undefined;
    one?.fail({ ...ended, stderr: said });
  };
  const stop = (ended: Omit<Ended, 'stderr'>): void => {
    end(ended);
    child.kill('SIGKILL');
  };
  child.on('error', (error: NodeJS.ErrnoException) => end({ code: error.code ?? 'error' }));
  child.on('close', (code, signal) => end({ code, signal }));
  // A program that ended says why by its exit.
  child.stdin.on('error', () => {});
  child.stderr.setEncoding('utf8').on('data', (text: string) => { said = (said + text).slice(-MAX_SAID); });
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    const lines = text.split('\n');
    for (const [i, line] of lines.entries()) {
      parts.push(line);
      size += line.length;
      if (waiting && size > waiting.most) return stop({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
      if (i === lines.length - 1) break;
      const whole = parts.join('');
      parts = [];
      size = 0;
      let message: Message | undefined;
      try {
        message = JSON.parse(whole) as Message;
      } catch {
        // Not a message of the protocol: the call ends with its time.
      }
      if (waiting && message?.id === waiting.id) {
        const { done } = waiting;
        waiting = undefined;
        done(message);
      }
    }
  });
  const send = (message: object): void => { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`); };
  const request = (method: string, params: object, most: number): Promise<Message> => new Promise((done, fail) => {
    if (over) return fail({ code: 'closed', stderr: said } satisfies Ended);
    waiting = { id: ++last, most, done, fail };
    send({ id: last, method, params });
  });
  return {
    get over() { return over; },
    close: () => stop({ signal: 'SIGKILL' }),
    async call({ tool, input, seconds, most }) {
      const timer = setTimeout(() => stop({ late: seconds }), Math.ceil(seconds * 1000));
      try {
        if (!ready) {
          await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'underpeel', version: '1' } }, most);
          send({ method: 'notifications/initialized' });
          ready = true;
        }
        const { result, error } = await request('tools/call', { name: tool, arguments: input }, most);
        return { text: result?.content?.[0]?.text ?? error?.message ?? '', failed: !result || result.isError === true };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
