# button-accordion-with-keyboard

ルートの `AGENTS.md` の決まりに加えて、このアプリでは次のとおりにします。

- 機能フォルダーの入口は、ルートの決まりと違い `index.tsx` です。コンポーネントの本体をそこに書きます。新しい機能も、このアプリの中では同じ形にそろえます。
- 機能にも UI にも関わらない汎用の関数は、そこでしか使わない場合でも、アプリ直下の `utils/` に置きます。
- 音声処理:
  - Tone.js の機能を優先し、Web Audio API を直接使うのは Tone.js で足りないときだけにします。
  - シンセは `audio/audioCore.ts` の `createPolySynth` で作り、右手と左手それぞれの `features/*/audio/audioProcessor.ts` が持ちます。
  - AudioContext の開始と出力デバイスの取得は、ユーザーの操作を受けて `AudioInitializer` で行います。
