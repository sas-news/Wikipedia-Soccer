# Wikipedia Soccer

Wikipediaの記事のリンクをたどって、先に自分のゴール記事へ着いた人が勝ちの2人対戦ゲームです。
今いるページは二人で共有します。ボールを引っぱり合うように、交互にリンクを押して進みます。

- **この端末で2人**: 自動で決まったゴールを、画面を渡し合って確認したらキックオフ
- **離れた友だちと**: 部屋を作って招待リンクを送るだけ。回線が切れても同じリンクで復帰できます
- **ヒント**: 1人2回・1ターンに1回まで。つながる記事を3つ見るか、近づくリンクを1つ光らせるかを選べます（回数は0〜3回で変更可）

## 開発

```bash
npm install
npm run dev     # http://localhost:3011
npm test        # お題とルールの確認
npm run lint    # 型チェック
```

お題データはリポジトリに入っているので、追加の準備は不要です。

## お題の決め方

「スタートから二人のゴールまでが同じくらい遠い」ことを、実際のリンク網で確かめて選んでいます。

1. `src/server/odai/goals.ts` — 誰でも知っている言葉だけを人の手で選んだゴール候補
2. `collect.ts` — 候補と、そこから多くリンクされる中継記事のリンクを収集（リダイレクトは正式名に解決）
3. `build.ts` — 組み合わせを大量に作り、次を満たすものだけを採用
   - スタートから両ゴールまでの最短手数が同じ
   - ゴールへの入口（リンク元の記事数）の差が1.4倍以内
   - 実際のルールで1000回模擬対戦させて、先手の勝率が45〜55%
   - 決着までの手数が、その難易度の範囲に収まる

結果は `src/server/odai/data/` の2ファイルです。ゴールの言葉を足したいときは `goals.ts` に書き足して、

```bash
npm run odai:update   # 収集(10分前後) → 選別(数分)
```

毎月1日に GitHub Actions（Odai refresh）が同じ処理を行い、main に反映します。
模擬対戦のボットは人間を大まかにまねたものなので、手数や勝率は目安です。

## API

| エンドポイント | 説明 |
|---|---|
| `GET /api/match?difficulty=near\|easy\|medium\|hard` | お題を1つ引く（`a=` でP1のゴールを固定、`avoid=` で最近の記事を除外） |
| `GET /api/article?title=` | 記事の正式名・別名・説明 |
| `GET /api/start?a=&b=` | 二人から同じくらい遠いスタート記事 |
| `GET /api/hint?from=&goal=` | 次に踏むとゴールへ近づくリンク |
| `GET /api/route?from=&goal=` | 最短ルートの一例 |
| `POST /api/trace` | 通ったページごとの、両ゴールまでの手数 |
| `GET /api/odai`, `/api/odai/matches` | お題データの一覧 |

## 構成

```
server.ts                    # Express + Socket.io（部屋の管理、記事ページのプロキシ）
src/App.tsx                  # 画面とゲーム進行
src/components/              # トップ、ゴール確認、ヒント、ルールなど
src/server/odai/             # お題の収集・選別・出題・ヒント
src/server/game-frame.*      # 記事ページに埋め込むスクリプトとスタイル
src/shared/                  # サーバーと画面で共通の処理
```

React 19 / TypeScript / Tailwind CSS / Vite / Express / Socket.io

## デプロイ

`DEPLOY.md` 参照。Render無料枠 + `render.yaml` Blueprint。
