# Scratchpad

## povo最適プラン計算（src/povo-optimizer）の新規実装

- [x] 公式情報の再確認（サブスクの更新日、プライム同梱の通常価格・再購入制限、消費順）
- [x] consts（カタログ・モデル定数）と domain の型
- [x] 日次シミュレーション（暦月サブスクの配信、注入バケット）
- [x] 定常値（単独繰り返し・年間ベース＋不足分の閉形式、サブスクは4年の暦シミュレーション）
- [x] 戦略生成と順位（プライム：単独／同梱は365日に1回、キャンペーン／通常価格）
- [x] 追加トッピング（期間限定など：日数起算／暦月、容量、金額）
- [x] イベント、365日実額、突発専用プラン併用案（JIT注入）
- [x] 切り替わりの目安、レンジ表、グラフ系列
- [x] テスト（受け入れテスト、閉形式と長期シミュレーションの一致）
- [x] UI（01〜07節、カタログ、注記）と atoms
- [x] 登録（vite.config.ts、src/index.html、README.md）
- [x] check / test:ci / build、ブラウザー確認

## 結果

- 計算モデルと2種類の金額（定常値・365日実額）は `src/povo-optimizer/README.md` に記録。
- 未確認：0.5GB／5GB（毎月）の個別ページ、amazon.co.jp のプライム年会費（503）、サブスク未使用分の繰り越し（公式記載なし、繰り越さない前提）。
- 教訓：Markuplint の `react/no-hard-code-id` は JSX の固定 id を警告する。見出しと `aria-labelledby` は `useId` で結び、SVG の `url(#…)` で参照する id は `useId` の値から記号を除いて使う。
- 教訓：MUI の `colorSchemes` 構成のダーク表示は、`localStorage` の `mui-mode` を一時的に `dark` にすると OS 設定を変えずに確認できる。
