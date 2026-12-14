// The weekly parent report.
//
// This file holds the parts that do not touch the database: the shape of a
// report, the maths for working out which week we mean, and the WhatsApp
// message. The figures themselves are gathered in server/weekly-report.ts.
//
// Keeping the message here means the parent's on-screen report and the
// WhatsApp text the school sends are built from ONE set of numbers, so the two
// can never quietly disagree with each other.
//
// All user-facing wording is grouped in REPORT_TEXT at the bottom, so it can be
// swapped for Portuguese later without hunting through the logic.

/** One subject's average for the week. */
export type SubjectScore = {
  subject: string;
  averagePercent: number;
  marked: number; // how many marked pieces that average is based on
};

export type WeeklyReport = {
  child: { id: number; fullName: string; form: string };
  week: { start: string; end: string; label: string }; // YYYY-MM-DD, YYYY-MM-DD, human label

  // Days in the week the child handed something in. This is NOT school
  // attendance — the portal has no attendance register — so it is always
  // labelled as homework activity, never as days present.
  daysActive: number;

  homework: {
    due: number;        // assignments due this week for this child
    completed: number;  // how many of those they handed in
  };

  // Average across MARKED work only. Null when nothing was marked this week,
  // which is different from an average of zero.
  averagePercent: number | null;

  // The same average for the week BEFORE this one, and which way it moved.
  // Null when that week had nothing marked. `trend` is null when either week
  // had nothing marked, because there is nothing honest to compare.
  previousWeekAveragePercent: number | null;
  trend: Trend | null;

  strongest: SubjectScore | null;
  needsAttention: SubjectScore | null;

  streak: { current: number; longest: number };
};

/** Which way the average moved since the week before. */
export type Trend = "up" | "down" | "same";

// --- Up or down since the week before -------------------------------------

/**
 * A change smaller than this many points reads as "about the same". A child
 * going from 71% to 70% has not had a worse week in any way a parent should
 * worry about, and the word "down" would make them worry.
 */
export const TREND_SAME_WITHIN = 3;

/**
 * Which way the average moved. Null when either week had nothing marked:
 * "up from nothing" would be a rise that never happened.
 */
export function trendFrom(thisWeek: number | null, weekBefore: number | null): Trend | null {
  if (thisWeek === null || weekBefore === null) return null;
  const change = thisWeek - weekBefore;
  if (Math.abs(change) < TREND_SAME_WITHIN) return "same";
  return change > 0 ? "up" : "down";
}

// --- Something to practise ------------------------------------------------

/**
 * Which ready-made practice line the report shows. No AI: one of a short,
 * fixed set of sentences, picked from the figures.
 *
 * - "subject"    — a weakest subject was named, or the only subject marked
 *                  went badly, so that subject's own sentence.
 * - "handIn"     — homework is still missing.
 * - "keepGoing"  — one subject marked, it went well enough and nothing is
 *                  missing. Praise is only for a week that earned it.
 * - "waiting"    — everything is handed in and the teacher has not marked it
 *                  yet. The child has done their part, so never "hand it in".
 * - "nothingSet" — no homework was set, so there is nothing to hand in.
 *
 * Only the KIND and the subject code travel; the screen and the message pick
 * the words, so a parent reads it in their own language.
 */
export type Practice =
  | { kind: "subject"; subject: string }
  | { kind: "keepGoing" }
  | { kind: "handIn" }
  | { kind: "waiting" }
  | { kind: "nothingSet" };

/** Below this average, a lone subject gets its practice tip rather than praise. */
export const PRACTICE_BELOW = 50;

export function practiceFor(
  report: Pick<WeeklyReport, "averagePercent" | "strongest" | "needsAttention" | "homework">,
): Practice {
  const { averagePercent, strongest, needsAttention, homework } = report;
  if (needsAttention) return { kind: "subject", subject: needsAttention.subject };
  // With one subject marked, `strongest` is that subject, however it went.
  if (strongest && strongest.averagePercent < PRACTICE_BELOW) {
    return { kind: "subject", subject: strongest.subject };
  }
  if (homework.completed < homework.due) return { kind: "handIn" };
  if (averagePercent !== null) return { kind: "keepGoing" };
  return homework.due === 0 ? { kind: "nothingSet" } : { kind: "waiting" };
}

