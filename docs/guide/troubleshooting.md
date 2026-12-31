# Limits and problems

[← underpeel](../../README.md) &bull; [Português](troubleshooting_pt.md)

## Limits

- underpeel reads a saved copy. Save a new one when the design changes.
- The engine has 120 s for each answer, and then underpeel stops it. `UNDERPEEL_ENGINE_TIMEOUT` sets another number of seconds. A call that waits for another engine has the same time, apart.
- `UNDERPEEL_MEMORY` sets the memory limit of the engine, in MB. See [Large files](large-files.md).
- `UNDERPEEL_CUT=off` gives the engine the whole file in every read. See [The cut](large-files.md#the-cut).
- `UNDERPEEL_CACHE=off` asks the engine every time. See [Saved answers](large-files.md#saved-answers).
- The engine stops a search after 15 s. `find` then warns in the first line, or fails when it has no result. Run it again with a free CPU.
- The `.fig` format is not public. A Figma update can require a new version of the engine.
- A text is measured by its line box, not by the shape of the letters.
- `review` can miss a 1 px shift, such as a gap of 25 where the design says 24.
- `review` can miss a light border, divider or background. It ignores a color difference of up to 48 levels in 255, and up to 16 with `--strict`.
- `review` cannot tell a wider window from a higher density. Capture at the width of the node.
- Check that the Figma terms and the owner of the design allow you to read the `.fig` file outside Figma.

## When something fails

An error says its cause first, and then what to do.

| Situation | What to do |
|---|---|
| The file is too large to read whole: too many items | Give the link or node id of one screen. `find` searches by groups of pages on its own, and says a page that does not fit. More memory does not help |
| The cut did not fit in the memory | Set `UNDERPEEL_MEMORY` above the number in the message, or close other programs |
| The engine ran out of memory | Ask for a smaller node, or a smaller `--scale` in `render`. Or close other programs |
| The engine did not answer in time | Set `UNDERPEEL_ENGINE_TIMEOUT` to more seconds |
| The file is empty, damaged or not a design file | Save the local copy again (`File > Save local copy` in Figma) |
| The engine crashed, or gave an answer that underpeel cannot read | Run with `UNDERPEEL_DEBUG=1`, and report the lines |
| The disk is full, or there is no permission | Free the disk, change the permission, or use another path |

- `UNDERPEEL_DEBUG=1` writes each step to stderr: the time, the memory limit, the size of the layers, why there is no cut, and how each program ended. It writes no name and no text of the design. With MCP, it is in the log of the server.
- With MCP, set these variables in the configuration of the server (`env`), and restart it.
- Exit code 0: the command answered. 1: it failed, or `doctor` found something that stops the use. 2: wrong arguments.
- With MCP, a failed call has `isError` and the same text.
