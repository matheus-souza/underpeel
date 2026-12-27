# Figlens is the engine, behind a single module

The `.fig` format is not public. Reading the file and resolving instances needs constant maintenance. figlens (MIT) already does it, and applies the geometry that Figma stores in `derivedSymbolData`. So we need neither Yoga nor Taffy.

underpeel pins the exact version of figlens. Only the `engine` module knows figlens. The other modules receive nodes with the names of the Figma REST API.

## Alternatives

- **openfig-core**: reads and exposes the overrides, but leaves the resolution of instances to us. It is plan B.
- **openfig-mcp**: resolves instances, but its output is HTML and CSS.
- **fig-mcp**: looks for `itemSpacing` and `paddingTop`, which do not exist in the `.fig`, and estimates the gap by the average.

## Consequences

- figlens is a few months old and has practically one maintainer. A change of engine touches only the `engine` module.
- A new version of figlens enters only after the end-to-end tests.
- The `engine` module runs the figlens binary, not its launcher. The launcher runs the binary as its own child, which a kill does not reach. underpeel calls the launcher only to download the binary.
