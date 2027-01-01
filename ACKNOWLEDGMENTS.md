# Acknowledgments

This project learns from the work of the people and communities below.

| Project | Author | License | How it helped |
|---|---|---|---|
| [figlens](https://github.com/runkids/figlens) | runkids | MIT | Engine that reads the .fig and resolves the instances. |
| [openfig-core and openfig-cli](https://github.com/OpenFig-org) | OpenFig | MIT | Reference for reading .fig files and resolving instances. |
| [openfig-mcp](https://github.com/AmirShokry/openfig-mcp) | AmirShokry | MIT | Reference for comparing the finished screen with the design. |
| [fig-mcp](https://github.com/bilalba/fig-mcp) | bilalba | MIT | Tool that we used before, and the starting point of the project. |
| [GUIPilot](https://github.com/code-philia/GUIPilot) | code-philia (ISSTA 2025) | MIT | Reference for how `compare` matches the layers of two screens, and `review` the ones of a page. No code is copied. |
| [fig2json](https://github.com/kreako/fig2json) | kreako | MIT | Reference for cleaning the JSON before the agent gets it. |
| [figma-extractor](https://github.com/hellenic-development/figma-extractor) | Hellenic Development | BSD-3-Clause | Reference for compact output, one layer per line. |
| [figma-extractor](https://github.com/shakurocom/figma-extractor) | Shakuro | MIT | Reference for style tokens and icons. |
| [figma-to-json](https://github.com/yagudaev/figma-to-json) | yagudaev | MIT | Reference on the JSON formats of Figma. |
| [figma-make-extractor](https://github.com/albertsikkema/figma-make-extractor) | albertsikkema | MIT | Reference on the structure of .make files. |
| [Grida](https://github.com/gridaco/grida) | Grida | Apache-2.0 | Documentation of the format, and files that our tests use. |
| [figma-archives](https://github.com/gridaco/figma-archives) | Grida | MIT | Reference for a collection of community files. |
| [Kiwi](https://github.com/evanw/kiwi) | Evan Wallace | MIT | Binary format that makes it possible to read the .fig. |
| [rtk](https://github.com/rtk-ai/rtk) | rtk-ai | Apache-2.0 | Reference for the structure of the README and of the installation. |

If the project reuses code, the original license notice goes with the code.

The engine binaries link Rust crates. figlens does not publish a list of those crates or of their licenses, so the package does not have them. It has the licenses of figlens and of kiwi-schema.

The program of the cut links the Rust crates in [native/LICENSES](native/LICENSES).

Independent project, not affiliated with or endorsed by Figma.
