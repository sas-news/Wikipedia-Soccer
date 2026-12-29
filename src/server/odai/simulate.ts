/**
 * 模擬対戦。お題の「難しさ」と「公平さ」を、実際のルールで何百回も遊ばせて測る。
 *
 * ボットは人間らしく不完全に作ってある:
 *   - ページ内の全リンクは読まない（最大 GLANCE 件だけ目に入る）
 *   - ゴールへのリンクがあっても見落とすことがある
 *   - いつも一番近い道を選べるわけではなく、有名な記事につられる
 */
export interface Graph {
  titles: string[];
  out: number[][];
}

const GLANCE = 30;
const SPOT_GOAL = 0.65;
const GOOD_SENSE = 0.55;
export const MAX_MOVES = 40;

export type Rng = () => number;

/** 再現できるように固定シードで使う乱数 (mulberry32) */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function reverse(out: number[][]): number[][] {
  const inn: number[][] = out.map(() => []);
  out.forEach((ls, s) => { for (const d of ls) inn[d].push(s); });
  return inn;
}

/** 全記事から goal までの最短手数。届かない記事は 255 */
export function distancesTo(goal: number, inn: number[][]): Uint8Array {
  const dist = new Uint8Array(inn.length).fill(255);
  dist[goal] = 0;
  let frontier = [goal];
  for (let d = 1; frontier.length && d < 255; d++) {
    const next: number[] = [];
    for (const v of frontier) for (const u of inn[v]) if (dist[u] === 255) { dist[u] = d; next.push(u); }
    frontier = next;
  }
  return dist;
}

function pickMove(links: number[], dist: Uint8Array, fame: number[], rng: Rng): number {
  const n = Math.min(GLANCE, links.length);
  const sensible = rng() < GOOD_SENSE;
  let best = links[0];
  let bestScore = -Infinity;
  for (let i = 0; i < n; i++) {
    const c = links[Math.floor(rng() * links.length)];
    const pull = Math.log1p(fame[c]) * rng();
    const score = sensible ? -4 * dist[c] + pull : pull;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

export interface SimResult {
  /** 先手(P1)の勝率。決着がつかなかった試合は除く */
  p1: number;
  /** 決着までの総移動数の中央値 */
  moves: number;
  /** MAX_MOVES 以内に決着しなかった割合 */
  stuck: number;
}

export function simulate(
  g: Graph, fame: number[], start: number, goals: [number, number],
  dists: [Uint8Array, Uint8Array], games: number, rng: Rng,
  firstMoves = 1, laterMoves = 2
): SimResult {
  let p1Wins = 0;
  let stuck = 0;
  const lengths: number[] = [];
  for (let k = 0; k < games; k++) {
    let page = start;
    let total = 0;
    let winner = -1;
    for (let turn = 0; winner < 0 && total < MAX_MOVES; turn++) {
      const me = turn % 2;
      let left = turn === 0 ? firstMoves : laterMoves;
      for (;;) {
        // 移動を使い切っていても、ゴールへのリンクだけは踏める
        if (dists[me][page] === 1 && rng() < SPOT_GOAL) { winner = me; total++; break; }
        if (left-- === 0 || g.out[page].length === 0) break;
        page = pickMove(g.out[page], dists[me], fame, rng);
        total++;
        if (page === goals[me]) { winner = me; break; }
      }
      // 相手のゴールの上で手番を終えたらオウンゴール
      if (winner < 0 && page === goals[1 - me]) winner = 1 - me;
    }
    if (winner < 0) { stuck++; continue; }
    if (winner === 0) p1Wins++;
    lengths.push(total);
  }
  lengths.sort((a, b) => a - b);
  return {
    p1: lengths.length ? p1Wins / lengths.length : 0.5,
    moves: lengths[lengths.length >> 1] ?? MAX_MOVES,
    stuck: stuck / games,
  };
}
