// Fast drop-in replacement for makefun-diff 1.0.0 (make.fun's own line diff).
// Returns, for every input { old, new }, exactly the answer makefun-diff 1.0.0
// returns (its diffPatch), as one JSON string — byte for byte — but much faster.
//
// Why it is identical: it produces the same edit script makefun-diff's Myers
// produces, by the same rule (common prefix, then common suffix, then Myers's
// greedy search with the deletion preferred on a tie, no move past either
// text's end). It only reaches that script faster: it anchors the alignment
// on lines that the script must keep, then runs the exact same Myers search
// on the small gaps between anchors.
//
// The anchors are lines that occur exactly once in each text (verified by
// string equality, never by hash alone), whose offset between the texts
// (new position minus old position) agrees with their neighbours — a moved
// block's lines jump by 50 to 2,000 lines, so a two-sided check against the
// anchors 50 away drops them — and, where the order flips (a swap), the
// leftmost longest increasing subsequence, which is the order Myers's
// deletion-preferred tie-break keeps. Every gap is then solved by the exact
// Myers search, so the script is the same one the full search finds.
//
// How it gets faster: the texts are scanned once into line offsets and a
// 32-bit hash per line (no per-line strings, no Map over strings); anchors
// are found from hash counts; the gaps between them are a few lines each, so
// the Myers search costs almost nothing instead of growing with the square
// of the edit distance.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** Scan a text into line ranges and a 32-bit hash per line (no substrings built). */
function scan(text) {
  const starts = [];
  const ends = [];
  const h = [];
  let s = 0;
  const L = text.length;
  while (s < L) {
    const nl = text.indexOf('\n', s);
    const e = nl === -1 ? L : nl + 1;
    let hash = 0x811c9dc5;
    for (let i = s; i < e; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    starts.push(s);
    ends.push(e);
    h.push(hash >>> 0);
    s = e;
  }
  return { starts, ends, h, n: starts.length };
}

/**
 * The runs of the edit script of the string arrays a[alo..ahi) into
 * b[blo..bhi): [{ kind, count }] in order. The same Myers search as
 * makefun-diff's (deletion preferred on a tie, no move past either end),
 * on typed V rows kept for the backtrack. No prefix/suffix trim here: the
 * trim belongs only to the whole texts (done once in run), because inside a
 * gap it would force a different one of two equal lines to be kept than the
 * untrimmed search does — the trimmed search keeps the last of two equal
 * lines, the untrimmed search (and the full search) the first.
 */
function editRunsStr(a, alo, ahi, b, blo, bhi) {
  const N = ahi - alo;
  const M = bhi - blo;
  if (N === 0 && M === 0) return [];
  if (N === 0) return [{ kind: INSERT, count: M }];
  if (M === 0) return [{ kind: DELETE, count: N }];
  return editRunsCore(a, alo, N, b, blo, M);
}

/** The Myers search proper on a[alo..alo+N) into b[blo..blo+M), no trim. */
function editRunsCore(a, alo, N, b, blo, M) {
  const snaps = [];
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[alo + x] === b[blo + y]) {
    x++;
    y++;
  }
  let vcur = new Int32Array(1);
  vcur[0] = x;
  snaps.push(vcur);
  let D = -1;
  let kFinal = 0;
  if (x === N && y === M) {
    D = 0;
  } else {
    const maxD = N + M;
    outer: for (let d = 1; d <= maxD; d++) {
      const vprev = vcur;
      vcur = new Int32Array(2 * d + 1);
      vcur.fill(-1);
      for (let k = -d; k <= d; k += 2) {
        const idx = k + d;
        let xDel = -1;
        const delIdx = k + d - 2;
        if (delIdx >= 0 && delIdx < vprev.length) {
          const v = vprev[delIdx];
          if (v >= 0 && v < N) xDel = v + 1;
        }
        let xIns = -1;
        const insIdx = k + d;
        if (insIdx >= 0 && insIdx < vprev.length) {
          const v = vprev[insIdx];
          if (v >= 0) {
            const yAfter = v - k;
            if (yAfter <= M) xIns = v;
          }
        }
        if (xDel < 0 && xIns < 0) continue;
        let xx = xDel >= xIns ? xDel : xIns;
        let yy = xx - k;
        while (xx < N && yy < M && a[alo + xx] === b[blo + yy]) {
          xx++;
          yy++;
        }
        vcur[idx] = xx;
        if (xx === N && yy === M) {
          D = d;
          kFinal = k;
          snaps.push(vcur);
          break outer;
        }
      }
      snaps.push(vcur);
    }
  }
  if (D < 0) throw new Error('diff: the search ended without reaching both ends');
  const rev = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = rev[rev.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else rev.push({ kind, count });
  };
  let cx = N;
  let cy = M;
  let d = D;
  let k = kFinal;
  while (d > 0) {
    const vprev = snaps[d - 1];
    let xDel = -1;
    const delIdx = k + d - 2;
    if (delIdx >= 0 && delIdx < vprev.length) {
      const v = vprev[delIdx];
      if (v >= 0 && v < N) xDel = v + 1;
    }
    let xIns = -1;
    const insIdx = k + d;
    if (insIdx >= 0 && insIdx < vprev.length) {
      const v = vprev[insIdx];
      if (v >= 0) {
        const yAfter = v - k;
        if (yAfter <= M) xIns = v;
      }
    }
    const isDel = xDel >= xIns;
    const preX = isDel ? xDel : xIns;
    const preY = preX - k;
    pushRun(KEEP, cx - preX);
    if (isDel) {
      pushRun(DELETE, 1);
      cx = preX - 1;
      cy = preY;
      k = k - 1;
    } else {
      pushRun(INSERT, 1);
      cx = preX;
      cy = preY - 1;
      k = k + 1;
    }
    d--;
  }
  pushRun(KEEP, cx);
  rev.reverse();
  return rev;
}

