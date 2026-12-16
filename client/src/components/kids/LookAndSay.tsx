/**
 * One activity set, round by round: four picture cards, each with a sound
 * button and big choices under it, a Listen button for the instruction, and
 * "Check answers" once every card has a choice.
 *
 * It knows nothing about any particular set. Everything it shows, says and
 * marks comes from the set's data (shared/kids-activities.ts).
 */

import { useEffect, useState } from "react";
import { Check, Volume2 } from "lucide-react";
import { picturePath, starsFor, type KidsLanguage, type KidsSet } from "@shared/kids-activities";
import { useLanguage, useT } from "@/lib/i18n";
import { playSound, speak, useCanSpeak } from "@/lib/kids-sound";
import { Leo, type LeoMood } from "./Leo";

type Result = "right" | "wrong" | null;

export function LookAndSay({ set, onFinished }: { set: KidsSet; onFinished: (stars: number) => void }) {
  const t = useT();
  const { language } = useLanguage();
  // The language the screen's own words are spoken in ("Well done!").
  const uiLang: KidsLanguage = language === "pt" ? "pt" : "en";
  // The language of the activity's own words. A teacher's activity has the one
  // it was written in, and is never translated; a built-in set follows the phone.
  const lang: KidsLanguage = set.language ?? uiLang;
  const canSpeak = useCanSpeak(lang);

  const [roundIndex, setRoundIndex] = useState(0);
  const round = set.rounds[roundIndex];
  const [picks, setPicks] = useState<(string | null)[]>(() => round.cards.map(() => null));
  const [results, setResults] = useState<Result[]>(() => round.cards.map(() => null));
  const [checkedOnce, setCheckedOnce] = useState(false);
  // One entry per round played: was it all right at the first Check?
  const [rightFirstTime, setRightFirstTime] = useState<boolean[]>([]);
  const [mood, setMood] = useState<LeoMood>("happy");

  // A new round, or a new language (the letters change with it): start the
  // round's cards again. What was earned in earlier rounds is kept.
  useEffect(() => {
    setPicks(round.cards.map(() => null));
    setResults(round.cards.map(() => null));
    setCheckedOnce(false);
    setMood("happy");
  }, [round, lang]);

  const roundDone = results.every((r) => r === "right");
  const isLastRound = roundIndex === set.rounds.length - 1;
  // Every card has a choice, and none is still showing as wrong.
  const canCheck = !roundDone && picks.every((p) => p !== null) && !results.includes("wrong");

  function pick(card: number, choice: string) {
    if (results[card] === "right") return;
    setPicks((p) => p.map((old, i) => (i === card ? choice : old)));
    // Choosing again clears the "try again" on that card.
    setResults((r) => r.map((old, i) => (i === card ? null : old)));
  }

  function check() {
    const marked: Result[] = round.cards.map((card, i) => (picks[i] === card.answer[lang] ? "right" : "wrong"));
    setResults(marked);
    const allRight = marked.every((r) => r === "right");
    if (!checkedOnce) {
      setCheckedOnce(true);
      setRightFirstTime((list) => [...list, allRight]);
    }
    if (allRight) {
      setMood("cheer");
      playSound("right");
      speak(t.kids.wellDone, uiLang);
    } else {
      setMood("thinking");
      playSound("tryAgain");
      speak(t.kids.tryAgain, uiLang);
    }
  }

  function next() {
    if (isLastRound) {
      playSound("stars");
      onFinished(starsFor(rightFirstTime));
    } else {
      setRoundIndex((i) => i + 1);
    }
  }

  const progress = ((roundIndex + (roundDone ? 1 : 0)) / set.rounds.length) * 100;

  return (
    <div className="space-y-4">
      {/* Where they are: "1 of 4", and a bar. */}
      <div className="flex items-center gap-3" data-testid="kids-progress" data-round={roundIndex + 1} data-rounds={set.rounds.length}>
        <span className="text-xl font-extrabold whitespace-nowrap">{t.kids.round(roundIndex + 1, set.rounds.length)}</span>
        <div className="h-4 flex-1 rounded-full bg-white/80 overflow-hidden">
          <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${progress}%` }} />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Leo mood={mood} size={88} />
        <button
          type="button"
          onClick={() => speak(set.instruction[lang], lang)}
          className="flex flex-1 items-center justify-center gap-3 rounded-full bg-sky-500 text-white h-16 text-2xl font-extrabold shadow-md active:scale-95"
          data-testid="kids-listen"
        >
          <Volume2 className="h-8 w-8" aria-hidden="true" />
          {t.kids.listen}
        </button>
      </div>

      {!canSpeak && (
        <div className="rounded-3xl bg-white/90 p-4 space-y-1" data-testid="kids-no-sound">
          <p className="text-sm">{t.kids.noSound}</p>
          <p className="text-lg font-bold">{set.instruction[lang]}</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {round.cards.map((card, i) => {
          const result = results[i];
          const ring = result === "right" ? "ring-4 ring-emerald-400 bg-emerald-50"
            : result === "wrong" ? "ring-4 ring-amber-300 bg-amber-50 kids-wiggle" : "bg-white";
          return (
            <div key={`${roundIndex}-${card.picture}`} className={`rounded-3xl p-3 shadow-md space-y-2 ${ring}`}
              data-testid={`kids-card-${i}`} data-picture={card.picture} data-result={result ?? ""}>
              <div className="relative">
                <img src={picturePath(card.picture)} alt="" className="mx-auto h-24 w-24 sm:h-40 sm:w-40" draggable={false} />
                <button
                  type="button"
                  onClick={() => speak(card.say[lang], lang)}
                  className="absolute right-0 top-0 h-12 w-12 rounded-full bg-sky-100 text-sky-700 flex items-center justify-center active:scale-95"
                  aria-label={t.kids.sayTheWord}
                  data-testid={`kids-say-${i}`}
                >
                  <Volume2 className="h-6 w-6" aria-hidden="true" />
                </button>
                {result === "right" && (
                  <Check className="absolute left-0 top-0 h-10 w-10 rounded-full bg-emerald-400 p-1 text-white" aria-hidden="true" />
                )}
              </div>
              {/* No sound on this phone: show the word, so a grown-up can read it out. */}
              {!canSpeak && <p className="text-center text-lg font-bold" data-testid={`kids-word-${i}`}>{card.say[lang]}</p>}
              <div className="flex justify-center gap-2">
                {card.choices[lang].map((choice) => {
                  const chosen = picks[i] === choice;
                  return (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => pick(i, choice)}
                      disabled={result === "right"}
                      aria-pressed={chosen}
                      className={`h-12 w-12 sm:h-16 sm:w-16 rounded-2xl text-3xl font-extrabold shadow-sm active:scale-95 ${
                        chosen ? "bg-violet-500 text-white" : "bg-violet-100 text-violet-800"
                      }`}
                      data-testid={`kids-choice-${i}-${choice}`}
                    >
                      {choice}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {results.includes("wrong") && (
        <p className="text-center text-xl font-bold text-amber-700" data-testid="kids-try-again">{t.kids.nearly}</p>
      )}

      {roundDone ? (
        <button type="button" onClick={next}
          className="w-full rounded-full bg-emerald-500 text-white h-16 text-2xl font-extrabold shadow-md active:scale-95"
          data-testid="kids-next">
          {t.kids.wellDone} {t.kids.next} →
        </button>
      ) : (
        <button type="button" onClick={check} disabled={!canCheck}
          className="w-full rounded-full bg-orange-500 text-white h-16 text-2xl font-extrabold shadow-md active:scale-95 disabled:opacity-40"
          data-testid="kids-check">
          {t.kids.checkAnswers}
        </button>
      )}
    </div>
  );
}
