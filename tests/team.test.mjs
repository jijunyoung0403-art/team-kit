// node --test tests/team.test.mjs   No AI service is called.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { report } from "../analysis/analyze.mjs";
import { windowsSandbox, workerEnv } from "../plugins/team-kit/scripts/team.mjs";
import { scrub } from "../plugins/team-kit/scripts/feedback.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(here, "../plugins/team-kit/scripts/team.mjs");
const FAKE = path.join(here, "fake-worker.mjs");
const base = fs.mkdtempSync(path.join(os.tmpdir(), "tk 테스트-")); // space and Korean on purpose
after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

let n = 0;
function setup({ git = true } = {}) {
  const dir = path.join(base, String(++n)), project = path.join(dir, "my 프로젝트"), home = path.join(dir, "home");
  fs.mkdirSync(project, { recursive: true });
  const g = (...a) => {
    const r = spawnSync("git", a, { cwd: project, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  fs.writeFileSync(path.join(project, "a.txt"), "one\r\ntwo\r\n");
  fs.writeFileSync(path.join(project, ".gitignore"), "*.ign\noutput/\n");
  if (git) {
    g("init", "-q"); g("config", "core.autocrlf", "true"); g("add", "-A");
    g("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "x");
  }
  const tk = (args, env = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: project, encoding: "utf8",
    env: { ...process.env, TEAM_KIT_HOME: home, TEAM_KIT_CODEX: FAKE, TEAM_KIT_AGY: FAKE, ...env } });
  const run = (agent, mode, text, extra = [], env = {}, where = project) => {
    const f = path.join(dir, "prompt.md");
    fs.writeFileSync(f, text);
    const r = tk(["run", agent, mode, "job", f, "--project", where, ...extra], env);
    const id = r.stdout.match(/^(?:OK|FAILED) (\S+)/m)?.[1];
    if (!id) return r;
    const out = path.join(home, "runs", id);
    return { ...r, id, out, ws: path.join(home, "ws", id),
      result: JSON.parse(fs.readFileSync(path.join(out, "result.json"), "utf8")),
      answer: fs.readFileSync(path.join(out, "answer.md"), "utf8") };
  };
  const reply = (id, text, extra = []) => {
    const f = path.join(dir, "reply.md");
    fs.writeFileSync(f, text);
    const r = tk(["reply", id, f, ...extra]), out = path.join(home, "runs", id);
    return { ...r, result: JSON.parse(fs.readFileSync(path.join(out, "result.json"), "utf8")), answer: fs.readFileSync(path.join(out, "answer.md"), "utf8") };
  };
  return { dir, project, home, g, tk, run, reply };
}
const kinds = (r) => r.result.problems.map((p) => p.kind);

test("read run leaves the project, branches and objects alone", () => {
  const s = setup(), objects = s.g("count-objects");
  const r = s.run("codex", "read", "hello");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.answer, /read-only/);
  assert.match(r.answer, /--ignore-user-config/);
  assert.match(r.answer, /windows\.sandbox=/);
  assert.equal(s.g("status", "--porcelain"), "");
  assert.equal(s.g("count-objects"), objects);
  assert.equal(s.g("branch", "--format=%(refname)").trim().split("\n").filter((b) => b.startsWith("refs/")).length, 1);
});

test("write diff includes ignored output and applies to a CRLF project", () => {
  const s = setup(), r = s.run("codex", "write", "DO_WRITE");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(r.result.changed.sort(), ["a.txt", "output/new.txt"]);
  const diff = path.join(r.out, "changes.diff");
  const c = s.tk(["check", r.id]);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  s.g("-c", "core.autocrlf=false", "apply", diff);
  assert.equal(fs.readFileSync(path.join(s.project, "a.txt"), "utf8"), "one\r\ntwo\r\nmore\r\n");
});

test("inputs of a subfolder project keep their path from the repository root", () => {
  const s = setup(), sub = path.join(s.project, "sub");
  fs.mkdirSync(sub);
  fs.writeFileSync(path.join(sub, "n.txt"), "n");
  const r = s.run("codex", "read", "x", ["--input", "n.txt"], {}, sub);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(r.ws, "sub/n.txt")));
});

