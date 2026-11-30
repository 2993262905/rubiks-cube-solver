// Kociemba two-phase Rubik's Cube solver, written from scratch for make.fun's
// "Build the best Rubik's Cube solver, 29 November 2026" bounty.
// Node 22 runs this file directly (type stripping; erasable syntax only).
// Interface (kit RULES.txt): reads /input/<id>/cube.txt (54-letter facelet
// string, Kociemba order U,R,F,D,L,B), writes /output/<id>/solution.txt with
// moves separated by whitespace, half-turn metric. One run answers all 10
// instances, deterministic: every search decision is a fixed node budget,
// never the clock.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
const FACES = 'URFDLB';

// The six face turns as cubie permutations and orientation deltas (the
// kit's published move definitions: generator/subject/cube.mjs, BASIC).
// cp/co: 8 corners, ep/eo: 12 edges. new[x] = old[m[x]].
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

const f = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

type CubeT = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCube(): CubeT {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

function cloneCube(c: CubeT): CubeT {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Facelet string -> cubie cube (Kociemba's conversion), or null if invalid.
function fromFacelets(s: string): CubeT | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// Cubie cube -> facelet string (for testing round-trips).
function toFacelets(c: CubeT): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

function isSolved(c: CubeT): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Apply move number m (face*3 + power; power 0 quarter, 1 half, 2 counter).
function applyMove(c: CubeT, m: number): void {
  const face = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const cp = new Array<number>(8);
    const co = new Array<number>(8);
    for (let to = 0; to < 8; to++) {
      const from = face.cp[to];
      cp[to] = c.cp[from];
      co[to] = (c.co[from] + face.co[to]) % 3;
    }
    c.cp = cp;
    c.co = co;
    const ep = new Array<number>(12);
    const eo = new Array<number>(12);
    for (let to = 0; to < 12; to++) {
      const from = face.ep[to];
      ep[to] = c.ep[from];
      eo[to] = (c.eo[from] + face.eo[to]) % 2;
    }
    c.ep = ep;
    c.eo = eo;
  }
}

function applyMoves(c: CubeT, moves: number[]): void {
  for (const m of moves) applyMove(c, m);
}

function inverseCube(c: CubeT): CubeT {
  const r = solvedCube();
  for (let i = 0; i < 8; i++) {
    r.cp[c.cp[i]] = i;
    r.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    r.ep[c.ep[i]] = i;
    r.eo[c.ep[i]] = c.eo[i];
  }
  return r;
}

const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const invertMove = (m: number): number => (m / 3 | 0) * 3 + (m % 3 === 1 ? 1 : 2 - (m % 3));

// Merge adjacent same-face moves (U U -> U2, U U' -> cancel, ...). Shortens only.
function cleanup(moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const last = out.length - 1;
    if (last >= 0 && (out[last] / 3 | 0) === (m / 3 | 0)) {
      const a = out[last] % 3;
      const b = m % 3;
      const sum = (a + 1 + (b + 1)) % 4; // quarter-turns added, mod 4
      if (sum === 0) out.pop();
      else out[last] = (m / 3 | 0) * 3 + (sum - 1);
    } else {
      out.push(m);
    }
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];

function cnk(n: number, k: number): number {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; }
  return s;
}

function twistOf(co: number[]): number {
  let r = 0;
  for (let i = 0; i < 7; i++) r += co[i] * (3 ** (6 - i));
  return r;
}

function flipOf(eo: number[]): number {
  let r = 0;
  for (let i = 0; i < 11; i++) r += eo[i] * (2 ** (10 - i));
  return r;
}

// UDSlice coordinate: colex index of the positions of the 8 UD edges
// (ep values 0..7) -> 0..494; the solved cube is 0.
function sliceOf(ep: number[]): number {
  let r = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] < 8) {
      r += cnk(i, k + 1);
      k++;
    }
  }
  return r;
}

function permIndex(p: number[]): number {
  const n = p.length;
  let r = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    r += smaller * FACT[n - 1 - i];
  }
  return r;
}

function twistToCo(t: number, co: number[]): void {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
}

function flipToEo(fl: number, eo: number[]): void {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = fl % 2;
    sum += eo[i];
    fl = (fl / 2) | 0;
  }
  eo[11] = sum % 2;
}

