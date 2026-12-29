/**
 * お題まわりのAPI。
 *   GET /api/match?difficulty=easy|medium|hard|near[&a=記事][&avoid=記事|記事]
 *   GET /api/article?title=記事        正式名・別名・説明（ゴールの入力チェック用）
 *   GET /api/hint?from=記事&goal=記事   次に踏むと近づくリンク
 *   GET /api/start?a=記事&b=記事        両者に公平なスタート記事（自由入力のゴール用）
 *   GET /api/route?from=記事&goal=記事  最短ルートの一例
 *   POST /api/trace {pages, goals}     試合で通ったページごとの、両ゴールまでの手数
 *   GET /api/odai                      お題データの集計
 *   GET /api/odai/matches?difficulty=[&title=]
 */
import { Router } from 'express';
import type { Request } from 'express';
import { drawMatch, getHint, getOverview, getRoute, LEVELS, listMatches, pickStart, traceMatch } from '../odai';
import type { Level } from '../odai';
import { fetchRandomArticle, getArticle } from '../wiki-api';

const router = Router();

/** 旧バージョンの画面を開いたままの人のために、以前の値も受け付ける */
const LEGACY: Record<string, Level> = { very_easy: 'easy', very_hard: 'hard', ideal: 'medium' };

function str(req: Request, key: string): string | undefined {
  const v = req.query[key];
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 1000) : undefined;
}
function level(req: Request): Level | undefined {
  const v = str(req, 'difficulty') ?? 'medium';
  return LEVELS.find((l) => l === v) ?? LEGACY[v];
}

router.get('/match', (req, res) => {
  const lv = level(req);
  if (!lv) return res.status(400).json({ error: '難易度の指定が正しくありません', valid: LEVELS });
  const match = drawMatch(lv, { a: str(req, 'a'), avoid: str(req, 'avoid')?.split('|') });
  if (!match) return res.status(404).json({ error: '条件に合うお題がありませんでした' });
  res.set('Cache-Control', 'no-store').json(match);
});

router.get('/article', async (req, res) => {
  const title = str(req, 'title');
  if (!title) return res.status(400).json({ error: 'title required' });
  try {
    res.json(await getArticle(title));
  } catch (e) {
    console.error('[article]', e);
    res.status(502).json({ error: 'Wikipediaに接続できませんでした' });
  }
});

router.get('/hint', async (req, res) => {
  const from = str(req, 'from');
  const goal = str(req, 'goal');
  if (!from || !goal) return res.status(400).json({ error: 'from and goal required' });
  try {
    res.json(await getHint(from, goal));
  } catch (e) {
    console.error('[hint]', e);
    res.status(502).json({ error: 'ヒントを取得できませんでした' });
  }
});

router.get('/random', async (_req, res) => {
  try {
    res.json({ title: await fetchRandomArticle() });
  } catch {
    res.status(502).json({ error: 'ランダム記事を取得できませんでした' });
  }
});

router.get('/start', async (req, res) => {
  const a = str(req, 'a');
  const b = str(req, 'b');
  if (!a || !b) return res.status(400).json({ error: 'a and b required' });
  try {
    res.json({ title: (await pickStart(a, b)) ?? (await fetchRandomArticle()) });
  } catch (e) {
    console.error('[start]', e);
    res.status(502).json({ error: 'スタート記事を選べませんでした' });
  }
});

router.get('/route', (req, res) => {
  res.json({ route: getRoute(str(req, 'from') ?? '', str(req, 'goal') ?? '') });
});

const MAX_TRACE = 300;
router.post('/trace', async (req, res) => {
  const { pages, goals } = (req.body ?? {}) as { pages?: unknown; goals?: unknown };
  const ok = (v: unknown, max: number): v is string[] =>
    Array.isArray(v) && v.length > 0 && v.length <= max && v.every((t) => typeof t === 'string' && !!t && t.length <= 256);
  if (!ok(pages, MAX_TRACE) || !ok(goals, 2) || goals.length !== 2) {
    return res.status(400).json({ error: 'pages and goals required' });
  }
  try {
    res.json({ steps: await traceMatch(pages, [goals[0], goals[1]]) });
  } catch (e) {
    console.error('[trace]', e);
    res.status(502).json({ error: '試合の流れを調べられませんでした' });
  }
});

router.get('/odai', (_req, res) => res.json(getOverview()));

router.get('/odai/matches', (req, res) => {
  const lv = level(req);
  if (!lv) return res.status(400).json({ error: '難易度の指定が正しくありません', valid: LEVELS });
  res.json({ matches: listMatches(lv, str(req, 'title')) });
});

export default router;
