# 理科の箱

難関大学の二次記述試験対策のための、個人用理科学習アプリ（化学・生物・物理・地学）。
化学・生物・物理・地学の問題を解き、解説を読んで、ミスを残す。
巡回が次の問題を提案する。図は問題の一部として触れる。利用者は開発者本人のみ。

## 構成

- フロントエンド: React 19 / Vite 6 / Tailwind CSS 4 / KaTeX
- 本番: GitHub Pages（`main` への push で GitHub Actions がビルド・反映）
- 同期: Cloudflare Worker 経由（合言葉キー認証）。Gist は手動バックアップ用
- アプリ内AI: 無料枠の Gemini Decision 判定のみ。解説生成は外部AIリレー方式
- エラー監視: Sentry（問題文・メモ・キーは送信しない）

## 開発

```bash
npm install
npm run dev        # Vite 開発サーバー
npm run lint       # 型チェック (tsc --noEmit)
npm test           # Vitest 単体テスト
npm run test:e2e   # Playwright smoke (ローカル実行)
npm run build      # 本番ビルド (dist/)
```

## 運用ルール

- アプリを変更する push では `src/lib/appVersion.ts` の `APP_VERSION` を +1 する。
  画面左上の表示が正本。ドキュメントのみの push では上げない。
- 依存を変えたら `package-lock.json` と `bun.lock` の両方を再生成して同じ
  コミットに入れる。片方が古いと GitHub Actions のビルドが失敗する。
- トークンや API キーはリポジトリに書かない。アプリ内保存のみ。
- 進捗と残課題は `HANDOFF.md`、開発ルールは `AGENTS.md` を参照。
