# Install and update

[← underpeel](../../README.md) &bull; [Português](install_pt.md)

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

The package has the engine, so underpeel works without a network. With npm, the first run downloads the engine and checks its SHA-256. A large file needs more memory. When the memory is not enough, only the engine stops: see [Large files](large-files.md).

**Tell your agent**

`underpeel init -g` installs the skill for Claude Code, GitHub Copilot, Kiro, Codex and Antigravity. It installs for each agent that has a folder in your home. `--agent claude`, `copilot`, `kiro`, `codex` or `antigravity` chooses the agent, and you can repeat it. Without `-g`, the skill goes into the current project. `--dry-run` only shows the changes. A skill file that you changed stays as it is.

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
UNDERPEEL_VERSION=0.5.0 underpeel update
```

The installer keeps the version before the new one and removes the older ones. If `update` fails, run the [install command](#install) again. For a copy from the code, run `git pull`, then the [steps of that installation](#other-ways-to-install) from `npm ci`.

To uninstall:

```bash
rm -rf ~/.local/bin/underpeel ~/.local/share/underpeel
```

Run `underpeel cache --clear` before it, to remove the [saved answers](large-files.md#saved-answers). Uninstall does not remove the skill: delete its `underpeel` folder. If you installed underpeel with npm, run `npm uninstall -g underpeel` before you use the installer.