test("read-only violations are found, including ignored and input files", () => {
  const s = setup();
  fs.writeFileSync(path.join(s.project, "extra.txt"), "orig");
  assert.deepEqual(kinds(s.run("codex", "read", "DO_WRITE")), ["readonly_violation"]);
  assert.deepEqual(kinds(s.run("codex", "read", "DO_IGNORED")), ["readonly_violation"]);
  assert.deepEqual(kinds(s.run("codex", "read", "DO_INPUT", ["--input", "extra.txt"])), ["readonly_violation"]);
  assert.equal(fs.readFileSync(path.join(s.project, "extra.txt"), "utf8"), "orig");
});

test("a folder without Git works and stays without Git", () => {
  const s = setup({ git: false });
  const r = s.run("codex", "write", "DO_WRITE", ["--input", "a.txt"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(r.result.changed.sort(), ["a.txt", "output/new.txt"]);
  assert.ok(!fs.existsSync(path.join(s.project, ".git")));
});

test("a worker creating .git is reported and cannot redirect Git", () => {
  const s = setup(), r = s.run("codex", "write", "DO_HIJACK DO_WRITE");
  assert.deepEqual(kinds(r), ["unsafe_path"]);
  assert.ok(r.result.changed.includes("a.txt"));
});

test("--input . passes a whole folder without Git", () => {
  const s = setup({ git: false }), r = s.run("codex", "read", "x", ["--input", "."]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(r.ws, "a.txt")));
});

test("reply continues the same conversation and workspace", () => {
  const s = setup(), a = s.run("codex", "write", "DO_WRITE"), b = s.reply(a.id, "more");
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.match(b.answer, /"resume","01a23155-822e-7570-b23f-8e496917a774"/);
  assert.match(b.answer, /"-s","workspace-write"/);
  assert.equal(b.result.turns.length, 2);
  assert.deepEqual(b.result.changed.sort(), ["a.txt", "output/new.txt"]);
  assert.ok(fs.existsSync(path.join(a.out, "turn-1/answer.md")) && fs.existsSync(path.join(a.out, "turn-2/answer.md")));
  assert.equal(s.reply(a.id, "x", ["--input", "a.txt"]).status, 1);
  s.reply(a.id, "3"); s.reply(a.id, "4");
  assert.equal(s.reply(a.id, "5").status, 1);
});

test("reply works for Antigravity and keeps read-only checks", () => {
  const s = setup(), a = s.run("agy", "read", "x"), b = s.reply(a.id, "y");
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.match(b.answer, /"--conversation","04edaa4b/);
  assert.match(b.answer, /write_file/);
  assert.deepEqual(kinds(s.reply(a.id, "DO_IGNORED")), ["readonly_violation"]);
  assert.equal(s.reply(a.id, "again").status, 1);
});

test("a read-only reply can bring revised files", () => {
  const s = setup(), a = s.run("codex", "read", "x");
  fs.writeFileSync(path.join(s.project, "a.txt"), "revised");
  const b = s.reply(a.id, "check", ["--input", "a.txt"]);
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.equal(fs.readFileSync(path.join(a.ws, "a.txt"), "utf8"), "revised");
  assert.deepEqual(kinds(s.reply(a.id, "DO_WRITE")), ["readonly_violation"]);
});

test("reply refuses runs that broke the rules, have no session, or do not exist", () => {
  const s = setup();
  const bad = s.run("codex", "read", "DO_BADBOX");
  assert.deepEqual(kinds(bad), ["sandbox_mismatch"]);
  assert.equal(s.reply(bad.id, "x").status, 1);
  const none = s.run("codex", "read", "DO_NOSESSION");
  assert.equal(s.reply(none.id, "x").status, 1);
  assert.equal(s.tk(["reply", "job-codex-00000000", path.join(s.dir, "reply.md")]).status, 1);
  assert.equal(s.tk(["reply", "..\\x", path.join(s.dir, "reply.md")]).status, 1);
});

test("text echoed from files is not mistaken for log lines", () => {
  const s = setup(), r = s.run("codex", "read", "DO_ECHO");
  assert.deepEqual(kinds(r), []);
  assert.equal(r.result.session, "01a23155-822e-7570-b23f-8e496917a774");
});

test("a running job is neither replied to nor cleaned, and only one of two replies wins", async () => {
  const s = setup(), a = s.run("codex", "read", "x"), f = path.join(s.dir, "slow.md");
  fs.writeFileSync(f, "DO_SLOW");
  const start = () => new Promise((resolve) => spawn(process.execPath, [SCRIPT, "reply", a.id, f], { cwd: s.project, stdio: "ignore",
    env: { ...process.env, TEAM_KIT_HOME: s.home, TEAM_KIT_CODEX: FAKE } }).on("exit", resolve));
  const both = [start(), start()];
  await new Promise((r) => setTimeout(r, 2000));
  assert.equal(s.tk(["clean", a.id, "--yes"]).status, 1);
  assert.ok(fs.existsSync(a.ws));
  assert.deepEqual((await Promise.all(both)).sort(), [0, 1]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(a.out, "result.json"), "utf8")).turns.length, 2);
  assert.equal(s.tk(["clean", a.id, "--yes"]).status, 0);
});