function sliceToEp(sl: number, ep: number[]): void {
  // Decode: which 8 of 12 positions hold UD edges; the rest hold middle edges in order.
  const isUD = new Array<boolean>(12).fill(false);
  let k = 8;
  let rest = sl;
  for (let i = 11; i >= 0 && k > 0; i--) {
    if (rest >= cnk(i, k)) {
      rest -= cnk(i, k);
      isUD[i] = true;
      k--;
    }
  }
  let u = 0;
  let m = 8;
  for (let i = 0; i < 12; i++) ep[i] = isUD[i] ? u++ : m++;
}

function permToArr(idx: number, n: number, out: number[]): void {
  const avail = new Array<number>(n);
  for (let i = 0; i < n; i++) avail[i] = i;
  let r = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (r / f) | 0;
    r -= q * f;
    out[i] = avail[q];
    avail.splice(q, 1);
  }
}

// ---------------------------------------------------------------- move tables
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_CP = 40320;
const N_EP = 40320;
const N_MP = 24;
// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2 (as 18-move numbers).
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

let twistMove: Uint16Array;
let flipMove: Uint16Array;
let sliceMove: Uint16Array;
let cpMove: Uint16Array;
let epMove: Uint16Array;
let mpMove: Uint8Array;

function buildMoveTables(): void {
  twistMove = new Uint16Array(N_TWIST * 18);
  flipMove = new Uint16Array(N_FLIP * 18);
  sliceMove = new Uint16Array(N_SLICE * 18);
  cpMove = new Uint16Array(N_CP * 10);
  epMove = new Uint16Array(N_EP * 10);
  mpMove = new Uint8Array(N_MP * 10);
  const co = new Array<number>(8);
  const co2 = new Array<number>(8);
  const eo = new Array<number>(12);
  const eo2 = new Array<number>(12);
  const ep = new Array<number>(12);
  const ep2 = new Array<number>(12);
  const p8 = new Array<number>(8);
  const p8b = new Array<number>(8);
  const p4 = new Array<number>(4);
  const p4b = new Array<number>(4);
  const e12 = new Array<number>(12);
  const e12b = new Array<number>(12);

  for (let t = 0; t < N_TWIST; t++) {
    twistToCo(t, co);
    for (let m = 0; m < 18; m++) {
      const face = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      for (let i = 0; i < 8; i++) co2[i] = co[i];
      for (let k = 0; k < times; k++) {
        const tmp = co2.slice();
        for (let to = 0; to < 8; to++) co2[to] = (tmp[face.cp[to]] + face.co[to]) % 3;
      }
      twistMove[t * 18 + m] = twistOf(co2);
    }
  }
  for (let fl = 0; fl < N_FLIP; fl++) {
    flipToEo(fl, eo);
    for (let m = 0; m < 18; m++) {
      const face = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      for (let i = 0; i < 12; i++) eo2[i] = eo[i];
      for (let k = 0; k < times; k++) {
        const tmp = eo2.slice();
        for (let to = 0; to < 12; to++) eo2[to] = (tmp[face.ep[to]] + face.eo[to]) % 2;
      }
      flipMove[fl * 18 + m] = flipOf(eo2);
    }
  }
  for (let sl = 0; sl < N_SLICE; sl++) {
    sliceToEp(sl, ep);
    for (let m = 0; m < 18; m++) {
      const face = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      for (let i = 0; i < 12; i++) ep2[i] = ep[i];
      for (let k = 0; k < times; k++) {
        const tmp = ep2.slice();
        for (let to = 0; to < 12; to++) ep2[to] = tmp[face.ep[to]];
      }
      sliceMove[sl * 18 + m] = sliceOf(ep2);
    }
  }
  // Phase-2 move tables: cp over 8 corners, ep over the 8 UD edges, mp over 4 middle edges.
  for (let i = 0; i < N_CP; i++) {
    permToArr(i, 8, p8);
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j];
      const face = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      for (let k = 0; k < 8; k++) p8b[k] = p8[k];
      for (let k = 0; k < times; k++) {
        const tmp = p8b.slice();
        for (let to = 0; to < 8; to++) p8b[to] = tmp[face.cp[to]];
      }
      cpMove[i * 10 + j] = permIndex(p8b);
    }
  }
  for (let i = 0; i < N_EP; i++) {
    permToArr(i, 8, p8);
    // Full 12-edge array: decoded UD order at 0..7, middle edges in order at 8..11.
    for (let k = 0; k < 8; k++) e12[k] = p8[k];
    for (let k = 8; k < 12; k++) e12[k] = k;
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j];
      const face = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      for (let k = 0; k < 12; k++) e12b[k] = e12[k];
      for (let k = 0; k < times; k++) {
        const tmp = e12b.slice();
        for (let to = 0; to < 12; to++) e12b[to] = tmp[face.ep[to]];
      }
      epMove[i * 10 + j] = permIndex(e12b.slice(0, 8));
    }
  }
  for (let i = 0; i < N_MP; i++) {
    permToArr(i, 4, p4);
    for (let k = 0; k < 8; k++) e12[k] = k;
    for (let k = 0; k < 4; k++) e12[8 + k] = p4[k] + 8;
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j];
      const face = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      for (let k = 0; k < 12; k++) e12b[k] = e12[k];
      for (let k = 0; k < times; k++) {
        const tmp = e12b.slice();
        for (let to = 0; to < 12; to++) e12b[to] = tmp[face.ep[to]];
      }
      mpMove[i * 10 + j] = permIndex(e12b.slice(8, 12).map((v) => v - 8));
    }
  }
}

