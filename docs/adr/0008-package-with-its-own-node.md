# The package brings its own Node.js

A person installs underpeel with one command, without Node.js, npm or Git. After that, underpeel works without a network. So a release has one package for each system: Linux and macOS, x64 and arm64.

The package has the official `node` executable of one version, `dist`, the production dependencies, the skill, the two programs of the engine and the licenses. A small `sh` launcher runs the Node.js of the package. The version of Node.js is in `scripts/package.sh`, and the SHA-256 of its four archives in `scripts/node.sha256`. The SHA-256 of the four archives of the engine is in `scripts/engine.sha256`.

The linux-x64 package of version 0.1.0, with Node.js 24.23.0, is 60 MB compressed and 169 MB installed. The `node` executable is 127 MB of that.

## Alternatives

- **Require Node.js**: a package of a few megabytes. It does not work on a computer without Node.js, and a graphical application often does not find the Node.js of the shell.
- **Single executable application of Node.js**: one file instead of a folder. It needs a bundle of the code and its dependencies, a step that injects it, and a new signature on macOS. The engine stays as separate files. The file keeps the size of Node.js.
- **Bun, compiled**: a second runtime, which our tests do not cover. We did not measure it.

## Consequences

- A new version of Node.js, with its security fixes, needs a new release of underpeel.
- Each update downloads the whole package.
- The program that runs is the one that CI tests, on each system.
- npm stays the second path, for a person who has Node.js.
