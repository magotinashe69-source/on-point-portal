/**
 * Match the pairs, round by round: three pictures down one side, their words
 * down the other in a mixed order. The child taps a picture and then a word
 * (or the word first) to join them.
 *
 * Right: the two cards turn the same colour, get a tick and stay joined, with
 * the happy chime. Wrong: both cards wobble and come apart again, with a
 * gentle "Try again!", and nothing is lost. Next appears once every picture is
 * joined. A round earns its star only if it had no wrong match, the same rule
 * as the other games (starsFor in shared/kids-activities.ts), so finishing
 * always earns at least one.
 *
 * Tapping a word also says it aloud, so a child who cannot read yet can still
 * play by listening.
 *
 * Right or wrong is decided by markMatch(), which the tests use too.
 */

import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { markMatch, mixedWordOrder, picturePath, starsFor, type KidsLanguage, type MatchSet } from "@shared/kids-activities";
import { useLanguage, useT } from "@/lib/i18n";
import { playSound, speak, useCanSpeak } from "@/lib/kids-sound";
import type { LeoMood } from "./Leo";
import { KidsListenRow, KidsProgress } from "./ActivityParts";

/** A joined pair's two cards share a colour, so a child can see what goes with what. */
const PAIR_COLOURS = [
  "bg-emerald-100 ring-emerald-500",
  "bg-sky-100 ring-sky-500",
  "bg-pink-100 ring-pink-500",
  "bg-amber-100 ring-amber-500",
];

/** How long the two cards of a wrong match wobble before they come apart. */
const WOBBLE_MS = 700;

type Side = { kind: "picture" | "word"; pair: number };

