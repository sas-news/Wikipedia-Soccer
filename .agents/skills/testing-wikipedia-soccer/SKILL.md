---
name: testing-wikipedia-soccer
description: How to run and end-to-end test the Wikipedia Soccer app (Express + Socket.io backend, Vite frontend, Japanese UI), including the odai (match) data and hints.
---

# Testing Wikipedia Soccer

## Run
- `npm install`, then `npm run dev` (Vite middleware) or `npm run build && npm run start` (production). Port **3011**. No DB or login needed.
- `npm test` checks the odai data offline. `npm run odai:update` rebuilds it from Wikipedia (about 10 min; resumable within the same day).

## Local match
- Top → pick a difficulty → 「この端末で2人で遊ぶ」 → 「ゴールを見る」 → 「Player 2 に渡す」 → 「ゴールを見る」 → 「キックオフ！」.
- Hints are limited (once every 5 turns by default) and never reveal the goal link. To drive a full match, query `/api/hint` and click the link in the iframe instead.
- Manual goals: くわしい設定 → 自分たちで決める. Redirect names (アメリカ) resolve to the canonical title; missing pages and identical goals show a toast.
- To jump into any position, write `wiki_soccer_save` in localStorage and press 「続きから遊ぶ」.

## Online match (two browser contexts)
- 「離れた友だちと遊ぶ」 → 「新しい部屋を作る」 puts `?room=<id>` in the URL; open it in a second context. Two tabs of one context share a seat token and evict each other.
- Goals are dealt automatically once both are in. Both press 「準備OK」, then only P1 can press 「キックオフ！」.
- Closing both pages and reopening the link must resume the same turn.

## Gotchas
- Article links in the proxied HTML may be absolute (`https://ja.wikipedia.org/wiki/…`) and may use redirect names.
- The iframe is sandboxed; `document.cookie` SecurityErrors from Wikipedia's own scripts are expected.
- Wikipedia answers bursts with HTTP 429, so space out automated page loads.
- Do not remove React-owned DOM nodes (e.g. the toast) from test scripts; it unmounts the whole app.
