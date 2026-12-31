# Save the answers of the engine on the disk

An agent asks about the same screen many times: `measure`, then `props`, then `measure` again in the next session. Each command read the `.fig` again. Now underpeel saves each answer of the engine, and the same question on the same file does not run the engine.

| Command, on one Linux computer | First time | Again |
|---|---|---|
| `measure`, one screen of an 8 MB file | 0.8 s | 0.3 s |
| `props`, the same screen | 1.0 s | 0.3 s |
| `screens`, one section | 1.1 s | 0.3 s |
| `find`, a common word | 3.0 s | 0.3 s |

A saved answer also needs no turn and no memory for an engine (ADR 0009).

## Decisions

- What is saved is the answer of the engine, and not the response of underpeel. So another profile, or an option such as `--json`, uses it too.
- The name of an answer is a SHA-256 of the identity of the `.fig`, the identity of the engine, the version of underpeel, the question and the nodes of the cut. The version is there because the answer also depends on our cut. The identity is the device, the inode, the size, the date of the content and the date of the last change. A program can set the date of the content back, but not the other one.
- The identity is read again after the engine. A file that changed during the read is not saved.
- Only complete answers are saved: valid JSON, up to 32 MB. An error is not saved, and neither is a search that ran out of time. The exception is a node that is not in the file, such as a style of a library: that is a fact of the file.
- Images are not saved: `render` and `review` with a capture always run the engine.
- An answer has names and texts of the design. The folder is `~/.cache/underpeel/answers`, or the same in `XDG_CACHE_HOME`, and only the person can read it.
- The folder has at most 200 MB. The answers used longest ago leave first, and an answer without use for 7 days leaves at the next run. The person removes all with `underpeel cache --clear`.
- `UNDERPEEL_CACHE=off` neither reads nor saves. `UNDERPEEL_CUT=off` does the same, because its use is to see what the engine says.
- Any failure of the disk means: ask the engine. A damaged answer fails the checksum of gzip, and is replaced.

## Limits

- An error is not saved, so a `find` in a file that does not fit in the engine fails once more before it goes by groups of pages. The answers of the groups are saved.
- In the source code, a change in the cut has the same version: use `UNDERPEEL_CACHE=off`.
- Two processes with the same question at the same time both run the engine, one after the other.
- A `.fig` that is copied again is another file, even with the same content.

## Alternatives

- **Save the cut**: it saves only half of the time, and it is much larger, because it has the images of the file.
- **Save the response of the command**: it is faster by little, and each option and version needs its own.
- **Keep the engine open**: only MCP can, and an idle engine holds hundreds of MB.
