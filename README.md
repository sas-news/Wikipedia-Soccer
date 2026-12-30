# Wikipedia Soccer

**「寿司」から「花火」まで、リンクだけで行けますか？**

Wikipediaの記事のリンクをたどって、先に自分のゴール記事へ着いた人が勝ちの2人対戦ゲームです。
登録もインストールも不要で、スマホでもPCでも遊べます。

### [今すぐ遊ぶ → wiki-soccer.sasnews.dev](https://wiki-soccer.sasnews.dev)

![寿司から始まり、花火とトマトの2つのゴールの間でボールを引っぱり合う試合の流れ](docs/images/match.gif)

今いるページは2人で共有します。せっかくゴールに近づいても、相手の番になると反対側へ引っぱられます。

## 遊び方

1. むずかしさを選ぶと、2人に別々のゴール記事が配られます
2. 交互に記事のリンクを押して進みます（最初のターンは1回、以降は2回まで）
3. 先に自分のゴールへ着いた人の勝ち

移動を使い切っていても、ゴールへのリンクが見つかれば押せます。
相手のゴールの記事でターンを終えると、オウンゴールで相手の勝ちです。

| トップ | ヒント | お互いに見えるモード | 試合の流れ |
|:---:|:---:|:---:|:---:|
| <img src="docs/images/home.webp" width="200" alt="むずかしさと遊び方を選ぶトップ画面"> | <img src="docs/images/hint.webp" width="200" alt="2種類から1つを選ぶヒント画面"> | <img src="docs/images/open-goals.webp" width="200" alt="2人のゴールが上部に表示された対戦画面"> | <img src="docs/images/result.webp" width="200" alt="ボールが2つのゴールの間を動いた軌跡を示す結果画面"> |

## できること

- **1台で2人対戦**: 画面を渡し合って、自分のゴールをこっそり確認します
- **オンライン対戦**: 部屋を作って招待リンクを送るだけ。回線が切れても同じリンクで復帰でき、3人目からは観戦できます
- **五分のお題**: 模擬対戦で勝率がほぼ半々になった約1,700組から出題します
- **ヒント**: 5ターンに1回だけ。つながる記事を3つ見るか、近づくリンクを1つ光らせるかを選びます
- **お互いのゴールが見えるモード**: 狙って妨害し合う、読み合いなしの勝負です
- **試合の流れ**: 1手ごとの両ゴールへの近さを、ボールの動きで振り返れます。結果は短いリンクで共有できます

制限時間、移動回数、ヒントの頻度、自分で決めたゴールなどは「くわしい設定」から変えられます。

## 開発

```bash
npm install
npm run dev     # http://localhost:3011
npm test        # お題データと絵文字混入の確認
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

<details>
<summary>APIの一覧</summary>

| エンドポイント | 説明 |
|---|---|
| `GET /api/match?difficulty=near\|easy\|medium\|hard` | お題を1つ引く（`a=` でP1のゴールを固定、`avoid=` で最近の記事を除外） |
| `GET /api/article?title=` | 記事の正式名・別名・説明 |
| `GET /api/start?a=&b=` | 二人から同じくらい遠いスタート記事 |
| `GET /api/hint?from=&goal=` | 次に踏むとゴールへ近づくリンク |
| `GET /api/route?from=&goal=` | 最短ルートの一例 |
| `POST /api/trace` | 通ったページごとの、両ゴールまでの手数 |
| `GET /api/odai`, `/api/odai/matches` | お題データの一覧 |

</details>

## デプロイ

[DEPLOY.md](DEPLOY.md) を参照。Render無料枠 + `render.yaml` Blueprint。

## ライセンス

コードは [MIT License](LICENSE) です。ウィキペディアの記事と画像には、それぞれのライセンスが適用されます。

## クレジット

- ゲーム内の記事本文は[ウィキペディア日本語版](https://ja.wikipedia.org/)のもので、[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.ja) などで提供されています
- スクリーンショット内の寿司の写真: [Yumi Kimura](https://commons.wikimedia.org/wiki/File:Various_sushi,_beautiful_October_night_at_midnight.jpg)（[CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0)）
- Wikimedia財団の公式サービスではありません

制作: [sasnews.dev](https://sasnews.dev) / [@sas_shinbun](https://x.com/sas_shinbun)
