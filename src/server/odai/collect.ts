/**
 * リンク網の収集。
 *
 *   npx tsx src/server/odai/collect.ts      → data/build/raw-graph.json
 *
 * 1. ゴール候補(goals.ts) と「すべての言語版にあるべき項目」を起点にする
 * 2. 起点ページから多くリンクされている記事を「中継ページ」として追加する
 *    （人が実際に通るのは「日本」「スポーツ」のような太い記事のため）
 * 3. 全記事のリンクを取り、リダイレクトを正式名に解決してからグラフにする
 *
 * 取得に失敗した記事を「リンク0件」として保存しない。失敗が多ければ異常終了する。
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { goalCandidates } from './goals';

const API = 'https://ja.wikipedia.org/w/api.php';
const UA = 'WikipediaSoccerBot/1.0 (https://github.com/sas-news/Wikipedia-Soccer; link graph collection)';
const VITAL_PAGE = 'Wikipedia:すべての言語版にあるべき項目の一覧';
const RELAY_COUNT = Number(process.env.ODAI_RELAYS) || 1100;
const CONCURRENCY = 8;
const OUT = path.resolve('data/build/raw-graph.json');
/** 取得済みリンクの控え。途中で止まっても、当日中の再実行なら続きから始まる */
const CACHE = path.resolve(`data/build/links-${new Date().toISOString().slice(0, 10)}.jsonl`);

/** 中継ページにしない記事: 年月日・一覧と、出典テンプレートから機械的に貼られるもの */
const NOISE_RE = /^(紀元前)?\d+(年|年代|月|世紀|日)|^\d+月\d+日$|一覧|年表|^\d+$/;
const NOISE = new Set([
  'ウェイバックマシン', 'インターネットアーカイブ', 'ISBN', 'ISSN', 'デジタルオブジェクト識別子',
  '国際標準図書番号', '国際標準逐次刊行物番号', '典拠管理', 'バーチャル国際典拠ファイル', '国立国会図書館',
  'メインページ', 'PubMed', 'PubMed Central', 'Bibcode', 'ArXiv', 'JSTOR', 'CiNii', 'NAID', 'NCID',
  'OCLC', 'Online Computer Library Center', '全国書誌番号', 'Integrated Authority File', 'Google ブックス',
  '国立情報学研究所', 'PDF', 'Portable Document Format', 'Uniform Resource Locator', 'LCCN', '協定世界時',
  'コトバンク', 'ウィクショナリー', 'ウィキメディア・コモンズ', '地理座標系', 'YouTube Music', '日本大百科全書', 'ブリタニカ国際大百科事典',
]);

type Json = any;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(params: Record<string, string>): Promise<Json> {
  let last: unknown;
  for (let i = 0; i < 6; i++) {
    try {
      const body = new URLSearchParams({ format: 'json', formatversion: '2', maxlag: '5', ...params });
      const res = await fetch(API, { method: 'POST', body, headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) {
        await sleep((Number(res.headers.get('retry-after')) || 2 * (i + 1)) * 1000);
        throw new Error(`HTTP ${res.status}`);
      }
      const d = await res.json();
      if (d.error) {
        await sleep(2000 * (i + 1));
        throw new Error(`${d.error.code}: ${d.error.info}`);
      }
      return d;
    } catch (e) {
      last = e;
      await sleep(500 * (i + 1));
    }
  }
  throw last;
}

/** continue を最後まで追い、ページごとに visit を呼ぶ */
async function queryAll(params: Record<string, string>, visit: (page: Json, d: Json) => void): Promise<void> {
  let cont: Record<string, string> = {};
  for (;;) {
    const d = await api({ action: 'query', ...params, ...cont });
    for (const p of d.query?.pages ?? []) visit(p, d);
    if (!d.continue) return;
    cont = d.continue;
  }
}

async function pool<T>(items: T[], label: string, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let done = 0;
  const step = Math.max(1, Math.floor(items.length / 5));
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < items.length) {
        await work(items[next++]);
        if (++done % step === 0) console.log(`  [${label}] ${done}/${items.length}`);
      }
    })
  );
}

