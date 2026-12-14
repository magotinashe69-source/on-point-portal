// The weekly report: up or down since the week before, one practice line, and
// who may read it.
//
//   npm run check:weekly-report   (start the server first: npm run dev)
//
// Two halves, like the other check scripts. The first needs no server: the
// "up / down / about the same" rule on its edges, which practice line is
// picked, that every subject has a sentence in both languages, and that the
// WhatsApp message carries the two new lines. The second builds made-up
// pupils, teachers and parents straight in the database — work handed in LAST
// week cannot be made over HTTP — and then reads the reports over HTTP as each
// of them:
//
//   * a parent sees their own child's report and nothing of another child's,
//     however they ask;
//   * a teacher sees pupils in their own classes and gets 404 for any other;
//   * an administrator sees every pupil;
//   * the parent and the teacher are sent the very same figures.
//
// Every person here is made up. Everything it creates it removes at the end,
// even if it falls over part way (see script/cleanup.ts).

import { readFileSync } from "node:fs";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { onCleanup, runCheck } from "./cleanup";
import { db, ensureSchema, teachers } from "../server/db";
import { storage } from "../server/storage";
import {
  trendFrom, practiceFor, practiceText, trendText, buildWhatsAppReport, addDays, mondayOf,
  REPORT_TEXT, SUBJECT_LABELS, TREND_SAME_WITHIN, type WeeklyReport,
} from "../shared/weekly-report";
import { pt } from "../client/src/lib/i18n/pt";

const BASE = "http://localhost:5000";

