# Keep the engine open between the searches of the MCP server

A search reads the whole `.fig`, also for one more word in the same file. An agent often tries several words. Now the MCP server keeps the engine open after the first search, with the file in its memory.

| Calls of one MCP session, on one Linux computer | Before | Now |
|---|---|---|
| First `find`, a file of 8 MB | 1.4 s | 1.3 s |
| `find` of another word | 1.0 s | 0.02 s |
| `find` of components | 2.1 s | 0.02 s |
| First `find`, a file of 57 MB | 5.2 s | 6.8 s |
| `find` of another word | 3.3 s | 0.1 s |
| `find` of components | 6.6 s | 0.1 s |

The texts were equal in every call. The saved answers were on in both columns (ADR 0013).

## Decisions

- Only `search` and `tree` go to the open engine. They answer with the same JSON there, apart from the times of the read.
- The other reads stay as they are. A screen that nobody asked for before takes 0.2 to 0.5 s with a cut, and 0.05 to 0.23 s with an open engine. That does not pay for the file in the memory.
- Only a question that reads the whole file opens the engine. A question about some nodes uses it when it is open with that file.
- The open engine has the same memory limit and the same time for each answer (ADR 0009). It has the turn only while it answers, so another underpeel does not wait for an engine that does nothing.
- An idle engine holds about 170 MB with a file of 8 MB, and 870 MB with one of 57 MB. So it ends after 2 minutes without a question, with a question about another file, and when the free memory is less than an engine and the reserve need. underpeel looks at the free memory every 5 s and before each read.
- The memory of an idle engine is not free for another read of the same file, such as a cut. When that read lacks memory, underpeel ends the open engine and reads again. For another file, the open engine ends before the limit is set. In both, underpeel waits for the end of the process: its memory is not free at the signal.
- When the open engine fails in a question about a node, the usual read answers, because it has a cut. A cancel ends the open engine too.
- A `.fig` that changed is another file. The identity is the one of ADR 0013.
- The engine ends when its stdin closes. So an underpeel that is killed leaves no idle engine.
- The errors of a file are less clear in the open engine: it does not say the cause. So for any error apart from a node that is not there, the usual read answers. That kind of question about that file does not go to the open engine again, unless the error was about one node.
- `src/open-process.ts` has the few messages of MCP that a client needs. Only `src/engine.ts` starts the engine and knows its tools (ADR 0001).

## Limits

- The open engine refuses an answer of more than 8 MB, as the outline of a file of 57 MB. The usual read gives it, and it is a saved answer from then on. That is why the first search there is slower.
- A file that the engine refuses to read whole is read once more in the first search of a session.
- On macOS, underpeel does not know the free memory, so only the 2 minutes and another file end the engine.
- The CLI does not keep the engine: each command is a process of its own.

## Alternatives

- **Every read in the open engine**: `measure` and `props` would load the whole file, and the very large files open only by a cut (ADR 0010).
- **A service for the CLI too**: it is a program in the background that nobody asked for, with its own life and errors.
- **The client of the MCP SDK**: one more dependency in the package, for two messages.