test("a junction made by the worker is reported and never followed", () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, "outside.txt"), "OUTSIDE_CONTENT");
  const r = s.run("codex", "write", "DO_JUNCTION");
  assert.deepEqual(kinds(r), ["unsafe_path"]);
  assert.ok(!fs.readFileSync(path.join(r.out, "changes.diff"), "utf8").includes("OUTSIDE_CONTENT"));
  assert.equal(s.tk(["clean", r.id, "--yes"]).status, 0);
  assert.ok(fs.existsSync(path.join(s.dir, "outside.txt")));
});

test("clean and reply refuse a workspace replaced by a junction", () => {
  const s = setup(), a = s.run("codex", "read", "x"), victim = path.join(s.dir, "victim");
  fs.mkdirSync(victim);
  fs.writeFileSync(path.join(victim, "keep.txt"), "x");
  fs.rmSync(a.ws, { recursive: true });
  fs.symlinkSync(victim, a.ws, "junction");
  assert.equal(s.reply(a.id, "x", ["--input", "a.txt"]).status, 1);
  assert.equal(s.tk(["clean", a.id, "--yes"]).status, 1);
  assert.deepEqual(fs.readdirSync(victim), ["keep.txt"]);
});

test("Git filters and diff settings of the user are not used", () => {
  const s = setup(), mark = path.join(s.dir, "filter-ran");
  fs.mkdirSync(path.join(s.project, "sub"));
  fs.writeFileSync(path.join(s.project, "sub/a.txt"), "s\n");
  s.g("add", "-A");
  fs.writeFileSync(path.join(s.project, ".gitattributes"), "* filter=evil diff=evil\n");
  s.g("config", "filter.evil.smudge", `echo x > '${mark.replaceAll("\\", "/")}'; cat`);
  s.g("config", "filter.evil.clean", `echo x > '${mark.replaceAll("\\", "/")}'; cat`);
  s.g("config", "diff.noprefix", "true");
  fs.appendFileSync(path.join(s.project, "a.txt"), "uncommitted\r\n");
  const r = s.run("codex", "write", "DO_WRITE");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(mark));
  assert.match(fs.readFileSync(path.join(r.out, "changes.diff"), "utf8"), /^--- a\/a\.txt/m);
  assert.match(fs.readFileSync(path.join(r.ws, "a.txt"), "utf8"), /uncommitted/);
});

test("tracked secrets and agent settings are not given to workers", () => {
  const s = setup();
  fs.writeFileSync(path.join(s.project, ".env"), "x");
  fs.mkdirSync(path.join(s.project, ".agents"));
  fs.mkdirSync(path.join(s.project, "_agents"));
  fs.writeFileSync(path.join(s.project, "_agents/hooks.json"), "{}");
  fs.writeFileSync(path.join(s.project, ".agents/hooks.json"), "{}");
  s.g("add", "-A", "-f");
  const r = s.run("agy", "read", "x");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(path.join(r.ws, ".env")) && !fs.existsSync(path.join(r.ws, ".agents")) && !fs.existsSync(path.join(r.ws, "_agents")) && !fs.existsSync(path.join(r.ws, ".git")));
});

