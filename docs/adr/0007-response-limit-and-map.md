# Every response fits in 16,000 bytes

Each agent limits what a tool returns. Above that limit, the agent cuts the text or moves it to a file. Then it decides with only a part of the text. The measure of a large page is over 90,000 bytes.

| Agent | Limit for each return | Source |
|---|---|---|
| GitHub Copilot CLI | 20,480 bytes | [official documentation](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference), `COPILOT_LARGE_OUTPUT_THRESHOLD_BYTES` |
| Claude Code, Bash | 30,000 characters | [official documentation](https://code.claude.com/docs/en/env-vars), `BASH_MAX_OUTPUT_LENGTH` |
| Claude Code, MCP | 25,000 tokens or 50,000 characters | [official documentation](https://code.claude.com/docs/en/mcp) |
| Kiro CLI | 30,000 characters | report from a user: there is no official source |

There is one limit: 16,000 UTF-8 bytes. It is below the smallest limit of the agents. The margin holds what the agent adds.

1. `src/limit.ts` is pure and applies the limit. `respond`, in `src/reply.ts`, is the only path to the response of a command, in the CLI and in MCP. A new command does nothing to obey the limit.
2. A response over the limit comes in whole parts: lines, or items of the largest JSON list. The response says that it is incomplete. It also says how to get the rest, with `--from`.
3. Only a line or an error message over 4,000 bytes is cut. It shows its start and its total size.
4. A large `measure` shows a map in place of the detail. The map has one line for the node itself and one for each child with spacings. Each line has the size of its response.
5. The agent asks for one line of the map at a time. A child that is still too large returns its own map.
6. `--own` measures only the spacings of the node itself. `--part` measures a node as a part of a larger one.

In MCP, the limit applies to the decoded text that the agent receives. The JSON envelope is larger, because of the escapes.

## Why `--part`

`measure` measures the edges of the node that you ask for, also without paint. In the whole, a container without paint has no edge line, except where a child placed by position hides a padding (ADR 0004): its inset counts in the parent. Without `--part`, a child measured alone has lines that the whole does not have. Then the parts add up to more than the whole.

## `--out`

`--out` writes the whole response to a new file. It never writes over a path that exists, also through a link. The `.fig` file is safe, and no option forces the write.

## Alternatives

- **Cut at the limit**: the agent does not know what is missing.
- **Only pages of lines in `measure`**: the agent reads everything in order, also when it wants one flow.
- **One limit for each agent, in an option**: the command does not know who calls it. Without the option, the response is too large again.
- **Measure a child always without its edges**: a person who asks for a container without paint loses its padding.

## Consequences

- Each part and each `--from` read the `.fig` file again.
- The warnings about the profile, such as `same name, different components`, stay in the map. A part warns only about what it contains.
- The map groups by direct child only. A node with many levels needs one call for each level.
