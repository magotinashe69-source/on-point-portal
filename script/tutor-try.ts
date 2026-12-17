// npm run tutor:try — ask the REAL AI for one explanation, to read how it teaches.
//
// Uses ANTHROPIC_API_KEY from .env (or the environment) and costs a fraction
// of a cent. The question is made up and carries no child's details. Nothing
// is saved and no daily limit is used.

import "dotenv/config";
import { askClaude, tutorSwitchedOn } from "../server/tutor";
import { tutorRequest, type TutorQuestion } from "../shared/tutor";
import { runCheck } from "./cleanup";

const QUESTION: TutorQuestion = {
  form: process.argv.includes("--form1") ? "Form 1" : "Stage 4",
  language: process.argv.includes("--pt") ? "pt" : "en",
  subject: "Maths",
  topic: "Fractions",
  questionText: "Which is bigger: 1/2 or 1/4?",
  choices: [],
  childAnswer: "1/4, because 4 is bigger than 2",
  rightAnswer: { kind: "key", text: "1/2" },
  score: 0,
  maxScore: 1,
};

async function main() {
  if (!tutorSwitchedOn()) {
    console.log("\nANTHROPIC_API_KEY is not set, so the helper is off. Put it in .env first.\n");
    return;
  }
  console.log("\nSending this (with the instruction in shared/tutor.ts):\n");
  console.log(tutorRequest(QUESTION));
  const started = Date.now();
  const reply = await askClaude(QUESTION);
  if (!reply) {
    console.log("\nNo reply: the AI could not be reached, or answered in the wrong shape. See the [tutor] line above.\n");
    process.exitCode = 1;
    return;
  }
  console.log(`\nThe reply (${((Date.now() - started) / 1000).toFixed(1)} seconds):\n`);
  for (const [part, text] of Object.entries(reply)) console.log(`${part}:\n  ${text}\n`);
}

runCheck(main, () => (process.exitCode ?? 0) === 0);
