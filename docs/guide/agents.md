# Agents and MCP

[← underpeel](../../README.md) &bull; [Português](agents_pt.md)

## Agents

underpeel works with any agent that runs commands or uses MCP. It depends on no agent or editor, and runs on Linux, macOS and WSL. `init` and `doctor` only make the setup shorter for the agents below.

Each agent needs three things: the skill, the permission to run `underpeel`, and, only if it runs no commands, MCP. `underpeel doctor` says what is missing. It only reads, and its output has no path, project name or configuration, so you can paste it anywhere. `--names` adds the names of your Kiro custom agents.

| Agent | Skill folder, in a project and in your home | Allow | Tested |
|---|---|---|---|
| Claude Code | `.claude/skills`, `~/.claude/skills` | `permissions` in settings.json | Tested: 2.1.358 on Linux (2026-12-27), with MCP only and with the skill only |
| Kiro CLI and IDE | `.kiro/skills`, `~/.kiro/skills` | `permissions.yaml` (CLI 3, IDE), `toolsSettings` (CLI 2) | Tested: CLI 3.14.0 on Linux and macOS (2027-01-01), with the V2 and V3 engines, with MCP only, with the skill only and with a custom agent. IDE 1.7.124 on macOS (2027-01-01), with MCP only and with the skill only, and with `permissions.yaml` |
| GitHub Copilot CLI | `.github/skills`, `~/.copilot/skills` | `--allow-tool` | Tested: 1.0.129 on Linux (2026-12-27) and macOS (2027-01-01), with MCP only and with the skill only |
| Codex CLI | `.agents/skills`, `~/.agents/skills` | `~/.codex/rules` | 0.180.0 on macOS (2027-01-01): it lists the skill, the rule matches, and underpeel runs in its sandbox. No task with a model |
| Antigravity CLI | `.agents/skills`, `~/.agents/skills` | `permissions` in settings.json | Tested: 1.6.7 on macOS (2027-01-01), with MCP only and with the skill only |
| VS Code with Copilot | `.github/skills`, `~/.copilot/skills` | `chat.tools.terminal.autoApprove` | Documentation only |

The MCP server itself is tested on Linux with a test client, for the protocol versions 2024-11-05, 2025-06-18 and 2025-11-25.

An application with a window, such as an IDE, may not have the `PATH` of your shell. Then give the MCP configuration the full path of the command. With the installer, the path is `/home/<you>/.local/bin/underpeel`, or `/Users/<you>/.local/bin/underpeel` on macOS. `underpeel init` shows the configuration with that path when it finds none. With npm, give the path of Node.js and then the path of `underpeel/dist/cli.js`, as `command -v node` and `npm root -g` show them.

### Claude Code

Install the skill:

```bash
underpeel init -g --agent claude
```

Allow only underpeel, in `~/.claude/settings.json`. Add the entries to the `allow` list that you have:

```json
{
  "permissions": {
    "allow": ["Bash(underpeel *)", "mcp__underpeel"]
  }
}
```

MCP:

```bash
claude mcp add --transport stdio --scope user underpeel -- underpeel mcp
# With the full path:
claude mcp add --transport stdio --scope user underpeel -- "$HOME/.local/bin/underpeel" mcp
```

### Kiro

Kiro CLI 2 and CLI 3 read a custom agent in different ways. Get your version first:

```bash
kiro-cli --version
```

| Version | Skill | Custom agent | Permission | MCP |
|---|---|---|---|---|
| CLI 3.0.0 or later | `.kiro/skills`. From 3.7.1, also `.agents/skills` | JSON or Markdown, with `skill://` in `resources` | `permissions.yaml` | `mcp.json`, and `includeMcpJson` in a custom agent |
| CLI 2, or CLI 3 with `--v2` | `.kiro/skills` | JSON, with `file://` in `resources` | `toolsSettings` in the agent | `mcpServers` in the agent |
| IDE 1.0 or later | `.kiro/skills` | JSON or Markdown, with `skill://` in `resources` | `permissions.yaml` | `mcp.json`, and `includeMcpJson` in a custom agent |

