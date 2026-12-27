# The MCP server uses the official SDK v2

An agent that does not run commands needs MCP (ADR 0003). The command `underpeel mcp` serves `find`, `measure`, `audit` and `render` over stdio. Each tool builds the command line and returns the text of the command. The MCP server has no measuring rule.

underpeel uses `@modelcontextprotocol/server`, at an exact version. It is the official SDK, the project declares it stable, it has a stdio transport and it runs on Node.js 22.18. The protocol changes often, and the SDK follows its versions and serves old clients.

## Alternatives

- **`@modelcontextprotocol/sdk` (v1)**: the previous line, which only receives fixes. It also installs an HTTP server and other dependencies that stdio does not use.
- **Our own JSON-RPC**: no dependency, but it leaves the negotiation of protocol versions to us.

## Consequences

- The installation gains four packages: `server`, `core`, `zod` and `@opentelemetry/api`.
- The SDK loads only in the `mcp` command. The other commands do not get slower.
- The list of tools takes the context of the agent all the time. A test limits its size in bytes.
- The tests use `@modelcontextprotocol/client`, only as a development dependency.