const chunk = <T>(a: T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** 記事名を正式名へ解決する。存在しない/曖昧さ回避/短すぎる記事は落とす */
async function resolveTitles(titles: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  await pool(chunk(titles, 50), 'resolve', async (part) => {
    const d = await api({
      action: 'query', titles: part.join('|'), redirects: '1', prop: 'info|pageprops', ppprop: 'disambiguation',
    });
    const step = new Map<string, string>();
    for (const r of [...(d.query.normalized ?? []), ...(d.query.redirects ?? [])]) step.set(r.from, r.to);
    const ok = new Set<string>();
    for (const p of d.query.pages) {
      if (p.missing || p.invalid || p.ns !== 0 || p.pageprops?.disambiguation !== undefined || p.length < 3000) continue;
      ok.add(p.title);
    }
    for (const t of part) {
      let cur = t;
      for (let i = 0; i < 4 && step.has(cur); i++) cur = step.get(cur)!;
      if (ok.has(cur)) result.set(t, cur);
    }
  });
  return result;
}

/** 記事名 → 番号。同じ文字列を何十万個も抱えないため、リンクは番号で持つ */
const nameIds = new Map<string, number>();
const names: string[] = [];
function nameId(t: string): number {
  let i = nameIds.get(t);
  if (i === undefined) {
    i = names.length;
    names.push(t);
    nameIds.set(t, i);
  }
  return i;
}

type LinkMap = Map<string, Uint32Array>;

async function loadCache(into: LinkMap): Promise<void> {
  if (!fs.existsSync(CACHE)) return;
  for await (const line of readline.createInterface({ input: fs.createReadStream(CACHE) })) {
    try {
      const [t, ls] = JSON.parse(line) as [string, string[]];
      into.set(t, Uint32Array.from(ls, nameId));
    } catch {
      // 書き込み途中で止まった行は取り直す
    }
  }
}

async function fetchLinks(titles: string[], cache: LinkMap, into: LinkMap): Promise<void> {
  const todo: string[] = [];
  for (const t of titles) {
    const hit = cache.get(t);
    if (hit) into.set(t, hit);
    else todo.push(t);
  }
  await pool(todo, 'links', async (title) => {
    const d = await api({ action: 'parse', page: title, prop: 'links' });
    const ls: string[] = d.parse.links.filter((l: Json) => l.ns === 0 && l.exists).map((l: Json) => l.title);
    fs.appendFileSync(CACHE, JSON.stringify([title, ls]) + '\n');
    into.set(title, Uint32Array.from(ls, nameId));
  });
}

async function main() {
  const t0 = Date.now();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const cache: LinkMap = new Map();
  await loadCache(cache);
  const cands = goalCandidates();
  const vital = (await api({ action: 'parse', page: VITAL_PAGE, prop: 'links', redirects: '1' })).parse.links
    .filter((l: Json) => l.ns === 0 && l.exists).map((l: Json) => l.title as string);
  const seedTitles = [...new Set([...cands.map((c) => c[0]), ...vital])].filter((t) => !NOISE.has(t));
  const resolved = await resolveTitles(seedTitles);

  const genre = new Map<string, string>();
  const dropped: string[] = [];
  for (const [t, g] of cands) {
    const r = resolved.get(t);
    if (r) genre.set(r, genre.get(r) ?? g);
    else dropped.push(t);
  }
  console.log(`[collect] ゴール候補 ${genre.size}件（除外 ${dropped.length}件: ${dropped.join('、')}）`);

  const seeds = [...new Set(resolved.values())];
  const links: LinkMap = new Map();
  await fetchLinks(seeds, cache, links);

  const refs = new Map<string, number>();
  for (const ls of links.values()) for (const l of ls) refs.set(names[l], (refs.get(names[l]) ?? 0) + 1);
  const relayRaw = [...refs]
    .filter(([t]) => !links.has(t) && !NOISE.has(t) && !NOISE_RE.test(t))
    .sort((a, b) => b[1] - a[1]).slice(0, RELAY_COUNT).map(([t]) => t);
  const relays = [...new Set((await resolveTitles(relayRaw)).values())].filter((t) => !links.has(t) && !NOISE.has(t));
  console.log(`[collect] 中継ページ ${relays.length}件`);
  await fetchLinks(relays, cache, links);

  const titles = [...links.keys()].sort();
  const canon = new Map<string, string>(titles.map((t) => [t, t]));
  await pool(chunk(titles, 50), 'redirects', (part) =>
    queryAll({ titles: part.join('|'), prop: 'redirects', rdnamespace: '0', rdlimit: 'max' }, (p) => {
      for (const r of p.redirects ?? []) canon.set(r.title, p.title);
    })
  );
  const id = new Map(titles.map((t, i) => [t, i]));
  const out = titles.map((t) => {
    const s = new Set<number>();
    for (const l of links.get(t)!) {
      const c = canon.get(names[l]);
      if (c !== undefined && c !== t) s.add(id.get(c)!);
    }
    return [...s].sort((a, b) => a - b);
  });
  fs.writeFileSync(OUT, JSON.stringify({
    collectedAt: new Date().toISOString(),
    titles,
    genre: titles.map((t) => genre.get(t) ?? ''),
    out,
  }));
  console.log(`[collect] ${titles.length}記事 / ${out.reduce((s, o) => s + o.length, 0)}リンク / ${((Date.now() - t0) / 1000).toFixed(0)}秒`);
}

main().catch((e) => {
  console.error('[collect] 失敗:', e);
  process.exit(1);
});