// ---------------------------------------------------------------- pruning tables
let twistP: Int8Array;
let flipP: Int8Array;
let sliceP: Int8Array;
let cpP: Int8Array;
let epP: Int8Array;
let mpP: Int8Array;
// Pair tables (much stronger heuristics than the single coordinates):
// sliceFlip[flip * 495 + slice], sliceTwist[twist * 495 + slice],
// cpMp[cp * 24 + mp], epMp[ep * 24 + mp].
let sliceFlip: Uint8Array;
let sliceTwist: Uint8Array;
let cpMp: Uint8Array;
let epMp: Uint8Array;

// BFS over a pair coordinate (a, b) with combined index a * nb + b.
// moveTableA/B are indexed [state * stride + move]; moves lists the move indices.
function bfsPair(na: number, nb: number, moves: number[], tableA: Uint16Array | Uint8Array, strideA: number, tableB: Uint16Array | Uint8Array, strideB: number): Uint8Array {
  const size = na * nb;
  const dist = new Uint8Array(size).fill(255);
  dist[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = dist[i] + 1;
    const a = (i / nb) | 0;
    const b = i % nb;
    const baseA = a * strideA;
    const baseB = b * strideB;
    for (let k = 0; k < moves.length; k++) {
      const m = moves[k];
      const j = tableA[baseA + m] * nb + tableB[baseB + m];
      if (dist[j] === 255) {
        dist[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return dist;
}

function bfsPrune(size: number, moves: number[], moveTable: Uint16Array | Uint8Array, stride: number): Int8Array {
  const dist = new Int8Array(size).fill(-1);
  dist[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s] + 1;
    for (let j = 0; j < moves.length; j++) {
      const ns = moveTable[s * stride + moves[j]];
      if (dist[ns] < 0) {
        dist[ns] = d;
        queue[tail++] = ns;
      }
    }
  }
  return dist;
}

function buildPruneTables(): void {
  const all18 = new Array<number>(18);
  for (let i = 0; i < 18; i++) all18[i] = i;
  const all10 = new Array<number>(10);
  for (let i = 0; i < 10; i++) all10[i] = i;
  twistP = bfsPrune(N_TWIST, all18, twistMove, 18);
  flipP = bfsPrune(N_FLIP, all18, flipMove, 18);
  sliceP = bfsPrune(N_SLICE, all18, sliceMove, 18);
  cpP = bfsPrune(N_CP, all10, cpMove, 10);
  epP = bfsPrune(N_EP, all10, epMove, 10);
  mpP = bfsPrune(N_MP, all10, mpMove, 10);
  sliceFlip = bfsPair(N_FLIP, N_SLICE, all18, flipMove, 18, sliceMove, 18);
  sliceTwist = bfsPair(N_TWIST, N_SLICE, all18, twistMove, 18, sliceMove, 18);
  cpMp = bfsPair(N_CP, N_MP, all10, cpMove, 10, mpMove, 10);
  epMp = bfsPair(N_EP, N_MP, all10, epMove, 10, mpMove, 10);
}

// Phase-1 distance lower bound: the (flip, slice) and (twist, slice) pair depths.
function dist1(tw: number, fl: number, sl: number): number {
  const a = sliceFlip[fl * N_SLICE + sl];
  const b = sliceTwist[tw * N_SLICE + sl];
  return a > b ? a : b;
}

// Phase-2 distance lower bound: the (cp, mp) and (ep, mp) pair depths.
function dist2(cp: number, ep: number, mp: number): number {
  const a = cpMp[cp * N_MP + mp];
  const b = epMp[ep * N_MP + mp];
  return a > b ? a : b;
}

// ---------------------------------------------------------------- search
// Opposite faces: U<->D (0,3), R<->L (1,4), F<->B (2,5).
const OPP = [3, 4, 5, 0, 1, 2];

type Budget = { limit: number; used: number };

type EndState = { cp: number; ep: number; mp: number; h2: number; path: number[] };

let phase2Nodes = 0;

// Phase-2 IDA*: solve (cp, ep, mp) with at most maxDepth moves; returns moves or null.
function searchPhase2(cp0: number, ep0: number, mp0: number, maxDepth: number, budget: Budget, path: number[]): number[] | null {
  const h0 = dist2(cp0, ep0, mp0);
  if (h0 > maxDepth) return null;
  let found: number[] | null = null;
  const dfs = (cp: number, ep: number, mp: number, depth: number, d: number, prevFace: number): boolean => {
    if (found) return true;
    if (++phase2Nodes > budget.limit) return false;
    if (cp === 0 && ep === 0 && mp === 0) {
      found = path.slice();
      return true;
    }
    if (depth === d) return false;
    const h = dist2(cp, ep, mp);
    if (depth + h > d) return false;
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j];
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevFace >= 0 && OPP[prevFace] === face && face < prevFace) continue;
      path.push(m);
      if (dfs(cpMove[cp * 10 + j], epMove[ep * 10 + j], mpMove[mp * 10 + j], depth + 1, d, face)) return true;
      path.pop();
      if (phase2Nodes > budget.limit) return false;
    }
    return false;
  };
  for (let d = h0; d <= maxDepth; d++) {
    if (dfs(cp0, ep0, mp0, 0, d, -1)) break;
    if (phase2Nodes > budget.limit) break;
  }
  return found;
}

