/**
 * The AI tutor, the server half: "Explain this" on a marked homework question,
 * and the homework helper on the dashboard ("ask"). The rules and the exact
 * instruction texts are in shared/tutor.ts. Both go through the same call to
 * the AI and the same limits below.
 *
 * THE API KEY LIVES HERE AND NOWHERE ELSE. It is read from ANTHROPIC_API_KEY
 * in this one file and handed only to Anthropic's library, which sends it to
 * the API. No reply to a browser carries it, and a failure is answered with a
 * short code, never with the library's own error text. (The web page could not
 * read it anyway: Vite only gives the browser settings whose names start with
 * VITE_.) With no key set, the tutor is simply switched off.
 *
 * Costs are kept small three ways: a small, cheap model (Haiku); a limit per
 * learner per school day, and one for the whole school; and a reply that worked
 * is kept, so asking about the same answer again is free.
 */

import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import { storage } from "./storage";
import { streakToday } from "./streaks";
import {
  TUTOR_ASK_DAILY_LIMIT, TUTOR_DAILY_LIMIT, TUTOR_MODEL, TUTOR_PART_MAX, TUTOR_SCHOOL_DAILY_LIMIT,
  askInstruction, askRequest, tutorInstruction, tutorRequest,
  type AskReply, type TutorAsk, type TutorKind, type TutorQuestion, type TutorReply,
} from "@shared/tutor";

/**
 * How long to wait for the AI before giving up on one try. With the one retry
 * the library makes, a child waits at most about 25 seconds, and the page
 * itself gives up at 30.
 */
const WAIT_MS = 12_000;

function apiKey(): string | null {
  return process.env.ANTHROPIC_API_KEY?.trim() || null;
}

/** Is the tutor switched on? Only when the school has set a key. */
export function tutorSwitchedOn(): boolean {
  return apiKey() !== null;
}

/** The school's own limit for one day, if it set one; otherwise the default. */
function schoolDailyLimit(): number {
  const set = Number(process.env.TUTOR_SCHOOL_DAILY_LIMIT);
  return Number.isInteger(set) && set > 0 ? set : TUTOR_SCHOOL_DAILY_LIMIT;
}

let client: Anthropic | null = null;
let clientKey: string | null = null;
function claude(key: string): Anthropic {
  if (!client || clientKey !== key) {
    // The key is passed in on purpose, and the other ways the library can find
    // a sign-in (a token setting, a profile saved on the computer) are turned
    // off, so the tutor only ever runs on the key the school set.
    client = new Anthropic({ apiKey: key, authToken: null, credentials: null, timeout: WAIT_MS, maxRetries: 1 });
    clientKey = key;
  }
  return client;
}

/** The shape "Explain this" must answer in: the five parts the screen shows. */
const ReplySchema = z.object({
  explanation: z.string(),
  example: z.string(),
  practiceQuestion: z.string(),
  practiceAnswer: z.string(),
  encouragement: z.string(),
});

/** The shape a dashboard question must answer in. */
const AskSchema = z.object({
  onTopic: z.boolean(),
  answer: z.string(),
  example: z.string(),
  encouragement: z.string(),
});

const filled = (part: unknown) => typeof part === "string" && part.trim() !== "" && part.length <= TUTOR_PART_MAX;

/** An explanation is only shown if every part is there and none has run on far too long. */
function usableReply(reply: TutorReply | null | undefined): reply is TutorReply {
  if (!reply) return false;
  return Object.values(reply).every(filled);
}

/** A question's answer needs its words and encouragement; the example may be empty (off topic). */
function usableAskReply(reply: AskReply | null | undefined): reply is AskReply {
  if (!reply || typeof reply.onTopic !== "boolean") return false;
  return filled(reply.answer) && filled(reply.encouragement) && typeof reply.example === "string" && reply.example.length <= TUTOR_PART_MAX;
}

/**
 * Ask the AI once, for either use. Never throws: anything that goes wrong is
 * just "no reply".
 */
async function callClaude<T>(
  system: string, request: string, schema: z.ZodType<T>, usable: (reply: T | null | undefined) => boolean,
): Promise<T | null> {
  const key = apiKey();
  if (!key) return null;
  try {
    const response = await claude(key).messages.parse({
      model: TUTOR_MODEL,
      // Room for its short thinking and a reply under 90 words.
      max_tokens: 2000,
      system,
      messages: [{ role: "user", content: request }],
      // Low effort: a short answer for a child needs little thinking, and costs less.
      output_config: { effort: "low", format: zodOutputFormat(schema) },
    });
    if (response.stop_reason !== "end_turn") {
      console.warn(`[tutor] the AI stopped early (${response.stop_reason})`);
      return null;
    }
    const reply = response.parsed_output as T | null;
    if (!usable(reply)) {
      console.warn("[tutor] the AI's reply was not in the expected shape");
      return null;
    }
    return reply;
  } catch (error) {
    // Only the kind of failure is logged, never the error itself, so nothing
    // the library put into it (a request, a header) can end up in a log.
    const what = error instanceof Anthropic.APIError ? `status ${error.status ?? "none"}` : (error as Error)?.name ?? "unknown";
    console.warn(`[tutor] the AI could not be reached (${what})`);
    return null;
  }
}

