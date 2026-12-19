/**
 * The homework helper on the dashboard, for Stage 3 and up: a friendly owl
 * that says hello, and a small panel where the learner picks a subject, types
 * ONE schoolwork question and gets a short, warm answer with an example. See
 * askInstruction() in shared/tutor.ts for exactly what the AI is told.
 *
 * It is not a chat: each question stands alone and nothing is remembered, so
 * it cannot drift into a conversation, and it stays cheap. Only the subject,
 * the question and the screen's language are sent. If the helper is slow or
 * fails, a kind sentence, and the try does not count.
 *
 * Shown only when the server says the helper is switched on (a key is set)
 * and the learner is in a class that may use it. Plain fetch, as in
 * ExplainThis.tsx, so a refusal shows its own words.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, RotateCcw, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { queryClient } from "@/lib/queryClient";
import { serverMessage, subjectName, useLanguage, useT } from "@/lib/i18n";
import { isTutorForm, tutorSubjects, TUTOR_QUESTION_MAX, TUTOR_QUESTION_MIN, type AskReply } from "@shared/tutor";

/** How long the page waits before saying the helper is busy. A little longer than the server waits. */
const PAGE_WAIT_MS = 30_000;

interface HelperStatus {
  available: boolean;
  askLeft: number;
  askLimit: number;
}

/** The owl, drawn here so there is no picture file to load (it works offline too). */
function Owl({ size = 72 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-hidden="true" data-testid="tutor-owl">
      <ellipse cx="50" cy="58" rx="34" ry="36" fill="#8B5E3C" />
      <ellipse cx="50" cy="66" rx="22" ry="24" fill="#E9C9A0" />
      <path d="M20 30 L28 14 L38 28 Z" fill="#8B5E3C" />
      <path d="M80 30 L72 14 L62 28 Z" fill="#8B5E3C" />
      <circle cx="36" cy="44" r="13" fill="#fff" />
      <circle cx="64" cy="44" r="13" fill="#fff" />
      <circle cx="37" cy="45" r="6" fill="#2B2B2B" />
      <circle cx="63" cy="45" r="6" fill="#2B2B2B" />
      <circle cx="39" cy="43" r="2" fill="#fff" />
      <circle cx="65" cy="43" r="2" fill="#fff" />
      <path d="M46 54 L54 54 L50 61 Z" fill="#F2A93B" />
      {/* A little graduation cap: the helper is a teacher. */}
      <path d="M30 22 L50 12 L70 22 L50 32 Z" fill="#1F3A60" />
      <path d="M66 24 L66 34" stroke="#F2A93B" strokeWidth="2" />
    </svg>
  );
}

