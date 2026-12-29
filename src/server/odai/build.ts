/**
 * お題の選別。data/build/raw-graph.json → src/server/odai/data/{graph.json.gz, matches.json}
 *
 *   npx tsx src/server/odai/build.ts
 *
 * スタートと二人のゴールの組を大量に作り、次をすべて満たすものだけを採用する。
 *   1. スタートから両ゴールまでの最短手数が同じ
 *   2. ゴールへの「入口」（リンク元の記事数）が二人とも十分あり、差が RATIO 倍以内
 *   3. 模擬対戦で先手勝率が 45〜55%、時間切れがほとんど無い
 *   4. 決着までの手数が、その難易度の範囲に収まる
 */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { distancesTo, makeRng, reverse, simulate } from './simulate';
import type { Level, PackedMatch } from './index';

interface Raw { collectedAt: string; titles: string[]; genre: string[]; out: number[][] }
const raw = JSON.parse(fs.readFileSync(path.resolve('data/build/raw-graph.json'), 'utf8')) as Raw;
const OUT = path.resolve('src/server/odai/data');

const inn = reverse(raw.out);
const fame = inn.map((x) => x.length);
const rng = makeRng(20261230);
const dists = new Map<number, Uint8Array>();
const dist = (g: number) => {
  let d = dists.get(g);
  if (!d) dists.set(g, (d = distancesTo(g, inn)));
  return d;
};

interface Rule { count: number; steps: number[]; entrances: [number, number]; moves: [number, number]; stuck: number; perGoal: number }
const RATIO = 1.4;
const P1_RANGE: [number, number] = [0.45, 0.55];
/** 難易度ごとの条件。entrances はゴールへの入口の数の範囲 */
const RULES: Record<Level, Rule> = {
  near: { count: 300, steps: [2], entrances: [80, 1500], moves: [2, 3], stuck: 0, perGoal: 8 },
  easy: { count: 500, steps: [2], entrances: [50, 1500], moves: [4, 6], stuck: 0.01, perGoal: 8 },
  medium: { count: 500, steps: [2, 3], entrances: [30, 200], moves: [7, 9], stuck: 0.03, perGoal: 8 },
  hard: { count: 400, steps: [3], entrances: [20, 120], moves: [10, 13], stuck: 0.06, perGoal: 8 },
};

const known = raw.titles.map((_, i) => i).filter((i) => raw.genre[i]);
const starts = known.filter((i) => raw.out[i].length >= 40);
const pick = (a: number[]) => a[Math.floor(rng() * a.length)];

function build(level: Level): PackedMatch[] {
  const rule = RULES[level];
  const goals = known.filter((g) => fame[g] >= rule.entrances[0] && fame[g] <= rule.entrances[1]);
  const used = new Map<number, number>();
  const seen = new Set<string>();
  const found: PackedMatch[] = [];
  const t0 = Date.now();
  let tried = 0;
  while (found.length < rule.count && Date.now() - t0 < 90_000) {
    const [s, a, b] = [pick(starts), pick(goals), pick(goals)];
    if (s === a || s === b || a === b) continue;
    if ((used.get(a) ?? 0) >= rule.perGoal || (used.get(b) ?? 0) >= rule.perGoal) continue;
    if (Math.max(fame[a], fame[b]) > RATIO * Math.min(fame[a], fame[b])) continue;
    const [da, db] = [dist(a), dist(b)];
    // 片方のゴールがもう片方の隣だと、相手を助けるだけの試合になる
    if (da[s] !== db[s] || !rule.steps.includes(da[s]) || da[b] < 2 || db[a] < 2) continue;
    const key = `${s}/${Math.min(a, b)}/${Math.max(a, b)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tried++;
    // まず少ない試合数でふるいにかけ、残ったものだけ本番の試合数で測る
    const inRange = (r: { p1: number; moves: number; stuck: number }, slack: number) =>
      r.p1 >= P1_RANGE[0] - slack && r.p1 <= P1_RANGE[1] + slack &&
      r.moves >= rule.moves[0] && r.moves <= rule.moves[1] && r.stuck <= rule.stuck + slack / 2;
    if (!inRange(simulate(raw, fame, s, [a, b], [da, db], 80, rng), 0.08)) continue;
    const r = simulate(raw, fame, s, [a, b], [da, db], 1000, rng);
    if (!inRange(r, 0)) continue;
    used.set(a, (used.get(a) ?? 0) + 1);
    used.set(b, (used.get(b) ?? 0) + 1);
    found.push([s, a, b, da[s], Math.round(r.p1 * 100), r.moves]);
  }
  const goalsUsed = used.size;
  console.log(`[build] ${level}: ${found.length}組（候補${tried} / ゴール${goalsUsed}種 / ${((Date.now() - t0) / 1000).toFixed(0)}秒）`);
  if (found.length < rule.count / 2) throw new Error(`${level} のお題が足りません（${found.length}/${rule.count}）`);
  return found;
}

const levels = { near: build('near'), easy: build('easy'), medium: build('medium'), hard: build('hard') };
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'graph.json.gz'), gzipSync(JSON.stringify({ titles: raw.titles, out: raw.out }), { level: 9 }));
fs.writeFileSync(path.join(OUT, 'matches.json'), JSON.stringify({
  builtAt: new Date().toISOString(),
  collectedAt: raw.collectedAt,
  genres: Object.fromEntries(known.map((i) => [i, raw.genre[i]])),
  levels,
}));