A team with both versions shares the files in `.kiro/agents`, and V3 changes them. From CLI 2.37.0, a V3 start upgrades the V2 agent files and saves a `.json.bak`. The upgraded file keeps the CLI 2 fields. With `chat.enableAutoAgentUpgrade` set to `false`, V3 skips a JSON agent that has `toolsSettings` or `allowedTools` and no `permissions` block, until you run `/upgrade-agent`. Review the change of these files before you commit it.

#### Skill

```bash
underpeel init -g --agent kiro
underpeel init -g --agent kiro --kiro-agent android --kiro-agent web --dry-run
```

A custom agent does not load a skill on its own. `init` lists the agents, in `.kiro/agents` and `~/.kiro/agents`, that do not declare it with `skill://`. `--kiro-agent <name>` adds only that entry to `resources`, and keeps the rest of the file. Without `--dry-run`, it writes. Use `-g` for an agent in your home. underpeel does not change a symbolic link, a read-only file, or a file that it does not understand.

`init` and `doctor` do not know your version. `skill://` is for CLI 3 and the IDE. The documentation does not say what CLI 2 does with it. The CLI 2 reference shows `file://` and gives `skill://` as new in V3, but the changelog of CLI 1.24.0 already has skills. The changelog of CLI 2.10.0 also says that, from 2.7.0, custom agents get the default resources, skills among them. So the documentation does not settle what CLI 2 loads.

#### CLI 3 and IDE

Allow only underpeel. Add the rules to `~/.kiro/settings/permissions.yaml`:

```yaml
rules:
  - capability: shell
    match: ["underpeel *"]
    effect: allow
  - capability: mcp
    match: ["underpeel/*"]
    effect: allow
```

Kiro keeps the rules of one project outside it, in `~/.kiro/workspace-roots/<hash>/permissions.yaml`, with the same form.

A custom agent can have its own rules. With the `shell` rule alone, V3 also asked to read the files of the project, such as `underpeel.json`, and a run with `--no-interactive` can stop there. This block worked on CLI 3.14.0:

```json
{
  "permissions": {
    "rules": [
      { "capability": "shell", "match": ["underpeel *"], "effect": "allow" },
      { "capability": "fs_read", "match": ["./**"], "effect": "allow" }
    ]
  }
}
```

