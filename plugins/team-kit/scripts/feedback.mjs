// Opt-in local feedback records. Off by default. Nothing here sends data anywhere.
// Never stored: prompts, answers, code, logs, file names, paths, project names, accounts.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const VERSION = JSON.parse(fs.readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8")).version;
export const TYPES = ["coding", "research", "writing", "design", "image", "slides", "data", "modeling", "other"];
export const HOME = path.resolve(process.env.TEAM_KIT_HOME ?? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "team-kit"));
const DIR = path.join(HOME, "feedback");
const RECORDS = path.join(DIR, "records");
const CONSENT = path.join(DIR, "consent.json");

export class FeedbackError extends Error {}
const fail = (m) => { throw new FeedbackError(m); };
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
function write(f, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2));
  fs.renameSync(tmp, f);
}
const newId = () => crypto.randomBytes(8).toString("hex");
const today = () => new Date().toISOString().slice(0, 10);
const participant = () => (fs.existsSync(CONSENT) ? read(CONSENT) : null);
export const consent = () => participant()?.enabled === true;

const recordFile = (id) => path.join(RECORDS, `${id}.json`);
const records = () => (fs.existsSync(RECORDS) ? fs.readdirSync(RECORDS).filter((f) => /^[0-9a-f]{16}\.json$/.test(f)).map((f) => read(path.join(RECORDS, f))) : []);

export function scrub(s) {
  // Paths may contain spaces, so everything up to a quote or the end of the line is removed.
  return s
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[이메일]")
    .replace(/https?:\/\/\S+/gi, "[링크]")
    .replace(/(?:\b[A-Za-z]:[\\/]|\\\\|(?<![\w\]])\/\/)[^"\r\n]*/g, "[경로]")
    .replace(/\s+/g, " ").trim()
    .replace(/(?<!\d)(?:\+82[- ]?|0)1\d[- ]?\d{3,4}[- ]?\d{4}(?!\d)/g, "[전화번호]")
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_|AIza|AKIA|xox[abp]-)[\w-]{10,}/g, "[키]")
    .slice(0, 300);
}

// One file per record, so parallel runs cannot overwrite each other.
export function recordRun(r) {
  if (!consent()) return;
  const id = newId();
  write(recordFile(id), { id, kind: "run", date: today(), kit: VERSION, ...r });
}

export function requireOpenTask(id) {
  if (!/^[0-9a-f]{16}$/.test(id) || !fs.existsSync(recordFile(id))) fail("작업 ID를 찾을 수 없습니다.");
  const t = read(recordFile(id));
  if (t.kind !== "task" || t.rating !== null) fail("이미 끝난 작업이거나 작업 기록이 아닙니다.");
  return t;
}

const score = (s, label) => (/^[1-5]$/.test(s ?? "") ? Number(s) : fail(`${label}는 1~5입니다.`));

function task([action, ...a], opt) {
  if (!consent()) { console.log("피드백 기록이 꺼져 있어 저장하지 않았습니다."); return 0; }
  if (action === "start") {
    const [type, difficulty, mode] = a;
    if (!TYPES.includes(type)) fail(`작업 유형: ${TYPES.join(", ")}`);
    if (!["solo", "team"].includes(mode)) fail("방식은 solo 또는 team입니다.");
    const id = newId();
    write(recordFile(id), { id, kind: "task", date: today(), kit: VERSION, type,
      difficulty: score(difficulty, "난이도"), mode, rating: null, adoption: null, comment: "" });
    console.log(id);
    return 0;
  }
  if (action === "finish") {
    const [id, rating, adoption] = a;
    const t = requireOpenTask(id);
    if (!["asis", "edited", "discarded"].includes(adoption)) fail("채택 여부: asis, edited, discarded");
    const file = opt["comment-file"];
    if (file && !fs.existsSync(file)) fail("의견 파일이 없습니다.");
    const comment = file ? scrub(fs.readFileSync(file, "utf8").slice(0, 5000)) : "";
    write(recordFile(id), { ...t, rating: score(rating, "만족도"), adoption, comment });
    console.log("저장했습니다." + (comment ? ` 의견: ${comment}` : ""));
    return 0;
  }
  fail("task start 또는 task finish를 사용하세요.");
}

export function command(cmd, { pos, opt }) {
  if (cmd === "task") return task(pos, opt);
  if (cmd === "consent") {
    const p = participant();
    if (pos[0] === "on") {
      const id = p?.id ?? newId();
      write(CONSENT, { id, enabled: true, since: today(), version: VERSION });
      console.log(`피드백 기록을 켰습니다. 익명 ID: ${id}\n기록은 이 PC에만 저장되며 자동으로 전송되지 않습니다.`);
    } else if (pos[0] === "off") {
      if (p) write(CONSENT, { ...p, enabled: false });
      console.log("피드백 기록을 껐습니다. 저장된 기록까지 지우려면 forget을 실행하세요.");
    } else if (pos[0] === "status") console.log(p?.enabled ? `켜짐, 익명 ID: ${p.id}` : "꺼짐");
    else fail("consent on, off, status 중 하나를 사용하세요.");
    return 0;
  }
  if (cmd === "export") {
    const p = participant();
    const list = records();
    if (!p || !list.length) fail("내보낼 기록이 없습니다.");
    const file = path.join(HOME, "exports", `team-kit-feedback-${p.id}-${today()}.json`);
    write(file, { format: "team-kit-feedback", version: 1, participant: p.id, records: list });
    console.log(`내보냈습니다(${list.length}건). 보내기 전에 파일을 열어 확인하세요. 자동으로 전송되지 않습니다.\n${file}`);
    return 0;
  }
  if (cmd === "forget") {
    const p = participant();
    if (!p) { console.log("저장된 피드백이 없습니다."); return 0; }
    if (!opt.yes) fail(`피드백 기록 ${records().length}건과 내보낸 파일을 삭제합니다. 확인했다면 --yes를 붙이세요.`);
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.rmSync(path.join(HOME, "exports"), { recursive: true, force: true });
    console.log(`삭제했습니다. 이미 보낸 파일은 받은 사람에게 이 익명 ID로 삭제를 요청하세요: ${p.id}`);
    return 0;
  }
}
