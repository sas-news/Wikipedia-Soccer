/** npm test: 出題データが約束どおりか、ヒントが嘘をつかないかを確かめる（通信なし） */
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawMatch, getOverview, getRoute, LEVELS, listMatches } from './index';
import { isPlayableTitle, normalizeTitle } from '../../shared/title';

test('どのお題も、両者のゴールへ同じ手数で辿り着ける', () => {
  for (const level of LEVELS) {
    const all = listMatches(level, undefined, Infinity);
    assert.ok(all.length >= 100, `${level}: ${all.length}組しかない`);
    for (const m of all) {
      assert.equal(new Set([m.start, m.a, m.b]).size, 3);
      for (const goal of [m.a, m.b]) {
        const route = getRoute(m.start, goal);
        assert.ok(route, `${m.start} → ${goal} に道がない`);
        assert.equal(route.length - 1, m.steps, `${m.start} → ${goal}`);
        assert.equal(route.at(-1), goal);
      }
      assert.ok(m.p1WinRate >= 45 && m.p1WinRate <= 55, `${m.a} 対 ${m.b}: 先手勝率${m.p1WinRate}%`);
    }
  }
});

test('難しいほど決着までの手数が長い', () => {
  const moves = getOverview().levels.map((l) => l.typicalMoves);
  for (let i = 1; i < moves.length; i++) assert.ok(moves[i] > moves[i - 1], moves.join(' < '));
});

test('最近出たゴールは避け、a を指定すればそのゴールになる', () => {
  const first = drawMatch('easy')!;
  for (let i = 0; i < 50; i++) {
    const m = drawMatch('easy', { avoid: [first.a, first.b] })!;
    assert.ok(![m.a, m.b].includes(first.a) && ![m.a, m.b].includes(first.b));
  }
  assert.equal(drawMatch('easy', { a: first.a })!.a, first.a);
  assert.equal(drawMatch('easy', { a: '存在しない記事' }), undefined);
});

test('記事名の扱い', () => {
  assert.equal(normalizeTitle('%E9%87%8E%E7%90%83'), '野球');
  assert.equal(normalizeTitle('100%'), '100%');
  assert.equal(normalizeTitle('iPhone_4'), 'IPhone 4');
  assert.ok(isPlayableTitle('Re:ゼロから始める異世界生活'));
  assert.ok(!isPlayableTitle('Category:スポーツ'));
  assert.ok(!isPlayableTitle('ファイル:Example.jpg'));
});