test("a surviving child process is reported", { timeout: 60000 }, () => {
  const s = setup(), r = s.run("codex", "read", "DO_ORPHAN");
  assert.equal(s.tk(["clean", r.id, "--yes"]).status, 1);
  assert.ok(fs.existsSync(r.ws));
  assert.deepEqual(kinds(r), ["leftover_process"]);
});

test("check refuses a patch that would write through a junction", () => {
  const s = setup(), target = path.join(s.dir, "elsewhere");
  fs.mkdirSync(target);
  fs.symlinkSync(target, path.join(s.project, "link"), "junction");
  const r = s.run("codex", "write", "DO_VIALINK");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const c = s.tk(["check", r.id]);
  assert.equal(c.status, 2);
  assert.match(c.stdout, /링크를 통과함/);
  assert.equal(s.tk(["check", "x"]).status, 1);
});

test("check refuses failed runs and files changed meanwhile", () => {
  const s = setup(), a = s.run("codex", "write", "DO_WRITE"), b = s.run("codex", "write", "DO_WRITE DO_EXIT");
  assert.equal(s.tk(["check", b.id]).status, 2);
  fs.writeFileSync(path.join(s.project, "a.txt"), "user edit\r\n");
  assert.equal(s.tk(["check", a.id]).status, 2);
});

test("check asks for the user's approval before agent, IDE and CI files are changed", () => {
  const s = setup(), a = s.run("codex", "write", "DO_WRITE"), b = s.run("codex", "write", "DO_SENSITIVE");
  assert.equal(s.tk(["check", a.id]).status, 0);
  const c = s.tk(["check", b.id]);
  assert.equal(c.status, 3, c.stdout + c.stderr);
  assert.match(c.stdout, /\.mcp\.json/);
  assert.match(c.stdout, /\.vscode\/tasks\.json/);
  assert.match(c.stdout, /\.gitlab-ci\.yml/);
  assert.match(c.stdout, /패치 SHA-256: [0-9a-f]{64}/);
  const ok = s.tk(["check", a.id]);
  assert.match(ok.stdout, /바뀌는 파일: .*a\.txt/);
});

test("a worker program inside the project is refused", () => {
  const s = setup();
  fs.copyFileSync(FAKE, path.join(s.project, "w.mjs"));
  const r = s.run("codex", "read", "x", [], { TEAM_KIT_CODEX: path.join(s.project, "w.mjs") });
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /프로젝트 안/);
});

test("hard links are neither copied nor put in the diff", () => {
  const s = setup(), outside = path.join(s.dir, "outside.txt");
  fs.writeFileSync(outside, "OUTSIDE_CONTENT");
  fs.linkSync(outside, path.join(s.project, "innocent.txt"));
  assert.equal(s.run("codex", "read", "x", ["--input", "innocent.txt"]).status, 1);
  const r = s.run("codex", "write", "DO_HARDLINK");
  assert.deepEqual(kinds(r), ["unsafe_path"]);
  assert.ok(!fs.readFileSync(path.join(r.out, "changes.diff"), "utf8").includes("OUTSIDE_CONTENT"));
});

test("a refused input leaves the workspace unchanged", () => {
  const s = setup(), a = s.run("codex", "read", "x");
  fs.writeFileSync(path.join(s.project, "a.txt"), "revised");
  assert.equal(s.reply(a.id, "x", ["--input", "a.txt", "--input", "missing.txt"]).status, 1);
  assert.equal(fs.readFileSync(path.join(a.ws, "a.txt"), "utf8"), "one\r\ntwo\r\n");
  assert.equal(s.reply(a.id, "x").status, 0);
});

test("links and .git inside skipped folders are reported", () => {
  assert.deepEqual(kinds(setup().run("codex", "write", "DO_BULKGIT")), ["unsafe_path"]);
});

