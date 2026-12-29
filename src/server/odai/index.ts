/**
 * お題の出題とヒント。データは build.ts が作った2ファイルだけで完結し、DBは使わない。
 *   data/graph.json.gz   記事どうしのリンク網（ヒント用）
 *   data/matches.json    模擬対戦で確認済みのお題
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { getArticle, getBacklinks, getLinks } from '../wiki-api';
import { reverse } from './simulate';

export const LEVELS = ['near', 'easy', 'medium', 'hard'] as const;
export type Level = (typeof LEVELS)[number];

/** [スタート, P1ゴール, P2ゴール, 最短手数, 先手勝率%, 決着までの手数(中央値)]（記事は番号） */
export type PackedMatch = [number, number, number, number, number, number];

interface MatchFile { builtAt: string; collectedAt: string; genres: Record<string, string>; levels: Record<Level, PackedMatch[]> }

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const graph = JSON.parse(gunzipSync(fs.readFileSync(path.join(DATA_DIR, 'graph.json.gz'))).toString('utf8')) as {
  titles: string[];
  out: number[][];
};
const file = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'matches.json'), 'utf8')) as MatchFile;
const idOf = new Map(graph.titles.map((t, i) => [t, i]));
const inn = reverse(graph.out);

export interface Match {
  a: string;
  b: string;
  start: string;
  difficulty: Level;
  /** スタートから各ゴールまでの最短手数（両者同じ） */
  steps: number;
  /** 模擬対戦での先手勝率(%) と決着までの手数 */
  p1WinRate: number;
  typicalMoves: number;
}

function unpack(level: Level, m: PackedMatch): Match {
  return {
    start: graph.titles[m[0]], a: graph.titles[m[1]], b: graph.titles[m[2]],
    difficulty: level, steps: m[3], p1WinRate: m[4], typicalMoves: m[5],
  };
}

/** 最近出したお題とゴールは避けて1つ選ぶ。a を指定するとそれを P1 のゴールにする */
export function drawMatch(level: Level, opts: { a?: string; avoid?: string[] } = {}): Match | undefined {
  let list = file.levels[level];
  if (opts.a !== undefined) {
    const id = idOf.get(opts.a);
    list = list.filter((m) => m[1] === id);
  }
  const avoid = new Set((opts.avoid ?? []).map((t) => idOf.get(t)));
  const fresh = list.filter((m) => !avoid.has(m[1]) && !avoid.has(m[2]));
  const from = fresh.length ? fresh : list;
  return from.length ? unpack(level, from[Math.floor(Math.random() * from.length)]) : undefined;
}

export interface HintLink {
  title: string;
  /** 記事内での表記ゆれ（リダイレクト名）。画面側がリンクを探すのに使う */
  names: string[];
  /** このリンクを踏んだあと、ゴールまであと何手か（0 = ゴールそのもの） */
  left: number;
}
export interface Hint {
  links: HintLink[];
  /** ゴールへ直接リンクしている代表的な記事 */
  gateways: string[];
}

/** seeds（=ゴールの1手前）を1として、各記事からゴールまでの手数を求める */
function distancesFromSeeds(goal: number | undefined, seeds: number[]): Uint8Array {
  const dist = new Uint8Array(graph.titles.length).fill(255);
  for (const s of seeds) dist[s] = 1;
  if (goal !== undefined) dist[goal] = 0;
  let frontier = seeds;
  for (let d = 2; frontier.length && d < 12; d++) {
    const next: number[] = [];
    for (const v of frontier) for (const u of inn[v]) if (dist[u] === 255) { dist[u] = d; next.push(u); }
    frontier = next;
  }
  return dist;
}

interface Reach {
  title: string;
  id: number | undefined;
  /** ゴールの1手前の記事（番号） */
  seeds: number[];
  dist: Uint8Array;
  /** その記事からゴールまでの最短手数。リンク網の外で分からなければ 255 */
  left: (title: string) => number;
}

/** 手元のリンク網と、いまのWikipediaの被リンクを合わせて、ゴールまでの遠さを調べる */
async function reachOf(goalRaw: string): Promise<Reach> {
  const known = idOf.has(goalRaw);
  const title = known ? goalRaw : (await getArticle(goalRaw)).title;
  const id = idOf.get(title);
  const back = new Set(await getBacklinks(title).catch(() => [] as string[]));
  const seedSet = new Set<number>(id === undefined ? [] : inn[id]);
  for (const t of back) {
    const i = idOf.get(t);
    if (i !== undefined && i !== id) seedSet.add(i);
  }
  const seeds = [...seedSet];
  const dist = distancesFromSeeds(id, seeds);
  const left = (t: string) => {
    if (t === title) return 0;
    const i = idOf.get(t);
    if (i !== undefined && dist[i] !== 255) return dist[i];
    return back.has(t) ? 1 : 255;
  };
  return { title, id, seeds, dist, left };
}

