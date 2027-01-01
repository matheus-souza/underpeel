#!/bin/sh
# Builds the package of this computer, serves it as a release and runs the installer in temporary homes.
# It needs the sample of `npm run samples`, or UNDERPEEL_SAMPLE. The other options are those of scripts/package.sh.
# UNDERPEEL_OUT keeps the package in a folder.
set -eu
cd "$(dirname "$0")/.."
root=$PWD
sample=${UNDERPEEL_SAMPLE:-$root/samples/simple-design-system.fig}
[ -f "$sample" ] || { echo "test-package: no sample at $sample: run npm run samples" >&2; exit 1; }

work=$(mktemp -d)
server=''
trap '[ -z "$server" ] || kill "$server"; rm -rf "$work"' EXIT
trap 'exit 1' INT TERM
site=$work/site
version=$(node -p 'require("./package.json").version')

step() { echo "test-package: $1"; }
bad() {
  echo "test-package: FAILED: $1" >&2
  [ ! -f "$work/output" ] || cat "$work/output" >&2
  exit 1
}
sum_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

step 'building the package'
mkdir -p "$site/download/v$version"
package=$(UNDERPEEL_OUT=${UNDERPEEL_OUT:-$site/download/v$version} sh scripts/package.sh)
name=${package##*/}
platform=${name#"underpeel-$version-"}
platform=${platform%.tar.gz}
[ -f "$site/download/v$version/$name" ] || cp "$package" "$site/download/v$version/$name"

# A release of the server, with the given package or with the one of this build.
release() { # version [package]
  folder=$site/download/v$1
  file=underpeel-$1-$platform.tar.gz
  mkdir -p "$folder"
  [ "$1" = "$version" ] || cp "${2:-$package}" "$folder/$file"
  echo "$(sum_of "$folder/$file")  $file" >"$folder/checksums.txt"
}
latest() { # version
  mkdir -p "$site/latest/download"
  cp "$site/download/v$1/checksums.txt" "$site/latest/download/"
}
release "$version"
release 9.9.8
release 9.9.9
latest "$version"

node -e '
const { createReadStream, statSync, writeFileSync } = require("node:fs");
const { join, normalize } = require("node:path");
const [root, portFile] = process.argv.slice(1);
require("node:http").createServer((request, response) => {
  const file = join(root, normalize(request.url));
  try { if (!statSync(file).isFile()) throw new Error(); } catch { response.writeHead(404).end(); return; }
  createReadStream(file).pipe(response);
}).listen(0, "127.0.0.1", function () { writeFileSync(portFile, String(this.address().port)); });
' "$site" "$work/port" &
server=$!
while [ ! -s "$work/port" ]; do sleep 0.1; done
url=http://127.0.0.1:$(cat "$work/port")

# The installer as `curl | sh` runs it, with a PATH that has no Node of this computer. Its output goes to a file.
install() { # home [VAR=value]...
  in_home=$1
  shift
  mkdir -p "$in_home"
  env -i HOME="$in_home" PATH=/usr/bin:/bin UNDERPEEL_BASE_URL="$url" "$@" sh <"${script:-$root/install.sh}" >"$work/output" 2>&1
}
says() { grep -qF -- "$1" "$work/output" || bad "the output does not say: $1"; }
# The version that the command of a home points to.
current() { target=$(readlink "$1/.local/bin/underpeel"); target=${target#"$1/.local/share/underpeel/"}; echo "${target%%/*}"; }
# A failed installation that leaves nothing new in the home.
refused() { # message home [VAR=value]...
  message=$1
  shift
  if install "$@"; then bad "it installed, and it had to say: $message"; fi
  says "$message"
  [ ! -e "$1/.local/share/underpeel" ] || [ -z "$(ls -A "$1/.local/share/underpeel")" ] || bad "a refused installation left files: $message"
}

step 'first installation, in a home with a space'
home="$work/home of ana"
install "$home" || bad 'the installation failed'
cat "$work/output"
says "underpeel: installed $version in $home/.local/bin/underpeel"
says "$home/.local/bin is not in your PATH"
says 'export PATH="$HOME/.local/bin:$PATH"'
[ "$(ls -A "$home")" = .local ] || bad 'the installer wrote outside ~/.local'
command=$home/.local/bin/underpeel
# Without PATH and from another folder, as an application with a window can start it.
(cd / && env -i HOME="$home" PATH= "$command" --help >/dev/null) || bad 'the command needs the PATH'
env -i HOME="$home" NODE_OPTIONS='--require /absent' "$command" --help >/dev/null || bad 'NODE_OPTIONS stops the command'
# The launcher alone, with a program in place of Node, shows what Node gets.
mkdir -p "$work/launcher/bin" "$work/launcher/lib"
cp scripts/launcher.sh "$work/launcher/bin/underpeel"
printf '#!/bin/sh\necho "options=${NODE_OPTIONS-unset} ca=${NODE_EXTRA_CA_CERTS-unset}"\n' >"$work/launcher/lib/node"
chmod 755 "$work/launcher/bin/underpeel" "$work/launcher/lib/node"
env -i NODE_OPTIONS=--inspect NODE_EXTRA_CA_CERTS=/ca.pem "$work/launcher/bin/underpeel" >"$work/output"
says 'options=unset ca=/ca.pem'

step 'measure without a network and with an empty cache'
offline=yes
if [ "$(uname -s)" = Darwin ]; then
  run_offline() { sandbox-exec -p '(version 1)(allow default)(deny network*)' "$@"; }
elif unshare -rn true 2>/dev/null; then
  run_offline() { unshare -rn "$@"; }
else
  offline=no
  run_offline() { "$@"; }
fi
[ "$offline" = yes ] || echo 'test-package: note: this system does not let the test cut the network'
mkdir "$work/cache"
run_offline env -i HOME="$home" PATH=/usr/bin:/bin XDG_CACHE_HOME="$work/cache" "$command" measure "$sample" 175:4454 >"$work/output" 2>&1 ||
  bad 'measure failed'
says '28 = 16 padding in Title + 12 gap'
# underpeel keeps its turn there. Anything else is an engine that was downloaded, as figlens/.
downloaded=$(ls -A "$work/cache" | grep -vx underpeel || true)
[ -z "$downloaded" ] || bad 'the engine of the package was not used'

if [ -n "$(find "$home/.local/share/underpeel/$version/app/native" -name underpeel-cut 2>/dev/null)" ]; then
  step 'the cut runs in the Rust program'
  env -i HOME="$home" PATH=/usr/bin:/bin UNDERPEEL_CACHE=off UNDERPEEL_DEBUG=1 "$command" measure "$sample" 175:4454 >"$work/output" 2>&1 || bad 'measure failed'
  says 'engine on a cut of the file'
  if grep -qF 'trying the one in Node' "$work/output"; then bad 'the Rust program did not run'; fi
fi

step 'init and doctor'
mkdir "$home/.claude"
(cd "$home" && env -i HOME="$home" PATH=/usr/bin:/bin "$command" init -g) >"$work/output" 2>&1 || bad 'init failed'
says "{\"mcpServers\":{\"underpeel\":{\"command\":\"$command\",\"args\":[\"mcp\"]}}}"
(cd "$home" && env -i HOME="$home" PATH="$home/.local/bin:/usr/bin:/bin" underpeel doctor) >"$work/output" 2>&1 || bad 'doctor failed'
says 'the one of the installed package'
says 'ok engine: ready'
says 'ok underpeel is in PATH'
# The configuration that init shows serves MCP. The client is a development dependency of this folder.
node --input-type=module -e '
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
const [command, file, home] = process.argv.slice(1);
const client = new Client({ name: "package-test", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command, args: ["mcp"], env: { HOME: home, PATH: "" } }));
const reply = await client.callTool({ name: "measure", arguments: { file, node: "175:4454" } });
await client.close();
if (!reply.content[0].text.includes("16 padding in Title")) { console.error(reply.content[0].text); process.exit(1); }
' "$command" "$sample" "$home" || bad 'the MCP server does not measure'

step 'the same installation again, with the PATH'
install "$home" PATH="$home/.local/bin:/usr/bin:/bin" || bad 'the second installation failed'
says 'Next: underpeel init -g'
if grep -qF 'not in your PATH' "$work/output"; then bad 'it asks for a PATH that is there'; fi
[ "$(current "$home")" = "$version" ] || bad 'the version changed'

step 'another version, then the latest one: only the version before stays'
mkdir "$home/.local/share/underpeel/mine"
install "$home" UNDERPEEL_VERSION=v9.9.9 || bad 'the version 9.9.9 did not install'
[ "$(current "$home")" = 9.9.9 ] || bad 'the command did not change to 9.9.9'
[ -d "$home/.local/share/underpeel/$version" ] || bad 'the version before was removed'
latest 9.9.8
install "$home" || bad 'the latest version did not install'
[ "$(current "$home")" = 9.9.8 ] || bad 'the command did not change to the latest version'
[ "$(cd "$home/.local/share/underpeel" && echo *)" = '9.9.8 9.9.9 mine' ] || bad 'wrong folders after an update'
[ "$(ls -A "$home/.local/share/underpeel" | wc -l)" -eq 3 ] || bad 'a temporary folder stayed'
latest "$version"

step 'update: the version of the release, and the skill of an agent that has it'
updated() { # [argument or VAR=value]...
  env -i HOME="$home" PATH=/usr/bin:/bin UNDERPEEL_BASE_URL="$url" "$@" >"$work/output" 2>&1
}
latest 9.9.8
updated "$command" update || bad 'update failed with the same version'
says 'underpeel: 9.9.8 is installed already'
if grep -qF downloading "$work/output"; then bad 'it downloaded the version that is installed'; fi
latest 9.9.9
updated "$command" update --check || bad 'update --check failed'
says '9.9.9 is available, and 9.9.8 is installed'
[ "$(current "$home")" = 9.9.8 ] || bad '--check changed the version'
skill=$home/.claude/skills/underpeel/SKILL.md
# An intact skill of another version: the mark is the sum of the text before it.
printf 'old\n' >"$work/old"
printf 'old\n<!-- underpeel:sha256=%s -->\n' "$(sum_of "$work/old")" >"$skill"
updated "$command" update || bad 'update failed'
says 'underpeel: 9.9.8 -> 9.9.9'
says "updated $skill"
[ "$(current "$home")" = 9.9.9 ] || bad 'update did not change the version'
grep -q '^name: underpeel$' "$skill" || bad 'update did not change the skill'
updated UNDERPEEL_VERSION=9.9.8 "$command" update || bad 'the return to the version before failed'
[ "$(current "$home")" = 9.9.8 ] || bad 'update did not return to the version before'
latest "$version"

step 'a wrong, absent or cut download changes nothing'
# The link of a home with a version stays where it was.
kept() { [ "$(current "$home")" = 9.9.8 ] && "$command" --help >/dev/null || bad 'a failure changed the installed version'; }
release 6.0.0
echo "$(printf '%064d' 0)  underpeel-6.0.0-$platform.tar.gz" >"$site/download/v6.0.0/checksums.txt"
if install "$home" UNDERPEEL_VERSION=6.0.0; then bad 'a wrong sum installed'; fi
says 'is wrong'
kept
echo "$(printf '%064d' 0)  underpeel-6.0.0-other.tar.gz" >"$site/download/v6.0.0/checksums.txt"
refused 'has no checksum' "$work/no-sum" UNDERPEEL_VERSION=6.0.0
rm "$site/download/v6.0.0/checksums.txt"
refused 'cannot download' "$work/no-list" UNDERPEEL_VERSION=6.0.0
release 6.0.1
head -c 100000 "$package" >"$site/download/v6.0.1/underpeel-6.0.1-$platform.tar.gz"
if install "$home" UNDERPEEL_VERSION=6.0.1; then bad 'a cut archive installed'; fi
says 'is wrong'
kept
mkdir -p "$work/broken/bin"
printf '#!/bin/sh\nexit 1\n' >"$work/broken/bin/underpeel"
chmod 755 "$work/broken/bin/underpeel"
tar -C "$work/broken" -czf "$work/broken.tar.gz" .
release 6.0.2 "$work/broken.tar.gz"
if install "$home" UNDERPEEL_VERSION=6.0.2; then bad 'a package that does not run installed'; fi
says 'does not run on this computer'
kept
[ ! -e "$home/.local/share/underpeel/6.0.2" ] || bad 'the package that does not run stayed'
refused 'not a version' "$work/bad-version" UNDERPEEL_VERSION=../x

step 'a cut installer runs nothing'
size=$(wc -c <install.sh)
for keep in 500 2000 4000 $((size / 2)) $((size - 200)) $((size - 10)); do
  head -c "$keep" install.sh >"$work/cut.sh"
  # In a subshell: the `sh` of macOS keeps `name=value function` after the function.
  (script=$work/cut.sh && install "$work/cut") || true
  [ -z "$(ls -A "$work/cut")" ] || bad "the installer cut at $keep bytes wrote files"
done

[ -z "${script:-}" ] || bad 'the cut installer stayed as the installer of the next tests'

step 'an underpeel of another owner stays'
mkdir -p "$work/file/.local/bin" "$work/link/.local/bin"
echo mine >"$work/file/.local/bin/underpeel"
ln -s ../lib/node_modules/underpeel/dist/cli.js "$work/link/.local/bin/underpeel"
refused 'did not create' "$work/file"
[ "$(cat "$work/file/.local/bin/underpeel")" = mine ] || bad 'the file of another owner changed'
refused 'npm uninstall -g underpeel' "$work/link"
[ "$(readlink "$work/link/.local/bin/underpeel")" = ../lib/node_modules/underpeel/dist/cli.js ] || bad 'the link of another owner changed'

step 'systems without a package'
# A program that stands in for one of the system.
fake() { # folder name body
  mkdir -p "$1"
  printf '#!/bin/sh\n%s\n' "$3" >"$1/$2"
  chmod 755 "$1/$2"
}
system() { # folder system processor
  fake "$1" uname "case \$1 in -m) echo $3 ;; *) echo $2 ;; esac"
}
system "$work/i686" Linux i686
refused 'the i686 processor' "$work/refused-1" PATH="$work/i686:/usr/bin:/bin"
system "$work/windows" MINGW64_NT-10.0 x86_64
refused 'inside WSL' "$work/refused-2" PATH="$work/windows:/usr/bin:/bin"
system "$work/musl" Linux x86_64
fake "$work/musl" getconf 'exit 1'
fake "$work/musl" ldd 'echo "musl libc (x86_64)" >&2; exit 1'
refused 'uses musl' "$work/refused-3" PATH="$work/musl:/usr/bin:/bin"
# Under Rosetta, the processor is arm64. This release has no such package, and the message shows what was asked.
system "$work/rosetta" Darwin x86_64
fake "$work/rosetta" sysctl 'echo 1'
rm "$site/latest/download/checksums.txt"
echo "$(printf '%064d' 0)  underpeel-$version-none.tar.gz" >"$site/latest/download/checksums.txt"
refused 'no checksum for darwin-arm64' "$work/refused-4" PATH="$work/rosetta:/usr/bin:/bin"
latest "$version"

step 'a private repository, through the GitHub CLI'
fake "$work/private" curl 'printf 404; exit 22'
fake "$work/private" gh "[ \"\$1 \$2\" = 'auth status' ] && exit 0
tag=latest/download
case \$3 in v*) tag=download/\$3; shift ;; esac
while [ \$# -gt 0 ]; do case \$1 in --pattern) name=\$2 ;; --dir) folder=\$2 ;; esac; shift; done
cp \"$site/\$tag/\$name\" \"\$folder/\""
install "$work/gh" UNDERPEEL_BASE_URL= PATH="$work/private:/usr/bin:/bin" || bad 'it did not install through gh'
[ "$(current "$work/gh")" = "$version" ] || bad 'gh installed another version'
rm "$work/private/gh"
# A computer with a real `gh` and a login would get the real release here.
fake "$work/private" gh 'exit 1'
refused 'or the repository is private' "$work/no-login" UNDERPEEL_BASE_URL= PATH="$work/private:/usr/bin:/bin"

# The curl of macOS exits with 56 for a 404 over HTTP/2.
fake "$work/private" curl 'printf 404; exit 56'
refused 'or the repository is private' "$work/no-login" UNDERPEEL_BASE_URL= PATH="$work/private:/usr/bin:/bin"

step 'a failed write and a failed network are not a missing release'
fake "$work/full" curl 'exit 23'
refused 'cannot write the download' "$work/failed-write" PATH="$work/full:/usr/bin:/bin"
fake "$work/network" curl 'printf 000; exit 6'
refused 'Check your network' "$work/failed-network" PATH="$work/network:/usr/bin:/bin"
if grep -qF 'private' "$work/output"; then bad 'a network failure speaks of a private repository'; fi
if [ "$(id -u)" != 0 ]; then
  mkdir -p "$work/read-only/.local/share/underpeel"
  chmod 555 "$work/read-only/.local/share/underpeel"
  refused 'Check its permissions' "$work/read-only"
  chmod 755 "$work/read-only/.local/share/underpeel"
fi

step 'an interrupted installation, and two at the same time'
home=$work/interrupted
command=$home/.local/bin/underpeel
share=$home/.local/share/underpeel
install "$home" UNDERPEEL_VERSION=9.9.8 || bad 'the installation failed'
# A `mv` that signals the installer in place of the move of the new folder, after the old one left.
interrupting() { # signal
  fake "$work/mv$1" mv "case \$1 in */.new.*) kill -$1 \$PPID; exit 0 ;; esac
exec /bin/mv \"\$@\""
  if install "$home" UNDERPEEL_VERSION=9.9.8 TMPDIR="$work" PATH="$work/mv$1:/usr/bin:/bin"; then bad "the signal $1 did not stop it"; fi
}
interrupting TERM
"$command" --help >/dev/null || bad 'an interruption removed the installed version'
[ "$(ls -A "$share")" = 9.9.8 ] || bad 'an interruption left files'
# SIGKILL runs no cleanup: the next installation removes what stayed, and the lock of the dead process.
interrupting KILL
[ -d "$share/.lock" ] && ls -d "$share"/.old.* "$share"/.new.* >/dev/null || bad 'the killed run left nothing to test'
install "$home" UNDERPEEL_VERSION=9.9.8 || bad 'the installation after a killed one failed'
[ "$(ls -A "$share")" = 9.9.8 ] || bad 'the files of a dead run stayed'
# Folders with such names that this installer did not create.
mkdir "$share/.new.notes" "$share/.old.photos" "$share/.new.2024" "$share/.old.2024"
install "$home" UNDERPEEL_VERSION=9.9.8 || bad 'the installation beside other folders failed'
[ -d "$share/.new.notes" ] && [ -d "$share/.old.photos" ] && [ -d "$share/.new.2024" ] && [ -d "$share/.old.2024" ] ||
  bad 'it removed a folder that it did not create'
rmdir "$share/.new.notes" "$share/.old.photos" "$share/.new.2024" "$share/.old.2024"
# The lock of a process that runs: this one.
mkdir "$share/.lock"
echo $$ >"$share/.lock/pid"
if install "$home" UNDERPEEL_VERSION=9.9.9; then bad 'two installations ran at the same time'; fi
says "another installation runs (process $$)"
[ "$(current "$home")" = 9.9.8 ] && [ -d "$share/.lock" ] || bad 'the second installation changed the first one'
rm -rf "$share/.lock"

step 'the engine of a download has a sum in the repository'
tree=$work/tree
mkdir -p "$tree/scripts" "$tree/node_modules/@runkids/figlens"
cp scripts/package.sh scripts/engine.sha256 "$tree/scripts/"
cp package.json "$tree/"
cp node_modules/@runkids/figlens/target.js "$tree/node_modules/@runkids/figlens/"
package_tree() { # version of the engine
  echo "{\"version\": \"$1\"}" >"$tree/node_modules/@runkids/figlens/package.json"
  # A `curl` that downloads other bytes. The Node is a local file, so only the engine is asked.
  if env -u UNDERPEEL_ENGINE_DIR PATH="$work/other-bytes:$PATH" UNDERPEEL_NODE="$(command -v node)" \
    UNDERPEEL_NODE_LICENSE="$root/LICENSE" UNDERPEEL_OUT="$tree/out" sh "$tree/scripts/package.sh" >"$work/output" 2>&1; then
    bad "it packed the engine $1"
  fi
}
fake "$work/other-bytes" curl 'while [ $# -gt 1 ]; do [ "$1" != -o ] || echo other >"$2"; shift; done'
package_tree 9.9.9
says 'scripts/engine.sha256 has no sum for figlens-9.9.9-'
says 'releases/download/v9.9.9/SHA256SUMS'
package_tree "$(node -p 'require("./node_modules/@runkids/figlens/package.json").version')"
says 'does not match its SHA-256'

if [ -x /usr/bin/wget ]; then
  step 'with wget in place of curl'
  mkdir "$work/tools"
  for tool in sh uname tar gzip mktemp rm mv ln mkdir sleep readlink sha256sum shasum getconf ldd grep ls cat cut sed head awk wget env dirname; do
    for folder in /usr/bin /bin; do
      if [ -x "$folder/$tool" ]; then ln -sf "$folder/$tool" "$work/tools/$tool"; break; fi
    done
  done
  install "$work/wget" PATH="$work/tools" || bad 'it did not install with wget'
fi

step "ok: $name, $(($(wc -c <"$package") / 1000000)) MB compressed, $(du -sm "$work/home of ana/.local/share/underpeel/9.9.9" | cut -f 1) MB installed"
