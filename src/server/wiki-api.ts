/** ゲーム中に使う Wikipedia API の薄いラッパー（結果は短時間キャッシュする） */
import { isPlayableTitle, normalizeTitle } from '../shared/title';

const API = 'https://ja.wikipedia.org/w/api.php';
export const WIKI_UA = 'WikipediaSoccerGame/1.1 (https://github.com/sas-news/Wikipedia-Soccer)';

async function query(params: Record<string, string>): Promise<any> {
  const qs = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params });
  for (let i = 0; ; i++) {
    const res = await fetch(`${API}?${qs}`, { headers: { 'User-Agent': WIKI_UA }, signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const d = await res.json();
      if (d.error) throw new Error(`Wikipedia API: ${d.error.code}`);
      return d;
    }
    if (i >= 1 || (res.status !== 429 && res.status < 500)) throw new Error(`Wikipedia API: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 1200));
  }
}

/** 同じ引数の問い合わせを ttl の間まとめる。失敗は覚えない */
function memo<T>(max: number, ttlMs: number, load: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const store = new Map<string, { at: number; value: Promise<T> }>();
  return (key) => {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = load(key);
    store.delete(key);
    store.set(key, { at: Date.now(), value });
    if (store.size > max) store.delete(store.keys().next().value!);
    value.catch(() => { if (store.get(key)?.value === value) store.delete(key); });
    return value;
  };
}

const HOUR = 60 * 60 * 1000;

export interface ArticleInfo {
  exists: boolean;
  /** 正式な記事名（「アメリカ」→「アメリカ合衆国」） */
  title: string;
  /** この記事に転送される別名 */
  aliases: string[];
  disambiguation: boolean;
  /** 何の記事かが分かる冒頭の説明 */
  summary: string;
}

export const getArticle = memo<ArticleInfo>(1000, 6 * HOUR, async (raw) => {
  const asked = normalizeTitle(raw);
  const none: ArticleInfo = { exists: false, title: asked, aliases: [], disambiguation: false, summary: '' };
  if (!isPlayableTitle(asked) || asked.includes('|')) return none;
  const d = await query({
    titles: asked, redirects: '1', prop: 'redirects|pageprops|extracts', rdnamespace: '0', rdlimit: 'max',
    ppprop: 'disambiguation', exintro: '1', explaintext: '1', exchars: '160',
  });
  const p = d.query?.pages?.[0];
  if (!p || p.missing || p.invalid || p.ns !== 0) return none;
  return {
    exists: true,
    title: p.title,
    aliases: (p.redirects ?? []).map((r: { title: string }) => r.title),
    disambiguation: p.pageprops?.disambiguation !== undefined,
    summary: String(p.extract ?? '').replace(/\s+/g, ' ').trim(),
  };
});

/** 記事内のリンク先（正式名）。長い記事でも最大1500件で打ち切る */
export const getLinks = memo<string[]>(300, HOUR, async (title) => {
  const out = new Set<string>();
  let cont: Record<string, string> = {};
  for (let i = 0; i < 3; i++) {
    const d = await query({ titles: title, redirects: '1', generator: 'links', gplnamespace: '0', gpllimit: 'max', ...cont });
    for (const p of d.query?.pages ?? []) if (!p.missing) out.add(p.title);
    if (!d.continue) break;
    cont = d.continue;
  }
  return [...out];
});

/** その記事へリンクしている記事（最大500件） */
export const getBacklinks = memo<string[]>(300, HOUR, async (title) => {
  const d = await query({ titles: title, prop: 'linkshere', lhnamespace: '0', lhlimit: 'max', lhshow: '!redirect' });
  return (d.query?.pages?.[0]?.linkshere ?? []).map((l: { title: string }) => l.title);
});

/** 完全ランダムな記事名 */
export async function fetchRandomArticle(): Promise<string> {
  const d = await query({ list: 'random', rnnamespace: '0', rnlimit: '1' });
  const t = d.query?.random?.[0]?.title;
  if (!t) throw new Error('no random title');
  return t;
}
