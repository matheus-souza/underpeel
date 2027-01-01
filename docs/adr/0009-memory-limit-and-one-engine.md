# A memory limit for the engine, and one engine at a time

The engine can hold the whole `.fig` in memory. Before figlens 0.15.0, that was up to 4 GB for a large file. Without protection, a Linux system can end the whole terminal, with every program in it. So underpeel limits the engine and runs one at a time for each user. The MCP server can also keep one that does nothing between two searches (ADR 0014).

- On Linux, `/bin/sh` sets `ulimit -S -v` and then becomes the engine with `exec`. The process id stays, so the time limit, the cancel and the signals do not change. The values are arguments, never text of the script.
- The shell waits for a line of input before it becomes the engine. underpeel sends it after the turn names the process. So an underpeel that is killed at the start leaves no engine outside the turn.
- The limit is the available memory, less a reserve, plus the address space that the engine takes and does not use. On the public samples, `VmPeak` minus `VmHWM` was 35 MB with 1 core and 123 MB with 12. The formula is `32 + 8 × cores`.
- The limit is never below `640 + 8 × cores` MB. A search on the public sample of 8 MB needs 528 MB with 1 core and 620 MB with 12.
- In a cgroup with a limit, the free memory is the limit, less the use, plus the inactive file cache. underpeel reads the cgroup of the process and its parents, in version 1 and 2.
- The turn is a file in `<cache>/underpeel`. It names its owner and the engine, with their process ids and start times. It is free when both ended. A process takes the turn when it creates the file with the next number. No process removes the turn of a live one.
- Without `/proc`, as on macOS, a look at the turn has no start time, and another program can get the id. So the turn also ends after the time limit of the engine and 30 s.
- On macOS, `ps` gives what `/proc` gives on Linux, in about 5 ms. The turn has the start time of the engine from `ps`. An engine past its time limit, of an underpeel that ended, is stopped when its start time is still the same.
- macOS does not apply `ulimit -v`. There, underpeel reads the memory in use of the engine, waits 100 ms and reads again, and stops the engine above the limit. It asks `footprint`, which counts the memory that macOS compressed and takes about 25 ms. `ps` does not count it: on a Mac with little free memory, a process of 913 MB had 447 MB for `ps`, and passed a limit of 700 MB. When `footprint` gives no answer, `ps` does, and `UNDERPEEL_DEBUG=1` says so. A sandbox always denies `ps`, which runs as root, so there only `footprint` answers. Without `UNDERPEEL_MEMORY`, the limit is half of the memory of the computer: macOS compresses and swaps, so its free memory says little.
- The file is created by a hard link. On a file system without hard links, it is created with `wx`, and an empty file holds the turn for 10 s.

## Alternatives

- **A cgroup, with `systemd-run`**: it limits the memory in use, not the address space. But it needs systemd and a user session, which WSL, containers and macOS do not always have. It also costs more in each call.
- **`oom_score_adj`**: it only chooses who the kernel kills. It does not stop the engine before the memory ends.
- **`flock`**: Node has no function for it, and macOS has no `flock` command.

## What it does not cover

- On macOS, a peak between two reads, about 125 ms, can pass the limit. In a sandbox that also denies `footprint`, there is no limit, and underpeel says so when `UNDERPEEL_MEMORY` is set. On a Linux without `/proc/meminfo`, only the turn protects. On both, underpeel starts the engine with no shell. The turn names the engine right after it starts, before it asks `ps`. An underpeel killed between the two still leaves an engine outside the turn. One killed before `ps` answers leaves a turn with no start time: it holds until the time limit and 30 s, and then underpeel does not stop that engine.
- `systemd-oomd` watches the memory pressure of a whole group, such as a terminal. It can still end the group, when the other programs of the group use most of the memory.
- An underpeel that is killed with `SIGKILL` leaves its engine alive, with no time limit. The engine keeps the turn until it ends. Past the time limit, the next underpeel stops it, when `/proc` or `ps` proves that the process is still that engine. Before that, the error gives its process id.
- A process of another PID namespace, such as a container that shares the cache folder, cannot be checked. Its turn holds until it gives it back, or until the time limit of the engine and 30 s. In that time, a turn of a live owner is never taken.
- Different users, and containers that do not share the cache folder, do not share the turn. A cache folder that several computers share is not covered.