test("runs of another layout are not continued", () => {
  const s = setup(), a = s.run("codex", "read", "x"), f = path.join(a.out, "meta.json");
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, "utf8")), format: 1 }));
  assert.equal(s.reply(a.id, "x").status, 1);
});

test("only the workspace and a private temp folder are writable", () => {
  const s = setup(), r = s.run("codex", "write", "x");
  assert.match(r.answer, /exclude_tmpdir_env_var=true/);
  assert.match(r.answer, /exclude_slash_tmp=true/);
  assert.ok(r.answer.includes(path.basename(r.ws) + ".tmp"));
  assert.deepEqual(kinds(s.run("codex", "write", "DO_WIDETMP")), ["sandbox_mismatch"]);
  assert.equal(s.tk(["clean", r.id, "--yes"]).status, 0);
  assert.ok(!fs.existsSync(r.ws + ".tmp"));
});

test("a different session on reply is a failure", () => {
  const s = setup(), a = s.run("codex", "read", "x");
  assert.deepEqual(kinds(s.reply(a.id, "DO_OTHERSESSION")), ["session_mismatch"]);
  assert.equal(s.reply(a.id, "x").status, 1);
});

test("an interrupted turn counts and its answer is never reused", () => {
  const s = setup(), a = s.run("codex", "read", "x");
  s.reply(a.id, "DO_DIE");
  assert.ok(fs.existsSync(path.join(a.out, "turn-2")));
  assert.equal(s.reply(a.id, "DO_EMPTY").status, 1);
  assert.equal(s.tk(["clean", "all", "--yes"]).status, 0);
  assert.ok(!fs.existsSync(a.out));
});

test("image mode needs an image", () => {
  const s = setup();
  assert.equal(s.run("codex", "image", "DO_IMAGE").status, 0);
  assert.deepEqual(kinds(s.run("codex", "image", "nothing")), ["no_image"]);
});

test("failures are reported; Antigravity works read-only", () => {
  const s = setup();
  assert.deepEqual(kinds(s.run("codex", "read", "DO_EMPTY")), ["empty_answer"]);
  assert.deepEqual(kinds(s.run("codex", "read", "DO_EXIT")), ["exit_code"]);
  assert.deepEqual(kinds(s.run("codex", "read", "DO_BLOCKED")), ["denied"]);
  assert.deepEqual(kinds(s.run("agy", "read", "DO_DENIED")), ["denied"]);
  const r = s.run("agy", "read", "ok");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.answer, /write_file/);
});

