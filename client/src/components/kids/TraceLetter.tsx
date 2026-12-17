/**
 * Trace the letter, round by round: one big letter or number as a thick
 * faint guide with a green start dot, "Trace the letter a" written above it
 * and said by the Listen button. The child drags a finger (or the mouse)
 * along it, leaving a coloured line, and may lift and carry on.
 *
 * Each time the finger lifts, checkTrace() (shared/kids-activities.ts) looks
 * at the whole line:
 *   * done      — enough of every part is covered: Leo cheers, Next appears.
 *   * keepGoing — on the line but not finished: "Keep going!", line kept.
 *   * tryAgain  — a scribble: a gentle "Try again!" and the line is wiped.
 * "Start again" wipes the line at any time, at no cost. A round earns its
 * star if it was finished with no "Try again", the same rule as the other
 * games (starsFor).
 *
 * Pointer Events treat a mouse, a finger and a pen alike, so one set of
 * handlers covers a computer and a phone. `touch-none` stops the page
 * scrolling while a child draws, on the drawing area only.
 */

import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  checkTrace, starsFor, traceShape, type KidsLanguage, type TraceSet, type TraceStroke,
} from "@shared/kids-activities";
import { useLanguage, useT } from "@/lib/i18n";
import { playSound, speak, useCanSpeak } from "@/lib/kids-sound";
import type { LeoMood } from "./Leo";
import { KidsListenRow, KidsProgress } from "./ActivityParts";

/** Points closer than this to the last one are not kept: a still finger adds nothing. */
const SMALLEST_STEP = 0.8;