/**
 * One explanation from the AI. Exported only for `npm run tutor:try`; the app
 * goes through explainWithLimits.
 */
export function askClaude(question: TutorQuestion): Promise<TutorReply | null> {
  return callClaude(tutorInstruction(question.form, question.language), tutorRequest(question), ReplySchema, usableReply);
}

/**
 * One answer to a dashboard question. Exported only for `npm run tutor:try`;
 * the app goes through askWithLimits.
 */
export function askClaudeQuestion(ask: TutorAsk): Promise<AskReply | null> {
  return callClaude(askInstruction(ask.form, ask.language), askRequest(ask), AskSchema, usableAskReply);
}

/** A fingerprint of an answer or a question, to spot the same one again without storing it. */
export function answerFingerprint(language: string, answer: string): string {
  return createHash("sha256").update(`${language}\n${answer}`).digest("hex").slice(0, 32);
}

const DAILY_LIMIT: Record<TutorKind, number> = { explain: TUTOR_DAILY_LIMIT, ask: TUTOR_ASK_DAILY_LIMIT };

/** How many of this kind the learner has left today. */
async function leftToday(kind: TutorKind, studentId: number): Promise<number> {
  const used = await storage.countTutorRequests(streakToday(), studentId, undefined, kind);
  return Math.max(0, DAILY_LIMIT[kind] - used);
}

/** How many explanations this learner has left today. */
export function explanationsLeft(studentId: number): Promise<number> {
  return leftToday("explain", studentId);
}

/** How many dashboard questions this learner has left today. */
export function questionsLeft(studentId: number): Promise<number> {
  return leftToday("ask", studentId);
}

type LimitCode = "tutorDailyLimit" | "tutorAskDailyLimit" | "tutorSchoolLimit" | "tutorUnavailable";
export type LimitedOutcome<T> =
  | { ok: true; reply: T; fromEarlier: boolean; left: number }
  | { ok: false; code: LimitCode; left: number };
export type ExplainOutcome = LimitedOutcome<TutorReply>;
export type AskOutcome = LimitedOutcome<AskReply>;

/**
 * One request to the AI, within the limits. Used by both kinds.
 *
 * The request is written down FIRST and counted SECOND. Each request then
 * counts only the requests up to and including its own row, so two taps
 * arriving together agree on which came first, and the limit cannot be passed
 * by tapping fast. A request over the limit is taken back; one that fails is
 * marked "failed", and neither counts. The learner's limit counts their own
 * kind only; the school's counts both.
 */
async function withLimits<T>(args: {
  kind: TutorKind; studentId: number; submissionId: number; questionId: string; answerKey: string;
  ask: () => Promise<T | null>;
}): Promise<LimitedOutcome<T>> {
  const { kind, studentId } = args;
  const catDay = streakToday();

  // The same question again: the reply already given, free.
  const earlier = await storage.findTutorReply(kind, studentId, args.submissionId, args.questionId, args.answerKey);
  if (earlier?.reply) {
    return { ok: true, reply: JSON.parse(earlier.reply) as T, fromEarlier: true, left: await leftToday(kind, studentId) };
  }

  const row = await storage.startTutorRequest({
    kind, studentId, catDay, submissionId: args.submissionId, questionId: args.questionId, answerKey: args.answerKey,
  });
  if ((await storage.countTutorRequests(catDay, studentId, row.id, kind)) > DAILY_LIMIT[kind]) {
    await storage.deleteTutorRequest(row.id);
    return { ok: false, code: kind === "ask" ? "tutorAskDailyLimit" : "tutorDailyLimit", left: 0 };
  }
  if ((await storage.countTutorRequests(catDay, null, row.id)) > schoolDailyLimit()) {
    await storage.deleteTutorRequest(row.id);
    return { ok: false, code: "tutorSchoolLimit", left: await leftToday(kind, studentId) };
  }

  const reply = await args.ask();
  if (!reply) {
    await storage.finishTutorRequest(row.id, "failed", null);
    return { ok: false, code: "tutorUnavailable", left: await leftToday(kind, studentId) };
  }
  await storage.finishTutorRequest(row.id, "ok", JSON.stringify(reply));
  return { ok: true, reply, fromEarlier: false, left: await leftToday(kind, studentId) };
}

/** One explanation of a marked homework question, within the limits. */
export function explainWithLimits(args: {
  studentId: number; submissionId: number; questionId: string; answerKey: string; question: TutorQuestion;
}): Promise<ExplainOutcome> {
  return withLimits({ ...args, kind: "explain", ask: () => askClaude(args.question) });
}

/**
 * One dashboard question, within the limits. Stored with submission 0 and the
 * subject as the "question", and a fingerprint of the question as its key.
 */
export function askWithLimits(args: { studentId: number; subjectCode: string; questionKey: string; ask: TutorAsk }): Promise<AskOutcome> {
  return withLimits({
    kind: "ask", studentId: args.studentId, submissionId: 0, questionId: args.subjectCode, answerKey: args.questionKey,
    ask: () => askClaudeQuestion(args.ask),
  });
}
