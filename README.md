# Diff two texts faster

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/ibnudot/diff-two-texts-faster/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/ibnudot/diff-two-texts-faster/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A drop-in faster replacement for [makefun-diff 1.0.0](https://make.fun/bounty/diff-speed-01-run-20261126) — the line diff from the [Diff two texts faster](https://make.fun/bounty/diff-speed-01-run-20261126) bounty ($100). It returns, for every input `{ old, new }`, exactly the answer makefun-diff 1.0.0 returns, as one JSON string — byte for byte — but about 5× faster than the house baseline.

## How it works

It produces the same edit script makefun-diff's Myers search produces, by the same rule (common prefix, then common suffix, then Myers's greedy search with the deletion preferred on a tie, no move past either text's end). It only reaches that script faster: it anchors the alignment on lines that the script must keep, then runs the exact same Myers search on the small gaps between anchors.

- The texts are scanned once into line offsets and a 32-bit hash per line (no per-line strings, no Map over strings).
- Anchors are lines occurring exactly once in each text (verified by string equality, never by hash alone), whose offset between the texts agrees with their neighbours, whose immediate context did not move (the neighbouring pair is itself an anchor, so a line that merely swapped places with a repeated neighbour is not anchored), and that did not jump further than their own run's length (a moved block is deleted and reinserted, not kept). Where the order flips, the leftmost longest increasing subsequence is kept — the order Myers's tie-break keeps.
- Every gap between anchors is solved by the exact Myers search, so the script is the same one the full search finds.

## Verified identical

- The kit's 4 practice cases: byte-identical to makefun-diff 1.0.0.
- 400 generated large cases (100 fresh seeds × 4 cases, drawn with the kit's own generator): byte-identical on all of them.
- 3,000 random small adversarial cases (tiny alphabet, many ties, swaps and repeats): byte-identical on all of them.

## Speed (this machine, practice set of 4 cases, 5 reps)

| | wall (median) | CPU (median) |
|---|---|---|
| house baseline (makefun-diff 1.0.0) | 1,251 ms | 1,372 ms |
| this entry | 235 ms | 307 ms |
| speedup | **5.3×** | **4.5×** |

Per case: about 32–49 ms against the baseline's 294–352 ms. The entry runs under the same V8 flag as the baseline (`--no-incremental-marking`, set in `main.ts`).

## Files

- `solve.js` — the replacement. Dependency-free ES module; `run(input)` returns makefun-diff 1.0.0's answer for `{ old, new }`.
- `main.ts` — the baseline driver, unchanged: reads `/input/cases.json`, answers each case with `run()`, writes `/output/answers.json`.
- `LICENSE` — MIT.
- `.makefun/owner.json` — the entry owner's wallet.

## Run it

```sh
node main.ts   # with MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR set, or /input and /output
```
