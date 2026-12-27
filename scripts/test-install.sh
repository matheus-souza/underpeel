#!/bin/sh
# The npm path: packs the current folder and installs it in a temporary npm prefix. test-package.sh tests install.sh.
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export npm_config_prefix="$work/prefix"
mkdir -p "$work/prefix/lib"
package=$(npm pack --silent --pack-destination "$work" | tail -n 1)
# The license goes with the package.
tar -tzf "$work/$package" | grep -qx package/LICENSE
npm install --global --silent "$work/$package"
"$work/prefix/bin/underpeel" --help >/dev/null
# The installed package brings the skill. A temporary home keeps the real agent folders untouched.
mkdir -p "$work/home"
HOME="$work/home" "$work/prefix/bin/underpeel" init -g --agent claude >/dev/null
grep -q '^name: underpeel$' "$work/home/.claude/skills/underpeel/SKILL.md"
# The installed package serves MCP. The client is a development dependency of this folder.
node --input-type=module -e '
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
const client = new Client({ name: "install-test", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.argv[1], args: ["mcp"] }));
const { tools } = await client.listTools();
const reply = await client.callTool({ name: "find", arguments: { file: "none.fig", query: "a" } });
await client.close();
if (tools.length === 0 || !reply.content[0].text.includes("none.fig")) process.exit(1);
' "$work/prefix/bin/underpeel"
echo "install: ok"
