import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(__dirname, "check-local-paths.mjs");

// このファイルもコミット時に検査される。パスの例をそのまま書くと止まるので、区切りごとに分けて書く。
const slash = (...parts: string[]) => parts.join("/");
const backslash = (...parts: string[]) => parts.join("\\");

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "check-local-paths-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = (...args: string[]) => {
  const { status, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dir,
    encoding: "utf8",
  });
  return { status, stderr };
};

const checkMessage = (message: string) => {
  const path = join(dir, "message.txt");
  writeFileSync(path, message);
  return run(path);
};

const checkStaged = (content: string) => {
  writeFileSync(join(dir, "a.txt"), content);
  execFileSync("git", ["add", "a.txt"], { cwd: dir, stdio: "ignore" });
  return run();
};

describe("手元のパスとして止めるもの", () => {
  test.each([
    slash("C:", "work", "project"),
    backslash("D:", "work"),
    backslash("D:", "", "work"),
    slash("", "Users", "alice"),
    backslash("", "Users", "alice"),
    slash("", "home", "alice", "src"),
    slash("", "home", "Alice"),
    slash("", "home", "_user"),
    slash("", "home", "123"),
    slash("", "home", "田中"),
    slash("file://", "home", "alice"),
    slash("", "mnt", "c", "work"),
    slash("", "g", "work", "project"),
    slash("~", "AppData", "Local"),
    backslash("AppData", "Local", "Temp"),
    slash("http://localhost:5173", "@fs", "home", "alice"),
    `https://example.org/ ${slash("", "home", "alice")}`,
  ])("%s", (text) => {
    expect(checkMessage(`docs: ${text}`).status).toBe(1);
  });
});

describe("手元のパスではないので通すもの", () => {
  test.each([
    slash("https://example.org", "home", "docs"),
    slash("https://example.org", "Users", "list"),
    slash("", "api", "users", "1"),
    slash("src", "home", "index.ts"),
    slash("", "home", "<ユーザー名>"),
    "const getAppData = () => null",
    'text.replace(/a/g, "")',
    "src/povo-optimizer/index.html",
  ])("%s", (text) => {
    expect(checkMessage(`docs: ${text}`).status).toBe(0);
  });
});

describe("コミットメッセージ", () => {
  test("# で始まる行も検査する", () => {
    const { status, stderr } = checkMessage(
      `chore: test\n\n#123 ${slash("", "home", "alice")}\n`,
    );
    expect(status).toBe(1);
    expect(stderr).toContain("commit message:3");
  });

  test("git commit -v が付ける差分は検査しない", () => {
    const scissors = "# ------------------------ >8 ------------------------";
    const { status } = checkMessage(
      `chore: test\n${scissors}\n-${slash("", "home", "alice")}\n`,
    );
    expect(status).toBe(0);
  });
});

describe("ステージされた差分", () => {
  test("ファイル名と行番号を示す", () => {
    const { status, stderr } = checkStaged(
      `ok\n${slash("", "home", "alice")}\n`,
    );
    expect(status).toBe(1);
    expect(stderr).toContain("a.txt:2:");
  });

  test("「++ 」で始まる行をファイル名の行と取り違えない", () => {
    const path = slash("", "home", "alice");
    const { status, stderr } = checkStaged(`++ ${path}\n${path}\n`);
    expect(status).toBe(1);
    expect(stderr).toContain("a.txt:1:");
    expect(stderr).toContain("a.txt:2:");
  });

  test("差分が1MiBを超えても検査できる", () => {
    const large = "abcdefghi\n".repeat(200_000);
    expect(checkStaged(large).status).toBe(0);
    expect(checkStaged(large + slash("", "home", "alice")).status).toBe(1);
  });
});

test("このスクリプト自身とテストは検査に引っかからない", () => {
  expect(run(SCRIPT).status).toBe(0);
  expect(run(__filename).status).toBe(0);
});
