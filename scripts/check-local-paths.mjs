// 手元の絶対パス（ドライブ文字付きのパス、ユーザーフォルダー）が公開リポジトリに入るのを防ぐ。
// 引数なし: ステージされた差分の追加行を検査する（pre-commit）。
// 引数あり: そのファイル（コミットメッセージ）を検査する（commit-msg）。
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const PATTERNS = [
  // ドライブ文字付きのパス。URL の「https:」は前が英字なので対象外。
  /(?<![A-Za-z0-9])[A-Za-z]:[\\/]/,
  /[\\/]Users[\\/]/,
  /\/home\/[a-z]/,
  // このファイル自体が引っかからないよう、文字列を分けて書く。
  new RegExp(["App", "Data"].join("")),
];

const findHits = (lines) =>
  lines.filter(({ text }) => PATTERNS.some((pattern) => pattern.test(text)));

const stagedAddedLines = () => {
  const diff = execFileSync(
    "git",
    [
      "diff",
      "--cached",
      "-U0",
      "--no-color",
      "--no-prefix",
      "--diff-filter=ACMR",
    ],
    { encoding: "utf8" },
  );
  const lines = [];
  let file = "";
  let lineNo = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      file = line.slice(4);
    } else if (line.startsWith("@@")) {
      lineNo = Number(/\+(\d+)/.exec(line)?.[1] ?? 0);
    } else if (line.startsWith("+")) {
      lines.push({ where: `${file}:${lineNo}`, text: line.slice(1) });
      lineNo += 1;
    }
  }
  return lines;
};

const messageLines = (path) =>
  readFileSync(path, "utf8")
    .split("\n")
    .map((text, index) => ({ where: `commit message:${index + 1}`, text }))
    .filter(({ text }) => !text.startsWith("#"));

const messagePath = process.argv[2];
const hits = findHits(
  messagePath ? messageLines(messagePath) : stagedAddedLines(),
);

if (hits.length > 0) {
  console.error(
    "手元の絶対パスやユーザーフォルダーのような文字列があります。リポジトリからの相対パスに書き換えてください。",
  );
  for (const { where, text } of hits) {
    console.error(`  ${where}: ${text.trim().slice(0, 120)}`);
  }
  process.exit(1);
}
