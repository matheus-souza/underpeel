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

## Search by groups of pages

`find` without a node reads the whole file, and a file with too many layers does not fit in the engine. Only then, underpeel searches the two halves of the pages, each one in a cut. A half that does not fit is halved again.

- The matches are the ones of the whole file, with the same paths and screens. This was compared on two public files.
- The order is the one of the engine by kind of match: the exact name, the name, the text and the rest. Inside a kind, it is the order of the pages. The engine also weighs how rare a word is in the file, which no group knows.
- A cut has layers of other pages that the asked ones use. Their matches are left out. When they can hide a match, the group is halved, and a page alone is searched with its id.
- A page that does not fit even alone is said in a warning. Without other results, it is an error, never "no results".
- The number of matches in hidden layers is not exact, so it says "about".
- One group at a time is on the disk.
- The outline that gives the screen of each result goes by the same groups.

One page at a time was simpler, but took 34 reads in a file of 33 pages.

## A .fig with no ZIP

An old Figma saved the `canvas.fig` itself as the `.fig`. The engine reads only a ZIP.

- The cut reads both formats and always writes a ZIP. So most reads need no other copy.
- For the whole file, the engine reads a copy in a ZIP, in the folder of a cut. It lasts as long as a cut. When another run removes it, there is no fallback: the read fails.
- An output that is the old `.fig` itself is refused. The engine reads the copy, so it cannot protect the file.
- The sizes are where the engine looks, also inside instances. The shapes of the letters and the images are not: `render` and `review` warn. To move them means to write the message again, which is not worth it for a file that Figma can save again.

## Left out

- The cut reads the Kiwi format, but it does not resolve instances. Only the engine does (ADR 0001).

## Alternatives

- **Read the file in underpeel**: it means to resolve instances and geometry, which is the work of the engine.
- **Another engine**: a change of engine is a larger step, and it does not solve the problem by itself (ADR 0001).

## When to remove it

When the engine has its own option to load only some nodes. The request is in [figlens#273](https://github.com/runkids/figlens/issues/273).