// Two-phase solve of one cube (one view). Returns the shortest solution found
// within the node budget, or null. maxLen caps accepted solutions.
function twoPhase(cube: CubeT, budget: Budget, maxLen: number): number[] | null {
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  let best: number[] | null = null;
  let bestLen = maxLen + 1;
  const path: number[] = [];
  const ends: EndState[] = [];

  // Phase-1 DFS needs cp/ep/mp tracked through 18-move tables; those tables
  // only exist for phase-2 moves, so track the full cube instead.
  const cubePath: CubeT = cloneCube(cube);
  const dfs1b = (tw: number, fl: number, sl: number, depth: number, d1: number, prevFace: number): void => {
    if (budget.used >= budget.limit) return;
    budget.used++;
    if (ends.length >= 200) return;
    if (depth === d1) {
      if (tw === 0 && fl === 0 && sl === 0) {
        const cp = permIndex(cubePath.cp);
        const ep = permIndex(cubePath.ep.slice(0, 8));
        const mp = permIndex(cubePath.ep.slice(8, 12).map((v) => v - 8));
        const h2 = dist2(cp, ep, mp);
        if (d1 + h2 < bestLen) ends.push({ cp, ep, mp, h2, path: path.slice() });
      }
      return;
    }
    const h = dist1(tw, fl, sl);
    if (depth + h > d1) return;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevFace >= 0 && OPP[prevFace] === face && face < prevFace) continue;
      path.push(m);
      applyMove(cubePath, m);
      dfs1b(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], depth + 1, d1, face);
      applyMove(cubePath, invertMove(m));
      path.pop();
      if (budget.used >= budget.limit) return;
    }
  };

  const h1 = dist1(tw0, fl0, sl0);
  for (let d1 = h1; d1 <= 12; d1++) {
    if (budget.used >= budget.limit) break;
    if (d1 + 0 >= bestLen) break;
    ends.length = 0;
    dfs1b(tw0, fl0, sl0, 0, d1, -1);
    if (ends.length === 0) continue;
    ends.sort((a, b) => a.h2 - b.h2);
    for (const e of ends) {
      if (budget.used >= budget.limit) break;
      const maxD2 = bestLen - 1 - d1;
      if (maxD2 < e.h2) continue;
      phase2Nodes = 0;
      const sub: Budget = { limit: Math.min(budget.limit - budget.used, 100000), used: 0 };
      const sol2 = searchPhase2(e.cp, e.ep, e.mp, maxD2, sub, []);
      budget.used += phase2Nodes;
      if (sol2) {
        const total = cleanup(e.path.concat(sol2));
        if (total.length < bestLen) {
          best = total;
          bestLen = total.length;
        }
      }
    }
    if (bestLen <= d1 + 1) break;
  }
  return best;
}

