<p align="center">
  <img src="https://raw.githubusercontent.com/matheus-souza/underpeel/main/docs/brand/readme/banner.png" alt="underpeel, with a cut fig and its skin peeling open">
</p>

**Your Figma files for AI coding agents: components, properties and the real spacing.** Local `.fig` in, a few exact lines out. No Figma API, no token, no Dev Mode.

## Install

With Node.js 22.18 or newer, on macOS, Linux or WSL:

```bash
npm install -g underpeel
underpeel init -g
```

`init` gives the skill to the agents that you have: Claude Code, GitHub Copilot, Kiro, Codex and Antigravity. The first read of a file downloads the engine and checks its SHA-256. Without Node.js, use [the installer](https://github.com/matheus-souza/underpeel/blob/main/docs/guide/install.md).

For an agent that uses MCP:

```json
{
  "mcpServers": {
    "underpeel": { "command": "npx", "args": ["-y", "underpeel", "mcp"] }
  }
}
```

## Use

In Figma, select **File > Save local copy**. Then ask for a frame by its link or its id:

```console
$ underpeel measure design.fig 175:4454
Footer [175:4454]
  x Title → Text Link List: 134 = 118 free in Title + 16 gap → apply 16
Text Link List [I175:4454;2162:8659] ×3
  y Title → Text Link List Item: 28 = 16 padding in Title + 12 gap
```

A person sees 28 px between the title and the list, but no single layer says 28. underpeel says it, and says what it is made of.

## Commands

| Command | What it gives |
|---|---|
| `find` | Nodes by name or text |
| `tree` | Pages, children of a node, and the components of the file |
| `screens` | The screens of a section and their variations |
| `compare` | Only what changes from one screen to the others |
| `measure` | The space that a person sees, and what it is made of |
| `props` | Component, properties, color, type, texts and prototype of a node |
| `tokens` | The variables, with their value in each mode |
| `render` | The image of a node, or its original image files |
| `audit` | The spaces that are off your scale |
| `review` | A capture of the built screen against the design |
| `init`, `doctor`, `update` | The setup of your agents, and new versions |
| `mcp` | The commands that read a design, over MCP |

A node is an id, such as `12:34`, or a Figma link. `underpeel <command> --help` shows the options. See [every command and option](https://github.com/matheus-souza/underpeel/blob/main/docs/guide/commands.md).

## More

- [The project on GitHub](https://github.com/matheus-souza/underpeel/blob/main/README.md), also [in Portuguese](https://github.com/matheus-souza/underpeel/blob/main/README_pt.md)
- [Agents and MCP](https://github.com/matheus-souza/underpeel/blob/main/docs/guide/agents.md)
- [Spacing](https://github.com/matheus-souza/underpeel/blob/main/docs/guide/spacing.md): how to read `measure`, and what to write in code, with an example for Android
- [Large files](https://github.com/matheus-souza/underpeel/blob/main/docs/guide/large-files.md)
- [Limits and problems](https://github.com/matheus-souza/underpeel/blob/main/docs/guide/troubleshooting.md)

underpeel is in alpha. It is an independent project, not affiliated with or endorsed by Figma.
