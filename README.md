# Rubik's Cube solver

A from-scratch Kociemba two-phase solver in a single TypeScript file (`main.ts`),
written for the make.fun bounty "Build the best Rubik's Cube solver, 29 November 2026".

## Interface

- Run with Node 22+ (`node main.ts`; erasable TypeScript syntax only, no build step).
- Reads `$MAKEFUN_INPUT_DIR` (default `/input`): one `cube.txt` per instance
  (`<id>/cube.txt`, a 54-letter facelet string in Kociemba order U,R,F,D,L,B).
- Writes `$MAKEFUN_OUTPUT_DIR` (default `/output`): one `solution.txt` per
  instance, moves whitespace-separated, half-turn metric.

## Approach

- Cubie model (corner/edge permutation + orientation) with facelet conversion.
- Move tables built at startup: corner twist (2187), edge flip (2048),
  slice (495), corner perm (40320), UD-edge perm (40320), middle-edge perm (24).
- Pruning tables by BFS, including the strong pair tables
  (flip,slice), (twist,slice), (corner perm, middle perm), (edge perm, middle perm).
- Phase-1 IDA* to the `<U, D, R2, F2, L2, B2>` subgroup (depth ≤ 12), then
  phase-2 IDA* (depth ≤ 10) for each phase-1 end, shortest total wins.
- Each cube is solved from 6 views (3 whole-cube axes × normal/inverse),
  mapped back and cleaned up; the shortest solution across views wins.
- Fully deterministic: a fixed node budget (40,000,000 search nodes for the
  whole set), never the clock, so two runs write identical bytes.
- Typical result on the practice set: ~20 moves average, ~23 s for 10 cubes
  on one CPU (limit is 60 s), official local grade 645,931 / 1,000,000
  (house baseline: 564,967).

## License

MIT — see LICENSE.