export function TraceLetter({ set, onFinished }: { set: TraceSet; onFinished: (stars: number) => void }) {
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
  const shape = traceShape(round.character);

  // The child's line: one stroke per finger-down. Kept in a ref as well, so
  // the finger-up handler reads the very latest without waiting for a redraw.
  const [lines, setLines] = useState<TraceStroke[]>([]);
  const linesRef = useRef<TraceStroke[]>([]);
  const drawing = useRef(false);
  const padRef = useRef<SVGSVGElement>(null);

  const [done, setDone] = useState(false);
  const [hint, setHint] = useState<"keepGoing" | "tryAgain" | null>(null);
  const [triedAgain, setTriedAgain] = useState(false);
  const [covered, setCovered] = useState(0);
  // One entry per round played: was it finished with no "Try again"?
  const [rightFirstTime, setRightFirstTime] = useState<boolean[]>([]);
  const [mood, setMood] = useState<LeoMood>("happy");

  function setLine(next: TraceStroke[]) {
    linesRef.current = next;
    setLines(next);
  }

  // A new round starts clean. What was earned in earlier rounds is kept.
  useEffect(() => {
    setLine([]);
    drawing.current = false;
    setDone(false);
    setHint(null);
    setTriedAgain(false);
    setCovered(0);
    setMood("happy");
  }, [round]);

  const isLastRound = roundIndex === set.rounds.length - 1;

  /** Where the pointer is, in the drawing's own 100 x 100 box, whatever size the screen shows it. */
  function inTheBox(event: React.PointerEvent): [number, number] {
    const box = padRef.current!.getBoundingClientRect();
    return [((event.clientX - box.left) / box.width) * 100, ((event.clientY - box.top) / box.height) * 100];
  }

  function fingerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (done) return;
    event.preventDefault();
    // Keep receiving the moves even if the finger slides off the drawing.
    padRef.current?.setPointerCapture?.(event.pointerId);
    drawing.current = true;
    setHint(null);
    setLine([...linesRef.current, [inTheBox(event)]]);
  }

  function fingerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (!drawing.current) return;
    const point = inTheBox(event);
    const all = linesRef.current;
    const stroke = all[all.length - 1];
    const last = stroke[stroke.length - 1];
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) < SMALLEST_STEP) return;
    setLine([...all.slice(0, -1), [...stroke, point]]);
  }

  function fingerUp() {
    if (!drawing.current) return;
    drawing.current = false;
    const result = checkTrace(round.character, linesRef.current);
    setCovered(result.covered);
    if (result.verdict === "done") {
      setDone(true);
      setHint(null);
      // The round's star: earned only if it needed no "Try again".
      setRightFirstTime((list) => [...list, !triedAgain]);
      setMood("cheer");
      playSound("right");
      speak(t.kids.wellDone, uiLang);
    } else if (result.verdict === "tryAgain") {
      setTriedAgain(true);
      setLine([]);
      setHint("tryAgain");
      setMood("thinking");
      playSound("tryAgain");
      speak(t.kids.tryAgain, uiLang);
    } else {
      setHint("keepGoing");
      setMood("happy");
      speak(t.kids.keepGoing, uiLang);
    }
  }

  /** Wipe the line and start the shape again. Costs nothing. */
  function startAgain() {
    setLine([]);
    setHint(null);
    setCovered(0);
    setMood("happy");
  }

  function next() {
    if (isLastRound) {
      playSound("stars");
      onFinished(starsFor(rightFirstTime));
    } else {
      setRoundIndex((i) => i + 1);
    }
  }

  const instruction = round.instruction[lang];
  const asPoints = (stroke: TraceStroke) => stroke.map((p) => p.join(",")).join(" ");
  const [startX, startY] = shape[0][0];

  return (
    <div className="space-y-4">
      <KidsProgress round={roundIndex} rounds={set.rounds.length} roundDone={done} />
      <KidsListenRow mood={mood} onListen={() => speak(instruction, lang)} />

      {/* Written as well as spoken, for a grown-up helping, or a phone with no voice. */}
      <p className="text-center text-3xl font-extrabold" data-testid="kids-trace-instruction">{instruction}</p>
      {!canSpeak && <p className="text-center text-sm" data-testid="kids-no-sound">{t.kids.noSound}</p>}

      <svg
        ref={padRef}
        viewBox="0 0 100 100"
        className="mx-auto block aspect-square w-full max-w-[22rem] touch-none select-none rounded-3xl bg-white shadow-md"
        onPointerDown={fingerDown}
        onPointerMove={fingerMove}
        onPointerUp={fingerUp}
        onPointerCancel={fingerUp}
        role="img"
        aria-label={instruction}
        data-testid="kids-trace-pad"
        data-character={round.character}
        data-state={done ? "done" : "drawing"}
        data-covered={Math.round(covered * 100)}
        data-lines={lines.length}
      >
        {/* The guide: a thick faint band, and a dashed line down its middle. */}
        {shape.map((stroke, i) => (
          <polyline key={`band-${i}`} points={asPoints(stroke)} fill="none" stroke="#e2e8f0"
            strokeWidth={13} strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {shape.map((stroke, i) => (
          <polyline key={`dash-${i}`} points={asPoints(stroke)} fill="none" stroke="#94a3b8"
            strokeWidth={1.2} strokeDasharray="3 3" strokeLinecap="round" />
        ))}
        {/* Where each later stroke begins, small; where to start, big and green. */}
        {shape.slice(1).map((stroke, i) => (
          <circle key={`begin-${i}`} cx={stroke[0][0]} cy={stroke[0][1]} r={2.8} fill="#38bdf8" />
        ))}
        <circle cx={startX} cy={startY} r={5} fill="#10b981" data-testid="kids-trace-start" />

        {/* The child's own line. */}
        {lines.map((stroke, i) => (
          stroke.length === 1
            ? <circle key={`ink-${i}`} cx={stroke[0][0]} cy={stroke[0][1]} r={3.5} fill={done ? "#10b981" : "#8b5cf6"} />
            : <polyline key={`ink-${i}`} points={asPoints(stroke)} fill="none" stroke={done ? "#10b981" : "#8b5cf6"}
                strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>

      {hint === "keepGoing" && !done && (
        <p className="text-center text-xl font-bold text-sky-700" data-testid="kids-keep-going">{t.kids.keepGoing}</p>
      )}
      {hint === "tryAgain" && !done && (
        <p className="text-center text-xl font-bold text-amber-700" data-testid="kids-try-again">{t.kids.tryAgain}</p>
      )}

      {!done && lines.length > 0 && (
        <button type="button" onClick={startAgain}
          className="mx-auto flex items-center gap-2 rounded-full bg-white px-6 h-14 text-xl font-bold shadow-md active:scale-95"
          data-testid="kids-trace-clear">
          <RotateCcw className="h-6 w-6" aria-hidden="true" />
          {t.kids.startAgain}
        </button>
      )}

      {done && (
        <button type="button" onClick={next}
          className="w-full rounded-full bg-emerald-500 text-white h-16 text-2xl font-extrabold shadow-md active:scale-95"
          data-testid="kids-next">
          {t.kids.wellDone} {t.kids.next} →
        </button>
      )}
    </div>
  );
}
