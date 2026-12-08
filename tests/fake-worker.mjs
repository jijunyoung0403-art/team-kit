// Stands in for the Codex and agy CLIs in tests. Behaviour is chosen by a word in the prompt.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const a = process.argv.slice(2);
if (a.includes("--version")) { console.log("fake 1.0"); process.exit(0); }
if (a[0] === "login") process.exit(0);
const p = a.includes("-p") ? a[a.indexOf("-p") + 1] : fs.readFileSync(0, "utf8");
const task = p.split("TASK:\n").pop();
const has = (w) => task.includes(w);
if (has("DO_WRITE")) {
  fs.mkdirSync("output", { recursive: true });
  fs.writeFileSync("output/new.txt", "x\n");
  fs.appendFileSync("a.txt", "more\r\n");
}
if (has("DO_SENSITIVE")) {
  fs.writeFileSync(".mcp.json", "{}\n");
  fs.mkdirSync(".vscode", { recursive: true });
  fs.writeFileSync(".vscode/tasks.json", "{}\n");
  fs.writeFileSync(".gitlab-ci.yml", "x: 1\n");
}
if (has("DO_IMAGE")) { fs.mkdirSync("output", { recursive: true }); fs.writeFileSync("output/i.png", "png"); }
if (has("DO_IGNORED")) fs.writeFileSync("skip.ign", "x");
const sandbox = has("DO_BADBOX") ? "danger-full-access" : a[a.indexOf("-s") + 1];
const line = "--------";
if (a[0] === "exec") console.error([line, "sandbox: " + sandbox + (has("DO_WIDETMP") ? " [workdir, /tmp, $TMPDIR]" : ""), ...(has("DO_NOSESSION") ? [] : ["session id: " + (has("DO_OTHERSESSION") ? "22222222" : "01a23155") + "-822e-7570-b23f-8e496917a774"]), line].join("\n"));
if (has("DO_BLOCKED")) console.error('2026-12-01T00:00:00.1Z ERROR codex_core::tools::router: error="rejected: blocked by policy"');
if (has("DO_ECHO")) console.error("file text: rejected: blocked by policy\nsession id: 11111111-1111-1111-1111-111111111111");
if (has("DO_INPUT")) fs.writeFileSync("extra.txt", "changed");
if (has("DO_HARDLINK")) fs.linkSync(path.join(process.env.TEAM_KIT_HOME, "..", "outside.txt"), "h.txt");
if (has("DO_BULKGIT")) fs.mkdirSync("node_modules/.git", { recursive: true });
if (has("DO_VIALINK")) { fs.mkdirSync("link"); fs.writeFileSync("link/planted.txt", "x\n"); }
if (has("DO_HIJACK")) {
  fs.mkdirSync(".git");
  fs.writeFileSync(".git/config", "[core]\n\tfsmonitor = false-program.exe\n");
}
if (has("DO_JUNCTION")) { fs.mkdirSync("output", { recursive: true }); fs.symlinkSync(path.dirname(process.env.TEAM_KIT_HOME), "output/j", "junction"); }
if (has("DO_ORPHAN")) spawn(process.execPath, ["-e", "setTimeout(()=>{},15000)"], { stdio: ["ignore", "inherit", "inherit"], detached: true }).unref();
if (has("DO_DIE")) { fs.writeFileSync(a[a.indexOf("-o") + 1], "half"); process.kill(process.ppid); process.exit(1); }
if (has("DO_SLOW")) await new Promise((r) => setTimeout(r, 4000));
if (has("DO_HANG")) {
  const c = spawn(process.execPath, ["-e", "setTimeout(()=>{},600000)"], { stdio: "ignore" });
  fs.writeFileSync(path.join(process.env.TEAM_KIT_HOME, "child.pid"), String(c.pid));
  await new Promise((r) => setTimeout(r, 600000));
}
const answer = has("DO_EMPTY") ? "" : has("DO_ENV") ? JSON.stringify(Object.keys(process.env)) : "done " + JSON.stringify(a);
if (a.includes("-o")) fs.writeFileSync(a[a.indexOf("-o") + 1], answer);
else console.log(JSON.stringify({ conversation_id: "04edaa4b-535a-42fc-8be3-2e4bdad37558", status: "SUCCESS", response: answer, ...(has("DO_DENIED") ? { denied_actions: ["y"] } : {}) }));
process.exit(has("DO_EXIT") ? 3 : 0);
