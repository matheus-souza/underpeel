# Commands and links

[← underpeel](../../README.md) &bull; [Português](commands_pt.md)

## Commands

| Command | What it does |
|---|---|
| `underpeel find <file.fig> <text>` | Finds nodes by name or text. Shows 10 results; `--limit N` shows more. Each result has the text that matched and its screen, `in <id>`. Results of one screen come under it |
| `underpeel find ... --type component` | Finds only components, variant sets and instances. Lists components and variant sets first |
| `underpeel find ... --node <node>` | Searches only inside the node. A link with `node-id` before the text does the same |
| `underpeel tree <file.fig>` | Lists the pages of the file |
| `underpeel tree <file.fig> <node>` | Lists the children of a node, with type, size and the number of nodes inside. `--depth N` shows more levels. For a section with screens, the first line has the `screens` command, which shows their texts. Each screen listed has the text that `screens` gives it |
| `underpeel render <file.fig> <node> <out.png>` | Writes the image of a node, as png, jpg, webp or svg. `--scale 2` doubles the size |
| `underpeel render ... [folder] --originals` | Lists the image files that a node uses, and writes them to the folder. See [The original images](nodes.md#the-original-images) |
| `underpeel render ... [folder] --icons` | Lists the icons and the drawings of a node, and writes each one to the folder as a `.svg`. See [The icons](nodes.md#the-icons) |
| `underpeel tree <file.fig> [node] --components` | Lists the components of the file, of a page or of a node. See [The components of the file](nodes.md#the-components-of-the-file) |
| `underpeel screens <file.fig> <node>...` | Lists the screens of sections or of a list of nodes, their variations and what is not a screen. See [Screens of a section](screens.md#screens-of-a-section) |
| `underpeel compare <file.fig> <base> <other>...` | Lists only what each other screen or part changes from the base. See [What changes between screens](screens.md#what-changes-between-screens) |
| `underpeel measure <file.fig> <node>` | Shows the spaces that no single layer declares |
| `underpeel measure ... --all` | Shows every space |
| `underpeel measure ... --json` | Prints the measurements as JSON |
| `underpeel measure ... --platform <name>` | Shows what to apply in code, with the profile of that platform |
| `underpeel measure ... --own`, `--part` | Measures one line of the map of a large response. See [Large files](large-files.md) |
| `underpeel props <file.fig> <node>` | Shows what to write for a node, apart from the spaces. See [What to write for a node](nodes.md) |
| `underpeel props ... --expand` | Opens every instance |
| `underpeel tokens <file.fig> [node]` | Lists the variables with their value in each mode. See [Variables and their modes](nodes.md#variables-and-their-modes) |
| `underpeel tokens ... --collection <name>` | Shows only one collection |
| `underpeel audit <file.fig> <node>` | Lists the declared spaces that are off your scale. Without a scale, lists the values that the design uses |
| `underpeel audit ... --all` | Without a scale, shows every value |
| `underpeel review <file.fig> <node> <capture.png>` | Compares a capture of the built screen with the node |
| `underpeel review <file.fig> <node> <page.json>` | Compares the spacings of a web page with the node. `underpeel review --page-script [selector]` prints the script that gives `page.json`. See [Spacings of a web page](review.md#spacings-of-a-web-page) |
| `underpeel review <file.fig> <node> <screen.xml\|tree.txt> --density N` | Compares the spacings of an Android screen with the node. See [Spacings of an Android screen](review.md#spacings-of-an-android-screen) |
| `underpeel review <file.fig> <node> <tree.txt>` | Compares the spacings of an iOS screen with the node. See [Spacings of an iOS screen](review.md#spacings-of-an-ios-screen) |
| `underpeel <command> ... --from N` | Shows the next part of a response that is not complete |
| `underpeel <command> ... --out <file>` | Writes the whole response to a new file, and prints the path, the size and the summary |
| `underpeel <command> --help` | Shows the help of one command |
| `underpeel mcp` | Serves `find`, `tree`, `screens`, `compare`, `measure`, `props`, `tokens`, `audit`, `render` and `review` over MCP, on stdio. See [MCP](agents.md#mcp) |
| `underpeel init [-g]` | Installs the skill for your agents, in the project or, with `-g`, in your home. Lists the Kiro custom agents without it |
| `underpeel init --kiro-agent <name>` | Adds the skill to one Kiro custom agent. See [Agents](agents.md#agents) |
| `underpeel doctor` | Says what is missing for your agents. It only reads |
| `underpeel update` | Installs the latest version and updates the skill. `--check` only says if there is one |
| `underpeel cache` | Shows how much space the [saved answers](large-files.md#saved-answers) use. `--clear` removes them |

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
