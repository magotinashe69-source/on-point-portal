/**
 * "Explain this", the AI tutor: the server half. The rules and the exact
 * instruction text are in shared/tutor.ts.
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
  TUTOR_DAILY_LIMIT, TUTOR_MODEL, TUTOR_PART_MAX, TUTOR_SCHOOL_DAILY_LIMIT,
  tutorInstruction, tutorRequest, type TutorQuestion, type TutorReply,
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

/** The shape the AI must answer in: the five parts the screen shows. */
const ReplySchema = z.object({
  explanation: z.string(),
  example: z.string(),
  practiceQuestion: z.string(),
  practiceAnswer: z.string(),
  encouragement: z.string(),
});

/** A reply is only shown if every part is there and none has run on far too long. */
function usableReply(reply: TutorReply | null | undefined): reply is TutorReply {
  if (!reply) return false;
  return Object.values(reply).every((part) => typeof part === "string" && part.trim() !== "" && part.length <= TUTOR_PART_MAX);
}

/**
 * Ask the AI once. Never throws: anything that goes wrong is just "no reply".
 * Exported only for `npm run tutor:try`; the app goes through explainWithLimits.
 */
export async function askClaude(question: TutorQuestion): Promise<TutorReply | null> {
  const key = apiKey();
  if (!key) return null;
  try {
    const response = await claude(key).messages.parse({
      model: TUTOR_MODEL,
      // Room for its short thinking and a reply under 150 words.
      max_tokens: 2000,
      system: tutorInstruction(question.form, question.language),
      messages: [{ role: "user", content: tutorRequest(question) }],
      // Low effort: a short explanation for a child needs little thinking, and costs less.
      output_config: { effort: "low", format: zodOutputFormat(ReplySchema) },
    });
    if (response.stop_reason !== "end_turn") {
      console.warn(`[tutor] the AI stopped early (${response.stop_reason})`);
      return null;
    }
    const reply = response.parsed_output;
    if (!usableReply(reply)) {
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

/** A fingerprint of an answer, to spot the same one again without storing it. */
export function answerFingerprint(language: string, answer: string): string {
  return createHash("sha256").update(`${language}\n${answer}`).digest("hex").slice(0, 32);
}

/** How many explanations this learner has left today. */
export async function explanationsLeft(studentId: number): Promise<number> {
  const used = await storage.countTutorRequests(streakToday(), studentId);
  return Math.max(0, TUTOR_DAILY_LIMIT - used);
}

export type ExplainOutcome =
  | { ok: true; reply: TutorReply; fromEarlier: boolean; left: number }
  | { ok: false; code: "tutorDailyLimit" | "tutorSchoolLimit" | "tutorUnavailable"; left: number };

/**
 * One explanation, within the limits.
 *
 * The request is written down FIRST and counted SECOND. Each request then
 * counts only the requests up to and including its own row, so two taps
 * arriving together agree on which came first, and the limit cannot be passed
 * by tapping fast. A request over the limit is taken back; one that fails is
 * marked "failed", and neither counts.
 */
export async function explainWithLimits(args: {
  studentId: number; submissionId: number; questionId: string; answerKey: string; question: TutorQuestion;
}): Promise<ExplainOutcome> {
  const catDay = streakToday();

  // The same question with the same answer: the reply already given, free.
  const earlier = await storage.findTutorReply(args.studentId, args.submissionId, args.questionId, args.answerKey);
  if (earlier?.reply) {
    return { ok: true, reply: JSON.parse(earlier.reply) as TutorReply, fromEarlier: true, left: await explanationsLeft(args.studentId) };
  }

  const row = await storage.startTutorRequest({
    studentId: args.studentId, catDay, submissionId: args.submissionId, questionId: args.questionId, answerKey: args.answerKey,
  });
  if ((await storage.countTutorRequests(catDay, args.studentId, row.id)) > TUTOR_DAILY_LIMIT) {
    await storage.deleteTutorRequest(row.id);
    return { ok: false, code: "tutorDailyLimit", left: 0 };
  }
  if ((await storage.countTutorRequests(catDay, null, row.id)) > schoolDailyLimit()) {
    await storage.deleteTutorRequest(row.id);
    return { ok: false, code: "tutorSchoolLimit", left: await explanationsLeft(args.studentId) };
  }

  const reply = await askClaude(args.question);
  if (!reply) {
    await storage.finishTutorRequest(row.id, "failed", null);
    return { ok: false, code: "tutorUnavailable", left: await explanationsLeft(args.studentId) };
  }
  await storage.finishTutorRequest(row.id, "ok", JSON.stringify(reply));
  return { ok: true, reply, fromEarlier: false, left: await explanationsLeft(args.studentId) };
}
