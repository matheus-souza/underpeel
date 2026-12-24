#!/bin/sh
# Runs the installer on the current commit, in a temporary npm prefix.
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git clone --quiet --bare . "$work/repo.git"
git -C "$work/repo.git" fetch --quiet "$PWD" HEAD
git -C "$work/repo.git" update-ref refs/heads/install-test FETCH_HEAD
export npm_config_prefix="$work/prefix"
mkdir -p "$work/prefix/lib"
UNDERPEEL_REPO="file://$work/repo.git" UNDERPEEL_REF=install-test sh install.sh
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
