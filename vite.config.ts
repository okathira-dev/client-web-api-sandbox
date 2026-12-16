import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, "src"); // srcフォルダをrootにする。マルチページのフォルダをsrcにまとめたい＆変に階層を増やしたくない。
const outDir = resolve(import.meta.dirname, "dist"); // でも当然ビルドフォルダはsrcの外にしたい

export default defineConfig({
  base: "./", // JSのimportが相対パスになる。ビルドしたフォルダ単体で動くので便利。
  root,
  appType: "mpa", // マルチページアプリケーションとして設定（SPAフォールバックを無効化）。kojo-xml-viewerで404の反応を見る必要があるため。
  plugins: [react()],
  worker: {
    // ビルド時にワーカーを ES モジュール形式で出力（コードスプリット互換）
    format: "es",
  },
  build: {
    outDir,
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        index: resolve(root, "index.html"),
        "webcodecs-data-moshing": resolve(
          root,
          "webcodecs-data-moshing",
          "index.html",
        ),
        "webcodecs-data-moshing-react": resolve(
          root,
          "webcodecs-data-moshing-react",
          "index.html",
        ),
        "button-accordion-with-keyboard": resolve(
          root,
          "button-accordion-with-keyboard",
          "index.html",
        ),
        "lcg-predictor": resolve(root, "lcg-predictor", "index.html"),
        "computation-of-tears": resolve(
          root,
          "computation-of-tears",
          "index.html",
        ),
        "pdf-compressor-wasm": resolve(
          root,
          "pdf-compressor-wasm",
          "index.html",
        ),
        "kojo-xml-viewer": resolve(root, "kojo-xml-viewer", "index.html"),
        "encoder-capability-inspector": resolve(
          root,
          "encoder-capability-inspector",
          "index.html",
        ),
        "edge-mobile-upload": resolve(root, "edge-mobile-upload", "index.html"),
        "povo-optimizer": resolve(root, "povo-optimizer", "index.html"),
      },
    },
  },
});
