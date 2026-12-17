/**
 * "Explain this" on one marked homework question: a button that asks the AI
 * homework helper for a short, kind explanation, an everyday example and one
 * practice question. See shared/tutor.ts for exactly what the AI is told.
 *
 * Only the work, the question and the screen's language are sent: the server
 * reads the question and the child's answer itself. If the helper is slow or
 * fails, the child gets a kind sentence and can carry on with the page, and the
 * try does not count against today's explanations.
 *
 * It uses plain fetch rather than apiRequest(), which throws on any refusal
 * and would turn "no explanations left today" into "check your connection".
 */

import { useState } from "react";
import { useLocation } from "wouter";
import { Lightbulb, Loader2, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { queryClient } from "@/lib/queryClient";
import { serverMessage, useLanguage, useT } from "@/lib/i18n";
import type { TutorReply } from "@shared/tutor";

/** How long the page waits before saying the helper is busy. A little longer than the server waits. */
const PAGE_WAIT_MS = 30_000;

export interface TutorStatus {
  available: boolean;
  left: number;
  limit: number;
}

export function ExplainThis({
  submissionId, questionId, index, retryHref, status,
}: {
  submissionId: number;
  questionId: string;
  /** The question's place on the page, for test ids. */
  index: number;
  /** Where "Try the homework again" goes, when this paper can be tried again. */
  retryHref: string | null;
  status: TutorStatus;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [, setLocation] = useLocation();
  const [state, setState] = useState<"idle" | "asking" | "shown" | "problem">("idle");
  const [reply, setReply] = useState<TutorReply | null>(null);
  const [problem, setProblem] = useState("");
  const [answerShown, setAnswerShown] = useState(false);

  async function ask() {
    setState("asking");
    setAnswerShown(false);
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), PAGE_WAIT_MS);
    try {
      const res = await fetch("/api/tutor/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ submissionId, questionId, language: language === "pt" ? "pt" : "en" }),
        signal: stop.signal,
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.success && body.explanation) {
        setReply(body.explanation as TutorReply);
        setState("shown");
      } else {
        setProblem(serverMessage(t, body, t.server.tutorUnavailable));
        setState("problem");
      }
    } catch {
      // No answer in time, or no connection: the same kind sentence.
      setProblem(t.server.tutorUnavailable);
      setState("problem");
    } finally {
      clearTimeout(timer);
      // The count of explanations left has changed (or not): ask again.
      queryClient.invalidateQueries({ queryKey: ["/api/tutor/status"] });
    }
  }

  if (state === "idle") {
    const noneLeft = status.left <= 0;
    return (
      <div className="space-y-1" data-testid={`tutor-${index}`} data-state="idle">
        <Button type="button" variant="secondary" onClick={ask} disabled={noneLeft} data-testid={`button-explain-${index}`}>
          <Lightbulb className="h-4 w-4 mr-2" aria-hidden="true" />
          {t.tutor.explain}
        </Button>
        <p className="text-xs text-muted-foreground" data-testid={`text-tutor-left-${index}`}>
          {noneLeft ? t.tutor.noneLeft : t.tutor.left(status.left)}
        </p>
      </div>
    );
  }

  return (
    <div
      className="p-4 rounded-md border-l-4 border-amber-500 bg-amber-50 dark:bg-amber-950/30 space-y-3"
      data-testid={`tutor-${index}`}
      data-state={state}
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold flex items-center gap-2">
          <Lightbulb className="h-4 w-4 text-amber-600" aria-hidden="true" />
          {t.tutor.heading}
        </p>
        {state !== "asking" && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setState("idle")} data-testid={`button-tutor-close-${index}`}>
            <X className="h-4 w-4 mr-1" aria-hidden="true" />
            {t.tutor.close}
          </Button>
        )}
      </div>

      {state === "asking" && (
        <p className="flex items-center gap-2 text-sm" data-testid={`text-tutor-thinking-${index}`}>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {t.tutor.thinking}
        </p>
      )}

      {state === "problem" && (
        <div className="space-y-2">
          <p className="text-sm" data-testid={`text-tutor-problem-${index}`}>{problem}</p>
          {status.left > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={ask} data-testid={`button-tutor-retry-${index}`}>
              <RotateCcw className="h-4 w-4 mr-2" aria-hidden="true" />
              {t.tutor.tryAgain}
            </Button>
          )}
        </div>
      )}

      {state === "shown" && reply && (
        <div className="space-y-3 text-sm">
          {/* The AI's words are shown as plain text, never as HTML. */}
          <p className="whitespace-pre-wrap" data-testid={`text-tutor-explanation-${index}`}>{reply.explanation}</p>
          <div>
            <p className="font-medium">{t.tutor.example}</p>
            <p className="whitespace-pre-wrap" data-testid={`text-tutor-example-${index}`}>{reply.example}</p>
          </div>
          <div className="p-3 rounded-md bg-white/70 dark:bg-black/20 space-y-2">
            <p className="font-medium">{t.tutor.practice}</p>
            <p className="whitespace-pre-wrap" data-testid={`text-tutor-practice-${index}`}>{reply.practiceQuestion}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setAnswerShown((s) => !s)}
              data-testid={`button-tutor-show-answer-${index}`}>
              {answerShown ? t.tutor.hideAnswer : t.tutor.showAnswer}
            </Button>
            {answerShown && (
              <p className="whitespace-pre-wrap" data-testid={`text-tutor-practice-answer-${index}`}>
                <span className="font-medium">{t.tutor.answer}</span> {reply.practiceAnswer}
              </p>
            )}
          </div>
          <p className="font-medium text-amber-800 dark:text-amber-300" data-testid={`text-tutor-encouragement-${index}`}>
            {reply.encouragement}
          </p>
          {retryHref && (
            <Button type="button" onClick={() => setLocation(retryHref)} data-testid={`button-tutor-try-homework-${index}`}>
              <RotateCcw className="h-4 w-4 mr-2" aria-hidden="true" />
              {t.tutor.tryHomeworkAgain}
            </Button>
          )}
          <p className="text-xs text-muted-foreground">{t.tutor.aiNote}</p>
        </div>
      )}
    </div>
  );
}
