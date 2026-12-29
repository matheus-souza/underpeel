# Changelog

Each version has the notes of its release. `npm run release` writes a new section from the titles of the merged pull requests. Edit it in the pull request of the version.

## 0.1.2 (2026-12-29)

**Fixed**
- The memory limit on macOS counts compressed memory (#37)
- Find --json does not say complete when a page was not searched (#34)

**Faster**
- Search a large file for a common word in fewer reads (#38)

## 0.1.1 (2026-12-28)

This version makes large files and macOS work better.

**Search in large files**
- `find` works in a file with too many layers for the engine. Before, it was refused. underpeel now searches the pages in groups. Three real files that failed, from 93 to 180 MB, answer in about 11 s.
- A page that is still too large is named in a warning. It is never "no results".

**macOS**
- The engine has a memory limit, as on Linux. `UNDERPEEL_MEMORY` changes it.
- An engine that a killed underpeel left behind is stopped by a later run.
- When macOS denies a folder, the error says which setting to change.

To update: `underpeel update`.

## 0.1.0 (2026-12-28)

The first public version: an alpha. See the [release](https://github.com/matheus-souza/underpeel/releases/tag/v0.1.0).