/** The words for a trend, e.g. "Up from 60% the week before". */
export function trendText(
  report: Pick<WeeklyReport, "trend" | "previousWeekAveragePercent">,
  text: TrendWords = REPORT_TEXT,
): string {
  const before = report.previousWeekAveragePercent;
  if (report.trend === null || before === null) return text.trendNone;
  if (report.trend === "up") return text.trendUp(before);
  if (report.trend === "down") return text.trendDown(before);
  return text.trendSame(before);
}

/**
 * The words for the practice line, in whichever language `text` is.
 * `nameOf` turns a subject code into a name, for a subject with no sentence of
 * its own; the screen passes its translated subject names.
 */
export function practiceText(
  practice: Practice,
  text: PracticeWords = REPORT_TEXT,
  nameOf: (subject: string) => string = subjectLabel,
): string {
  if (practice.kind === "handIn") return text.practiceHandIn;
  if (practice.kind === "keepGoing") return text.practiceKeepGoing;
  if (practice.kind === "waiting") return text.practiceWaiting;
  if (practice.kind === "nothingSet") return text.practiceNothingSet;
  const own = text.practice[practice.subject];
  return own ?? text.practiceAnySubject(nameOf(practice.subject));
}

// The parts of the wording the two functions above need. Typed loosely
// (string, not the exact English) so the Portuguese dictionary fits too.
type TrendWords = {
  trendNone: string;
  trendUp: (before: number) => string;
  trendDown: (before: number) => string;
  trendSame: (before: number) => string;
};
type PracticeWords = {
  practiceHandIn: string;
  practiceKeepGoing: string;
  practiceWaiting: string;
  practiceNothingSet: string;
  practice: Record<string, string>;
  practiceAnySubject: (subject: string) => string;
};

// --- Week maths -----------------------------------------------------------
// Weeks run Monday to Sunday. Days are plain YYYY-MM-DD strings in CAT
// (Mozambique time), the same way streaks already count them.

const DAY_MS = 86400000;

const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const parseDay = (day: string) => Date.parse(day + "T00:00:00Z");

/** The Monday on or before `day`. */
export function mondayOf(day: string): string {
  const t = parseDay(day);
  const weekday = new Date(t).getUTCDay(); // 0 = Sunday
  const backToMonday = (weekday + 6) % 7;  // Monday = 0
  return toDay(t - backToMonday * DAY_MS);
}

/** Add days to a YYYY-MM-DD day. */
export function addDays(day: string, days: number): string {
  return toDay(parseDay(day) + days * DAY_MS);
}

/** Is `day` inside [start, end]? All three are YYYY-MM-DD. */
export function isWithin(day: string, start: string, end: string): boolean {
  return day >= start && day <= end;
}

/**
 * The week to report on.
 *
 * `offset` 0 is the week we are in now, 1 is the week just gone — which is the
 * one the school wants when it sends a summary out on a Friday.
 */