test("secrets and outside files are refused as inputs", () => {
  const s = setup();
  fs.writeFileSync(path.join(s.project, ".env.local"), "x");
  fs.writeFileSync(path.join(s.dir, "out.txt"), "x");
  fs.mkdirSync(path.join(s.project, "mysecrets"));
  fs.writeFileSync(path.join(s.project, "mysecrets/a.txt"), "x");
  fs.symlinkSync(s.dir, path.join(s.project, "junc"), "junction");
  for (const i of [".env.local", "../out.txt", "mysecrets/a.txt", "junc", "junc/out.txt", ".git/config", "missing.txt"])
    assert.equal(s.run("codex", "read", "x", ["--input", i]).status, 1, i);
  fs.mkdirSync(path.join(s.project, "d"));
  fs.writeFileSync(path.join(s.project, "d/ok.txt"), "x");
  fs.writeFileSync(path.join(s.project, "d/.env"), "x");
  const r = s.run("codex", "read", "x", ["--input", "d"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(path.join(r.ws, "d")), ["ok.txt"]);
  for (const n of [".envrc", "putty.ppk", "service-account.json", "firebase-adminsdk-x.json", ".pgpass", "app.keystore", "vpn.ovpn"]) {
    fs.writeFileSync(path.join(s.project, n), "x");
    assert.equal(s.run("codex", "read", "x", ["--input", n]).status, 1, n);
  }
});

test("workers do not receive account variables or passwords inside URLs", () => {
  const env = workerEnv("codex", { PATH: "p", HTTPS_PROXY: "http://proxy:8080", OPENAI_API_KEY: "k", DATABASE_URL: "postgres://u:pw@h/db",
    GH_PAT: "x", AWS_ACCESS_KEY_ID: "x", SSH_AUTH_SOCK: "x", NODE_OPTIONS: "--require x", NPM_CONFIG__AUTH: "x", SENTRY_DSN: "x", MYSQL_PWD: "x", GEMINI_API_KEY: "x" });
  assert.deepEqual(Object.keys(env).sort(), ["HTTPS_PROXY", "OPENAI_API_KEY", "PATH"]);
  assert.deepEqual(Object.keys(workerEnv("codex", { REDIS_URL: "redis://:pw@h/0", REPO: "https://tok@github.com/r", PYTHONPATH: "x", HTTPS_PROXY: "http://u:p@proxy:8080", SSH_CONNECTION: "a b c d" })).sort(), ["HTTPS_PROXY", "SSH_CONNECTION"]);
  assert.deepEqual(Object.keys(workerEnv("agy", { PATH: "p", GEMINI_API_KEY: "g", OPENAI_API_KEY: "k" })).sort(), ["GEMINI_API_KEY", "PATH"]);
});

test("workers do not receive unrelated credentials", () => {
  const s = setup();
  const r = s.run("codex", "read", "DO_ENV", [], { ANTHROPIC_API_KEY: "x", GITHUB_TOKEN: "x", OPENAI_API_KEY: "x" });
  const keys = JSON.parse(r.answer);
  assert.ok(!keys.includes("ANTHROPIC_API_KEY") && !keys.includes("GITHUB_TOKEN") && keys.includes("OPENAI_API_KEY"));
});

test("invalid arguments are refused", () => {
  const s = setup(), f = path.join(s.dir, "p.md");
  fs.writeFileSync(f, "x");
  for (const a of [["agy", "write", "a", f], ["codex", "bad", "a", f], ["codex", "read", "../a", f], ["codex", "read", "a", "none.md"],
    ["codex", "read", "a", f, "--minutes", "0"], ["codex", "read", "a", f, "--what"], ["codex", "read", "a", f, "--task", "zz"]])
    assert.equal(s.tk(["run", ...a]).status, 1, a.join(" "));
  const long = path.join(s.dir, "long.md");
  fs.writeFileSync(long, "가".repeat(30000));
  assert.equal(s.tk(["run", "agy", "read", "a", long]).status, 1);
  assert.equal(s.tk(["run", "codex", "read", "a", long]).status, 0);
});

test("timeout kills the whole process tree", { timeout: 120000 }, () => {
  const s = setup(), r = s.run("codex", "read", "DO_HANG", ["--minutes", "1"]);
  assert.ok(kinds(r).includes("timeout"));
  const pid = Number(fs.readFileSync(path.join(s.home, "child.pid"), "utf8"));
  assert.throws(() => process.kill(pid, 0));
});

test("clean needs --yes and removes only its run", () => {
  const s = setup(), a = s.run("codex", "read", "x"), b = s.run("codex", "read", "x");
  assert.equal(s.tk(["clean", a.id]).status, 1);
  assert.ok(fs.existsSync(a.ws));
  assert.equal(s.tk(["clean", "..\\..\\x", "--yes"]).status, 1);
  assert.equal(s.tk(["clean", a.id, "--yes"]).status, 0);
  assert.ok(!fs.existsSync(a.ws) && !fs.existsSync(a.out) && fs.existsSync(b.ws));
});

test("clean all removes finished runs", () => {
  const s = setup();
  s.run("codex", "read", "x");
  s.run("codex", "read", "x");
  assert.equal(s.tk(["clean", "all"]).status, 1);
  assert.equal(s.tk(["clean", "all", "--yes"]).status, 0);
  assert.deepEqual(fs.readdirSync(path.join(s.home, "runs")), []);
});

test("the Windows sandbox choice is read from the Codex config", () => {
  const old = process.env.CODEX_HOME, d = path.join(base, "ch");
  fs.mkdirSync(d);
  process.env.CODEX_HOME = d;
  try {
    assert.equal(windowsSandbox(), "unelevated");
    for (const [text, want] of [['[windows]\r\nsandbox = "elevated"\r\n', "elevated"], ["windows.sandbox = 'elevated'", "elevated"],
      ['[windows]\nsandbox = "mxc"', "mxc"], ['[windows]\nsandbox = "none"', "unelevated"], ['[other]\nsandbox = "elevated"', "unelevated"]]) {
      fs.writeFileSync(path.join(d, "config.toml"), text);
      assert.equal(windowsSandbox(), want, text);
    }
  } finally { if (old === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = old; }
});

test("nothing is recorded without consent", () => {
  const s = setup();
  s.run("codex", "read", "x");
  assert.match(s.tk(["task", "start", "coding", "3", "team"]).stdout, /꺼져/);
  assert.ok(!fs.existsSync(path.join(s.home, "feedback")));
  assert.equal(s.tk(["export"]).status, 1);
});

test("feedback: record, export, off, forget, report", () => {
  const s = setup();
  s.tk(["consent", "on"]);
  const id = s.tk(["task", "start", "writing", "2", "team"]).stdout.trim();
  s.run("codex", "read", "SENSITIVE_PROMPT", ["--task", id]);
  const c = path.join(s.dir, "c.txt");
  fs.writeFileSync(c, "좋음 me@example.com C:\\Users\\kim\\x.txt 010-1234-5678 <b>|");
  assert.equal(s.tk(["task", "finish", id, "6", "asis"]).status, 1);
  assert.equal(s.tk(["task", "finish", id, "4", "edited", "--comment-file", c]).status, 0);
  assert.equal(s.tk(["task", "finish", id, "5", "asis"]).status, 1);
  assert.equal(s.tk(["export"]).status, 0);
  const file = path.join(s.home, "exports", fs.readdirSync(path.join(s.home, "exports"))[0]);
  const text = fs.readFileSync(file, "utf8");
  for (const bad of ["SENSITIVE", "example.com", "kim", "010-1234", "프로젝트", "job-codex"]) assert.ok(!text.includes(bad), bad);
  const broken = JSON.stringify({ ...JSON.parse(text), records: [{ kind: "run", id: "x" }] });
  const md = report([text, text, "{bad", broken]);
  assert.match(md, /참가자 1명, 작업 1건\(평가 완료 1건\), 작업자 실행 1건/);
  assert.match(md, /잘못된 파일 1개, 잘못된 기록 1건/);
  assert.ok(!md.includes("<b>"));
  const noRun = JSON.stringify({ ...JSON.parse(text), records: JSON.parse(text).records.filter((r) => r.kind === "task") });
  const odd = JSON.stringify({ ...JSON.parse(text), records: [{ id: "0123456789abcdef", kind: "run", date: { toString: 1 }, kit: { toString: 1 } }] });
  assert.match(report([odd]), /잘못된 기록 1건/);
  assert.match(report([noRun]), /작업자 호출 없음/);
  s.tk(["consent", "off"]);
  s.run("codex", "read", "x");
  assert.equal(fs.readdirSync(path.join(s.home, "feedback/records")).length, 2);
  assert.equal(s.tk(["forget"]).status, 1);
  assert.equal(s.tk(["forget", "--yes"]).status, 0);
  assert.ok(!fs.existsSync(path.join(s.home, "feedback")) && !fs.existsSync(path.join(s.home, "exports")));
});

test("scrub removes keys and links", () => {
  assert.equal(scrub("a https://x.y/z sk-abcdefghijklmnop b"), "a [링크] [키] b");
  for (const p of ["C:\\Demo Folder\\synthetic.txt", "\\\\server\\share\\synthetic.txt", "c:/demo folder/synthetic.txt", "C:\\Demo's Folder\\synthetic.txt"])
    assert.equal(scrub("앞 " + p), "앞 [경로]");
});

test("doctor works with no workers installed", () => {
  const s = setup(), r = s.tk(["doctor"], { TEAM_KIT_CODEX: "C:\\none\\x.js", TEAM_KIT_AGY: "C:\\none\\x.exe" });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /Claude 혼자/);
});
