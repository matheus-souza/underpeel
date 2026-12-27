# The CLI is the main interface

Claude Code, GitHub Copilot CLI and Kiro CLI run commands and read Agent Skills. One CLI serves the three, and also scripts and CI. An MCP server puts the definition of its tools in the context of the agent.

underpeel delivers the CLI first, with a short skill. An MCP server enters only if a client that we need does not run commands. In that case, it calls the same modules.

## Consequences

- The default output is compact text. `--json` serves scripts.
- Containers with equal lines appear once, with the count.