// ---------------------------------------------------------------- multi-view
// Face relabellings (rotations): new letter = RELABEL[old letter index].
const RELABELS: number[][] = [
  [0, 1, 2, 3, 4, 5], // identity: U/D axis
  [5, 1, 0, 2, 4, 3], // x-rotation: F/B axis as U/D
  [1, 3, 2, 4, 0, 5], // z-rotation: L/R axis as U/D
];
const RELABELS_INV: number[][] = RELABELS.map((r) => {
  const inv = new Array<number>(6);
  for (let i = 0; i < 6; i++) inv[r[i]] = i;
  return inv;
});

function relabelFacelets(s: string, rel: number[]): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[i] = FACES[rel[FACES.indexOf(s[i])]];
  return out.join('');
}

function mapMovesBack(moves: number[], invRel: number[]): number[] {
  return moves.map((m) => invRel[(m / 3) | 0] * 3 + (m % 3));
}

// Solve one cube from every view (3 axes x normal/inverse), sharing one node
// budget; returns the shortest solution found.
function solveCube(cube: CubeT, budget: Budget): number[] | null {
  let best: number[] | null = null;
  let bestLen = 25;
  const views: { c: CubeT; inv: boolean; relIdx: number }[] = [];
  for (let r = 0; r < 3; r++) {
    const s = relabelFacelets(toFacelets(cube), RELABELS[r]);
    const rc = fromFacelets(s);
    if (!rc) continue;
    views.push({ c: rc, inv: false, relIdx: r });
    views.push({ c: inverseCube(rc), inv: true, relIdx: r });
  }
  // View order: identity, identity-inverse, then rotations. Each view gets a
  // slice of the remaining budget; stop early once the answer is short.
  for (let v = 0; v < views.length; v++) {
    if (budget.used >= budget.limit) break;
    if (bestLen <= 18) break;
    const remain = budget.limit - budget.used;
    const share = v === 0 ? Math.floor(remain * 0.45) : Math.floor(remain / (views.length - v));
    const sub: Budget = { limit: share, used: 0 };
    const sol = twoPhase(views[v].c, sub, bestLen - 1);
    budget.used += sub.used;
    if (!sol) continue;
    let mapped: number[];
    if (views[v].inv) {
      mapped = sol.map(invertMove).reverse();
    } else {
      mapped = sol;
    }
    mapped = mapMovesBack(mapped, RELABELS_INV[views[v].relIdx]);
    mapped = cleanup(mapped);
    if (mapped.length < bestLen) {
      best = mapped;
      bestLen = mapped.length;
    }
  }
  return best;
}

// ---------------------------------------------------------------- main
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildMoveTables();
buildPruneTables();

const ids = readdirSync(I).sort();
const TOTAL_NODES = 40000000;
const perCube = Math.floor(TOTAL_NODES / ids.length);
for (const id of ids) {
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const budget: Budget = { limit: perCube, used: 0 };
  let sol = solveCube(cube, budget);
  if (sol === null) {
    // Last resort: one more pass on the plain view with whatever is left.
    const b2: Budget = { limit: 1500000, used: 0 };
    sol = twoPhase(cube, b2, 26);
  }
  if (sol === null) throw new Error(`no solution found for ${id}`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), sol.map(moveName).join(' ') + '\n');
}
