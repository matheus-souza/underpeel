# Changelog

Each version has the notes of its release. `npm run release` writes a new section from the merged pull requests: the `Release note:` of each one, or the title of a feature or a fix. Edit it in the pull request of the version.

## 0.6.0 (2027-01-02)

**New**
- `underpeel init` installs the skill for Codex CLI and Antigravity CLI too (#86)

**Fixed**
- The skill asks the agent to check the spaces with the tree of the built screen before it compares an image, and not to search for a missing font (#88)
- `review` of a page, an Android screen or an iOS screen finds texts with more than 200 characters, and checks the spaces around them (#87)
- The skill gives the link alone in its first examples, so agents with an `underpeel.json` no longer waste a call (#85)
- `review` of a Compose screen no longer reports the end of a list as a difference (#83)
- `render --icons` no longer writes an empty file for a line, such as a divider (#81)
- `review` reads an iOS screen with a SwiftUI `List` (#84)

## 0.5.0 (2027-01-02)

**New**
- `review design.fig <node> tree.txt --root <identifier>` checks the spaces of an iOS screen, in SwiftUI or UIKit, from the tree that XCUITest prints (#79)
- `review` checks the spaces of a Compose screen from the tree that its test kit prints: `review design.fig <node> tree.txt --density N --root <testTag>` (#78)
- `review design.fig <node> screen.xml --density N` checks the spaces of an Android screen from the tree of `uiautomator`. It checks most spaces of a screen in Views, and few in Compose (#77)

## 0.4.0 (2027-01-01)

**New**
- `underpeel render <file> <node> [folder] --icons` lists the icons of a screen and writes each one as a clean `.svg` with the box of the icon, ready to convert to the format of your platform (#75)
- `props` gives radial, angular and diamond gradients with their center, size, turn and variables, as CSS when CSS has them. A shape behind an icon says what it goes around and the room on each side (#73)

**Fixed**
- An icon that is smaller than its box is measured by what it draws, also when the box is an empty rectangle in a group. `props` shows the size of the box and of the drawing (#69)
- `review` of a web page no longer reports a difference of about 1 px when the font is taller than its line (#71)

**Faster**
- Most commands take less time and memory: a small program in Rust now cuts the file. In a file of 57 MB, `measure` went from 0.67 s and 215 MB to 0.42 s and 100 MB. The answers are the same (#72)

## 0.3.0 (2027-01-01)

**New**
- `props` says where a layer starts when no auto layout places it, such as `at 0 -230` (#65)
- In MCP, the second `find` in the same file is much faster: from 1 s to 0.02 s in a file of 8 MB, and from 3.3 s to 0.1 s in one of 57 MB. The engine stays open for at most 2 minutes without a question (#62)
- The same question about the same file is now answered in about 0.3 s. underpeel saves the answers of the engine on your disk, at most 200 MB, where only you can read them. `underpeel cache --clear` removes them, and `UNDERPEEL_CACHE=off` turns this off (#61)
- `review` checks the spacings of a web page, with no image. `underpeel review --page-script` prints a script to run in the page, and `underpeel review design.fig <node> page.json` says each space that differs, in px (#60)

**Fixed**
- On macOS, a command killed at its start no longer lets a second engine run beside the first one (#67)
- The files of `render --originals` are now `image_<hash>.png`, a name that Android accepts. In a folder that you already filled, the images come again with the new name (#66)
- `review` of a web page measures an icon of an SVG sprite by what it draws. Before, it could report a difference of some px that was not there (#64)

## 0.2.1 (2026-12-31)

**Fixed**
- `find` in a very large file says what failed and what helps. Before, it could say only that the time ended (#55)
- `measure` shows the padding that a layer placed by position was hiding, such as the close button of a dialog. The two spaces now have a line (#53)
- `render --originals` gives the images of a `.fig` of the old format, which has no ZIP. Before, it said that they were not in the file (#51)

**Faster**
- `audit` and `compare` read the file once, not twice. A comparison of two screens went from 1.2 to 0.8 s in one test (#54)

**Changed**
- Read files with figlens 0.15.1. A section is rendered at its own size, with no margin of 40 px, and a file with long prototype expressions opens (#57)

## 0.2.0 (2026-12-31)

**New**
- Render --originals gives the image files of a node (#48)
- Props says where a touch goes in the prototype (#47)
- Tree --components lists the components of a file (#46)
- Props starts with the properties that a component takes (#45)
- Say which layers the engine does not draw as Figma does (#44)
- Cut a .fig of the old format, with no ZIP (#41)
- Read files with figlens 0.15.0 (#43)
- Tokens lists the variables with their value in each mode (#42)

## 0.1.2 (2026-12-29)

**Fixed**
- On macOS, the memory limit counts compressed memory. Before, the engine could pass the limit when the memory of the Mac was full (#37)
- `find --json` says `complete: false` when a page was not searched (#34)

**Faster**
- `find` with a common word in a large file reads less: 29 seconds in place of 340 in one test. A high `--limit` still takes longer (#38)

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
