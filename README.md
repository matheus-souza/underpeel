<p align="center">
  <img src="docs/brand/readme/banner.png" alt="underpeel, with a cut fig and its skin peeling open">
</p>

<p align="center">
  <strong>Your Figma files for AI coding agents: components, properties and the real spacing.</strong>
  <br>
  Local <code>.fig</code> in, a few exact lines out. No Figma API, no token, no Dev Mode.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/underpeel"><img src="https://img.shields.io/npm/v/underpeel?color=e63e5c&label=npm" alt="npm"></a>
  <img src="https://img.shields.io/badge/macOS%20%7C%20Linux%20%7C%20WSL-CLI-8a4a93" alt="macOS, Linux, WSL">
  <img src="https://img.shields.io/badge/reads-100%25%20local-e63e5c" alt="Local reading">
  <img src="https://img.shields.io/badge/status-alpha-6a4b6e" alt="Alpha">
</p>

<p align="center">
  <a href="#install">Install</a> &bull;
  <a href="#what-it-reads">What it reads</a> &bull;
  <a href="#commands">Commands</a> &bull;
  <a href="#agents">Agents</a> &bull;
  <a href="#guide">Guide</a>
</p>

<p align="center">
  <strong>English</strong> &bull;
  <a href="README_pt.md">Português</a>
</p>

<br>

## Install

On macOS, Linux or WSL. You do not need Node.js, npm or Git:

```bash
curl -fsSL https://raw.githubusercontent.com/matheus-souza/underpeel/main/install.sh | sh
~/.local/bin/underpeel init -g
```

The first command installs underpeel. The second one gives the skill to the agents that you have: Claude Code, GitHub Copilot, Kiro, Codex and Antigravity. With npm: `npm install -g underpeel`. See [all the ways to install](docs/guide/install.md).

**Read your first screen**

1. In Figma, select **File > Save local copy**.
2. Copy the link of a frame, or find its id: `underpeel find design.fig "Login"`.
3. Run:

```bash
underpeel measure design.fig "<frame link>"
```

Then ask your agent to build the screen from that link. underpeel itself sends the file nowhere.

## What it reads

An agent that builds a screen needs what a person reads in Figma. underpeel gives it from the local file, one screen or component at a time:

- **Screens**: the screens of a section, their variations and what changes between them.
- **Components**: component, variant, properties in use, and every variant of a set with its style. For a component, the properties that it takes, with their options and defaults.
- **Properties**: size, color, border, radius, shadow, type, text, and the names of the variables and styles.
- **Variables**: every variable, with its value in each mode and its name in code.
- **Spacing**: the space that a person sees, and what it is made of.
- **Prototype**: the screen, overlay or place that a touch opens.
- **Images**: any node as png, jpg, webp or svg, and the original image files.
- **Review**: a capture of the built screen against the design.

It does not read these yet: the address of a link, and the animation of a prototype.

Spacing is easy to get wrong. A title has 16 px of padding. The list around it has a 12 px gap. A person sees 28 px, but no single layer says 28. Tools that read one layer at a time give your agent 16 and 12, and the screen comes out wrong.

<p align="center">
  <img src="docs/brand/readme/compare-en.png" alt="On the left, layer by layer: padding 16 and gap 12, and the screen gets 12. On the right, with underpeel: 28 = 16 padding + 12 gap, and the screen gets 28.">
</p>

underpeel measures from content to content and shows what the space is made of. `apply` is the number to write when it is not the space a person sees:

```console
$ underpeel measure design.fig 175:4454
Footer [175:4454]
  x Title → Text Link List: 134 = 118 free in Title + 16 gap → apply 16
Text Link List [I175:4454;2162:8659] ×3
  y Title → Text Link List Item: 28 = 16 padding in Title + 12 gap
```

That is one part of the output for the footer of Figma's Simple Design System. In that file, the visible space differs from the gap in about 1 of 5 pairs of neighbours.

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
| `review` | A capture of the built screen, or the elements of a web page or of an Android or iOS screen, against the design |
| `init`, `doctor`, `update` | The setup of your agents, and new versions |
| `mcp` | The commands that read a design, over MCP |

A node is an id, such as `12:34`, or a Figma link. `underpeel <command> --help` shows the options. See [every command and option](docs/guide/commands.md).

## Agents

underpeel works with any agent that runs commands or uses MCP. `underpeel doctor` says what is missing for yours.

| Agent | Setup | Tested |
|---|---|---|
| Claude Code | [Claude Code](docs/guide/agents.md#claude-code) | On Linux |
| GitHub Copilot CLI | [GitHub Copilot CLI](docs/guide/agents.md#github-copilot-cli) | On Linux |
| Kiro CLI and IDE | [Kiro](docs/guide/agents.md#kiro) | CLI on Linux |
| VS Code with Copilot | [VS Code](docs/guide/agents.md#vs-code) | Documentation only |
| Another agent | [MCP](docs/guide/agents.md#mcp), or [three lines of instructions](docs/guide/install.md#install) | With a test client, on Linux |

## Guide

| Page | What it has |
|---|---|
| [Install and update](docs/guide/install.md) | npm, proxy, one version, uninstall |
| [Agents and MCP](docs/guide/agents.md) | Skill, permissions and MCP for each agent |
| [Commands and links](docs/guide/commands.md) | Every option, `audit`, and a Figma link in place of the file |
| [Screens](docs/guide/screens.md) | `screens` and `compare` |
| [What to write for a node](docs/guide/nodes.md) | `props`, components, original images and `tokens` |
| [Spacing](docs/guide/spacing.md) | How to read `measure`, and what to write in code, with an example for Android |
| [Large files](docs/guide/large-files.md) | Memory, and how underpeel reads only a part |
| [Review the built screen](docs/guide/review.md) | Captures, tolerance and what `review` can miss |
| [Limits and problems](docs/guide/troubleshooting.md) | Errors, limits and environment variables |

## Good to know

- underpeel is in alpha. It reads a saved copy: save a new one when the design changes.
- The `.fig` format is not public. A Figma update can require a new version of underpeel.
- A large file needs memory. See [Large files](docs/guide/large-files.md).
- Check that the Figma terms and the owner of the design allow you to read the file outside Figma.

## Development

```bash
npm ci
npm run check
npm run samples
npm run test:e2e
```

`check` runs the lint, the types and the unit tests. `npm run test:package` builds the package of your system and tests `install.sh`. Every change reaches `main` through a pull request that passes CI. `samples` downloads the public `.fig` files that `test:e2e` reads. `npm run validate` compares the measures with values published in the code of Simple Design System and, after `npm run samples:large`, Material 3.

Read also the [glossary](GLOSSARY.md), the [architecture decisions](docs/adr/) and the [visual identity](docs/brand/index.html).

## Thanks

underpeel reads files with [figlens](https://github.com/runkids/figlens) and learns from many other projects. See [all of them](ACKNOWLEDGMENTS.md). The structure of this README follows [rtk](https://github.com/rtk-ai/rtk).

underpeel is an independent project. It is not affiliated with or endorsed by Figma.
