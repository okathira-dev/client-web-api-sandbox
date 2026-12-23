// 手元の絶対パス（ドライブ文字付きのパス、ユーザーフォルダーなど）が公開リポジトリに入るのを防ぐ。
// 引数なし: ステージされた差分の追加行を検査する（pre-commit）。
// 引数あり: そのファイル（コミットメッセージ）を検査する（commit-msg）。
//
// このファイル自身も検査の対象になる。実在しそうなパスの例は、コメントにも書かない。
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// ドライブ文字付きのパス。URL の「https:」は、コロンの前が2文字以上の英字なので対象外。
const DRIVE_PATH = /(?<![A-Za-z0-9])[A-Za-z]:[\\/]/;

// 公開サイトの URL にも現れる形なので、URL を取り除いた文字列に対して調べる。
const FOLDER_PATHS = [
  // Windows と macOS のユーザーフォルダー。小文字の users は API のパスに多いので対象外。
  /[\\/]Users[\\/]+[^\s\\/<>${}*"'`]/,
  // Linux のユーザーフォルダー。途中に home を含む相対パスは対象外。
  /(?:@fs|(?<![\w.-]))\/home\/[^\s\\/<>${}*"'`]/,
  // WSL から見た Windows のドライブ。
  /\/mnt\/[a-z]\//,
  // Git Bash から見た Windows のドライブ。1文字の正規表現リテラルと区別するため、続く名前は3文字以上とする。
  /(?<![^\s"'`(=])\/[a-z]\/[\w.-]{3,}/,
  // Windows のユーザーごとのアプリ用フォルダー。変数名の一部などは対象外。
  /(?<!\w)AppData[\\/]|[\\/]AppData(?!\w)/,
];

// localhost の URL は、開発サーバーが手元のパスを含めることがあるので取り除かない。
const PUBLIC_URL = /https?:\/\/(?!localhost\b|127\.)[^\s"'`<>()]+/gi;

const hasLocalPath = (text) => {
  if (DRIVE_PATH.test(text)) return true;
  const withoutUrls = text.replace(PUBLIC_URL, "");
  return FOLDER_PATHS.some((pattern) => pattern.test(withoutUrls));
};

const stagedAddedLines = () => {
  const diff = execFileSync(
    "git",
    [
      "-c",
      "core.quotePath=false",
      "diff",
      "--cached",
      "-U0",
      "--no-color",
      "--no-ext-diff",
      "--no-prefix",
      "--diff-filter=ACMR",
    ],
    // 既定の上限（1MiB）では、大きなファイルを追加するとエラーになる。
    { encoding: "utf8", maxBuffer: Number.POSITIVE_INFINITY },
  );
  const lines = [];
  let file = "";
  let lineNo = 0;
  // 「++ 」で始まる行を追加すると、差分ではファイル名の行と同じ「+++ 」になるため、位置で区別する。
  let inHeader = true;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHeader = true;
    } else if (line.startsWith("@@")) {
      inHeader = false;
      lineNo = Number(/\+(\d+)/.exec(line)?.[1] ?? 0);
    } else if (inHeader) {
      if (line.startsWith("+++ ")) file = line.slice(4).trimEnd();
    } else if (line.startsWith("+")) {
      lines.push({ where: `${file}:${lineNo}`, text: line.slice(1) });
      lineNo += 1;
    }
  }
  return lines;
};

// 「#」で始まる行も、git commit -m では本文として残るので検査する。
// git commit -v が付ける差分は、区切り行から後ろが捨てられるので検査しない。
const messageLines = (path) => {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const scissors = lines.findIndex((text) => /^\S+ -+ >8 -+$/.test(text));
  return (scissors === -1 ? lines : lines.slice(0, scissors)).map(
    (text, index) => ({ where: `commit message:${index + 1}`, text }),
  );
};

const messagePath = process.argv[2];
const hits = (
  messagePath ? messageLines(messagePath) : stagedAddedLines()
).filter(({ text }) => hasLocalPath(text));

if (hits.length > 0) {
  console.error(
    "手元の絶対パスやユーザーフォルダーのような文字列があります。リポジトリからの相対パスに書き換えてください。",
  );
  for (const { where, text } of hits) {
    console.error(`  ${where}: ${text.trim().slice(0, 120)}`);
  }
  process.exit(1);
}