let passed = 0;
let failed = 0;
function check(ok: boolean, description: string, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${description}`); }
  else { failed++; console.log(`  FAIL  ${description}${detail ? ` — ${detail}` : ""}`); }
}
function section(title: string) { console.log(`\n${title}`); }

const stamp = Date.now().toString().slice(-6);

/** One browser's worth of cookies, over plain HTTP. */
class Session {
  cookie = "";
  async request(method: string, p: string, body?: unknown) {
    const res = await fetch(BASE + p, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: json, text };
  }
  get(p: string) { return this.request("GET", p); }
  post(p: string, b?: unknown) { return this.request("POST", p, b ?? {}); }
  put(p: string, b?: unknown) { return this.request("PUT", p, b ?? {}); }
}

/** A made-up report, for the checks that need no server. */
function fakeReport(over: Partial<WeeklyReport>): WeeklyReport {
  return {
    child: { id: 1, fullName: "Made-up Child", form: "Stage 5" },
    week: { start: "2027-03-15", end: "2027-03-21", label: "15 Mar – 21 Mar 2027" },
    daysActive: 2,
    homework: { due: 3, completed: 2 },
    averagePercent: 70,
    previousWeekAveragePercent: 60,
    trend: "up",
    strongest: { subject: "MATHS", averagePercent: 90, marked: 1 },
    needsAttention: { subject: "ENGLISH", averagePercent: 50, marked: 1 },
    streak: { current: 2, longest: 4 },
    ...over,
  };
}

async function main() {
  console.log(`\nThe weekly report (run ${stamp})\n`);
  await ensureSchema();

  // =======================================================================
  section("Up, down or about the same");
  // =======================================================================

  check(TREND_SAME_WITHIN === 3, "a change under 3 points reads as about the same", String(TREND_SAME_WITHIN));
  check(trendFrom(70, 68) === "same", "70% after 68% is about the same (2 points)", String(trendFrom(70, 68)));
  check(trendFrom(70, 67) === "up", "70% after 67% is up (exactly 3 points)", String(trendFrom(70, 67)));
  check(trendFrom(70, 66) === "up", "70% after 66% is up", String(trendFrom(70, 66)));
  check(trendFrom(60, 62) === "same", "60% after 62% is about the same", String(trendFrom(60, 62)));
  check(trendFrom(60, 64) === "down", "60% after 64% is down", String(trendFrom(60, 64)));
  check(trendFrom(60, 60) === "same", "no change is the same", String(trendFrom(60, 60)));
  check(trendFrom(70, null) === null, "nothing marked the week before: no comparison", String(trendFrom(70, null)));
  check(trendFrom(null, 70) === null, "nothing marked this week: no comparison, never 'down'", String(trendFrom(null, 70)));
  check(trendFrom(0, null) === null, "a real 0% with nothing before is still no comparison", String(trendFrom(0, null)));

  check(trendText({ trend: "up", previousWeekAveragePercent: 60 }) === "Up from 60% the week before",
    "the words for up", trendText({ trend: "up", previousWeekAveragePercent: 60 }));
  check(trendText({ trend: "down", previousWeekAveragePercent: 64 }) === "Down from 64% the week before",
    "the words for down");
  check(trendText({ trend: null, previousWeekAveragePercent: null }) === REPORT_TEXT.trendNone,
    "and for nothing to compare");

  // =======================================================================
  section("The practice line");
  // =======================================================================

  const weakest = practiceFor(fakeReport({}));
  check(weakest.kind === "subject" && weakest.subject === "ENGLISH",
    "with a weakest subject named, its own sentence is picked", JSON.stringify(weakest));
  check(practiceText(weakest) === REPORT_TEXT.practice.ENGLISH, "the English sentence", practiceText(weakest));

  const ALL_IN = { due: 3, completed: 3 };
  const oneSubject = practiceFor(fakeReport({ needsAttention: null, homework: ALL_IN }));
  check(oneSubject.kind === "keepGoing", "one subject, done well, nothing missing: praise", JSON.stringify(oneSubject));
  const oneMissing = practiceFor(fakeReport({ needsAttention: null }));
  check(oneMissing.kind === "handIn", "one subject done well but a piece missing: hand it in, not praise", JSON.stringify(oneMissing));
  const lone = (averagePercent: number, homework = ALL_IN) => practiceFor(fakeReport({
    averagePercent, strongest: { subject: "MATHS", averagePercent, marked: 1 }, needsAttention: null, homework,
  }));
  for (const [got, what] of [
    [lone(20, { due: 5, completed: 1 }), "20% with four pieces missing"],
    [lone(49), "49% with nothing missing"],
  ] as const) {
    check(got.kind === "subject" && got.subject === "MATHS", `one subject at ${what}: its own sentence, not praise`, JSON.stringify(got));
  }
  check(lone(50).kind === "keepGoing", "exactly 50% with nothing missing is praise", JSON.stringify(lone(50)));

  const UNMARKED = { averagePercent: null, strongest: null, needsAttention: null };
  const nothing = practiceFor(fakeReport(UNMARKED));
  check(nothing.kind === "handIn", "nothing marked and a piece missing: hand the homework in", JSON.stringify(nothing));
  const waiting = fakeReport({ ...UNMARKED, homework: ALL_IN });
  check(practiceFor(waiting).kind === "waiting", "all handed in but not marked yet: waiting, never 'hand it in'", JSON.stringify(practiceFor(waiting)));
  check(!buildWhatsAppReport(waiting).includes(REPORT_TEXT.practiceHandIn), "and WhatsApp does not say to hand it in either");
  const noneSet = practiceFor(fakeReport({ ...UNMARKED, homework: { due: 0, completed: 0 } }));
  check(noneSet.kind === "nothingSet", "no homework set: says so", JSON.stringify(noneSet));

  // The same words are shown for last week, so none may name "this week".
  const allWords = (words: object): string => Object.values(words).map((v) =>
    typeof v === "string" ? v : typeof v === "function" ? `${v(1)} ${v(2)}` : allWords(v)).join(" ");
  check(!/this week/i.test(allWords(REPORT_TEXT)), "no English report line says 'this week'");
  check(!/(esta|desta|nesta) semana/i.test(allWords(pt.report)), "and no Portuguese one does");

  const drama = practiceText({ kind: "subject", subject: "DRAMA" });
  check(drama.includes("Drama") && !drama.includes("DRAMA"),
    "a subject with no sentence of its own gets the general one, with its name written properly", drama);

  const codes = Object.keys(SUBJECT_LABELS);
  check(codes.length === 12, "there are twelve subjects", String(codes.length));
  const missingEn = codes.filter((c) => !(REPORT_TEXT.practice[c] ?? "").trim());
  check(missingEn.length === 0, "every subject has an English sentence", missingEn.join(", "));
  const missingPt = codes.filter((c) => !((pt.report.practice as Record<string, string>)[c] ?? "").trim());
  check(missingPt.length === 0, "every subject has a Portuguese sentence", missingPt.join(", "));
  const sameInBoth = codes.filter((c) => (pt.report.practice as Record<string, string>)[c] === REPORT_TEXT.practice[c]);
  check(sameInBoth.length === 0, "and none of them is just the English pasted in", sameInBoth.join(", "));
  check(practiceText(weakest, pt.report) === (pt.report.practice as Record<string, string>).ENGLISH,
    "the Portuguese screen picks the Portuguese sentence");

  // =======================================================================
  section("The WhatsApp message carries both new lines");
  // =======================================================================

  const message = buildWhatsAppReport(fakeReport({}));
  check(message.includes(`*${REPORT_TEXT.trendTitle}*`) && message.includes("Up from 60% the week before"),
    "the comparison with the week before");
  check(message.includes(`*${REPORT_TEXT.practiceTitle}*`) && message.includes(REPORT_TEXT.practice.ENGLISH),
    "and the practice line");

  // =======================================================================
  section("The routes, read from the source");
  // =======================================================================

  const routes = readFileSync(path.resolve(process.cwd(), "server/routes.ts"), "utf8");
  const routeBody = (address: string) => {
    const start = routes.indexOf(`app.get("${address}"`);
    return start > 0 ? routes.slice(start, routes.indexOf("\n  });", start)) : "";
  };
  const teacherReport = routeBody("/api/students/:id/weekly-report");
  const whatsapp = routeBody("/api/students/:id/weekly-report/whatsapp");
  const parentReport = routeBody("/api/parent/weekly-report");
  check(teacherReport.includes("requireTeacher(req, res)") && teacherReport.includes("reportPupilForTeacher(req, res)"),
    "the teacher's report checks the login, then the class");
  check(whatsapp.includes("requireTeacher(req, res)") && whatsapp.includes("reportPupilForTeacher(req, res)"),
    "so does the WhatsApp message");
  check(parentReport.includes("requireParent(req, res)") && parentReport.includes("parent.studentId"),
    "the parent's report reads the child from the parent's own row");
  check(!/req\.params|studentId\s*=\s*req\.query/.test(parentReport), "and takes no pupil id from the address");

  // =======================================================================
  // The HTTP half needs a running server.
  // =======================================================================

  const reachable = await fetch(BASE + "/").then((r) => r.ok).catch(() => false);
  check(reachable, "the server is answering",
    `nothing answering on ${BASE} — start it with "npm run dev"; the checks below are NOT RUN, so this run fails`);
  if (!reachable) return;

  // The week maths here must match the server's. Within ten minutes of
  // midnight on a Sunday the week could change under the run, so it refuses.
  const now = Date.now();
  const catNow = new Date(now + 2 * 3600_000);
  const today = catNow.toISOString().slice(0, 10);
  const minutesToMidnight = 24 * 60 - (catNow.getUTCHours() * 60 + catNow.getUTCMinutes());
  const safe = !(catNow.getUTCDay() === 0 && minutesToMidnight <= 10);
  check(safe, "the week is not about to turn over",
    "it is just before midnight on Sunday at the school; run again in a few minutes — the checks below are NOT RUN, so this run fails");
  if (!safe) return;

  const thisMonday = mondayOf(today);
  const weekBeforeThursday = addDays(thisMonday, -4);
  // Noon at the school (10:00 UTC) on the Thursday of the week before.
  const lastWeekTime = new Date(Date.parse(weekBeforeThursday + "T10:00:00Z"));

  // Made-up staff, created straight in the database.
  const createdTeacherIds: number[] = [];
  // Registered FIRST so it runs LAST: pupils, marks and papers go before staff.
  onCleanup("the made-up teachers", async () => {
    if (createdTeacherIds.length) await db.delete(teachers).where(inArray(teachers.id, createdTeacherIds));
  });

  const PASSWORD = `weekly-${stamp}`;
  async function makeTeacher(name: string, classes: string[], admin = false) {
    const email = `weekly-${name.toLowerCase()}-${stamp}@example.com`;
    const row = await storage.createTeacher({
      fullName: `Test Teacher ${name} ${stamp}`, email, password: PASSWORD,
      role: "teacher", staffRole: admin ? "teacher_admin" : "teacher", approvalStatus: "approved",
    });
    createdTeacherIds.push(row.id);
    await storage.updateTeacherStaffDetails(row.id, { assignedClasses: classes });
    const session = new Session();
    const login = await session.post("/api/auth/teacher/login", { email, password: PASSWORD });
    check(login.body?.success === true, `made-up teacher ${name} signs in`, JSON.stringify(login.body?.code));
    return { id: row.id, session };
  }

  async function makePupil(name: string, form: string) {
    const row = await storage.createStudent({
      studentId: `WKR-${name}-${stamp}`, fullName: `Test ${name} ${stamp}`, gender: "Female", form,
    } as any);
    // deleteStudent also removes their submissions, marks and parent account.
    onCleanup(`pupil ${name} (${row.id})`, () => storage.deleteStudent(row.id));
    const session = new Session();
    const login = await session.post("/api/auth/student/login", { fullName: row.fullName, password: PASSWORD });
    check(login.body?.success === true, `made-up pupil ${name} (${form}) signs in`, JSON.stringify(login.body?.code));
    return { id: row.id, fullName: row.fullName, session };
  }

  async function makeParent(name: string, child: { id: number }) {
    const username = `weekly-${name.toLowerCase()}-${stamp}`;
    await storage.createParent({ fullName: `Test Parent ${name} ${stamp}`, username, password: PASSWORD, studentId: child.id } as any);
    const session = new Session();
    const login = await session.post("/api/auth/parent/login", { username, password: PASSWORD });
    check(login.body?.success === true, `made-up parent ${name} signs in`, JSON.stringify(login.body?.code));
    return { session };
  }

  const chipo = await makeTeacher("Chipo", ["Stage 5"]);
  const farai = await makeTeacher("Farai", ["Stage 6"]);
  const rudo = await makeTeacher("Rudo", [], true);       // an administrator with no classes ticked
  const gamma = await makeTeacher("Gamma", []);           // a teacher with no classes at all
  const tariro = await makePupil("Tariro", "Stage 5");
  const nyasha = await makePupil("Nyasha", "Stage 6");
  const tariroParent = await makeParent("Tariro", tariro);
  const nyashaParent = await makeParent("Nyasha", nyasha);

  // How much Stage 5 homework the real database already has due this week,
  // so the figure below can be checked whatever else is on the register.
  const baseline = await tariroParent.session.get("/api/parent/weekly-report");
  const dueBefore = baseline.body?.report?.homework?.due;
  check(baseline.status === 200 && typeof dueBefore === "number",
    "set-up: Tariro's report loads before any work is made", `${baseline.status}`);
  if (typeof dueBefore !== "number") return;

  /** A paper for one class, made by Chipo, removed at the end. */
  async function makePaper(form: string, subject: string, dueDate: string) {
    const paper = await storage.createAssignment({
      subject, form, title: `Weekly report check ${subject} ${stamp}`, instructions: "Made-up homework.",
      questions: [{ id: "q1", questionText: "A made-up question", maxScore: 10 }],
      dueDate, totalMarks: 10, createdById: chipo.id,
    } as any);
    onCleanup(`paper ${paper.id}`, () => storage.deleteAssignment(paper.id));
    return paper;
  }

  /** Hand a paper in (at a chosen time) and mark it out of 10. */
  async function handInAndMark(pupil: { id: number }, paper: { id: number }, score: number, when?: Date) {
    const sub = await storage.createSubmission({
      assignmentId: paper.id, studentId: pupil.id,
      answers: [{ questionId: "q1", answerText: "made-up answer" }],
      ...(when ? { submittedAt: when } : {}),
    } as any);
    await storage.createMark({
      submissionId: sub.id, totalScore: score, feedback: null, markedById: chipo.id,
      questionMarks: [{ questionId: "q1", score, maxScore: 10, feedback: "" }],
    } as any);
  }

  const sunday = addDays(thisMonday, 6);
  // Tariro, the week before: Maths 6/10 = 60%.
  await handInAndMark(tariro, await makePaper("Stage 5", "MATHS", weekBeforeThursday), 6, lastWeekTime);
  // Tariro, this week: Maths 9/10 and English 5/10 = 14/20 = 70%. Up.
  await handInAndMark(tariro, await makePaper("Stage 5", "MATHS", today), 9);
  await handInAndMark(tariro, await makePaper("Stage 5", "ENGLISH", today), 5);
  // ...and a third piece due this week that she has not handed in.
  await makePaper("Stage 5", "SCIENCE", sunday);
  // Nyasha, this week only: Science 7/10. Nothing the week before.
  await handInAndMark(nyasha, await makePaper("Stage 6", "SCIENCE", today), 7);

  const REPORT = "/api/parent/weekly-report";

  // =======================================================================
  section("Tariro's parent reads Tariro's week");
  // =======================================================================

  const mine = await tariroParent.session.get(REPORT);
  const r: WeeklyReport | undefined = mine.body?.report;
  check(mine.status === 200 && !!r, "the report loads", `${mine.status}`);
  if (!r) return;
  check(r.child.id === tariro.id && r.child.fullName === tariro.fullName, "it is Tariro's");
  check(r.homework.completed === 2 && r.homework.due === dueBefore + 3,
    `homework: 2 handed in of the ${dueBefore + 3} due this week`, JSON.stringify(r.homework));
  check(r.averagePercent === 70, "this week's average is 70% (14 of 20 marks)", String(r.averagePercent));
  check(r.previousWeekAveragePercent === 60, "the week before was 60%", String(r.previousWeekAveragePercent));
  check(r.trend === "up", "so it went UP", String(r.trend));
  check(trendText(r) === "Up from 60% the week before", "and says so in plain words", trendText(r));
  check(r.needsAttention?.subject === "ENGLISH" && r.needsAttention.averagePercent === 50,
    "the weakest subject is English, at 50%", JSON.stringify(r.needsAttention));
  check(r.strongest?.subject === "MATHS" && r.strongest.averagePercent === 90,
    "the strongest is Maths, at 90%", JSON.stringify(r.strongest));
  check(practiceText(practiceFor(r)) === REPORT_TEXT.practice.ENGLISH,
    "the practice line is the English one", practiceText(practiceFor(r)));

  const lastWeek = await tariroParent.session.get(`${REPORT}?week=last`);
  const lw: WeeklyReport | undefined = lastWeek.body?.report;
  check(lastWeek.status === 200 && !!lw, "the Last week view loads", `${lastWeek.status}`);
  check(lw?.averagePercent === 60 && lw.trend === null && lw.previousWeekAveragePercent === null,
    "last week: 60%, with nothing the week before it to compare", JSON.stringify(lw && { a: lw.averagePercent, t: lw.trend }));
  // The real database may hold Stage 5 homework from last week she never did.
  const praiseOrHandIn = (x: WeeklyReport) => x.homework.completed < x.homework.due ? "handIn" : "keepGoing";
  check(!!lw && lw.needsAttention === null && practiceFor(lw).kind === praiseOrHandIn(lw),
    "one subject marked, so no weakest and a general practice line", JSON.stringify(lw && practiceFor(lw)));

  // =======================================================================
  section("Nyasha's week: one subject, nothing the week before");
  // =======================================================================

  const ny = await nyashaParent.session.get(REPORT);
  const n: WeeklyReport | undefined = ny.body?.report;
  check(ny.status === 200 && !!n, "Nyasha's parent's report loads", `${ny.status}`);
  check(n?.averagePercent === 70 && n.previousWeekAveragePercent === null && n.trend === null,
    "70%, and no comparison rather than a rise from nothing", JSON.stringify(n && { a: n.averagePercent, t: n.trend }));
  check(n?.needsAttention === null && !!n && practiceFor(n).kind === praiseOrHandIn(n),
    "one subject: no weakest named, the general line");
  const nyLast = await nyashaParent.session.get(`${REPORT}?week=last`);
  const nl: WeeklyReport | undefined = nyLast.body?.report;
  check(nyLast.status === 200 && nl?.averagePercent === null && practiceFor(nl).kind === (nl.homework.due === 0 ? "nothingSet" : "handIn"),
    "last week she handed nothing in: no average, and no praise", JSON.stringify(nl && practiceFor(nl)));

  // =======================================================================
  section("\"Try Again\" on last week's work stays in last week");
  // =======================================================================

  const themba = await makePupil("Themba", "Stage 5");
  const thembaParent = await makeParent("Themba", themba);
  // Last week: auto-marked Maths 0/10 and Science 9/10 = 45%. This week: English 6/10.
  const auto = await storage.createAssignment({
    subject: "MATHS", form: "Stage 5", title: `Weekly report check retry ${stamp}`, instructions: "Made-up homework.",
    questions: [{ id: "q1", type: "true_false", questionText: "Made up: 2 + 2 = 4", maxScore: 10, correctBool: true }],
    dueDate: weekBeforeThursday, totalMarks: 10, createdById: chipo.id,
  } as any);
  onCleanup(`paper ${auto.id}`, () => storage.deleteAssignment(auto.id));
  await handInAndMark(themba, auto, 0, lastWeekTime);
  await handInAndMark(themba, await makePaper("Stage 5", "SCIENCE", weekBeforeThursday), 9, lastWeekTime);
  await handInAndMark(themba, await makePaper("Stage 5", "ENGLISH", today), 6);
  const thembaReads = async (q = ""): Promise<WeeklyReport | undefined> =>
    (await thembaParent.session.get(REPORT + q)).body?.report;

  const before = await thembaReads();
  check(before?.averagePercent === 60 && before.previousWeekAveragePercent === 45 && before.trend === "up",
    "before the retry: 60%, up from 45%", JSON.stringify(before && [before.averagePercent, before.previousWeekAveragePercent]));
  const [autoSub] = await storage.getSubmissions({ assignmentId: auto.id, studentId: themba.id });
  for (const [go, answerText] of [["first", "true"], ["second", "true"]] as const) {
    const retry = await themba.session.put(`/api/submissions/${autoSub.id}`, { answers: [{ questionId: "q1", answerText }] });
    check(retry.status === 200 && retry.body?.mark?.totalScore === 10, `the ${go} retry is marked 10/10`, `${retry.status} ${retry.body?.mark?.totalScore}`);
  }
  const [retried] = await storage.getSubmissions({ assignmentId: auto.id, studentId: themba.id });
  check(retried.firstSubmittedAt?.getTime() === autoSub.submittedAt.getTime() && retried.submittedAt > autoSub.submittedAt,
    "two retries later the first hand-in time is still kept", String(retried.firstSubmittedAt));
  const after = await thembaReads();
  check(after?.averagePercent === 60 && after.strongest?.subject === "ENGLISH" && after.needsAttention === null,
    "this week is still only this week's English, 60%", JSON.stringify(after && [after.averagePercent, after.strongest]));
  check(after?.previousWeekAveragePercent === 95, "and the week before has both pieces, with the better mark: 95%", String(after?.previousWeekAveragePercent));
  const afterLast = await thembaReads("?week=last");
  check(afterLast?.averagePercent === 95 && afterLast.daysActive === 1,
    "the Last week view agrees, and still counts the day it was done", JSON.stringify(afterLast && [afterLast.averagePercent, afterLast.daysActive]));

  // =======================================================================
  section("A parent can never read another child's report");
  // =======================================================================

  check(!mine.text.includes(nyasha.fullName), "Nyasha's name is nowhere in Tariro's parent's report");
  const withId = await tariroParent.session.get(`${REPORT}?studentId=${nyasha.id}`);
  check(withId.status === 200 && withId.body?.report?.child?.id === tariro.id && !withId.text.includes(nyasha.fullName),
    "?studentId= of another child is ignored: it is still Tariro's report", `${withId.status} ${withId.body?.report?.child?.id}`);
  const lastWithId = await tariroParent.session.get(`${REPORT}?week=last&studentId=${nyasha.id}`);
  check(lastWithId.status === 200 && lastWithId.body?.report?.child?.id === tariro.id,
    "the same on the Last week view", `${lastWithId.status}`);
  for (const [address, what] of [
    [`/api/students/${nyasha.id}/weekly-report`, "the teacher's address for Nyasha's report"],
    [`/api/students/${nyasha.id}/weekly-report/whatsapp`, "the WhatsApp message for Nyasha"],
    [`/api/students/${tariro.id}/weekly-report`, "even the teacher's address for her OWN child"],
    ["/api/weekly-reports/pupils", "the teacher's list of pupils"],
  ] as const) {
    const res = await tariroParent.session.get(address);
    check(res.status === 403 && !res.text.includes(nyasha.fullName), `refused: ${what}`, String(res.status));
  }
  const nyashaSeesOwn = await nyashaParent.session.get(REPORT);
  check(nyashaSeesOwn.body?.report?.child?.id === nyasha.id && !nyashaSeesOwn.text.includes(tariro.fullName),
    "and the wall holds the other way: Nyasha's parent sees only Nyasha");

  // =======================================================================
  section("A teacher sees only pupils in their own classes");
  // =======================================================================

  const teacherReport_ = (who: { session: Session }, pupil: { id: number }) =>
    who.session.get(`/api/students/${pupil.id}/weekly-report`);

  // Read again now: Themba's papers have added to Stage 5's homework since.
  const parentNow = await tariroParent.session.get(REPORT);
  const chipoTariro = await teacherReport_(chipo, tariro);
  check(chipoTariro.status === 200 && chipoTariro.body?.report?.child?.id === tariro.id,
    "Chipo (Stage 5) reads Tariro's report", String(chipoTariro.status));
  check(JSON.stringify(chipoTariro.body?.report) === JSON.stringify(parentNow.body?.report),
    "and it is exactly the report Tariro's parent was sent, figure for figure");
  const chipoNyasha = await teacherReport_(chipo, nyasha);
  check(chipoNyasha.status === 404 && chipoNyasha.body?.code === "studentNotFound" && !chipoNyasha.text.includes(nyasha.fullName),
    "Chipo gets 404 for Nyasha (Stage 6), and not her name", `${chipoNyasha.status} ${chipoNyasha.body?.code}`);
  const chipoNobody = await chipo.session.get("/api/students/999999999/weekly-report");
  check(chipoNobody.status === 404 && chipoNobody.body?.code === chipoNyasha.body?.code,
    "the same answer as for a pupil who does not exist", `${chipoNobody.status}`);
  const chipoWhatsappNyasha = await chipo.session.get(`/api/students/${nyasha.id}/weekly-report/whatsapp`);
  check(chipoWhatsappNyasha.status === 404 && !chipoWhatsappNyasha.text.includes(nyasha.fullName),
    "and 404 for Nyasha's WhatsApp message", String(chipoWhatsappNyasha.status));
  const chipoWhatsapp = await chipo.session.get(`/api/students/${tariro.id}/weekly-report/whatsapp`);
  const text: string = chipoWhatsapp.body?.message ?? "";
  check(chipoWhatsapp.status === 200 && text.includes("Up from 60% the week before") && text.includes(REPORT_TEXT.practice.ENGLISH),
    "Tariro's WhatsApp message carries the comparison and the practice line", String(chipoWhatsapp.status));

  const faraiNyasha = await teacherReport_(farai, nyasha);
  const faraiTariro = await teacherReport_(farai, tariro);
  check(faraiNyasha.status === 200 && faraiNyasha.body?.report?.child?.id === nyasha.id,
    "Farai (Stage 6) reads Nyasha's report", String(faraiNyasha.status));
  check(faraiTariro.status === 404, "and gets 404 for Tariro", String(faraiTariro.status));

  const gammaTariro = await teacherReport_(gamma, tariro);
  const gammaNyasha = await teacherReport_(gamma, nyasha);
  check(gammaTariro.status === 404 && gammaNyasha.status === 404,
    "a teacher with no classes reads nobody's", `${gammaTariro.status} ${gammaNyasha.status}`);

  const rudoTariro = await teacherReport_(rudo, tariro);
  const rudoNyasha = await teacherReport_(rudo, nyasha);
  check(rudoTariro.status === 200 && rudoNyasha.status === 200,
    "an administrator reads both, with no classes ticked", `${rudoTariro.status} ${rudoNyasha.status}`);

  // =======================================================================
  section("The teacher's list of pupils");
  // =======================================================================

  const PUPILS = "/api/weekly-reports/pupils";
  const chipoList = await chipo.session.get(PUPILS);
  const chipoPupils: any[] = Array.isArray(chipoList.body?.pupils) ? chipoList.body.pupils : [];
  check(chipoList.status === 200 && Array.isArray(chipoList.body?.pupils), "Chipo's list loads", String(chipoList.status));
  check(JSON.stringify(chipoList.body?.classes) === JSON.stringify(["Stage 5"]), "with her one class", JSON.stringify(chipoList.body?.classes));
  check(chipoPupils.some((p) => p.id === tariro.id), "Tariro is on it");
  check(chipoPupils.length > 0 && chipoPupils.every((p) => p.form === "Stage 5") && !chipoList.text.includes(nyasha.fullName),
    "only Stage 5 pupils, and Nyasha nowhere");
  check(chipoPupils.length > 0 && chipoPupils.every((p) => Object.keys(p).sort().join() === "form,fullName,id"),
    "each pupil carries only an id, a name and a class (no card code, no password)", JSON.stringify(chipoPupils[0]));

  const gammaList = await gamma.session.get(PUPILS);
  check(gammaList.status === 200 && Array.isArray(gammaList.body?.classes) && gammaList.body.classes.length === 0
    && Array.isArray(gammaList.body?.pupils) && gammaList.body.pupils.length === 0,
    "a teacher with no classes gets an empty list", JSON.stringify(gammaList.body?.classes));

  const rudoList = await rudo.session.get(PUPILS);
  const rudoPupils: any[] = Array.isArray(rudoList.body?.pupils) ? rudoList.body.pupils : [];
  check(rudoList.status === 200 && rudoPupils.some((p) => p.id === tariro.id) && rudoPupils.some((p) => p.id === nyasha.id),
    "an administrator's list has every class, Tariro and Nyasha both", String(rudoList.status));

  // =======================================================================
  section("Pupils and strangers get nothing");
  // =======================================================================

  const nobody = new Session();
  for (const address of [`/api/students/${tariro.id}/weekly-report`, PUPILS, REPORT]) {
    const res = await nobody.get(address);
    check(res.status === 401 && !res.text.includes(tariro.fullName), `signed out: ${address} is 401`, String(res.status));
  }
  const pupilAsks = await tariro.session.get(`/api/students/${tariro.id}/weekly-report`);
  check(pupilAsks.status === 401, "a pupil cannot use the teacher's address, even for herself", String(pupilAsks.status));
  const pupilList = await tariro.session.get(PUPILS);
  check(pupilList.status === 401 && !pupilList.text.includes(nyasha.fullName), "or read the list of pupils", String(pupilList.status));
}

void runCheck(main, () => {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`  ${passed} passed, ${failed} failed`);
  console.log(`${"=".repeat(60)}\n`);
  return failed === 0;
});