export function weekWindow(today: string, offset = 0): { start: string; end: string; label: string } {
  const start = addDays(mondayOf(today), -7 * offset);
  const end = addDays(start, 6);
  return { start, end, label: formatWeekLabel(start, end) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "1 Sep – 7 Sep 2026", or "29 Sep – 5 Oct 2026" across a month boundary. */
export function formatWeekLabel(start: string, end: string): string {
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  const left = `${sd} ${MONTHS[sm - 1]}${sy !== ey ? ` ${sy}` : ""}`;
  const right = `${ed} ${MONTHS[em - 1]} ${ey}`;
  return `${left} – ${right}`;
}

// --- Subject names --------------------------------------------------------

/**
 * How a subject is written for a person to read. Subjects are stored as codes
 * (MATHS, BUSINESS_STUDIES), which must never reach a parent — on screen or in
 * a message. Kept here so both say exactly the same thing.
 *
 * Same wording as the daily homework report's SUBJECT_LABELS.
 */
export const SUBJECT_LABELS: Record<string, string> = {
  MATHS: "Maths",
  ENGLISH: "English",
  SCIENCE: "Science",
  PHYSICS: "Physics",
  CHEMISTRY: "Chemistry",
  BIOLOGY: "Biology",
  ECONOMICS: "Economics",
  BUSINESS_STUDIES: "Business Studies",
  GEOGRAPHY: "Geography",
  COMPUTER_SCIENCE: "Computer Science",
  HISTORY: "History",
  ACCOUNTING: "Accounting",
};

/**
 * A subject as a parent should read it. Falls back to tidying the code itself
 * (BUSINESS_STUDIES -> "Business Studies") so a subject added to the database
 * later still reads properly before anyone updates the list above.
 */
export function subjectLabel(subject: string): string {
  if (SUBJECT_LABELS[subject]) return SUBJECT_LABELS[subject];
  return subject
    .split("_")
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

// --- The WhatsApp message -------------------------------------------------

/**
 * The report as a message the school can paste into WhatsApp.
 *
 * Follows the style already used by the daily homework report
 * (client/src/pages/teacher/daily-report.tsx): *asterisks* for bold, short
 * lines, a blank line between sections, and the school's sign-off at the end.
 */
export function buildWhatsAppReport(report: WeeklyReport): string {
  const t = REPORT_TEXT;
  const lines: string[] = [];

  lines.push(`*${t.title}*`);
  lines.push(`${t.child}: ${report.child.fullName}`);
  lines.push(`${t.classLabel}: ${report.child.form}`);
  lines.push(`${t.week}: ${report.week.label}`);
  lines.push("");

  lines.push(`*${t.thisWeek}*`);
  lines.push(`${t.daysActive}: ${report.daysActive}`);
  lines.push(`${t.homework}: ${report.homework.completed} ${t.of} ${report.homework.due}`);
  lines.push(
    `${t.average}: ${report.averagePercent === null ? t.nothingMarked : `${report.averagePercent}%`}`
  );
  lines.push(`${t.streak}: ${report.streak.current} ${dayWord(report.streak.current)}`);
  lines.push("");

  if (report.strongest) {
    lines.push(`*${t.strongest}*`);
    lines.push(`${subjectLabel(report.strongest.subject)} — ${report.strongest.averagePercent}%`);
    lines.push("");
  }

  if (report.needsAttention) {
    lines.push(`*${t.needsAttention}*`);
    lines.push(`${subjectLabel(report.needsAttention.subject)} — ${report.needsAttention.averagePercent}%`);
    lines.push("");
  }

  // The same two lines the parent sees in their portal, so the message and the
  // screen never tell a family different things.
  lines.push(`*${t.trendTitle}*`);
  lines.push(trendText(report));
  lines.push("");

  lines.push(`*${t.practiceTitle}*`);
  lines.push(practiceText(practiceFor(report)));
  lines.push("");

  lines.push(`*${t.messageForParents}*`);
  lines.push(closingMessage(report));
  lines.push("");
  lines.push(t.signOff);

  return lines.join("\n");
}

/** "day" or "days" — kept as a function so other languages can change it. */
function dayWord(n: number): string {
  return n === 1 ? REPORT_TEXT.day : REPORT_TEXT.days;
}

/**
 * The closing paragraph, chosen from what the week actually looked like.
 *
 * A parent should be told the truth plainly: praise when the work is done,
 * a clear nudge when it is not, and no pretending there is progress to report
 * when nothing was handed in at all.
 */
function closingMessage(report: WeeklyReport): string {
  const t = REPORT_TEXT;
  const { due, completed } = report.homework;

  if (due === 0) return t.closingNoHomeworkSet;
  if (completed === 0) return t.closingNoneDone;
  if (completed < due) return t.closingSomeMissing(due - completed);
  return t.closingAllDone;
}

// --- Wording --------------------------------------------------------------
// Everything a parent reads lives here, so the report can be translated by
// changing this one block.

export const REPORT_TEXT = {
  title: "Weekly report",
  child: "Learner",
  classLabel: "Class",
  week: "Week",

  // The heading over the figures. The dates are on the line above it.
  thisWeek: "The week",
  // Deliberately not "days attended": the portal has no attendance register,
  // and this counts days the child worked on homework.
  daysActive: "Days active on homework",
  daysActiveNote:
    '"Days active on homework" counts the days your child handed work in. It is not a record of school attendance.',
  homework: "Homework completed",
  of: "of",
  average: "Average",
  nothingMarked: "nothing marked yet",
  streak: "Current streak",
  day: "day",
  days: "days",

  strongest: "Strongest subject",
  needsAttention: "Needs attention",

  // Up or down since the week before. "The week before" rather than "last
  // week", because on the "Last week" view the comparison is a week earlier.
  trendTitle: "Compared with the week before",
  trendUp: (before: number) => `Up from ${before}% the week before`,
  trendDown: (before: number) => `Down from ${before}% the week before`,
  trendSame: (before: number) => `About the same as the week before (${before}%)`,
  trendNone: "Nothing to compare yet — one of the two weeks has no marked work.",

  // One ready-made practice line. A sentence per subject, keyed by the code
  // the database stores. Short, practical, and something a parent can do at
  // home without being a teacher. None of them says "this week": the same
  // sentences are shown on the Last week view, which WhatsApp opens on.
  practiceTitle: "Something to practise",
  practice: {
    MATHS: "Spend 10 minutes a day on times tables or simple sums together.",
    ENGLISH: "Read together for 10 minutes a day and ask what the story was about.",
    SCIENCE: "Ask your child to explain one thing they learnt in Science.",
    PHYSICS: "Ask your child to go over one Physics formula and what each letter means.",
    CHEMISTRY: "Ask your child to go over the latest Chemistry words and what they mean.",
    BIOLOGY: "Ask your child to draw and label one diagram from the latest Biology topic.",
    ECONOMICS: "Ask your child to explain one Economics idea using an example from home.",
    BUSINESS_STUDIES: "Ask your child to explain one Business Studies idea using a local shop as an example.",
    GEOGRAPHY: "Look at a map together and ask your child about the latest Geography topic.",
    COMPUTER_SCIENCE: "Ask your child to explain, step by step, one thing they learnt in Computer Science.",
    HISTORY: "Ask your child to tell you the story of the latest History topic in order.",
    ACCOUNTING: "Ask your child to go over one recent Accounting exercise again.",
  } as Record<string, string>,
  // A subject added later, before anyone has written its own sentence.
  practiceAnySubject: (subject: string) =>
    `Ask your child to go over the latest ${subject} work with you for 10 minutes.`,
  practiceKeepGoing: "Keep up the good habit: a little homework every day, at the same time.",
  practiceHandIn: "Help your child hand in the homework still to be done, so the teacher can mark it.",
  practiceWaiting: "The homework is handed in and waiting to be marked. Ask your child to tell you what it was about.",
  practiceNothingSet: "There is no homework to hand in. Reading together for 10 minutes a day keeps the habit going.",

  messageForParents: "Message for parents",
  closingAllDone:
    "All the homework for the week was handed in. Thank you for supporting your child at home — it shows.",
  closingSomeMissing: (n: number) =>
    `${n} ${n === 1 ? "piece" : "pieces"} of homework for the week ${n === 1 ? "was" : "were"} not handed in. Please help your child catch up so they do not fall behind.`,
  closingNoneDone:
    "None of the homework for the week was handed in. Please talk to your child and contact us if anything is making it difficult — we would rather help early.",
  closingNoHomeworkSet:
    "No homework was due for your child in the week, so there is nothing outstanding.",

  signOff: "— On Point Education Centre",
};
