// Usage: node analysis/analyze.mjs <folder with exported .json files>   Writes a Markdown report to stdout.
// Files come from other people, so every field is checked against an allowlist.
import fs from "node:fs";
import path from "node:path";
import { TYPES } from "../plugins/team-kit/scripts/feedback.mjs";

const ERRORS = ["timeout", "spawn", "exit_code", "empty_answer", "denied", "worker_status", "bad_output", "unsafe_path", "snapshot", "readonly_violation", "no_image", "sandbox_mismatch", "unverified_header", "session_mismatch", "leftover_process"];
const hex = (s) => typeof s === "string" && /^[0-9a-f]{16}$/.test(s);
const int = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;
function valid(r) {
  if (!r || !hex(r.id) || typeof r.date !== "string" || typeof r.kit !== "string" || !/^\d{4}-\d\d-\d\d$/.test(r.date) || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(r.kit)) return false;
  if (r.kind === "run") return (r.task === null || hex(r.task)) && ["codex", "agy"].includes(r.agent) && ["read", "write", "image"].includes(r.mode) &&
    int(r.turn, 1, 9) && int(r.seconds, 0, 10000) && typeof r.ok === "boolean" && Array.isArray(r.errors) && r.errors.every((e) => ERRORS.includes(e)) && int(r.filesChanged, 0, 1e6);
  if (r.kind === "task") return TYPES.includes(r.type) && int(r.difficulty, 1, 5) && ["solo", "team"].includes(r.mode) &&
    (r.rating === null || int(r.rating, 1, 5)) && [null, "asis", "edited", "discarded"].includes(r.adoption) && typeof r.comment === "string" && r.comment.length <= 300;
  return false;
}
const escape = (s) => s.replace(/[\x00-\x1f\x7f]/g, " ").replace(/[\\`*_{}\[\]()#+!|<>~&:@-]/g, (c) => `&#${c.charCodeAt(0)};`);
const median = (a) => { if (!a.length) return "-"; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const rate = (n, d) => (d ? `${Math.round((100 * n) / d)}% (${n}/${d})` : "-");
const group = (list, key) => list.reduce((m, r) => m.set(key(r), [...(m.get(key(r)) ?? []), r]), new Map());
const table = (head, rows) => rows.length ? [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n") : "_자료 없음_";

export function report(files) {
  const all = new Map(), people = new Set();
  let badFiles = 0, badRecords = 0;
  for (const text of files) {
    let j;
    try { j = JSON.parse(text); } catch { badFiles++; continue; }
    if (j?.format !== "team-kit-feedback" || j.version !== 1 || !hex(j.participant) || !Array.isArray(j.records)) { badFiles++; continue; }
    people.add(j.participant);
    for (const r of j.records) {
      if (!valid(r)) { badRecords++; continue; }
      const key = `${j.participant}/${r.id}`, old = all.get(key);
      // A later export may contain the finished version of the same task.
      if (!old || (old.rating === null && r.rating !== null)) all.set(key, { ...r, who: j.participant });
    }
  }
  const list = [...all.values()];
  const runs = list.filter((r) => r.kind === "run");
  const tasks = list.filter((r) => r.kind === "task");
  const done = tasks.filter((t) => t.rating !== null);
  // "team" tasks where Claude called no worker are shown separately; otherwise they would blur the comparison.
  const key = (who, id) => `${who}/${id}`;
  const withRun = new Set(runs.filter((r) => r.task).map((r) => key(r.who, r.task)));
  const failed = new Set(runs.filter((r) => r.task && !r.ok).map((r) => key(r.who, r.task)));
  const way = (t) => (t.mode === "team" && !withRun.has(key(t.who, t.id)) ? "team(작업자 호출 없음)" : t.mode);
  const taskRows = (g) => [...g].map(([k, t]) => [k, t.length, median(t.map((x) => x.rating)), median(t.map((x) => x.difficulty)),
    rate(t.filter((x) => x.adoption === "asis").length, t.length), rate(t.filter((x) => x.adoption === "edited").length, t.length),
    rate(t.filter((x) => x.adoption === "discarded").length, t.length)]);
  const taskHead = ["구분", "작업 수", "만족도 중앙값", "난이도 중앙값", "그대로 채택", "수정 후 채택", "버림"];
  const errors = [...group(runs.flatMap((r) => r.errors.map((e) => ({ e }))), (x) => x.e)].sort((a, b) => b[1].length - a[1].length);
  const perPerson = [...people].map((p) => done.filter((t) => t.who === p).length).sort((a, b) => b - a);
  return `# team-kit 피드백 집계

- 참가자 ${people.size}명, 작업 ${tasks.length}건(평가 완료 ${done.length}건), 작업자 실행 ${runs.length}건
- 평가하지 않은 작업 ${rate(tasks.length - done.length, tasks.length)}: 중간에 포기한 작업이 섞여 있을 수 있어 만족도가 실제보다 높게 보일 수 있습니다.
- 참가자별 평가 완료 작업 수: ${perPerson.join(", ") || "-"}
- 제외: 잘못된 파일 ${badFiles}개, 잘못된 기록 ${badRecords}건

> 지인 표본이며 작업과 방식을 무작위로 나누지 않았습니다. 개선점을 찾는 용도로만 쓰고, solo와 team의 차이를 효과로 해석하지 마세요.
> 실행의 "정상 종료"는 오류 없이 끝났다는 뜻이며 결과 품질은 만족도와 채택 여부로 봅니다.

## 방식별
${table(taskHead, taskRows(group(done, way)))}

## 작업 유형별
${table(taskHead, taskRows(group(done, (t) => `${t.type} / ${way(t)}`)))}

## 작업자 오류와 평가
${table(taskHead, taskRows(group(done.filter((t) => withRun.has(key(t.who, t.id))), (t) => (failed.has(key(t.who, t.id)) ? "오류 있음" : "오류 없음"))))}

## 작업자 실행
${table(["작업자 / 모드", "실행 수", "정상 종료", "소요 시간 중앙값(초)"], [...group(runs, (r) => `${r.agent} / ${r.mode}`)].map(([k, r]) => [k, r.length, rate(r.filter((x) => x.ok).length, r.length), median(r.map((x) => x.seconds))]))}

## 대화 턴별 실행
${table(["턴", "실행 수", "정상 종료"], [...group(runs, (r) => r.turn)].sort((a, b) => a[0] - b[0]).map(([k, r]) => [k, r.length, rate(r.filter((x) => x.ok).length, r.length)]))}

## 오류 종류
${table(["오류", "횟수"], errors.map(([k, v]) => [k, v.length]))}

## 키트 버전별 실행
${table(["버전", "실행 수", "정상 종료"], [...group(runs, (r) => r.kit)].map(([k, r]) => [k, r.length, rate(r.filter((x) => x.ok).length, r.length)]))}

## 낮은 평가와 의견
${done.filter((t) => t.comment).sort((a, b) => a.rating - b.rating).map((t) => `- [${t.rating}점, ${t.type}, ${way(t)}] ${escape(t.comment)}`).join("\n") || "_의견 없음_"}
`;
}

if (process.argv[1] && path.basename(process.argv[1]) === "analyze.mjs") {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { console.error("사용법: node analysis/analyze.mjs <받은 파일 폴더>"); process.exit(1); }
  const files = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const st = fs.lstatSync(path.join(dir, f));
    files.push(st.isFile() && st.size <= 5 * 1024 * 1024 ? fs.readFileSync(path.join(dir, f), "utf8") : "");
  }
  console.log(report(files));
}
