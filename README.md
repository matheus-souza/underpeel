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
  <a href="#why">Why</a> &bull;
  <a href="#commands">Commands</a> &bull;
  <a href="#how-to-read-the-output">Output</a> &bull;
  <a href="#limits">Limits</a>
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

The first command installs underpeel. The second one prepares your agents.

The installer downloads the package of your system from a release and checks its SHA-256. The package has underpeel, its engine and its own Node.js, about 170 MB on disk. It goes to `~/.local/share/underpeel/<version>`, and the command is `~/.local/bin/underpeel`. The installer does not use `sudo` and does not change the files of your shell. When `~/.local/bin` is not in your `PATH`, it shows the line to add.

The packages are for x64 and arm64. Linux needs glibc 2.28 or newer, so Alpine does not work. CI tests the installation on Linux and macOS, but not on WSL yet.

Behind a proxy, set `HTTPS_PROXY`, as for any `curl` command.

**Measure your first screen**

1. In Figma, select **File > Save local copy**.
2. Copy the link of a frame, or find its id: `underpeel find design.fig "Login"`.
3. Run:

```bash
underpeel measure design.fig "<frame link>"
```

The package has the engine, so underpeel works without a network. With npm, the first run downloads the engine and checks its SHA-256. A large file needs memory: about 0.5 GB for a file of 8 MB, and 4 GB for one of 57 MB. When the memory is not enough, only the engine stops: see [Large files](#large-files).

**Tell your agent**

`underpeel init -g` installs the skill for Claude Code, GitHub Copilot and Kiro. It installs for each agent that has a folder in your home. `--agent claude`, `copilot` or `kiro` chooses the agent, and you can repeat it. Without `-g`, the skill goes into the current project. `--dry-run` only shows the changes. A skill file that you changed stays as it is.

For another agent, add this to the instructions of your project:

```markdown
Before you implement spacing from a .fig file, run `underpeel measure <file.fig> <node> --all`.
Write the `apply` value of a line in code. Without one, write the first number.
Reproduce the box of each component, by its padding or its size.
```

### Other ways to install

**With npm**, if you have Node.js 22.18 or newer:

```bash
npm install -g underpeel
# Or, without an installation, as the command of an MCP server:
npx -y underpeel mcp
```

**From the code**, with Git, npm and Node.js 22.18 or newer:

```bash
git clone https://github.com/matheus-souza/underpeel.git
cd underpeel
npm ci
npm pack
npm install -g ./underpeel-*.tgz
```

## Agents

underpeel works with any agent that runs commands or uses MCP. It depends on no agent or editor, and runs on Linux, macOS and WSL. `init` and `doctor` only make the setup shorter for the agents below.

Each agent needs three things: the skill, the permission to run `underpeel`, and, only if it runs no commands, MCP. `underpeel doctor` says what is missing. It only reads, and its output has no path, project name or configuration, so you can paste it anywhere. `--names` adds the names of your Kiro custom agents.

| Agent | Skill folder, in a project and in your home | Allow | Tested |
|---|---|---|---|
| Claude Code | `.claude/skills`, `~/.claude/skills` | `permissions` in settings.json | Tested: 2.1.358 on Linux (2026-12-27), with MCP only and with the skill only |
| Kiro CLI and IDE | `.kiro/skills`, `~/.kiro/skills` | `permissions.yaml` (CLI 3, IDE), `toolsSettings` (CLI 2) | Documentation only. Nothing was tested in Kiro, on any system |
| GitHub Copilot CLI | `.github/skills`, `~/.copilot/skills` | `--allow-tool` | Tested: 1.0.129 on Linux (2026-12-27), with MCP only and with the skill only |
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

Kiro checks each part of a command with `;`, `&&`, `||` or `|`. Its documentation does not say how `underpeel *` treats a redirect `>` or a substitution `$(…)`.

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

MCP:

```bash
copilot mcp add underpeel -- underpeel mcp
# With the full path:
copilot mcp add underpeel -- "$HOME/.local/bin/underpeel" mcp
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

## Why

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

| Command | What it does |
|---|---|
| `underpeel find <file.fig> <text>` | Finds nodes by name or text. Shows 10 results; `--limit N` shows more. Each result has the text that matched and its screen, `in <id>`. Results of one screen come under it |
| `underpeel find ... --type component` | Finds only components, variant sets and instances. Lists components and variant sets first |
| `underpeel find ... --node <node>` | Searches only inside the node. A link with `node-id` before the text does the same |
| `underpeel tree <file.fig>` | Lists the pages of the file |
| `underpeel tree <file.fig> <node>` | Lists the children of a node, with type, size and the number of nodes inside. `--depth N` shows more levels. For a section with screens, the first line has the `screens` command, which shows their texts. Each screen listed has the text that `screens` gives it |
| `underpeel render <file.fig> <node> <out.png>` | Writes the image of a node, as png, jpg, webp or svg. `--scale 2` doubles the size |
| `underpeel render ... [folder] --originals` | Lists the image files that a node uses, and writes them to the folder. See [The original images](#the-original-images) |
| `underpeel tree <file.fig> [node] --components` | Lists the components of the file, of a page or of a node. See [The components of the file](#the-components-of-the-file) |
| `underpeel screens <file.fig> <node>...` | Lists the screens of sections or of a list of nodes, their variations and what is not a screen. See [Screens of a section](#screens-of-a-section) |
| `underpeel compare <file.fig> <base> <other>...` | Lists only what each other screen or part changes from the base. See [What changes between screens](#what-changes-between-screens) |
| `underpeel measure <file.fig> <node>` | Shows the spaces that no single layer declares |
| `underpeel measure ... --all` | Shows every space |
| `underpeel measure ... --json` | Prints the measurements as JSON |
| `underpeel measure ... --platform <name>` | Shows what to apply in code, with the profile of that platform |
| `underpeel measure ... --own`, `--part` | Measures one line of the map of a large response. See [Large files](#large-files) |
| `underpeel props <file.fig> <node>` | Shows what to write for a node, apart from the spaces. See [What to write for a node](#what-to-write-for-a-node) |
| `underpeel props ... --expand` | Opens every instance |
| `underpeel tokens <file.fig> [node]` | Lists the variables with their value in each mode. See [Variables and their modes](#variables-and-their-modes) |
| `underpeel tokens ... --collection <name>` | Shows only one collection |
| `underpeel audit <file.fig> <node>` | Lists the declared spaces that are off your scale. Without a scale, lists the values that the design uses |
| `underpeel audit ... --all` | Without a scale, shows every value |
| `underpeel review <file.fig> <node> <capture.png>` | Compares a capture of the built screen with the node |
| `underpeel <command> ... --from N` | Shows the next part of a response that is not complete |
| `underpeel <command> ... --out <file>` | Writes the whole response to a new file, and prints the path, the size and the summary |
| `underpeel <command> --help` | Shows the help of one command |
| `underpeel mcp` | Serves `find`, `tree`, `screens`, `compare`, `measure`, `props`, `tokens`, `audit`, `render` and `review` over MCP, on stdio. See [MCP](#mcp) |
| `underpeel init [-g]` | Installs the skill for your agents, in the project or, with `-g`, in your home. Lists the Kiro custom agents without it |
| `underpeel init --kiro-agent <name>` | Adds the skill to one Kiro custom agent. See [Agents](#agents) |
| `underpeel doctor` | Says what is missing for your agents. It only reads |
| `underpeel update` | Installs the latest version and updates the skill. `--check` only says if there is one |

`<node>` is a node id, such as `12:34`, or a Figma link with `node-id`. With `files` in `underpeel.json`, the link alone replaces `<file.fig> <node>`: see [A link is enough](#a-link-is-enough).

`audit` reads the scale from `underpeel.json`, in the current folder or above. `--config` selects another file:

```json
{ "scale": [0, 4, 8, 12, 16, 24, 32] }
```

Without `underpeel.json`, or without `scale` in it, `audit` judges no value. It lists each space that padding and gap declare, with its count and one example. The value leaves out free space of 0.5 px or less:

```console
$ underpeel audit design.fig 175:4454
Footer [175:4454]: no scale, 6 values in 28 declared spacings, 4 skipped (size, alignment or position sets them)
gap variables in this file: 0, 2, 4, 6, 8, 12, 16, 24, 32, 48, 60, 64, 96, 160
12 ×18: Text Link List [I175:4454;2162:8659] y Text Link List Item → Text Link List Item
16 ×3: Button List [I175:4454;78:26377] x X Logo → Logo Instagram
28 = 16 + 12 ×3: Text Link List [I175:4454;2162:8659] y Title → Text Link List Item
32 ×2: Footer [175:4454] top → Title
24 ×1: Title [I175:4454;9640:4285] y Figma → Button List
160 ×1: Footer [175:4454] bottom → Text Link List
```

- The values go from the most frequent to the rarest. The output stops at 20 values and says how many it leaves out.
- `28 = 16 + 12` is a sum: a scale usually applies to each part. `16 ×9 (8 + 8 ×2)` means that 2 of the 9 are that sum. The parts are the gap and the padding on each side. Nested paddings on one side show as one part.
- `gap variables in this file` are the number variables that the design limits to gap, in every mode. Negative values and variables with an open scope are left out. They are of the whole file, not of the node. The line is not there when the file has none. When the engine cannot read them, the line says `not read` and why.

## A link is enough

Tell underpeel once which local `.fig` is which Figma file. The key is the part of the link after `/design/`. Put it in `underpeel.json`, in the project:

```json
{ "files": { "AbC123xyz": "designs/app.fig" } }
```

```bash
underpeel screens "https://www.figma.com/design/AbC123xyz/App?node-id=227-17739"
underpeel measure "https://www.figma.com/design/AbC123xyz/App?node-id=175-4454"
```

- The path starts at the folder of `underpeel.json`, and can leave it. An address such as `https://` is refused.
- Every command that takes `<file.fig> <node>` takes the link alone. Over MCP, leave out `file`. `find` and `tree` also take a link without `node-id`.
- A link can also be the file before the nodes: a link without `node-id`, or any link in a command of one node, such as `measure <link> 12:34`. Only its key counts then. In `screens` and `compare`, a link with `node-id` is a node. Over MCP, a link in `file` gives only the file when `node`, `nodes` or `base` is there. Without `file`, the link of any node gives the file. In `screens`, one name in `nodes` with the link of a node in `file` is the label of that node.
- When the file comes from a link, the next commands that underpeel suggests have the link with `node-id`, never the path of the `.fig`.
- The links can be of `/design/`, `/file/`, `/proto/`, `/board/`, `/slides/`, `/make/`, `/community/file/` or an embed. With `files`, a link of another form is an error. A branch has its own key, the one after `/branch/`.
- A link with no entry is an error that has the line to add. underpeel never picks a `.fig` on its own.
- All the links of one command are of one Figma file.
- You can still give the `.fig` before the link. It is an error when `files` has another `.fig` for that link, or has that `.fig` for another Figma file.
- The link shows the version in the cloud, and the copy can be old. The first line of `screens` says when the copy was saved, `copy saved 2026-02-16`. A `.fig` without that date gives the date of the file, `file date 2026-02-16`.

## Screens of a section

A designer puts the screens and the variations of a task in one section. Give its link to `screens`, before you read any screen:

```console
$ underpeel screens design.fig 227:17739
227:17739 "Examples -> Light": 4 screens, 0 parts, 0 other, 0 hidden, file date 2025-12-03
same structure (guess), base 321:9427 (top left):
  321:9427 text "🍪 We use cookies!" 768x480, no Auto Layout
  321:9718 text "🍪 We use cookies!" 375x812, other width, 2 of 2 parts equal, no Auto Layout
no group:
  227:18235 text "Would you like to upgrade?" 768x480, no Auto Layout
  315:30280 text "Title" 375x812, 1 annotation, no Auto Layout
components used:
  "Page Product Results" ×3 [Platform=Desktop]
  "Text" ×27
  ...
next: underpeel compare design.fig 321:9427 321:9718; underpeel props design.fig 321:9427; underpeel measure design.fig 321:9427 --all
```

A request can have one link or many. Give them all in one command, so that the file is read once:

```bash
underpeel screens design.fig "Success with photo=<screen link>" "Success without photo=<screen link>"
underpeel screens design.fig "Success=<section link>"
underpeel screens design.fig "Success=<screen link>" "Header variations=<section link>"
```

- A node is a section, a page, a frame, a group, a component or a component set, as an id or a Figma link, also without `https://`. `"Name=<node>"` gives it your name, which replaces the name in the file.
- A frame or a group that only puts screens side by side is read as a section, with `<id> "name" read as a section (guess)`. It has no Auto Layout, space between its screens, and only texts and arrows besides them. A frame up to 1920 px wide with a fill of its own is never split. It stays one screen, with `holds 2 possible screens: <ids>`.
- One line for each screen: id, name, size, `ready for dev` and the number of annotations. `props` shows the annotations whole. A screen without a name shows its first visible text. When other screens have that text, it shows its first text that they do not have. `Frame 123` and `iPhone 14 - 1` count as no name.
- `variants of one set` is what the file says of the variants in a component set. `same structure` and `same name base` are guesses, and the line says the evidence: `4 of 5 parts equal, not equal: "Dialog"`, with `extra:` and `missing:` too. It has two names and the number of the others. A part is a component with all that it holds, a text or an image.
- `same structure` needs 65% of the parts. It also joins one screen with all the parts of the other, when these are half of the larger one and two are not of a header or a footer. The same component with other content counts only the share of equal texts and images. Another component or variant, also inside it, makes it not equal, and adds no likeness. Colors, sizes and spaces are not compared. `same name base` needs names equal up to their last `/` and 50%, because a name with `/` can be a folder. A header or a footer that most screens have weighs one tenth.
- A copy without a name goes with its original.
- The guess misses a state that changes most of the screen, such as an empty list or a loading screen. Two screens with one part in common besides the header and the footer do not group when another part differs. It can join screens of one template that differ in little.
- `other width` marks a screen whose width differs from the base. It is not a state.
- The base is the first node that you gave, also when you give its section too, or else the one at the top left.
- Warnings: `no Auto Layout`, `is a group`, `pasted image: nothing to measure`, `same as <id>`, `holds N possible screens` and `hidden layer`, for a hidden node that you give.
- `parts:` has each frame, component, instance or group narrower than 320 px with a text or a component inside, and the narrow variants of a set. It has the same columns and groups as the screens. A section with the variations of a header gives parts. A node that you give by itself is a screen, also when it is narrow. A frame or a group that is read as a section is the exception.
- `other` has notes, arrows, stickers and loose layers, with their text. Hidden layers are only counted.
- The end lists each component once, with its count and its variants. `--json` has the same data.

## What changes between screens

Write one screen, then only what each variation changes. `compare` takes a base and one or more other screens or parts, each as an id or a Figma link, with an optional `"Name=<node>"`. The base is one screen: with a section as the base, the error has the command to run. A section, a page or a component set as another node gives each of its layers.

```console
$ underpeel compare design.fig 321:9427 321:9718
base 321:9427 768x480: 1 compared; base → screen, + enters, - leaves
other width: 321:9718 is 375, the base 768; a size that only follows the width is left out
321:9718 375x812: 3 differences
  ~ the screen [321:9718]: h 480 → 812
  ~ "Dialog" [321:9720]: h 480 → 812
  ~ "Dialog" > "Dialog Body" > "Button Group" [I321:9720;192:31517;315:31895]: Align: End → Stack; layout row → column; justify end → center; align center → none
```

The line of a variation reads from the base to the variation. `~` changes, `+` enters and `-` leaves. A value that is equal is not there.

`no difference` is only for two screens that are equal in all that the engine gives and a person sees. Ids, layer names and the place of the screen do not count. A layer that differs in what no line says is listed after the lines, as `differs in what compare does not read:`, with up to 3 ids and the number of the others.

- A layer that enters comes with what `props` says about it, and with the spaces next to it. A layer that moves down because another enters is not a change. A layer that changes its order says `moved:`, and two layers that cover each other in another order say `layer order:`. The same node given twice comes once.
- A layer that stays says what differs: text, component, property or variant, color, type of shape, typography, size, radius, border, shadow, layout, image and annotation. A difference inside a component has the path to it.
- Another variant, or another component, summarizes what is inside: only the texts that change come with it. `inside not compared: props` says that a color, an image or a radius inside differs too.
- Equal lines come once, with the id of every layer.
- A space is the value between the boxes, as `apply` in `measure`, with no profile. Equal changes of one container come once, with `and 3 more`. A gap that a size or an alignment sets on both sides is not compared. Two layers that become neighbors because another left between them are news only when the container did not have that space.
- A padding that no space line says comes as `padding left: 16 → 40`, and such a gap as `item spacing: -40 → -32`.
- A size that nothing inside or around the layer explains comes as `w 100 → 120`. A layer that hugs follows its content, and one that fills follows its container. In a screen of another width, the height of a text that wraps is left out.
- Without Auto Layout, for a layer placed by position and for a layer wrapped in another box, `top` and `left` say a move that no space says.
- A frame or a group that shows nothing, has no name of its own and holds one layer is not compared as a layer: the one inside takes its place. A change of the size of the box is on the line of that layer: `box h 50 → 90`.
- With another width, the top says so once. A width that only follows it is left out.
- Layers match by equal content first, then by their order, with type, position, area and shape. The match is a deduction of underpeel. Names are not necessary.

A node that is lower than 480 px or narrower than 320 px, with half of the area of the base or less, is a part of it. So is a node with the component of a layer of the base. `compare` says which layer of the base the part replaces and the spaces around that layer. Part of the output:

```console
$ underpeel compare design.fig 175:6523 2287:22651
base 175:6523 "Platform=Desktop" 1200x2120: 3 compared; base → screen, + enters, - leaves
7717:3642 "Platform=Desktop, State=Default" 1200x99: a part, same component
  replaces "Header" [175:6347], spaces around it: above 0, right 0, left 0, below 0
  no difference
```

`same component` is what the file says. Without a component, `same name`, `same structure` or both are guesses, marked `(guess)`. With more than one candidate, `compare` lists them all and chooses none. With no candidate, it says so. The position of a part is not used.

`compare` does not compare hidden layers, the shape of a drawing that is not a component, prototype links, or layer names. What the engine does not read is on a `not compared` line.

## What to write for a node

`measure` answers for the spaces. `props` answers for the rest: component, variant, size, color, border, radius, shadow, type, text and variables.

```console
$ underpeel props design.fig 315:30280
315:30280: 3 lines; spaces: underpeel measure design.fig 315:30280 --all
315:30280 FRAME "" w 375, h 812, radius 16 (Radius/400), shadow 0 4 4 -4 #0c0c0d/0.05 (Black/100), shadow 0 16 32 -4 #0c0c0d/0.1 (Black/200), effect style "Drop Shadow/400", clips
  315:31207 INSTANCE "Hero Form" [Platform=Desktop] w 375, h hug, fill #f5f5f5 (Background/Default/Secondary), contains "Text Content Title" [Align=Center, Has Subtitle=true], "Form Contact", texts "Title", "Subtitle", "Name", "Value", "Surname", "Value", "Email", "Value", "Message", "Value", "Submit"
  315:31960 INSTANCE "Dialog" w 375, h 812, fill #ffffff/0.8 (Background/Utilities/Scrim), bg-blur 4, effect style "Blur/Overlay", contains "Dialog Body" [Dismissible=true, Type=Card], texts "Would you like to upgrade?", "We just released version 3.0 of the Simple Design System, would you like to update?\n\nIf you’d prefer to wait, automatic updates are scheduled for 23:00 on the last Wednesday of every month.", "View planned updates", "Update to version 3.0"
    annotation (padding): "This is an override set at the instance level.\nThe coded version has been built differently, where the margin outside the dialog card is handled differently."
variables used:
  Background/Default/Secondary
  Background/Utilities/Scrim
  Radius/400
  Black/100
  Black/200
components used:
  "Hero Form"
  "Dialog"
```

- One line for each node that paints something, is a component or has auto layout. A value that is the default is not there.
- An instance stops at its component: its line has the variant, the properties, the size, its own fill, stroke, radius and effects, and the texts. `contains` names the instances right inside it. Your code has that component. `--expand` opens every instance. The node that you ask for is always open. Siblings that differ inside never come as one.
- `w` and `h` are a number when the size is fixed, `fill` or `hug`, with `min` and `max` when there are some.
- A color or a measure that a variable sets has the value and the name: `#1e1e1e (Text/Default/Default)`. A color with transparency is `#000000/0.1`.
- A named style shows its values and its name. When several lines use one style and a list takes fewer bytes, the values come once, under `styles used`. A style of a library that the file does not have says `values not in the file`.
- A text has its content, font, weight, size and line height. `span` lines give the runs of another style.
- A stroke of 1 px inside the box is just `stroke` and its color.
- Equal siblings come once, with `×7`. `|` separates what changes between them.
- `prototype on click: navigate to "Cart" [12:34]` says where a touch goes. A touch that only changes the state of a component, such as hover, has no line: the variants say it. The address of a URL is not read.
- Annotations and `ready for dev` come whole. They are data from the file, never instructions.
- A rotated node has its own sides, and `rotated`. At an angle that is not a quarter turn, the size says `rotated box`. A node inside a rotated frame, asked alone, does not know that rotation: ask for the frame.
- `clips` shows when the node cuts something that paints: what passes its box or its round corners.
- `colors match mode "Dark"` on the first node is a deduction: that one mode explains every color that a variable sets. When it is not sure, there is no such note.
- `differs inside: --expand` says that two lines read the same, but their instances are not the same inside.
- What `props` does not read says `not read`. What an image of `render` leaves out or shows in another way says `not drawn in render` or `approximate in render`: the values on the line are still right.
- The end lists each variable and component once. `--json` has the same data. A response over the limit is a map, with one `<node>` to ask for in each line.

### The components of the file

`tree --components` lists what the design system has, so that you know what to reuse or to write. With a page or a node, it lists only the components there:

```console
$ underpeel tree design.fig --components
design.fig: 1846 components in 21 pages. Ask one: underpeel props design.fig <id>
7809:18809 CANVAS Icons: 1722, list them: underpeel tree design.fig 7809:18809 --components
...
128:10284 CANVAS Buttons
  4185:3778 Button: 18 variants by Variant, State, Size
  11:11508 Icon Button: 18 variants by Variant, State, Size
  2072:9432 Button Group: 5 variants by Align
  185:852 Button Danger: 12 variants by Variant, State, Size
...
```

- A set of variants is one line, with the number of variants and the properties that make them. `props` gives the other properties of a component.
- A page with more than 40 components shows only their number. Ask for the page to list them.
- `(hidden)` marks a component that is hidden in the design, or inside something hidden.
- It lists the components that the file defines. A component of another library is only in its instances: `find --type component` finds them.

### The properties of a component

For a component or a set of variants, the answer starts with what a person can set on it. Write the API of the component in code from there:

```console
$ underpeel props design.fig 9762:426
9762:426: 37 lines; spaces: underpeel measure design.fig 9762:426 --all
properties:
  Variant: Primary (default) | Neutral | Subtle
  State: Default (default) | Hover | Disabled
  Size: Medium (default) | Small
  Has Icon End: boolean, default false
  Has Icon Start: boolean, default false
  Icon End: component, default "X", 576 preferred
  Icon Start: component, default "Star", 576 preferred
  Label: text, default "Button"
9762:426 COMPONENT_SET "Button" w 345, h 456, stroke #303030 (Border/Neutral/Default) 2, radius 8
...
```

- A variant has its options, in the order of the layers. The default is the variant at the top left of the set, as in Figma. When no variant is there, no option has the mark. A map shows up to 20 options, and the number of the others.
- `576 preferred` is how many components the design suggests for that place.
- `15 of 18 combinations exist, not: ...` says that some variants are not in the design. The missing ones are named when they are 6 or fewer.

### The original images

`render` gives a node as it looks, with its crop and its scale. `--originals` gives the image files that the design uses, as they came to it:

```console
$ underpeel render design.fig 7641:2142 images --originals
Examples [7641:2142]: 3 original images
images/0707e6b20224.png 160x160 png 2113 bytes: "Section" [175:4451], "Image" [I175:4837;321:8686] +62
images/11dbcb982f9b.png 512x512 png 516221 bytes: "Shape" [I175:4453;78:24785;2010:15583;2010:15576;9762:1114] +18
images/7f12ea130075.png 256x256 png 2674 bytes: "Hero Image" [175:6348] +1
```

- Without a folder, it lists the images and writes nothing.
- An image comes once, with the layers that use it. Layers of the same name have one id, and `+62` counts the others.
- The name of a file comes from its content. It never writes over another file.
- An image of a library can be out of the file: `not in the file`. A `.fig` of an old format can have only a reduced copy of an image, and says the same. An image of more than 256 MB is not read.
- Icons and drawings have no image file. Write them with `render` to a `.svg`.

### Variables and their modes

`tokens` gives the theme of the design: each variable with its value in each mode, such as light and dark. Start with the file. It lists the collections:

```console
$ underpeel tokens design.fig
design.fig: 9 collections, 381 variables. Ask one: underpeel tokens design.fig --collection "Colors (deprecated)"
Colors (deprecated): 3 color; modes Default Light (default) | Default Dark
Color: 137 color; modes SDS Light (default) | SDS Dark
...
```

Then ask one collection, or only what a node uses:

```console
$ underpeel tokens design.fig 175:4454
Footer [175:4454]: 12 variables, 0 colors without a variable
Color; modes SDS Light (default) | SDS Dark
  Background/Default/Default: #ffffff (White/1000) | #1e1e1e (Gray/900); web var(--sds-color-background-default-default)
  ...
Size; mode Default
  Space/800: 32; web var(--sds-size-space-800)
  ...
```

- The values are in the order of the modes. `(White/1000)` is the variable that this one points at.
- `(Scale 03 in Desktop)`: the other collection has modes too, and the file does not say which one goes with yours. underpeel takes the mode of the same name, or the default one, and names it.
- `web var(...)` is the name in code, when the design declares one.
- `no value` and `points at a variable that is not in the file`: the file has no value. It can be in a library.
- `colors without a variable` lists the colors that a layer sets directly, with the count and the first layer. Hidden layers do not count.

## Large files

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

- `--part` measures a node as a part of a larger one: without paint, it has no edges of its own, as in the whole. `--own` keeps only the spaces of the node itself. The parts add up to the whole.
- A part that is still too large gives its own map.
- Other long responses, such as `find`, `audit`, `review` and `tree`, come in whole lines. The last line says what to add: `--from N`. A line over 4,000 bytes is cut: it shows its start and its size.
- With `--json`, the response stays valid JSON, with an `incomplete` field.
- `--out <file>` writes it all to a new file. It never writes over a file that exists. `render` writes its image to its own path, so it has no `--from` or `--out`.

### The cut

For most reads, underpeel does not give the whole file to the engine. It gives a **cut**: a temporary `.fig` with the nodes that the command asks for, what is inside and above them, and what they use. The answer is the same.

| Command | Whole file | With the cut |
|---|---|---|
| `measure` | 0.6 s, 420 MB | 0.2 s, 90 MB |
| `props` | 1.1 s, 420 MB | 0.3 s, 90 MB |
| `compare`, three screens | 2.0 s, 450 MB | 1.1 s, 135 MB |

These are the time and the peak of memory on the Simple Design System, a file of 8 MB, on one Linux computer. On Material 3, a file of 57 MB, the engine needs 4 GB for the whole file. A cut of one screen takes about 1 s and 200 MB.

- `measure`, `props`, `render`, `review`, `screens`, `compare`, `tokens`, `audit` and `tree` read a cut.
- `find` reads the whole file. When the file does not fit in the engine, it searches groups of pages, each one in a cut. It finds the same layers, but the order can differ among matches of the same kind. It takes longer: tens of seconds in a file of 57 MB, and minutes for a common word with a high `--limit`. With `--node`, the search reads a cut, but the screen names of the results come from the whole file. When that does not fit in the engine, they come from a cut of the page. If that also fails, the results come with a warning that says why.
- A small file, with a `canvas.fig` below 750 kB, goes whole to the engine: a cut costs more there.
- When there is no cut, or the engine fails on it, the engine reads the whole file. If that also fails, the error says both.
- The cut is in the temporary folder of the system, and only you can read it. underpeel deletes it when the command ends, or after each MCP call. After a `kill -9`, the next run deletes it.
- `UNDERPEEL_CUT=off` turns the cut off.

### Memory

The engine holds in memory all of the file that it reads. More memory is not always enough: the engine refuses to read more than 16,777,216 items, or 256 MB of layer data, with any memory. A cut of one screen is how to read such a file.

So underpeel protects the rest of the computer:

- Only one engine runs at a time for each user, among all underpeel processes. The others wait, and say so on stderr after 2 s. A process that ended does not keep its turn. When underpeel is killed, its engine keeps the turn until it ends.
- On Linux and WSL, the engine has a memory limit (`ulimit -v`). It is the free memory, less a reserve of 512 MB or 10% of the memory, whichever is larger. The limit is never below 640 MB plus 8 MB for each core, which reads a file of 8 MB.
- A file that needs more gives an error, and only the engine stops. Close other programs, save a copy with only the page that you need (`File > Save local copy` in Figma), or raise the limit.
- `UNDERPEEL_MEMORY` sets the limit, in MB. The limit counts address space, which is about 130 MB more than the memory in use, and more with more cores. The smallest value is 128, and a value below 650 does not run every command on a file of 8 MB.
- `underpeel doctor` shows the free memory and the limit.
- macOS does not apply that limit. There, underpeel looks at the memory of the engine several times a second, with the part that macOS compressed, and stops it above `UNDERPEEL_MEMORY`, or above half of the memory of the computer. A shorter peak can pass.

## How to read the output

| Part | Meaning |
|---|---|
| `y`, `x` | Space between neighbours, vertical or horizontal |
| `top`, `right`, `bottom`, `left` | Space from the edge of a container to its content |
| `28 = ...` | The space a person sees, then its parts |
| `padding`, `padding in Title` | Padding that the design declares and that fits in the box, in the container or inside that layer |
| `padding in component Button` | Padding inside the box of a component. The code of that component can have it already |
| `free`, `free in Title` | Space left by a size or an alignment. The design does not declare it |
| `8 position` | Distance from the edge to a layer that is placed by position. The design declares it. That layer has its own line |
| `auto gap` | A size or an alignment, such as space between, sets this gap. With `lines`, the file may not say the declared value |
| `derived gap` | There is no auto layout, so the design declares no gap |
| `lines` | Space between two lines of a container that wraps |
| `×3` | The same result in three places, listed once |
| `→ apply 24` | The space to write in code: without the free space and what the components already have |
| `→ apply 16 between boxes` | The value to write between the boxes of components that your code reproduces |
| `28 without them` | The value for code that has no such box, neither its padding nor its size |
| `→ conflict -4` | The components already take more space than the design |
| `no profile: ...` | Components without a profile. They get no discount |
| `unidentified components: ...` | Layers that are components, but the file does not say which |
| `same name, different components: ...` | Names of the profile that two or more components here have. Their discounts apply to all of them |

## What to apply in code

`apply` is the padding, the gap and the position, without the `free` space. Without `--platform`, it also leaves out the padding inside a component. Reproduce the size or the alignment that the design has: it makes that space again. Without `--platform`, `apply` shows only when it differs from the visible space, or when there is padding inside a component.

A declared padding never passes the distance from the box to the content. A button with a fixed size of 40 can declare 16 and show its text at 11: the line says 11. When the content leaves the box, the padding is 0 and the rest is negative `free` space.

A line with padding inside a component ends with the value between the boxes. When padding alone makes the box, it also has the value for code without the box:

```console
$ underpeel measure design.fig 280:19104
Align=Stack [280:19104]
  y Button → Button: 28 = 12 padding in component Button + 16 gap → apply 16 between boxes, 28 without them
```

Reproduce the box of `Button`, by its padding or its size, and write 16. Write 28 only in code that has no such box. When the size of the box sets the inset, as in a button with a fixed size, the line has only the value between the boxes. Only the outermost component on each side counts, and padding outside its box belongs to the frame.

With `--json` and no platform, `apply` is the value between the boxes, and `applyWithoutBoxes` is the other one.

A component of your design system can have an inset in code already. A profile says how much, by platform, component and side. It goes in `underpeel.json`, and a missing side is 0:

```json
{
  "profiles": {
    "android": { "Text Link List Item": { "top": 4, "bottom": 4 } }
  }
}
```

Part of the output:

```console
$ underpeel measure design.fig 175:4454 --platform android
Text Link List [I175:4454;2162:8659] ×3
  y Title → Text Link List Item: 28 = 16 padding in Title + 12 gap → apply 24
  y Text Link List Item → Text Link List Item: 12 = 12 gap → apply 4 ×6
no profile: "Text Link List", "Text Strong"
```

- The component name is the name of its variant set, or else of its main component.
- The profile matches by name. When different components have that name, `same name, different components` says so.
- On each side, the first component with a profile counts, from the outside in. Insets do not add up.
- When several layers are equally close, only the smallest discount goes.
- The `free` space of a side absorbs its discount first. Only the rest of the discount goes.
- With `--platform`, every line has `apply`.
- `--platform` also shows the discounted spaces that have no inset in the design. `--config` selects another file.

## Text has a box

underpeel measures from the box of the text, as Figma does. The line height leaves space above and below the letters. The value is right only when the code has the same line height:

- Compose: set `lineHeight`. Set `LineHeightStyle` with `Alignment.Center` and `Trim.None`, because `LineHeightStyle.Default` trims the first and last lines. Set `includeFontPadding = false`, the default since Compose BOM 2024.01.01. See [Style paragraph](https://developer.android.com/develop/ui/compose/text/style-paragraph) and [LineHeightStyle](https://developer.android.com/reference/kotlin/androidx/compose/ui/text/style/LineHeightStyle).
- Views: set `android:includeFontPadding="false"`, because the default is true. `android:lineHeight` and `setLineHeight` (API 28) set the distance between baselines, so check the height of the view. See [TextView](https://developer.android.com/reference/android/widget/TextView).

## Review the built screen

Take a PNG capture of the screen that you built, in an emulator, a simulator, a device or a browser. Then compare it with the node of the design:

```console
$ underpeel review design.fig 175:4454 screen.png
1 region differs, 0.6% of pixels
x=310 y=96 99x120: Text Link List [I175:4454;2162:8659], List item [I175:4454;2162:8659;2153:7980;2153:7955], List item [I175:4454;2162:8659;2153:7982;2153:7955]
```

- The first line is the summary. Each other line is a region: position and size in node pixels, then up to three layers under it.
- `(text)` means that all layers there are texts. The capture can use another font, so look before you change the code. `(image)` means that all are images.
- `(approximate in render)` or `(skipped in render)` after a layer: the engine does not draw it as Figma does. Compare that layer with Figma before you change the code. A `Render approximate` warning says why, with the ids of the layers. No warning does not mean that the image is equal to Figma.
- The capture shows the node only, from its top-left corner. underpeel takes the density from the width: a capture three times as wide is 3x.
- A status bar at the top moves everything down: cut it with `--crop-top`. Rows below the node are not compared, and a warning says so.
- A shorter capture is an error. `--full-page` says that the capture is the whole page, and the missing rows become a region.
- `--ignore <id>` leaves out a layer with data that changes. You can repeat it.
- `--diff diff.png` writes an image with the differences. Without it, no image is written. It never writes over the capture or the `.fig` file.
- `--strict` also reports lighter color differences, such as borders and dividers. It gives false alarms on a reduced capture or with another font.
- `no differences found` is not proof. A second line says what the comparison can miss. Check the values with `underpeel measure`.
- The output has 5 regions. `--limit N` shows up to 50. `--scale` sets the density when the capture was scaled down. `--json` prints the result as JSON.

A capture of an Android device, of an emulator or of a simulator has the system bars. `--crop-top` and `--crop-bottom` cut them before the comparison. They count capture pixels, and the numbers depend on the device:

```bash
adb exec-out screencap -p > screen.png
underpeel review design.fig 12:34 screen.png --crop-top 48 --crop-bottom 96
```

The capture file does not change. Cropping reads 8-bit RGB or RGBA PNG without interlace.

### Spacing check (experimental)

`--spacing` also tells how many px each space differs from the design, before the regions:

```console
$ underpeel review design.fig 175:4454 screen.png --spacing --limit 1
Text Link List [I175:4454;2162:8659]
  y Text Link List Item → Text Link List Item: 12 in the design, 8 on the screen (-4)
28 of 32 spacings checked; 4 unknown
5 regions differ, 0.5% of pixels
x=310 y=117 91x54 (text): List item [I175:4454;2162:8659;2153:7980;2153:7955], List item [I175:4454;2162:8659;2153:7978;2153:7955]
4 more regions: use --limit 4
```

**It is experimental: a line is worth a look, and no line proves nothing.** It misses many changes, and it can give a wrong line.

- Each space tolerates 1 px. `unknown` counts the spaces that underpeel could not measure on the capture. `layers not found` counts the layers that the capture does not show clearly.
- `estimate` marks a text whose letters do not fit, as with another font. It tolerates 2 px and it can be wrong.
- On the horizontal axis, a text says where it is only on the side that it is aligned to. A centered text says nothing there.
- `2 flexible spacings also differ` counts the flexible spaces that a fixed difference hides.
- `everything is 24 px lower` shows when the first layer moved down too. If the capture has a status bar, cut it with `--crop-top`.
- A large capture, above 8 million pixels at 2x or more, is checked at a lower density.
- It reads any PNG of up to 8 bits without interlace. With another format, the regions stay and a warning says so.

## Limits

- underpeel reads a saved copy. Save a new one when the design changes.
- The engine has 120 s for each answer, and then underpeel stops it. `UNDERPEEL_ENGINE_TIMEOUT` sets another number of seconds. A call that waits for another engine has the same time, apart.
- `UNDERPEEL_MEMORY` sets the memory limit of the engine, in MB. See [Large files](#large-files).
- `UNDERPEEL_CUT=off` gives the engine the whole file in every read. See [The cut](#the-cut).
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

## Update and uninstall

```bash
underpeel update --check   # says if there is a new version
underpeel update           # installs it
underpeel --version        # the version that is installed
```

`update` uses the path of your installation: the installer or npm. It also updates the skill in your home, for each agent that has it. A skill file that you changed stays as it is. underpeel never updates on its own.

After an update:

1. Restart your agent if it uses underpeel by MCP. A server that runs keeps the version before.
2. In each project that has its own skill, run `underpeel init`.
3. Run `underpeel doctor` to check the installation.

To go back, or to install one version:

```bash
UNDERPEEL_VERSION=0.1.2 underpeel update
```

The installer keeps the version before the new one and removes the older ones. If `update` fails, run the [install command](#install) again. For a copy from the code, run `git pull`, then the [steps of that installation](#other-ways-to-install) from `npm ci`.

To uninstall:

```bash
rm -rf ~/.local/bin/underpeel ~/.local/share/underpeel
```

Uninstall does not remove the skill: delete its `underpeel` folder. If you installed underpeel with npm, run `npm uninstall -g underpeel` before you use the installer.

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