V3 also asks before it loads a skill. With `--no-interactive`, add `--trust-tools=disclose_context`. Without `--agent-engine v3`, such a run can use the V2 engine, which reads the settings of [CLI 2](#cli-2). For the MCP tools with V2, write `--trust-tools='@underpeel/*'`: on 3.14.0, `@underpeel` alone was denied in most new folders.

Kiro checks each part of a command with `;`, `&&`, `||` or `|`. On CLI 3.14.0 with V3, `underpeel *` did not allow a second command, a pipe or a substitution `$(…)`. It did allow a redirect: `underpeel … > file` writes the file, over an old one too, and Kiro does not ask.

MCP, in `~/.kiro/settings/mcp.json` or `.kiro/settings/mcp.json`. The second form has the full path:

```json
{
  "mcpServers": {
    "underpeel": { "command": "underpeel", "args": ["mcp"] }
  }
}
```

```json
{
  "mcpServers": {
    "underpeel": { "command": "/full/path/to/underpeel", "args": ["mcp"] }
  }
}
```

A custom agent sees these servers only with these two settings. Add `@underpeel` to the `tools` that it has:

```json
{
  "includeMcpJson": true,
  "tools": ["@underpeel"]
}
```

#### CLI 2

Install the skill in the project, without `-g`. The path in the block below is the one of the project:

```bash
underpeel init --agent kiro
```

With `-g`, the skill is in `~/.kiro/skills`, and the path is `file://~/.kiro/skills/underpeel/SKILL.md`. The CLI 2 reference does not say whether `~` works.

In the file of a custom agent, `file://` loads the whole skill at the start. The expression allows one `underpeel` command. It does not allow a second command, a redirect or a substitution:

```json
{
  "resources": ["file://.kiro/skills/underpeel/SKILL.md"],
  "toolsSettings": {
    "shell": { "allowedCommands": ["underpeel( ([^;&|<>$`()\\n\\\\\"']|\"[^\"$`\\\\\\n]*\"|'[^'\\n]*')*)?"] }
  }
}
```

For an agent that runs no commands, give it the MCP server in its own file. Add the entries to the `tools` and `allowedTools` that it has. The reference does not say whether a CLI 2 agent reads `mcp.json`:

```json
{
  "mcpServers": {
    "underpeel": { "command": "underpeel", "args": ["mcp"] }
  },
  "tools": ["@underpeel"],
  "allowedTools": ["@underpeel"]
}
```

### GitHub Copilot CLI

Install the skill. In a project with Claude Code too, both use `.claude/skills`:

```bash
underpeel init -g --agent copilot
```

Allow only underpeel, for one session. The first line is for the commands, and the second one is for the MCP tools:

```bash
copilot --allow-tool='shell(underpeel:*)'
copilot --allow-tool='underpeel(find), underpeel(tree), underpeel(screens), underpeel(compare), underpeel(measure), underpeel(props), underpeel(tokens), underpeel(audit), underpeel(render), underpeel(review)'
```

With `shell(underpeel:*)`, Copilot CLI 1.0.129 denied a redirect, a second command and a substitution.

MCP:

```bash
copilot mcp add underpeel -- underpeel mcp
# With the full path:
copilot mcp add underpeel -- "$HOME/.local/bin/underpeel" mcp
```

### Codex

Install the skill. Codex and Antigravity read the same folder:

```bash
underpeel init -g --agent codex
```

Allow only underpeel, in `~/.codex/rules/default.rules`:

```python
prefix_rule(
    pattern = ["underpeel"],
    decision = "allow",
)
```

underpeel also works inside the sandbox of Codex. In `read-only`, it writes no file: a large file can need `workspace-write`. With npm, run one command outside the sandbox first: it downloads the engine.

MCP, in `~/.codex/config.toml`. The last line lets Codex call the tools without asking:

```toml
[mcp_servers.underpeel]
command = "underpeel"
args = ["mcp"]
default_tools_approval_mode = "approve"
```

### Antigravity CLI

Install the skill:

```bash
underpeel init -g --agent antigravity
```

Allow only underpeel, in `~/.gemini/antigravity-cli/settings.json`. Add the entries to the `allow` list that you have:

```json
{
  "permissions": {
    "allow": ["command(underpeel)", "mcp(underpeel/*)"]
  }
}
```

The terminal of `agy` has a sandbox that does not read outside the project. So the first command can fail with `operation not permitted`, and the agent runs it again outside the sandbox. With `--print`, the MCP tools are denied without the `mcp` rule.

MCP, in `~/.gemini/config/mcp_config.json`, or in `.agents/mcp_config.json` of a project:

```bash
agy mcp add underpeel -- underpeel mcp
```

### VS Code

Install the skill as for Copilot CLI. Allow only underpeel in your user settings, for local sessions:

```json
{
  "chat.tools.terminal.autoApprove": {
    "/^underpeel /": true
  }
}
```

MCP, with the Copilot harness, is in `~/.copilot/mcp-config.json`, the file of Copilot CLI. To give the full path, set `command` to the path of `underpeel`:

```json
{
  "mcpServers": {
    "underpeel": { "type": "stdio", "command": "underpeel", "args": ["mcp"], "tools": ["*"] }
  }
}
```

## MCP

Prefer the skill with the CLI when your agent runs commands: the skill enters the context only for a task with a `.fig` or a Figma link, and the MCP tool list stays there all the time. For an agent that runs no commands, `underpeel mcp` is a local server on stdio. It gives the same text as the CLI and opens no network port. The error for an argument that a tool does not take names it, and those that the tool takes. Its instructions give the flow to an agent without the skill: `screens`, then `props` and `measure`, then `compare`, then `review`. The configuration of each agent is in [Agents](#agents).

A relative path starts at the folder where the client starts the server. Use absolute paths when you are not sure.
