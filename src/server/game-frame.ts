/** Wikipedia の記事HTMLを、ゲームのiframeで遊べる形に加工する */
import fs from 'node:fs';
import { NAMESPACES } from '../shared/title';

const read = (name: string) => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
const INJECT = `<style>${read('./game-frame.css')}</style>
<script>var NAMESPACES=${JSON.stringify(NAMESPACES)};
${read('./game-frame.client.js')}</script>`;

export function gameFrame(html: string): string {
  // 置換文字列中の $ が特殊扱いされないよう関数で渡す
  return html
    .replace('<head>', () => '<head><base href="https://ja.wikipedia.org/" target="_self">')
    .replace('</body>', () => `${INJECT}</body>`);
}

const ERRORS = {
  missing: ['この記事は見つかりませんでした', '「戻る」で前のページに戻って、別のリンクを選んでください。'],
  busy: ['ページを読み込めませんでした', 'Wikipediaが混み合っているようです。少し待ってから読み込み直してください。'],
} as const;

export function errorPage(kind: keyof typeof ERRORS): string {
  const [title, body] = ERRORS[kind];
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;color:#202122;text-align:center;padding:16px}h1{font-size:20px}p{color:#54595d}button{font-size:16px;font-weight:bold;padding:12px 24px;border:0;border-radius:10px;background:#111827;color:#fff}</style>
<div><h1>${title}</h1><p>${body}</p>${kind === 'busy' ? '<button id="r">もう一度読み込む</button>' : ''}</div>
<script>parent.postMessage({type:'WIKI_PAGE_ERROR',kind:'${kind}'},'*');
var r=document.getElementById('r');if(r)r.onclick=function(){parent.postMessage({type:'WIKI_RELOAD'},'*')};</script></html>`;
}
