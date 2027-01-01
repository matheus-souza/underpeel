# The cut of the file is a program in Rust

The cut (ADR 0010) opens the `.fig`, decompresses it and walks through all of its layers. In Node, it was the largest use of memory of most commands. Now a small program in Rust makes it. TypeScript calls that program, and keeps all of the rest: commands, measures, rules and text.

The program is in `native/`. It takes the same input as the one in Node and gives the same answer. So the change is only which program runs.

## Measured on Linux x64, the middle of five runs, with the same answers

| Command | Node | Rust |
|---|---|---|
| `measure`, 8 MB | 0.38 s, 126 MB | 0.32 s, 101 MB |
| `measure`, 57 MB | 0.79 s, 215 MB | 0.46 s, 99 MB |
| `props`, 57 MB | 0.82 s, 211 MB | 0.53 s, 104 MB |

## Alternatives

- **All of underpeel in Rust**: the heavy commands, such as `find`, spend their time in the engine, which is in Rust already. The measure takes about 20 ms. It would be a rewrite of 12,000 lines, and each rule of the measure would need a new proof.
- **Go**: as light as Rust here. Rust has the same libraries as the engine, so this code can go to the engine later.
- **One npm package for each system**: a smaller download, and five packages to publish in each version. The program takes 0.6 MB, so one package has the four.
- **Download it on the first use**: a company proxy can block it.

## Consequences

- The npm package has the programs of Linux and macOS, x64 and arm64. Each package of a release has the one of its system. On Linux it is static.
- When the program does not start or stops with no known reason, the one in Node makes the cut. `UNDERPEEL_CUT=node` always uses that one. It stays for one version at least. Without memory there is no second try: Node needs more.
- The program counts the memory that it takes, and stops at the limit of the engine. What a file says of itself can take much more than its size. This is the same on Linux and on macOS, without `ulimit`.
- Every test of the cut runs on the two programs, and the answers must be equal. CI builds the program, and fails without it.
- A change in the cut is made twice while both exist.
- The message of the cut is not compressed. The file is temporary, and the engine reads it faster.
- To build it: `npm run build:native`, with Rust. Without it, the repository works with the one in Node.
