# 理科の箱 同期 Worker デプロイ手順（v62）

理科専用の同期先。数学アプリの Worker / KV / Durable Object / 合言葉とは
一切共有しない。アプリ本体は GitHub Pages
（https://sawaihayate0620-tech.github.io/science-box/）のままで、
この Worker は `/api/sync/*` と `/api/push/*` の受け口だけを持つ。
ブラウザからの cross-origin 通信は、理科の箱の公開オリジンと
localhost だけを許可する（認証は合言葉）。

## 本人のログインが要る操作

Cloudflare アカウントへのログインが要るのは次の3つだけ。
それ以外（設定・コード・確認手順）は用意済み。

1. `npx wrangler login`（ブラウザで Cloudflare にログインして許可）
2. KV 名前空間の作成と合言葉3種の登録（下のコマンド。値の入力は本人）
3. アプリの同期設定へ、デプロイで出た Worker URL と書き込み合言葉を
   端末ごとに1回入れる

## 手順

作業フォルダは `worker/`。

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create SCIENCE_BOX_SYNC_KV
```

出力された `id` を `wrangler.jsonc` の
`REPLACE_WITH_SCIENCE_BOX_KV_ID` と置き換える。
数学の KV id を入れないこと。

合言葉は3種とも別々に新しく作る（数学の合言葉を使い回さない）。
値はリポジトリ・チャット・ファイルに書かない。

```bash
openssl rand -hex 32   # 書き込み用に1回、読み取り用に1回、巡回用に1回
npx wrangler secret put SYNC_WRITE_KEY
npx wrangler secret put SYNC_READ_KEY
npx wrangler secret put SYNC_PATROL_KEY
npx wrangler deploy
```

デプロイ出力の `https://science-box-sync.<アカウント>.workers.dev` が
同期先 URL。

## 合言葉の使い分け

- `SYNC_WRITE_KEY`（書き込み）: 本人の端末のアプリに入れる。読み書き全部。
- `SYNC_READ_KEY`（読み取り）: meta / files の取得だけ。普段は使わない控え。
- `SYNC_PATROL_KEY`（巡回）: 読み取り全般＋書き込みは
  `muse_patrol.json` と `agent_inbox.json` だけ（削除不可、上書き前の
  版は控えに残る）。問題・ノート・記録や `agent_tasks.json` へは
  書けない制限は Worker 側で維持している。巡回担当が決まったら、
  この鍵だけを巡回用コネクタへ登録する。端末のアプリには入れない。

## 確認

```bash
curl https://science-box-sync.<アカウント>.workers.dev/api/sync/health
# {"ok":true,"configured":true,"patrolConfigured":true,"kv":true,"do":true,...}
```

次にアプリの同期設定で Worker URL と書き込み合言葉を入れて接続し、
送信→別端末で受信できることを1問分で確かめる。
巡回キーの範囲確認は、巡回キーで `muse_patrol.json` 以外へ
push して 403 `patrol_scope` になること。

## 注意

- LINE の鍵は登録しない（理科では LINE 連携を使わない）。
- cron は付けていない（復習リマインドは回らない。巡回通知の
  Web Push 登録口 `/api/push/*` 自体は使える）。
- 同期先 URL を変えたら、各端末の同期設定で URL を入れ直す。