export function TutorHelper({ form }: { form: string }) {
  const t = useT();
  const { language } = useLanguage();
  const forThisClass = isTutorForm(form);
  // The same status Explain this uses, so both counts stay in step.
  const { data: status } = useQuery<HelperStatus>({ queryKey: ["/api/tutor/status"], enabled: forThisClass });

  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [state, setState] = useState<"writing" | "asking" | "shown" | "problem">("writing");
  const [reply, setReply] = useState<AskReply | null>(null);
  const [problem, setProblem] = useState("");

  if (!forThisClass || !status?.available) return null;
  const left = status.askLeft ?? 0;
  const ready = !!subject && question.trim().length >= TUTOR_QUESTION_MIN && left > 0;

  async function ask() {
    if (!subject) return;
    setState("asking");
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), PAGE_WAIT_MS);
    try {
      const res = await fetch("/api/tutor/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ subject, question: question.trim(), language: language === "pt" ? "pt" : "en" }),
        signal: stop.signal,
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.success && body.reply) {
        setReply(body.reply as AskReply);
        setState("shown");
      } else {
        setProblem(serverMessage(t, body, t.server.tutorAskBusy));
        setState("problem");
      }
    } catch {
      // No answer in time, or no connection: the same kind sentence.
      setProblem(t.server.tutorAskBusy);
      setState("problem");
    } finally {
      clearTimeout(timer);
      queryClient.invalidateQueries({ queryKey: ["/api/tutor/status"] });
    }
  }

  function askAnother() {
    setQuestion("");
    setReply(null);
    setState("writing");
  }

  return (
    <Card className="mb-6 border-amber-300 dark:border-amber-800" data-testid="tutor-helper" data-state={open ? state : "closed"}>
      <CardContent className="p-4 space-y-4">
        {/* The owl and its hello. Tapping either opens the panel. */}
        <button
          type="button"
          className="w-full flex items-center gap-3 text-left rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={t.tutor.helperOpen}
          data-testid="button-tutor-open"
        >
          <Owl />
          <span className="relative rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-3 font-medium"
            data-testid="text-tutor-hello">
            {t.tutor.helperHello}
          </span>
        </button>

        {open && (
          <div className="space-y-3" aria-live="polite">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">{t.tutor.helperHeading}</p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} data-testid="button-tutor-ask-close">
                <X className="h-4 w-4 mr-1" aria-hidden="true" />
                {t.tutor.close}
              </Button>
            </div>

            {(state === "writing" || state === "asking") && (
              <>
                <div>
                  <p className="text-sm font-medium mb-2">{t.tutor.pickSubject}</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label={t.tutor.pickSubject}>
                    {tutorSubjects(form).map((code) => (
                      <Button key={code} type="button" size="sm" variant={subject === code ? "default" : "outline"}
                        aria-pressed={subject === code} onClick={() => setSubject(code)} disabled={state === "asking"}
                        data-testid={`button-tutor-subject-${code}`}>
                        {subjectName(t, code)}
                      </Button>
                    ))}
                  </div>
                </div>
                <div>
                  <label htmlFor="tutor-question" className="text-sm font-medium">{t.tutor.yourQuestion}</label>
                  <Textarea id="tutor-question" className="mt-1" rows={3} maxLength={TUTOR_QUESTION_MAX}
                    placeholder={t.tutor.questionPlaceholder} value={question} disabled={state === "asking"}
                    onChange={(e) => setQuestion(e.target.value)} data-testid="textarea-tutor-question" />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="button" onClick={ask} disabled={!ready || state === "asking"} data-testid="button-tutor-ask">
                    {state === "asking"
                      ? <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                      : <Send className="h-4 w-4 mr-2" aria-hidden="true" />}
                    {state === "asking" ? t.tutor.thinking : t.tutor.ask}
                  </Button>
                  <p className="text-xs text-muted-foreground" data-testid="text-tutor-ask-left">
                    {left > 0 ? t.tutor.questionsLeft(left) : t.tutor.noQuestionsLeft}
                  </p>
                </div>
              </>
            )}

            {state === "problem" && (
              <div className="space-y-2">
                <p className="text-sm" data-testid="text-tutor-ask-problem">{problem}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => setState("writing")} data-testid="button-tutor-ask-retry">
                  <RotateCcw className="h-4 w-4 mr-2" aria-hidden="true" />
                  {t.tutor.tryAgain}
                </Button>
              </div>
            )}

            {state === "shown" && reply && (
              <div className="p-4 rounded-md border-l-4 border-amber-500 bg-amber-50 dark:bg-amber-950/30 space-y-3 text-sm"
                data-testid="tutor-answer" data-on-topic={reply.onTopic ? "yes" : "no"}>
                {/* The AI's words are shown as plain text, never as HTML. */}
                <p className="whitespace-pre-wrap" data-testid="text-tutor-answer">{reply.answer}</p>
                {reply.onTopic && reply.example.trim() !== "" && (
                  <div>
                    <p className="font-medium">{t.tutor.example}</p>
                    <p className="whitespace-pre-wrap" data-testid="text-tutor-ask-example">{reply.example}</p>
                  </div>
                )}
                <p className="font-medium text-amber-800 dark:text-amber-300" data-testid="text-tutor-ask-encouragement">
                  {reply.encouragement}
                </p>
                <Button type="button" onClick={askAnother} data-testid="button-tutor-ask-another">
                  {t.tutor.askAnother}
                </Button>
                <p className="text-xs text-muted-foreground">{t.tutor.aiNote}</p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
