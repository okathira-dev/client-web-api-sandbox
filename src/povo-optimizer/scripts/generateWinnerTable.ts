/**
 * 月平均ごとの最適の一覧（consts/winnerTable.ts）を作り直す。
 *
 *   npm run povo:table          一覧を作り直して書き込む
 *   npm run povo:table:check    作り直した一覧が書き込まれたものと同じか確かめる（書き込まない）
 *
 * ブラウザーと CI では一覧を作らないので、カタログ・換算の定数・定常値の計算を変えたらこれを実行する。
 * 計算は数分かかる。domain のモジュールは拡張子なしで import し合うため、Vite のモジュールランナーで読み込む。
 */

import { execSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { argv, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const builderPath = fileURLToPath(
  new URL("./winnerTableBuilder.ts", import.meta.url),
);
const tablePath = fileURLToPath(
  new URL("../consts/winnerTable.ts", import.meta.url),
);
const check = argv.includes("--check");

const load = async (path: string) =>
  (await runnerImport(path, { configFile: false, logLevel: "silent" }))
    .module as Record<string, unknown>;

const builder = (await load(builderPath)) as {
  buildWinnerTableData: (log: (message: string) => void) => unknown;
  moduleTextOf: (data: unknown) => string;
};

const started = performance.now();
const data = builder.buildWinnerTableData((message) => console.log(message));
const seconds = ((performance.now() - started) / 1000).toFixed(1);

if (check) {
  const current = (await load(tablePath)).WINNER_TABLE;
  if (JSON.stringify(current) !== JSON.stringify(data)) {
    console.error(
      `consts/winnerTable.ts が計算と食い違っています（${seconds}秒）。npm run povo:table で作り直してください。`,
    );
    exit(1);
  }
  console.log(`consts/winnerTable.ts は計算と一致しています（${seconds}秒）。`);
} else {
  await writeFile(tablePath, builder.moduleTextOf(data));
  execSync(`npx biome format --write "${tablePath}"`, { stdio: "inherit" });
  console.log(`consts/winnerTable.ts を書き込みました（${seconds}秒）。`);
}
