# Cut the file before the engine reads it

Before figlens 0.15.0, the engine loaded the whole `.fig` to answer about one node, and a file of 57 MB needed 4 GB. So underpeel writes a cut: a temporary `.fig` with the asked nodes, their descendants and ancestors, and all that they refer to. The engine reads the cut.

- The records that stay are copies of bytes. A blob that nothing uses stays empty in its place, because nodes give blobs by position.
- The cut runs in a Node process of its own. Its memory returns to the system, and a kill stops it. It has the same turn as the engine (ADR 0009).
- Node does not start under `ulimit -v`. The cut limits its heap (`--max-old-space-size`) and the size of each part that it decompresses.
- Only a `canvas.fig` of 750 kB or more is cut. Below that, the whole file costs less.
- `variables` without a node and the list of pages also read a cut: the output was the same, byte by byte, on the public samples.
- The list of the variables (`tokens` of a file and the gap variables of `audit`) has a cut of its own, for a file of any size. Figma keeps what a person deletes in the `.fig`, and the engine does not tell it: this cut leaves it out. When it fails, a warning says so, and the answer is not saved. The reads that only need names have all the variables, because a layer can still use a deleted one.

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

An old Figma saved the `canvas.fig` itself as the `.fig`. The engine reads it since figlens 0.15.0. The cut of such a file also has no ZIP: the engine finds the images of an old file only in that format.

## Left out

- The cut reads the Kiwi format, but it does not resolve instances. Only the engine does (ADR 0001).

## Alternatives

- **Read the file in underpeel**: it means to resolve instances and geometry, which is the work of the engine.
- **Another engine**: a change of engine is a larger step, and it does not solve the problem by itself (ADR 0001).

## When to remove it

The engine has its own partial read since figlens 0.15.0 ([figlens#273](https://github.com/runkids/figlens/issues/273)): `nodes` decodes only what the node uses. We measured again on 2026-12-31, and the cut stays:

| Read, on one Linux computer | Whole file | With the cut |
|---|---|---|
| `measure`, one node of an 8 MB file | 0.5 s, 135 MB | 0.8 s, 162 MB |
| `props`, one screen of an 8 MB file | 1.7 s, 284 MB | 1.0 s, 163 MB |
| `measure`, one screen of a 57 MB file | 1.6 s, 246 MB | 1.5 s, 257 MB |
| `props`, one screen of a 57 MB file | 6.5 s, 910 MB | 1.7 s, 258 MB |

- Only `nodes` is partial. The variables, the images and the search still load the file.
- The engine refuses a file of more than 16,777,216 items, and three real files of 93 to 180 MB are over it. They open only by the cut.
- To read the whole file first, and to cut only after an error, would add a failed read to each command on those files. It would win 0.3 s in `measure` on a small file, and some memory: on a Mac, one screen of a real file of 80 MB took 262 MB with the cut, and up to 163 MB without it. We accept that cost, because `props` can lose much more.

Remove it when the engine reads the variables and the images in the same partial way, and opens those files.
