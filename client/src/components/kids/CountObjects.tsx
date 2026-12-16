/**
 * Count the objects, round by round: the same picture several times, the
 * question written large and said by the Listen button ("How many apples?"),
 * and big number buttons.
 *
 * Tapping a number marks it at once — there is only one answer, so there is
 * no "Check answers" step. Right: Leo cheers and Next appears. Wrong: a gentle
 * "Try again!", that number wiggles and is put aside, and the child taps
 * another. A round earns its star only if the FIRST tap was right, the same
 * rule as Look and say (starsFor in shared/kids-activities.ts).
 *
 * It knows nothing about any particular set: everything comes from the set's
 * data, and right or wrong is decided by markCount(), which the tests use too.
 */

import { useEffect, useState } from "react";
import { markCount, picturePath, starsFor, type CountSet, type KidsLanguage } from "@shared/kids-activities";
import { useLanguage, useT } from "@/lib/i18n";
import { playSound, speak, useCanSpeak } from "@/lib/kids-sound";
import type { LeoMood } from "./Leo";
import { KidsListenRow, KidsProgress } from "./ActivityParts";

export function CountObjects({ set, onFinished }: { set: CountSet; onFinished: (stars: number) => void }) {
  const t = useT();
  const { language } = useLanguage();
  // The language the screen's own words are spoken in ("Well done!").
  const uiLang: KidsLanguage = language === "pt" ? "pt" : "en";
  // The language of the activity's own words: a teacher's activity keeps the
  // one it was written in; a built-in set follows the phone.
  const lang: KidsLanguage = set.language ?? uiLang;
  const canSpeak = useCanSpeak(lang);

  const [roundIndex, setRoundIndex] = useState(0);
  const round = set.rounds[roundIndex];
  // The wrong numbers tapped in this round, and whether the right one has been.
  const [wrongTaps, setWrongTaps] = useState<number[]>([]);
  const [right, setRight] = useState(false);
  // One entry per round played: was the first tap right?
  const [rightFirstTime, setRightFirstTime] = useState<boolean[]>([]);
  const [mood, setMood] = useState<LeoMood>("happy");

  // A new round starts clean. What was earned in earlier rounds is kept.
  useEffect(() => {
    setWrongTaps([]);
    setRight(false);
    setMood("happy");
  }, [round]);

  const isLastRound = roundIndex === set.rounds.length - 1;

  function tap(number: number) {
    if (right || wrongTaps.includes(number)) return;
    const isRight = markCount(round, number);
    // The first tap of the round decides its star.
    if (wrongTaps.length === 0) setRightFirstTime((list) => [...list, isRight]);
    if (isRight) {
      setRight(true);
      setMood("cheer");
      playSound("right");
      speak(t.kids.wellDone, uiLang);
    } else {
      setWrongTaps((list) => [...list, number]);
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

  const question = round.question[lang];

  return (
    <div className="space-y-4">
      <KidsProgress round={roundIndex} rounds={set.rounds.length} roundDone={right} />
      <KidsListenRow mood={mood} onListen={() => speak(question, lang)} />

      {/* Written as well as spoken, for a grown-up helping, or a phone with no voice. */}
      <p className="text-center text-3xl font-extrabold" data-testid="kids-count-question">{question}</p>
      {!canSpeak && <p className="text-center text-sm" data-testid="kids-no-sound">{t.kids.noSound}</p>}

      <div className="rounded-3xl bg-white p-4 shadow-md">
        <div className="flex flex-wrap justify-center gap-3" data-testid="kids-count-pictures" data-count={round.count}
          data-picture={round.picture}>
          {Array.from({ length: round.count }, (_, i) => (
            <img key={`${roundIndex}-${i}`} src={picturePath(round.picture)} alt=""
              className="h-16 w-16 sm:h-24 sm:w-24" draggable={false} data-testid={`kids-count-picture-${i}`} />
          ))}
        </div>
      </div>

      <div className="flex justify-center gap-3">
        {round.choices.map((number) => {
          const wasWrong = wrongTaps.includes(number);
          const isTheRightOne = right && number === round.count;
          const look = isTheRightOne ? "bg-emerald-500 text-white ring-4 ring-emerald-300"
            : wasWrong ? "bg-amber-100 text-amber-700 opacity-60 kids-wiggle" : "bg-violet-500 text-white";
          return (
            <button
              key={number}
              type="button"
              onClick={() => tap(number)}
              disabled={right || wasWrong}
              aria-label={t.kids.numberButton(number)}
              className={`h-20 w-20 sm:h-24 sm:w-24 rounded-3xl text-4xl font-extrabold shadow-md active:scale-95 ${look}`}
              data-testid={`kids-number-${number}`}
              data-result={isTheRightOne ? "right" : wasWrong ? "wrong" : ""}
            >
              {number}
            </button>
          );
        })}
      </div>

      {wrongTaps.length > 0 && !right && (
        <p className="text-center text-xl font-bold text-amber-700" data-testid="kids-try-again">{t.kids.tryAgain}</p>
      )}

      {right && (
        <button type="button" onClick={next}
          className="w-full rounded-full bg-emerald-500 text-white h-16 text-2xl font-extrabold shadow-md active:scale-95"
          data-testid="kids-next">
          {t.kids.wellDone} {t.kids.next} →
        </button>
      )}
    </div>
  );
}