export function MatchPairs({ set, onFinished }: { set: MatchSet; onFinished: (stars: number) => void }) {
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
  // The word cards' order for this round, mixed once when the round starts.
  const wordOrder = useMemo(() => mixedWordOrder(round.pairs.length), [round]);

  // The pairs joined so far, in the order they were joined (for the colours).
  const [joined, setJoined] = useState<number[]>([]);
  // The card tapped first, waiting for its partner.
  const [chosen, setChosen] = useState<Side | null>(null);
  // The two cards of a wrong match, while they wobble.
  const [wobbling, setWobbling] = useState<{ picture: number; word: number } | null>(null);
  const [triedWrong, setTriedWrong] = useState(false);
  const [showTryAgain, setShowTryAgain] = useState(false);
  // One entry per round played: was it done with no wrong match?
  const [rightFirstTime, setRightFirstTime] = useState<boolean[]>([]);
  const [mood, setMood] = useState<LeoMood>("happy");

  // A new round starts clean. What was earned in earlier rounds is kept.
  useEffect(() => {
    setJoined([]);
    setChosen(null);
    setWobbling(null);
    setTriedWrong(false);
    setShowTryAgain(false);
    setMood("happy");
  }, [round]);

  // A wrong match wobbles for a moment, then the two cards come apart.
  useEffect(() => {
    if (!wobbling) return;
    const timer = setTimeout(() => setWobbling(null), WOBBLE_MS);
    return () => clearTimeout(timer);
  }, [wobbling]);

  const roundDone = joined.length === round.pairs.length;
  const isLastRound = roundIndex === set.rounds.length - 1;

  /** A picture and a word have both been tapped: join them, or part them gently. */
  function tryMatch(picture: number, word: number) {
    setChosen(null);
    if (markMatch(picture, word)) {
      const nowJoined = [...joined, picture];
      setJoined(nowJoined);
      setShowTryAgain(false);
      setMood("cheer");
      playSound("right");
      if (nowJoined.length === round.pairs.length) {
        // The round's star: earned only if no match in it was wrong.
        setRightFirstTime((list) => [...list, !triedWrong]);
        speak(t.kids.wellDone, uiLang);
      }
    } else {
      setTriedWrong(true);
      setWobbling({ picture, word });
      setShowTryAgain(true);
      setMood("thinking");
      playSound("tryAgain");
      speak(t.kids.tryAgain, uiLang);
    }
  }

  function tapPicture(pair: number) {
    if (roundDone || joined.includes(pair) || wobbling) return;
    if (chosen?.kind === "word") return tryMatch(pair, chosen.pair);
    // Tapping the chosen picture again puts it down.
    setChosen(chosen?.kind === "picture" && chosen.pair === pair ? null : { kind: "picture", pair });
  }

  function tapWord(pair: number) {
    if (roundDone || joined.includes(pair) || wobbling) return;
    if (chosen?.kind === "picture") return tryMatch(chosen.pair, pair);
    // Said aloud, so a child who cannot read it yet hears it.
    speak(round.pairs[pair].word[lang], lang);
    setChosen(chosen?.kind === "word" && chosen.pair === pair ? null : { kind: "word", pair });
  }

  function next() {
    if (isLastRound) {
      playSound("stars");
      onFinished(starsFor(rightFirstTime));
    } else {
      setRoundIndex((i) => i + 1);
    }
  }

  /** How a card looks: joined (its pair's colour), chosen, wobbling, or waiting. */
  function look(kind: Side["kind"], pair: number): string {
    const joinedAt = joined.indexOf(pair);
    if (joinedAt >= 0) return `${PAIR_COLOURS[joinedAt % PAIR_COLOURS.length]} ring-4`;
    const isWobbling = wobbling && (kind === "picture" ? wobbling.picture : wobbling.word) === pair;
    if (isWobbling) return "bg-amber-50 ring-4 ring-amber-400 kids-wiggle";
    if (chosen?.kind === kind && chosen.pair === pair) return "bg-violet-100 ring-4 ring-violet-500";
    return "bg-white";
  }

  const cardClass = "relative flex h-24 sm:h-28 w-full items-center justify-center rounded-3xl shadow-md active:scale-95";

  return (
    <div className="space-y-4">
      <KidsProgress round={roundIndex} rounds={set.rounds.length} roundDone={roundDone} />
      <KidsListenRow mood={mood} onListen={() => speak(set.instruction[lang], lang)} />
      {!canSpeak && <p className="text-center text-sm" data-testid="kids-no-sound">{t.kids.noSound}</p>}

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-3" data-testid="kids-match-pictures">
          {round.pairs.map((pair, i) => (
            <button key={`${roundIndex}-p${i}`} type="button" onClick={() => tapPicture(i)}
              className={`${cardClass} ${look("picture", i)}`}
              aria-label={t.kids.matchPicture(i + 1)} aria-pressed={chosen?.kind === "picture" && chosen.pair === i}
              data-testid={`kids-match-picture-${i}`} data-picture={pair.picture}
              data-joined={joined.includes(i) ? "true" : "false"}
              data-wobbling={wobbling?.picture === i ? "true" : "false"}
              data-chosen={chosen?.kind === "picture" && chosen.pair === i ? "true" : "false"}>
              <img src={picturePath(pair.picture)} alt="" className="h-16 w-16 sm:h-20 sm:w-20" draggable={false} />
              {joined.includes(i) && <Check className="absolute right-2 top-2 h-6 w-6 text-emerald-600" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <div className="space-y-3" data-testid="kids-match-words" data-order={wordOrder.join(",")}>
          {wordOrder.map((p) => (
            <button key={`${roundIndex}-w${p}`} type="button" onClick={() => tapWord(p)}
              className={`${cardClass} px-2 text-2xl sm:text-3xl font-extrabold break-words ${look("word", p)}`}
              aria-pressed={chosen?.kind === "word" && chosen.pair === p}
              data-testid={`kids-match-word-${p}`} data-word={round.pairs[p].word[lang]}
              data-joined={joined.includes(p) ? "true" : "false"}
              data-wobbling={wobbling?.word === p ? "true" : "false"}
              data-chosen={chosen?.kind === "word" && chosen.pair === p ? "true" : "false"}>
              {round.pairs[p].word[lang]}
              {joined.includes(p) && <Check className="absolute right-2 top-2 h-6 w-6 text-emerald-600" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>

      {showTryAgain && !roundDone && (
        <p className="text-center text-xl font-bold text-amber-700" data-testid="kids-try-again">{t.kids.tryAgain}</p>
      )}

      {roundDone && (
        <button type="button" onClick={next}
          className="w-full rounded-full bg-emerald-500 text-white h-16 text-2xl font-extrabold shadow-md active:scale-95"
          data-testid="kids-next">
          {t.kids.wellDone} {t.kids.next} →
        </button>
      )}
    </div>
  );
}
