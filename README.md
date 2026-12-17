# Web API を使った遊び場

## start dev

```bash
npm run dev
```

## サプライチェーン対策

- GitHub Actions の外部 `uses:` はタグではなく **コミット SHA（40 桁）** で固定する。
- CI の依存取得は [`.github/actions/setup-node-npm`](./.github/actions/setup-node-npm) に集約し、その中で [Takumi Guard（匿名モード）](https://github.com/flatt-security/setup-takumi-guard-npm) を有効化したあと `npm ci` を実行する。
- Dependabot は [`.github/dependabot.yml`](./.github/dependabot.yml) で `npm` と `github-actions` の両方に `cooldown: 3 days` を設定している。
- 開発環境とCIのNode / npmは `package.json` の `volta` に固定する。Voltaを使用する開発環境ではプロジェクトに入ると同じ版が選ばれ、CIは `node-version-file: package.json` とnpmの明示インストールで同じ版を使用する。
- `engines.node` と `@types/node` は採用したNode LTSのメジャーに揃える。LTSの更新時は `volta.node`・`volta.npm`・`engines` を一緒に更新し、チェック・テスト・ビルドを確認する。

### Actions の更新ルール

- `uses: owner/repo@<40桁SHA>` のみで指定する。

## 依存更新の互換性と検証

- TypeScriptは `ts-jest` が対応するCompiler APIの範囲に留める。DependabotのTypeScript 7以降の除外は、対応確認後に解除する。
- Jestは `src` のテストだけを収集する。リポジトリ内の別作業用チェックアウトを重複実行しない。
- MarkuplintのJSX設定では、Reactの `onXxx` コールバックをHTMLの文字列イベント属性と区別する。HTMLファイルにはこの例外を適用しない。
- `npm audit` は実行時依存と開発用依存を分けて確認する。Markuplint 5のAstroパーサー経由の `braces` には、2026-10-04時点で[未修正のDoS問題](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)がある。このプロジェクトではAstroパーサーを使用せず、チェック対象のglobも固定している。上流の修正後にロックファイルを更新して再監査する。

## プロジェクトフォルダ

### [./src/shared](./src/shared)

共有コンポーネント

### [./src/index.html](./src/index.html)

以下のページの目次となるページ

### [./src/button-accordion-with-keyboard](./src/button-accordion-with-keyboard)

クロマティックボタンアコーディオンを演奏できるウェブアプリ

### [./src/webcodecs-data-moshing](./src/webcodecs-data-moshing)

データモッシング PoC

### [./src/webcodecs-data-moshing-react](./src/webcodecs-data-moshing-react)

**WIP** データモッシング React App

### [./src/lcg-predictor](./src/lcg-predictor)

線形合同法乱数予測ツール

### [./src/computation-of-tears](./src/computation-of-tears)

**WIP** [Tears of Overflowed Bits (by eau. / La Mer ArtWorks)](https://www.youtube.com/watch?v=LRXLwrTHqmY)の再現

### [./src/pdf-compressor-wasm](./src/pdf-compressor-wasm)

完全クライアントサイドでPDFを圧縮するWebアプリケーション（Ghostscript WASM使用）

### [./src/kojo-xml-viewer](./src/kojo-xml-viewer)

日本の控除証明書データのXMLファイルを閲覧する読み取り専用のウェブアプリケーション

### [./src/encoder-capability-inspector](./src/encoder-capability-inspector)

WebCodecs の映像・音声エンコード設定が実際に使えるかを、実エンコード・デコード・多重化まで通して検査するツール

### [./src/edge-mobile-upload](./src/edge-mobile-upload)

Microsoft Edge の「モバイルからアップロード」でスマートフォンからファイルを受け取るためだけのページ

### [./src/povo-optimizer](./src/povo-optimizer)

月平均のデータ使用量から、povo2.0 のトッピングの最も安い買い方を計算するページ（プライムの要否、期間限定などの追加トッピング、突発利用に対応）

## AIエージェント向けの指示

- [AGENTS.md](./AGENTS.md): Claude Code と Codex が共通で読む指示です。特定のアプリだけの指示は、そのアプリのフォルダーの `AGENTS.md` に置きます。
- コミット時に、手元の絶対パスが含まれていないかを [scripts/check-local-paths.mjs](./scripts/check-local-paths.mjs) が検査します。
- [FSL](https://gitlab.com/fsl-lang/fsl) の Agent Skill と `fslc` はリポジトリに含めません。公式の手順で各自のユーザー環境に入れてください。
