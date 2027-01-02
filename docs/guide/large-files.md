# Large files

[← underpeel](../../README.md) &bull; [Português](large-files_pt.md)

No response passes 16,000 bytes, so that no agent cuts it: the text, `--json` and MCP. Go down the tree, and ask for one part at a time. `tree` without a node lists the pages, and with a node it lists the children:

```console
$ underpeel tree design.fig 348:13000
Sections [348:13000]: CANVAS, 1594 nodes inside, 226 hidden left out
78:25153 SECTION Card Grid Sections 1835x8922, 665 inside
373:12938 SECTION Page Sections 1835x4962, 402 inside
373:12778 SECTION Panel Sections 1835x3213, 54 inside
78:25151 SECTION Hero Sections 1835x3884, 119 inside
348:12987 INSTANCE _Component Note 320x165, 5 inside
348:13002 SECTION Footer 1895x1159, 136 inside
4317:13641 SECTION AI 1835x1821, 108 inside
348:13003 SECTION Header 1860x1780, 97 inside
```

A `measure` that does not fit becomes a map, with one line for each part and the size of its response:

```console
$ underpeel measure design.fig 348:13000 --all
Sections [348:13000]: 228 of 1473 spacings include space from inside a child
incomplete: the detail is 38781 bytes, over 16000. Measure one line at a time: add the flags after its id to the same command.
[78:25153] --part  Card Grid Sections: 536 spacings, 7517 bytes
[373:12938] --part  Page Sections: 428 spacings, 9026 bytes
[373:12778] --part  Panel Sections: 50 spacings, 2016 bytes
[78:25151] --part  Hero Sections: 180 spacings, 5062 bytes
[348:12987] --part  _Component Note: 6 spacings, 385 bytes
[348:13002] --part  Footer: 64 spacings, 1460 bytes
[4317:13641] --part  AI: 113 spacings, 9883 bytes
[348:13003] --part  Header: 96 spacings, 5310 bytes
```

To get a line, add the flags after its id to the same command:

```bash
underpeel measure design.fig 373:12778 --all --part
```

- `--part` measures a node as a part of a larger one: without paint, it has no edges of its own, as in the whole, except where a layer placed by position hides a padding. `--own` keeps only the spaces of the node itself. The parts add up to the whole.
- A part that is still too large gives its own map.
- Other long responses, such as `find`, `audit`, `review` and `tree`, come in whole lines. The last line says what to add: `--from N`. A line over 4,000 bytes is cut: it shows its start and its size.
- With `--json`, the response stays valid JSON, with an `incomplete` field.
- `--out <file>` writes it all to a new file. It never writes over a file that exists. `render` writes its image to its own path, so it has no `--from` or `--out`.

## The cut

For most reads, underpeel does not give the whole file to the engine. It gives a **cut**: a temporary `.fig` with the nodes that the command asks for, what is inside and above them, and what they use. The answer is the same.

| Command | Whole file | With the cut |
|---|---|---|
| `measure` | 0.5 s, 135 MB | 0.8 s, 162 MB |
| `props` | 1.7 s, 284 MB | 1.0 s, 163 MB |
| `compare`, three screens | 1.9 s, 293 MB | 1.9 s, 208 MB |
| `props`, a file of 57 MB | 6.5 s, 910 MB | 1.7 s, 258 MB |

These are the time and the peak of memory on one Linux computer. The first three are on the Simple Design System, a file of 8 MB, and the last one is on Material 3. The engine can refuse a very large file as a whole, and still read a cut of it.

- `measure`, `props`, `render`, `review`, `screens`, `compare`, `tokens`, `audit` and `tree` read a cut.
- `find` reads the whole file. When the file does not fit in the engine, it searches groups of pages, each one in a cut. It finds the same layers, but the order can differ among matches of the same kind. It takes longer: tens of seconds in a file of 57 MB, and minutes for a common word with a high `--limit`. With `--node`, the search reads a cut, but the screen names of the results come from the whole file. When that does not fit in the engine, they come from a cut of the page. If that also fails, the results come with a warning that says why.
- A small file, with a `canvas.fig` below 750 kB, goes whole to the engine: a cut costs more there. Above that, `measure` can also cost a little more with the cut, but `props` can cost much less. `tokens` of a whole file always reads a cut, which leaves out the deleted variables.
- When there is no cut, or the engine fails on it, the engine reads the whole file. If that also fails, the error says both.
- The cut is in the temporary folder of the system, and only you can read it. underpeel deletes it when the command ends, or after each MCP call. After a `kill -9`, the next run deletes it.
- A small program in Rust makes the cut. Where it does not run, a slower one in Node makes it, with the same answer. `UNDERPEEL_CUT=node` always uses that one.
- `UNDERPEEL_CUT=off` turns the cut off. `tokens` and `audit` then also show the deleted variables.

## Saved answers

underpeel saves each answer of the engine on your disk. The same question about the same file then takes about 0.3 s, and does not run the engine. This holds for every command except `render` and a `review` of a capture.

- When the `.fig` changes, underpeel reads it again.
- An answer has names and texts of the design. The folder is `~/.cache/underpeel/answers`, and only you can read it.
- The folder has at most 200 MB. An answer without use for 7 days leaves at the next run.
- A `find` in a file that the engine cannot read whole still tries the whole file first.
- `underpeel cache` shows the folder and its size, and `underpeel cache --clear` removes all answers.
- `UNDERPEEL_CACHE=off` turns it off: underpeel then neither reads nor saves answers. `UNDERPEEL_CUT=off` does this too.

## Memory

The engine holds in memory all of the file that it reads. More memory is not always enough: the engine refuses to read more than 16,777,216 items, or 256 MB of layer data, with any memory. A cut of one screen is how to read such a file.

So underpeel protects the rest of the computer:

- Only one engine runs at a time for each user, among all underpeel processes. The others wait, and say so on stderr after 2 s. A process that ended does not keep its turn. When underpeel is killed, its engine keeps the turn until it ends.
- In MCP, the engine stays open after a `find`, so the next word in the same file takes much less time. It holds about 170 MB with a file of 8 MB, and 870 MB with one of 57 MB. It ends after 2 minutes without a question, with a question about another file, or, on Linux and WSL, when little memory is free. While it does nothing, the others do not wait for it.
- On Linux and WSL, the engine has a memory limit (`ulimit -v`). It is the free memory, less a reserve of 512 MB or 10% of the memory, whichever is larger. The limit is never below 640 MB plus 8 MB for each core, which reads a file of 8 MB.
- A file that needs more gives an error, and only the engine stops. Close other programs, save a copy with only the page that you need (`File > Save local copy` in Figma), or raise the limit.
- `UNDERPEEL_MEMORY` sets the limit, in MB. The limit counts address space, which is about 130 MB more than the memory in use, and more with more cores. The smallest value is 128, and a value below 650 does not run every command on a file of 8 MB.
- `underpeel doctor` shows the free memory and the limit.
- macOS does not apply that limit. There, underpeel looks at the memory of the engine several times a second, with the part that macOS compressed, and stops it above `UNDERPEEL_MEMORY`, or above half of the memory of the computer. A shorter peak can pass.