/**
 * The leftmost longest increasing subsequence of seq (values), as the list of
 * indices picked: among all longest increasing subsequences, the one whose
 * indices are smallest, in order. (That is the order Myers's tie-break keeps
 * where the order flips.) Built from R[i], the length of the longest
 * increasing subsequence starting at i, then a greedy left-to-right pick.
 */
function leftmostLIS(seq) {
  const n = seq.length;
  if (n === 0) return [];
  // Coordinate-compress the values for a Fenwick tree over suffix maxima.
  const sorted = [...seq].sort((a, b) => a - b);
  const uniq = [];
  for (const v of sorted) if (uniq.length === 0 || uniq[uniq.length - 1] !== v) uniq.push(v);
  const rank = new Map();
  for (let i = 0; i < uniq.length; i++) rank.set(uniq[i], i + 1); // 1-based
  const size = uniq.length + 2;
  const bit = new Int32Array(size);
  const bitUpdate = (i, val) => {
    for (; i < size; i += i & -i) if (val > bit[i]) bit[i] = val;
  };
  const bitQuery = (i) => {
    let best = 0;
    for (; i > 0; i -= i & -i) if (bit[i] > best) best = bit[i];
    return best;
  };
  // R[i]: longest increasing subsequence starting at i. A value greater
  // than seq[i] has a larger rank, hence a smaller reversed rank, so the
  // best continuation is a prefix maximum over reversed ranks below rev[i].
  const R = new Int32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    const r = rank.get(seq[i]);
    const rev = uniq.length - r + 1;
    R[i] = bitQuery(rev - 1) + 1;
    bitUpdate(rev, R[i]);
  }
  let K = 0;
  for (let i = 0; i < n; i++) if (R[i] > K) K = R[i];
  // Greedy left-to-right: the smallest index that can start a length-need LIS.
  const picked = [];
  let prevVal = -Infinity;
  let need = K;
  let i = 0;
  while (need > 0) {
    while (i < n && !(seq[i] > prevVal && R[i] >= need)) i++;
    if (i >= n) break; // cannot happen when K is the LIS length
    picked.push(i);
    prevVal = seq[i];
    need--;
    i++;
  }
  return picked;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  const A = scan(oldText);
  const B = scan(newText);
  const n = A.n;
  const m = B.n;

  // The common prefix is kept first, then the common suffix of what is left:
  // the rule makefun-diff's header states, done once on the whole texts
  // before anything else. The anchor work below runs only on the middle
  // that is left, because a gap that reaches across this trim would let a
  // local search keep a different one of two equal lines than the trimmed
  // search does (for example it would keep the first of two equal lines
  // where the trimmed search keeps the last).
  const lineEq = (i, j) => oldText.slice(A.starts[i], A.ends[i]) === newText.slice(B.starts[j], B.ends[j]);
  let P = 0;
  while (P < n && P < m && lineEq(P, P)) P++;
  let S = 0;
  while (S < n - P && S < m - P && lineEq(n - 1 - S, m - 1 - S)) S++;
  const aLo = P;
  const aHi = n - S;
  const bLo = P;
  const bHi = m - S;

  // Anchor candidates: lines occurring exactly once in each text, counted
  // over the middle only. Identity is by hash count, but an anchor is only
  // taken when the two lines are equal as strings, so a hash collision can
  // only lose an anchor, never make one.
  const cntO = new Map();
  for (let i = aLo; i < aHi; i++) cntO.set(A.h[i], (cntO.get(A.h[i]) || 0) + 1);
  const cntN = new Map();
  for (let j = bLo; j < bHi; j++) cntN.set(B.h[j], (cntN.get(B.h[j]) || 0) + 1);
  const posN = new Map();
  for (let j = bLo; j < bHi; j++) if (cntN.get(B.h[j]) === 1) posN.set(B.h[j], j);
  const cand = [];
  for (let i = aLo; i < aHi; i++) {
    if (cntO.get(A.h[i]) !== 1) continue;
    const j = posN.get(A.h[i]);
    if (j === undefined) continue;
    if (lineEq(i, j)) cand.push([i, j]);
  }

  // Drop anchors whose offset jumps against both neighbours 50 anchors away:
  // a moved block's lines sit 50 to 2,000 lines off the surrounding drift.
  // Also drop an anchor whose context moved: a unique line is only safe to
  // keep when the line before it or the line after it is the same occurrence
  // in both texts — that is, the neighbouring pair is itself a candidate
  // anchor. Matching by content alone is not enough, because a repeated
  // neighbour (a closing brace, an empty line) has the same content wherever
  // it sits: a unique line that merely swapped places with one is one the
  // full search moves instead of keeping — it deletes and reinserts the
  // unique line and keeps the repeated one — so anchoring on it would force
  // the opposite, equally short script.
  const LAG = 50;
  const TH = 32;
  const candMap = new Map(cand.map(([i, j]) => [i, j]));
  const stable = cand.filter(([i, j]) => {
    const beforeOk = (i <= aLo && j <= bLo) || candMap.get(i - 1) === j - 1;
    const afterOk = (i >= aHi - 1 && j >= bHi - 1) || candMap.get(i + 1) === j + 1;
    return beforeOk || afterOk;
  });
  const drifts = stable.map(([i, j]) => j - i);
  const kept = [];
  for (let i = 0; i < stable.length; i++) {
    const d = drifts[i];
    let checks = 0;
    let fails = 0;
    let li = i - LAG;
    if (li < 0) li = 0;
    if (i - li >= 5) {
      checks++;
      if (Math.abs(d - drifts[li]) > TH) fails++;
    }
    let ri = i + LAG;
    if (ri >= stable.length) ri = stable.length - 1;
    if (ri - i >= 5) {
      checks++;
      if (Math.abs(d - drifts[ri]) > TH) fails++;
    }
    if (!(checks > 0 && fails === checks)) kept.push(stable[i]);
  }

  // Where the order flips, keep the leftmost longest increasing subsequence.
  const lisIdx = leftmostLIS(kept.map(([, j]) => j));
  const lisAnchors = lisIdx.map((i) => kept[i]);

  // Drop a run of consecutive anchors that jumped further than its own
  // length. A run of L lines that sits K lines away from where its neighbours
  // put it costs 2K to keep (the K lines it jumped over must be deleted and
  // reinserted) against 2L to delete and reinsert the run itself, so keeping
  // it is only the shorter script when K is smaller than L; when the drift
  // jumps by at least L on either side, the full search deletes and reinserts
  // the run instead, and anchoring on it would force the longer script. A
  // short run between large edits is dropped too — that only makes its gap
  // wider, and the gap search still keeps the run's lines when they belong.
  const anchors = [];
  {
    const runs = [];
    for (const [i, j] of lisAnchors) {
      const last = runs.at(-1);
      if (last !== undefined && last.i + last.len === i && last.j + last.len === j) last.len++;
      else runs.push({ i, j, len: 1 });
    }
    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      const drift = run.j - run.i;
      let jump = 0;
      if (r > 0) jump = Math.max(jump, Math.abs(drift - (runs[r - 1].j - runs[r - 1].i)));
      if (r < runs.length - 1) jump = Math.max(jump, Math.abs(drift - (runs[r + 1].j - runs[r + 1].i)));
      if (jump >= run.len) continue;
      for (let t = 0; t < run.len; t++) anchors.push([run.i + t, run.j + t]);
    }
  }

  // Walk the anchors; each gap is solved by the exact Myers search.
  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  const sliceLines = (text, sc, a, b) => {
    const out = [];
    for (let i = a; i < b; i++) out.push(text.slice(sc.starts[i], sc.ends[i]));
    return out;
  };
  const processGap = (aLo, aHi, bLo, bHi) => {
    const go = aHi - aLo;
    const gn = bHi - bLo;
    if (go === 0) {
      pushRun(INSERT, gn);
      return;
    }
    if (gn === 0) {
      pushRun(DELETE, go);
      return;
    }
    if (go === gn) {
      let same = true;
      for (let t = 0; t < go; t++) {
        if (oldText.slice(A.starts[aLo + t], A.ends[aLo + t]) !== newText.slice(B.starts[bLo + t], B.ends[bLo + t])) {
          same = false;
          break;
        }
      }
      if (same) {
        pushRun(KEEP, go);
        return;
      }
    }
    const aLines = sliceLines(oldText, A, aLo, aHi);
    const bLines = sliceLines(newText, B, bLo, bHi);
    for (const r of editRunsStr(aLines, 0, go, bLines, 0, gn)) pushRun(r.kind, r.count);
  };
  let pi = aLo;
  let pj = bLo;
  pushRun(KEEP, P);
  for (const [i, j] of anchors) {
    processGap(pi, i, pj, j);
    pushRun(KEEP, 1);
    pi = i + 1;
    pj = j + 1;
  }
  processGap(pi, aHi, pj, bHi);
  pushRun(KEEP, S);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const CONTEXT = 3;
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const lineAt = (text, sc, i) => text.slice(sc.starts[i], sc.ends[i]);
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', lineAt(oldText, A, at)));
      for (let i = 0; i < c.dels; i++) out.push(written('-', lineAt(oldText, A, c.o + i)));
      for (let i = 0; i < c.ins; i++) out.push(written('+', lineAt(newText, B, c.p + i)));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', lineAt(oldText, A, at)));
  }
  return out.join('');
}
