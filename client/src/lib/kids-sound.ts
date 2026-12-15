/**
 * On Point Kids: saying words aloud, and the happy and "try again" sounds.
 *
 * Words use the phone's own speech (the Web Speech API), so no audio files are
 * recorded or stored. The voice and accent are whatever the phone has, and some
 * phones have no Portuguese voice at all. Nyungwe has no built-in voice on any
 * phone, which is why each set has room for recordings later.
 *
 * The chimes are a few notes made by the browser itself (Web Audio): no files.
 */

import { useEffect, useState } from "react";
import type { KidsLanguage } from "@shared/kids-activities";

// Which accents to try first, then any voice for the language. Portuguese here
// is European / Mozambican, so pt-PT comes before Brazilian.
const PREFERRED: Record<KidsLanguage, string[]> = {
  en: ["en-gb", "en-za", "en-us"],
  pt: ["pt-pt", "pt-mz", "pt-br"],
};

/** Slower than normal speech: these are small children. */
const SPEAKING_RATE = 0.85;

function speech(): SpeechSynthesis | null {
  return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
}

function voiceFor(language: KidsLanguage): SpeechSynthesisVoice | undefined {
  const voices = speech()?.getVoices() ?? [];
  const lang = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace("_", "-");
  for (const wanted of PREFERRED[language]) {
    const found = voices.find((v) => lang(v) === wanted);
    if (found) return found;
  }
  return voices.find((v) => lang(v).startsWith(language));
}

/**
 * Can this phone say words in this language?
 *
 * Phones list their voices a moment after the page opens. Until there is a
 * list, assume yes and try. Once there is one, a language with no voice is a
 * clear no, and the screen shows the words instead.
 */
export function canSpeak(language: KidsLanguage): boolean {
  const s = speech();
  if (!s) return false;
  if (s.getVoices().length === 0) return true;
  return !!voiceFor(language);
}

/** The same answer as canSpeak(), kept up to date as the phone lists its voices. */
export function useCanSpeak(language: KidsLanguage): boolean {
  const [able, setAble] = useState(() => canSpeak(language));
  useEffect(() => {
    setAble(canSpeak(language));
    const s = speech();
    if (!s) return;
    const update = () => setAble(canSpeak(language));
    s.addEventListener?.("voiceschanged", update);
    return () => s.removeEventListener?.("voiceschanged", update);
  }, [language]);
  return able;
}

/** Say something aloud, cutting off whatever was being said. */
export function speak(text: string, language: KidsLanguage): void {
  const s = speech();
  if (!s || typeof SpeechSynthesisUtterance === "undefined") return;
  s.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language === "pt" ? "pt-PT" : "en-GB";
  utterance.rate = SPEAKING_RATE;
  const voice = voiceFor(language);
  try {
    if (voice) utterance.voice = voice;
  } catch {
    /* the lang above is enough for the phone to pick one */
  }
  s.speak(utterance);
}

// --- Chimes ---

let audio: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (audio) return audio;
  const Context = typeof window !== "undefined"
    ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    : undefined;
  if (!Context) return null;
  try {
    audio = new Context();
  } catch {
    return null;
  }
  return audio;
}

// Notes in hertz. "right" climbs, "tryAgain" falls gently, "stars" sparkles.
const TUNES: Record<"right" | "tryAgain" | "stars", number[]> = {
  right: [523, 659, 784],
  tryAgain: [392, 330],
  stars: [523, 659, 784, 1047, 1319],
};

/** A short, quiet tune. Silent on a phone that cannot make sounds. */
export function playSound(kind: keyof typeof TUNES): void {
  const ctx = audioContext();
  if (!ctx) return;
  void ctx.resume?.();
  const step = kind === "tryAgain" ? 0.22 : 0.12;
  TUNES[kind].forEach((frequency, i) => {
    const start = ctx.currentTime + i * step;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = kind === "tryAgain" ? "sine" : "triangle";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.15, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + step + 0.15);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + step + 0.2);
  });
}
