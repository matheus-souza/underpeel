# Cut the file before the engine reads it

The engine loads the whole `.fig` to answer about one node. A file of 57 MB needs 4 GB. So underpeel writes a cut: a temporary `.fig` with the asked nodes, their descendants and ancestors, and all that they refer to. The engine reads the cut.

- The records that stay are copies of bytes. A blob that nothing uses stays empty in its place, because nodes give blobs by position.
- The cut runs in a Node process of its own. Its memory returns to the system, and a kill stops it. It has the same turn as the engine (ADR 0009).
- Node does not start under `ulimit -v`. The cut limits its heap (`--max-old-space-size`) and the size of each part that it decompresses.
- Only a `canvas.fig` of 750 kB or more is cut. Below that, the whole file costs less.
- `variables` without a node and the list of pages also read a cut: the output was the same, byte by byte, on the public samples.

## Fallback rule

Never a partial answer without a word. The engine reads the whole file when there is no cut, for any reason, and again when it fails on the cut. A cancel does not try again. Neither does a node that is not found: the whole file says the same.

A run removes the cuts of processes that are gone. From another PID namespace with the same `/tmp`, it can remove a cut in use: that read then takes the fallback.

## Left out

- The search without a node, and the outline that gives `find` the screen of each result, read the whole file.
- The cut reads the Kiwi format, but it does not resolve instances. Only the engine does (ADR 0001).

## Alternatives

- **Read the file in underpeel**: it means to resolve instances and geometry, which is the work of the engine.
- **Another engine**: a change of engine is a larger step, and it does not solve the problem by itself (ADR 0001).

## When to remove it

When the engine has its own option to load only some nodes. The request is in [figlens#273](https://github.com/runkids/figlens/issues/273).