export async function getHint(fromRaw: string, goalRaw: string): Promise<Hint> {
  const [from, goal, reach] = await Promise.all([getArticle(fromRaw), getArticle(goalRaw), reachOf(goalRaw)]);
  const { seeds, left } = reach;
  // 長い記事のリンクは途中で打ち切られ、問い合わせ自体が失敗することもあるので、手元のリンク網でも補う
  const fromId = idOf.get(from.title);
  const links = new Set(await getLinks(from.title).catch(() => [] as string[]));
  if (fromId !== undefined) for (const i of graph.out[fromId]) links.add(graph.titles[i]);
  if (left(from.title) === 1) links.add(goal.title);
  const fame = (t: string) => { const i = idOf.get(t); return i === undefined ? 0 : inn[i].length; };

  const best = [...links].filter((t) => t !== from.title)
    .map((title) => ({ title, left: left(title) }))
    .filter((l) => l.left < 255)
    .sort((x, y) => x.left - y.left || fame(y.title) - fame(x.title));
  const top = best.filter((l) => l.left === best[0].left).slice(0, 8);
  const named = await Promise.all(top.map(async (l): Promise<HintLink> => {
    const info = l.left === 0 ? goal : await getArticle(l.title).catch(() => null);
    return { ...l, names: [l.title, ...(info?.aliases ?? [])] };
  }));
  const gateways = [...seeds].sort((x, y) => inn[y].length - inn[x].length).slice(0, 12).map((i) => graph.titles[i]);
  return { links: named, gateways };
}

/** お題データ一覧ページ用の集計 */
export function getOverview() {
  const uses = new Map<number, Record<Level, number>>();
  const levels = LEVELS.map((level) => {
    const list = file.levels[level];
    for (const m of list) for (const g of [m[1], m[2]]) {
      let u = uses.get(g);
      if (!u) uses.set(g, (u = { near: 0, easy: 0, medium: 0, hard: 0 }));
      u[level]++;
    }
    const mean = (k: number) => list.reduce((s, m) => s + m[k], 0) / Math.max(1, list.length);
    return { level, count: list.length, p1WinRate: Math.round(mean(4)), typicalMoves: Math.round(mean(5)) };
  });
  const goals = [...uses].map(([i, u]) => ({
    title: graph.titles[i], genre: file.genres[i] ?? '', entrances: inn[i].length, uses: u,
  })).sort((x, y) => y.entrances - x.entrances);
  return {
    builtAt: file.builtAt, collectedAt: file.collectedAt, articles: graph.titles.length,
    links: graph.out.reduce((s, o) => s + o.length, 0), levels, goals,
  };
}

export function listMatches(level: Level, title?: string, limit = 60): Match[] {
  const id = title === undefined ? undefined : idOf.get(title);
  if (title !== undefined && id === undefined) return [];
  return file.levels[level].filter((m) => id === undefined || m[1] === id || m[2] === id)
    .slice(0, limit).map((m) => unpack(level, m));
}

const startIds = [...new Set(LEVELS.flatMap((l) => file.levels[l].map((m) => m[0])))];

/** 自由入力のゴール用: 両者からの距離がなるべく同じになるスタート記事を選ぶ */
export async function pickStart(aRaw: string, bRaw: string): Promise<string | undefined> {
  const [a, b] = await Promise.all([reachOf(aRaw), reachOf(bRaw)]);
  const ok = startIds.filter((s) => s !== a.id && s !== b.id && a.dist[s] !== 255 && b.dist[s] !== 255);
  if (!ok.length) return undefined;
  // 差が小さいものを優先し、同じ差なら3手前後を選ぶ
  const cost = (s: number) => Math.abs(a.dist[s] - b.dist[s]) * 10 + Math.abs(Math.max(a.dist[s], b.dist[s]) - 3)
    + (Math.min(a.dist[s], b.dist[s]) < 2 ? 5 : 0);
  const min = Math.min(...ok.map(cost));
  const best = ok.filter((s) => cost(s) === min);
  return graph.titles[best[Math.floor(Math.random() * best.length)]];
}

/** from から goal までの最短ルートの一例（なるべく有名な記事を通る）。結果画面の「こんな道もあった」用 */
export function getRoute(from: string, goal: string): string[] | null {
  const f = idOf.get(from);
  const g = idOf.get(goal);
  if (f === undefined || g === undefined) return null;
  const dist = distancesFromSeeds(g, inn[g]);
  if (dist[f] === 255) return null;
  const path = [f];
  while (path[path.length - 1] !== g) {
    const cur = path[path.length - 1];
    const next = graph.out[cur].filter((n) => dist[n] === dist[cur] - 1);
    path.push(next.reduce((x, y) => (inn[y].length > inn[x].length ? y : x)));
  }
  return path.map((i) => graph.titles[i]);
}

/** 通ったページそれぞれについて [P1のゴール, P2のゴール] までの最短手数を返す。分からなければ null */
export async function traceMatch(pages: string[], goals: [string, string]): Promise<Array<[number | null, number | null]>> {
  const reach = await Promise.all(goals.map(reachOf));
  const names = new Map<string, string>();
  const outside: string[] = [];
  for (const p of new Set(pages)) {
    if (idOf.has(p)) names.set(p, p);
    else outside.push(p);
  }
  // リンク網の外のページだけ問い合わせる。長い試合でも通信が増えすぎないよう上限を設ける
  const links = new Map<string, string[]>();
  const queue = outside.slice(0, 40);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let p = queue.shift(); p !== undefined; p = queue.shift()) {
      const name = await getArticle(p).then((a) => a.title, () => p as string);
      names.set(p, name);
      if (!idOf.has(name)) links.set(name, await getLinks(name).catch(() => []));
    }
  }));
  const rows = pages.map((p) => {
    const name = names.get(p) ?? p;
    return reach.map((r) => Math.min(r.left(name), ...(links.get(name) ?? []).map((l) => r.left(l) + 1), 255));
  });
  // 実際に踏めた移動は「1手で行ける」証拠なので、次のページの手数+1を超えないようにそろえる
  for (let i = rows.length - 2; i >= 0; i--) {
    for (const k of [0, 1]) rows[i][k] = Math.min(rows[i][k], rows[i + 1][k] + 1);
  }
  return rows.map(([a, b]) => [a < 255 ? a : null, b < 255 ? b : null]);
}
