/**
 * On Point Kids: the activities, as data.
 *
 * An activity set is a list of rounds. To make a new set, add one here. No
 * screen code changes.
 *
 * `kind` says what a round is, and which screen plays it:
 *   * "firstLetter" (Look and say): four picture cards, each with a word to
 *     say aloud and big letters; tap each word's first letter.
 *   * "count" (Count the objects): one picture shown several times, "How many
 *     apples?", and big number buttons; tap the number.
 *   * "match" (Match the pairs): three pictures and their words, the words in
 *     a mixed order; tap a picture, then its word, to join them.
 *   * "trace" (Trace the letter): one big letter or number; follow it with a
 *     finger. The shapes and the check are in kids-trace-shapes.ts.
 * Stars work the same for all four: one per round right first time.
 *
 * Everything that is said or chosen is given per language, because the answer
 * changes with the language: a bus is an "autocarro" in Portuguese, so its first
 * letter is "a", not "b". Letters are lower case, as children first meet them.
 *
 * The answers are in the page on purpose, unlike homework. The answer here is
 * the first letter of a word under a picture, the number of pictures on the
 * screen, or a picture's own word, so hiding it protects nothing,
 * and marking on the phone means "Check answers" is instant and keeps working
 * if the signal drops mid-round. Stars buy nothing yet, so they are not
 * protected either. If they ever buy something, the server must count the
 * tries itself.
 *
 * Pure: no database, no browser.
 */

import { KIDS_FORMS, subjectEnum } from "./schema";
// Re-exported, so the screens and tests import the Kids rules from one place.
export { TRACE_CHARACTERS, isTraceCharacter, traceShape, type TraceCharacter, type TraceStroke } from "./kids-trace-shapes";
import {
  distanceToStrokes, isNumberCharacter, isTraceCharacter, pointsAlong, strokesLength, traceShape,
  type TraceCharacter, type TracePoint, type TraceStroke,
} from "./kids-trace-shapes";

export type KidsLanguage = "en" | "pt";
export type InEachLanguage<T> = Record<KidsLanguage, T>;

/** The pictures that ship with the app, in client/public/kids/pictures/. */
export const KIDS_PICTURES = [
  "bus", "sun", "apple", "fish", "cat", "dog", "ball", "egg",
  "hat", "moon", "tree", "car", "duck", "star", "leaf", "house",
] as const;
export type KidsPicture = (typeof KIDS_PICTURES)[number];

export function picturePath(picture: KidsPicture): string {
  return `/kids/pictures/${picture}.svg`;
}

export interface KidsCard {
  picture: KidsPicture;
  /** What the sound button says. */
  say: InEachLanguage<string>;
  /** The big buttons under the picture. */
  choices: InEachLanguage<string[]>;
  /** The right one, which is always one of the choices. */
  answer: InEachLanguage<string>;
}

export interface KidsRound {
  cards: KidsCard[];
}

/**
 * One round of Count the objects: the same picture shown `count` times, a
 * question ("How many apples?"), and big number buttons. The right number is
 * always `count`, so it can never disagree with what is on the screen.
 */
export interface CountRound {
  picture: KidsPicture;
  count: number;
  /** The number buttons. `count` is always one of them. */
  choices: number[];
  /** Said by the Listen button and written on the screen. */
  question: InEachLanguage<string>;
}

/** One pair in Match the pairs: a picture and its word. */
export interface MatchPair {
  picture: KidsPicture;
  /** Written on the word card, and said aloud when the card is tapped. */
  word: InEachLanguage<string>;
}

/** One round of Match the pairs. The words are shown in a mixed order. */
export interface MatchRound {
  pairs: MatchPair[];
}

/** One round of Trace the letter: one character, and what to say about it. */
export interface TraceRound {
  character: TraceCharacter;
  /** "Trace the letter a": said by the Listen button and written above the shape. */
  instruction: InEachLanguage<string>;
}

/** The kinds of activity. Each has its own screen; the stars work the same. */
export type KidsKind = "firstLetter" | "count" | "match" | "trace";

interface KidsSetBase {
  /** Stored with the stars, so never change one once it is in use. */
  id: string;
  title: InEachLanguage<string>;
  /** What the activity asks, in one sentence. */
  instruction: InEachLanguage<string>;
  /**
   * Only on an activity a teacher made in the studio: the one language it was
   * written in. It is shown and spoken in that language whatever the phone is
   * set to, because what a teacher types is never translated. The built-in
   * sets have none, and follow the phone.
   */
  language?: KidsLanguage;
}

/** Look and say: rounds of four pictures, tap each one's first letter. */
export interface LetterSet extends KidsSetBase {
  kind: "firstLetter";
  rounds: KidsRound[];
}

/** Count the objects: one question a round, tap the number. */
export interface CountSet extends KidsSetBase {
  kind: "count";
  rounds: CountRound[];
}

/** Match the pairs: join each picture to its word. */
export interface MatchSet extends KidsSetBase {
  kind: "match";
  rounds: MatchRound[];
}

/** Trace the letter: one letter or number a round, followed with a finger. */
export interface TraceSet extends KidsSetBase {
  kind: "trace";
  rounds: TraceRound[];
}

export type KidsSet = LetterSet | CountSet | MatchSet | TraceSet;

// --- The words ---
//
// Each picture's word, the letters offered under it, and the right letter, in
// both languages. The right letter is put in a different place each time, so
// it is never "always the first button".

type WordEntry = { word: string; choices: string[] };

const WORDS: Record<KidsPicture, InEachLanguage<WordEntry>> = {
  bus:   { en: { word: "bus",   choices: ["b", "d", "p"] }, pt: { word: "autocarro", choices: ["o", "a", "e"] } },
  sun:   { en: { word: "sun",   choices: ["c", "z", "s"] }, pt: { word: "sol",       choices: ["s", "c", "z"] } },
  apple: { en: { word: "apple", choices: ["e", "a", "o"] }, pt: { word: "maçã",      choices: ["n", "p", "m"] } },
  fish:  { en: { word: "fish",  choices: ["v", "t", "f"] }, pt: { word: "peixe",     choices: ["p", "b", "d"] } },
  cat:   { en: { word: "cat",   choices: ["c", "k", "g"] }, pt: { word: "gato",      choices: ["c", "g", "j"] } },
  dog:   { en: { word: "dog",   choices: ["b", "d", "g"] }, pt: { word: "cão",       choices: ["s", "k", "c"] } },
  ball:  { en: { word: "ball",  choices: ["p", "d", "b"] }, pt: { word: "bola",      choices: ["b", "v", "p"] } },
  egg:   { en: { word: "egg",   choices: ["e", "a", "i"] }, pt: { word: "ovo",       choices: ["u", "o", "a"] } },
  hat:   { en: { word: "hat",   choices: ["n", "h", "t"] }, pt: { word: "chapéu",    choices: ["x", "s", "c"] } },
  moon:  { en: { word: "moon",  choices: ["n", "w", "m"] }, pt: { word: "lua",       choices: ["l", "i", "t"] } },
  tree:  { en: { word: "tree",  choices: ["t", "f", "r"] }, pt: { word: "árvore",    choices: ["e", "a", "o"] } },
  car:   { en: { word: "car",   choices: ["k", "c", "s"] }, pt: { word: "carro",     choices: ["k", "g", "c"] } },
  duck:  { en: { word: "duck",  choices: ["b", "t", "d"] }, pt: { word: "pato",      choices: ["p", "b", "t"] } },
  star:  { en: { word: "star",  choices: ["s", "z", "t"] }, pt: { word: "estrela",   choices: ["a", "e", "i"] } },
  leaf:  { en: { word: "leaf",  choices: ["i", "l", "f"] }, pt: { word: "folha",     choices: ["v", "l", "f"] } },
  house: { en: { word: "house", choices: ["m", "n", "h"] }, pt: { word: "casa",      choices: ["c", "k", "s"] } },
};

/** The word that goes with a picture, so the teacher's form can fill it in. */
export function pictureWord(picture: KidsPicture, language: KidsLanguage): string {
  return WORDS[picture][language].word;
}

/** "árvore" → "a": the letter a child taps, without its accent. */
export function firstLetter(word: string): string {
  return word.normalize("NFD").replace(/[̀-ͯ]/g, "").charAt(0).toLowerCase();
}

function firstLetterCard(picture: KidsPicture): KidsCard {
  const w = WORDS[picture];
  return {
    picture,
    say: { en: w.en.word, pt: w.pt.word },
    choices: { en: w.en.choices, pt: w.pt.choices },
    answer: { en: firstLetter(w.en.word), pt: firstLetter(w.pt.word) },
  };
}

function firstLetterRounds(...rounds: KidsPicture[][]): KidsRound[] {
  return rounds.map((pictures) => ({ cards: pictures.map(firstLetterCard) }));
}

export const FIRST_LETTER_INSTRUCTION: InEachLanguage<string> = {
  en: "Say each word, then tap its first letter.",
  pt: "Diz cada palavra e depois toca na primeira letra.",
};

// --- Counting ---
//
// Each picture's counting question, written out whole in both languages:
// Portuguese says "Quantos" or "Quantas" depending on the word, so the
// question cannot be glued together from a word and a template.

const COUNT_QUESTIONS: Record<KidsPicture, InEachLanguage<string>> = {
  bus:   { en: "How many buses?",  pt: "Quantos autocarros?" },
  sun:   { en: "How many suns?",   pt: "Quantos sóis?" },
  apple: { en: "How many apples?", pt: "Quantas maçãs?" },
  fish:  { en: "How many fish?",   pt: "Quantos peixes?" },
  cat:   { en: "How many cats?",   pt: "Quantos gatos?" },
  dog:   { en: "How many dogs?",   pt: "Quantos cães?" },
  ball:  { en: "How many balls?",  pt: "Quantas bolas?" },
  egg:   { en: "How many eggs?",   pt: "Quantos ovos?" },
  hat:   { en: "How many hats?",   pt: "Quantos chapéus?" },
  moon:  { en: "How many moons?",  pt: "Quantas luas?" },
  tree:  { en: "How many trees?",  pt: "Quantas árvores?" },
  car:   { en: "How many cars?",   pt: "Quantos carros?" },
  duck:  { en: "How many ducks?",  pt: "Quantos patos?" },
  star:  { en: "How many stars?",  pt: "Quantas estrelas?" },
  leaf:  { en: "How many leaves?", pt: "Quantas folhas?" },
  house: { en: "How many houses?", pt: "Quantas casas?" },
};

/** "How many apples?" for a picture, so the teacher's form can fill it in. */
export function countQuestion(picture: KidsPicture, language: KidsLanguage): string {
  return COUNT_QUESTIONS[picture][language];
}

export const COUNT_INSTRUCTION: InEachLanguage<string> = {
  en: "Count the pictures, then tap the number.",
  pt: "Conta as imagens e depois toca no número.",
};

/** The fewest and most pictures a counting round shows. */
export const MIN_COUNT = 1;
export const MAX_COUNT = 10;

/**
 * Three number buttons for a count: the count and its neighbours, kept
 * between 1 and 10, and turned round so the right one is not always in the
 * middle. A teacher can change the other two.
 */
export function suggestedNumbers(count: number): number[] {
  const low = Math.min(Math.max(count - 1, MIN_COUNT), MAX_COUNT - 2);
  const numbers = [low, low + 1, low + 2];
  const turn = count % 3;
  return [...numbers.slice(turn), ...numbers.slice(0, turn)];
}

/** Is the number a child tapped the right one? The screen and the tests both ask this. */
export function markCount(round: Pick<CountRound, "count">, tapped: number): boolean {
  return tapped === round.count;
}

function countRound(picture: KidsPicture, count: number, choices: number[]): CountRound {
  return { picture, count, choices, question: COUNT_QUESTIONS[picture] };
}

// --- Matching ---

export const MATCH_INSTRUCTION: InEachLanguage<string> = {
  en: "Match each picture to its word.",
  pt: "Liga cada imagem à sua palavra.",
};

/** Every round of Match the pairs has this many pictures, and as many words. */
export const PAIRS_PER_ROUND = 3;

/**
 * Is a picture joined to the right word? Each word card carries the number of
 * the pair it belongs to, so this is right only when the two numbers agree.
 * The screen and the tests both ask this.
 */
export function markMatch(pictureIndex: number, wordPairIndex: number): boolean {
  return pictureIndex === wordPairIndex;
}

/**
 * The order the word cards are shown in: pair numbers, mixed so that NO word
 * sits beside its own picture (a child must look, not just tap across).
 * Sattolo's shuffle, which only ever makes one big loop, so nothing stays put.
 * `random` is passed in so a test can check every outcome.
 */
export function mixedWordOrder(count: number, random: () => number = Math.random): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * i); // 0 to i-1: never i itself
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function matchRound(...pictures: KidsPicture[]): MatchRound {
  return { pairs: pictures.map((picture) => ({ picture, word: { en: WORDS[picture].en.word, pt: WORDS[picture].pt.word } })) };
}

// --- Tracing ---
//
// The child's line is a list of strokes (finger down to finger up), as
// points in the same 100 x 100 box as the shape. Whether a mouse, a finger
// or a pen drew it makes no difference here.
//
// The check is deliberately generous, for small fingers:
//   * COVERED: points every TRACE_SPACING along the shape; each counts as
//     covered when the child's line passed within TRACE_REACH of it. When
//     EVERY part of the shape (each stroke: the stem of a "d" as well as its
//     circle) is covered enough (TRACE_PASS_COVERED), the round is done.
//     Counting only the whole would pass a "d" with no stem.
//   * ON THE SHAPE: most of the child's own line (TRACE_ON_SHAPE) must be
//     near the shape. Without this, colouring in the whole box would cover
//     the shape by luck and pass.
//   * NOT TOO MUCH: a line far longer than the shape (TRACE_MOST_INK times)
//     is a scribble too, however much of it happens to be near.
// Stroke order and direction do not matter, and the finger may be lifted.
// The price of being generous: a shape whose outline nearly matches counts
// too ("c" traced round an "o", "3" or "0" over an "8", "v" over a "w").
// All the numbers are here, so they are easy to loosen or tighten.

export const TRACE_SPACING = 3;
export const TRACE_REACH = 12;
export const TRACE_PASS_COVERED = 0.75;
export const TRACE_NEAR = 15;
export const TRACE_ON_SHAPE = 0.6;
export const TRACE_MOST_INK = 3;
/** A line shorter than this is a tap, not a scribble: never told to try again. */
export const TRACE_LEAST_INK = 20;

export type TraceVerdict = "done" | "keepGoing" | "tryAgain";

export interface TraceResult {
  /** 0 to 1: how much of the whole shape the line has covered. */
  covered: number;
  /** 0 to 1: how much of the LEAST covered part (stroke) is covered. This decides "done". */
  leastPart: number;
  /** 0 to 1: how much of the child's line is near the shape. */
  onShape: number;
  /** How long the child's line is, compared with the shape. */
  inkRatio: number;
  verdict: TraceVerdict;
}

/**
 * How well a child's line follows a character. Asked each time the finger
 * lifts: "done" celebrates, "keepGoing" leaves the line for more, and
 * "tryAgain" (a scribble) wipes it. The screen and the tests both ask this.
 */
export function checkTrace(character: TraceCharacter, drawn: TraceStroke[]): TraceResult {
  const shape = traceShape(character);
  const lines = drawn.filter((stroke) => stroke.length > 0);
  const checkpoints = pointsAlong(shape, TRACE_SPACING);
  const isCovered = (p: TracePoint) => lines.length > 0 && distanceToStrokes(p, lines) <= TRACE_REACH;
  const covered = checkpoints.filter(isCovered).length / checkpoints.length;
  const leastPart = Math.min(...shape.map((stroke) => {
    const points = pointsAlong([stroke], TRACE_SPACING);
    return points.filter(isCovered).length / points.length;
  }));
  // The child's line, measured every 2 units, so a fast stroke with few points counts fully.
  const ink = pointsAlong(lines, 2);
  const onShape = ink.length === 0 ? 0 : ink.filter((p) => distanceToStrokes(p, shape) <= TRACE_NEAR).length / ink.length;
  const inkLength = strokesLength(lines);
  const inkRatio = inkLength / strokesLength(shape);

  const scribble = inkLength >= TRACE_LEAST_INK && (onShape < TRACE_ON_SHAPE || inkRatio > TRACE_MOST_INK);
  const verdict: TraceVerdict = scribble ? "tryAgain"
    : leastPart >= TRACE_PASS_COVERED ? "done" : "keepGoing";
  return { covered, leastPart, onShape, inkRatio, verdict };
}

/** "Trace the letter a" / "Segue a letra a com o dedo", or the same for a number. */
export function traceInstruction(character: TraceCharacter, language: KidsLanguage): string {
  const number = isNumberCharacter(character);
  if (language === "pt") return number ? `Segue o número ${character} com o dedo.` : `Segue a letra ${character} com o dedo.`;
  return number ? `Trace the number ${character}.` : `Trace the letter ${character}.`;
}

export const TRACE_INSTRUCTION: InEachLanguage<string> = {
  en: "Trace each shape with your finger.",
  pt: "Segue cada forma com o dedo.",
};

function traceRound(character: TraceCharacter): TraceRound {
  return { character, instruction: { en: traceInstruction(character, "en"), pt: traceInstruction(character, "pt") } };
}

// --- The sets ---
//
// Two sets from the same sixteen pictures, grouped differently: proof that a
// new set is only new data.

export const KIDS_SETS: KidsSet[] = [
  {
    id: "look-and-say-1",
    kind: "firstLetter",
    title: { en: "Look and say 1", pt: "Olha e diz 1" },
    instruction: FIRST_LETTER_INSTRUCTION,
    rounds: firstLetterRounds(
      ["bus", "sun", "apple", "fish"],
      ["cat", "dog", "ball", "egg"],
      ["hat", "moon", "tree", "car"],
      ["duck", "star", "leaf", "house"],
    ),
  },
  {
    id: "look-and-say-2",
    kind: "firstLetter",
    title: { en: "Look and say 2", pt: "Olha e diz 2" },
    instruction: FIRST_LETTER_INSTRUCTION,
    rounds: firstLetterRounds(
      ["sun", "cat", "hat", "duck"],
      ["bus", "dog", "moon", "star"],
      ["apple", "ball", "tree", "leaf"],
      ["fish", "egg", "car", "house"],
    ),
  },
  {
    id: "count-with-leo-1",
    kind: "count",
    title: { en: "Count with Leo 1", pt: "Conta com o Leo 1" },
    instruction: COUNT_INSTRUCTION,
    rounds: [
      countRound("apple", 3, [3, 5, 2]),
      countRound("duck", 5, [4, 6, 5]),
      countRound("ball", 2, [1, 2, 3]),
      countRound("star", 6, [6, 8, 7]),
    ],
  },
  {
    id: "match-with-leo-1",
    kind: "match",
    title: { en: "Match with Leo 1", pt: "Liga com o Leo 1" },
    instruction: MATCH_INSTRUCTION,
    rounds: [
      matchRound("cat", "dog", "fish"),
      matchRound("sun", "moon", "star"),
      matchRound("apple", "egg", "ball"),
      matchRound("bus", "car", "house"),
    ],
  },
  {
    id: "trace-with-leo-1",
    kind: "trace",
    title: { en: "Trace with Leo 1", pt: "Segue com o Leo 1" },
    instruction: TRACE_INSTRUCTION,
    rounds: [traceRound("c"), traceRound("o"), traceRound("a"), traceRound("1")],
  },
];

/** What goes on an activity's tile: the first picture it shows, or, for tracing, its first letter. */
export function setTile(set: KidsSet): { picture: KidsPicture } | { character: TraceCharacter } {
  if (set.kind === "trace") return { character: set.rounds[0].character };
  if (set.kind === "count") return { picture: set.rounds[0].picture };
  if (set.kind === "match") return { picture: set.rounds[0].pairs[0].picture };
  return { picture: set.rounds[0].cards[0].picture };
}

export function findKidsSet(id: string): KidsSet | undefined {
  return KIDS_SETS.find((s) => s.id === id);
}

// --- Stars ---

/** The most a set can earn: one per round. */
export function maxStars(set: KidsSet): number {
  return set.rounds.length;
}

/**
 * One star for each round that was all right at the first "Check answers", and
 * never fewer than one: finishing is worth a star on its own.
 */
export function starsFor(rightFirstTime: boolean[]): number {
  return Math.max(1, rightFirstTime.filter(Boolean).length);
}

/** Is this a star count a finished set could really earn? */
export function isPossibleStars(set: KidsSet, stars: unknown): stars is number {
  return Number.isInteger(stars) && (stars as number) >= 1 && (stars as number) <= maxStars(set);
}

// --- Checking a set ---

export const CARDS_PER_ROUND = 4;

/**
 * Everything that would make a set unplayable or wrong, in plain words. Empty
 * means it is fine. Run by `npm run check:kids` over every set.
 */
export function problemsWithSet(set: KidsSet): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9-]+$/.test(set.id)) problems.push(`${set.id}: the id must be lower case letters, numbers and dashes`);
  if (set.rounds.length === 0) problems.push(`${set.id}: no rounds`);
  for (const language of ["en", "pt"] as const) {
    if (!set.title[language]?.trim()) problems.push(`${set.id}: no title in ${language}`);
    if (!set.instruction[language]?.trim()) problems.push(`${set.id}: no instruction in ${language}`);
  }
  if (set.kind === "count") {
    set.rounds.forEach((round, r) => {
      const where = `${set.id} round ${r + 1} ${round.picture}`;
      if (!(KIDS_PICTURES as readonly string[]).includes(round.picture)) problems.push(`${where}: no such picture`);
      // The same rules as a teacher's counting round, written out in English.
      const english: Record<CountRoundProblem, string> = {
        countOutOfRange: `${round.count} pictures, not ${MIN_COUNT} to ${MAX_COUNT}`,
        wrongNumberOfNumbers: `${round.choices.length} number buttons`,
        numberOutOfRange: `a number button that is not ${MIN_COUNT} to ${MAX_COUNT}`,
        sameNumberTwice: "the same number twice",
        countNotAChoice: `the right number ${round.count} is not one of the buttons`,
        noQuestion: "no question",
        questionTooLong: "the question is too long",
      };
      for (const language of ["en", "pt"] as const) {
        for (const code of countRoundProblems(round.count, round.choices, round.question[language] ?? "")) {
          if (code === "noQuestion" || code === "questionTooLong") problems.push(`${where}: ${english[code]} in ${language}`);
          else if (language === "en") problems.push(`${where}: ${english[code]}`);
        }
      }
      if (round.question.pt.trim().toLowerCase() === round.question.en.trim().toLowerCase()) {
        problems.push(`${where}: the Portuguese question is the English one`);
      }
    });
    return problems;
  }
  if (set.kind === "trace") {
    set.rounds.forEach((round, r) => {
      const where = `${set.id} round ${r + 1}`;
      if (!isTraceCharacter(round.character)) {
        problems.push(`${where}: "${round.character}" has no shape to trace`);
        return;
      }
      for (const language of ["en", "pt"] as const) {
        if (round.instruction[language] !== traceInstruction(round.character, language)) {
          problems.push(`${where}: the ${language} instruction is not "${traceInstruction(round.character, language)}"`);
        }
      }
    });
    return problems;
  }
  if (set.kind === "match") {
    set.rounds.forEach((round, r) => {
      const where = `${set.id} round ${r + 1}`;
      for (const pair of round.pairs) {
        if (!(KIDS_PICTURES as readonly string[]).includes(pair.picture)) problems.push(`${where} ${pair.picture}: no such picture`);
        if (pair.word.pt.trim().toLowerCase() === pair.word.en.trim().toLowerCase()) {
          problems.push(`${where} ${pair.picture}: the Portuguese word is the English one`);
        }
      }
      // The same rules as a teacher's round, written out in English.
      for (const language of ["en", "pt"] as const) {
        const pairs = round.pairs.map((p) => ({ picture: p.picture, word: p.word[language] ?? "" }));
        for (const { code, pair } of matchRoundProblems(pairs)) {
          const english: Record<MatchRoundProblem, string> = {
            wrongNumberOfPairs: `${round.pairs.length} pairs, not ${PAIRS_PER_ROUND}`,
            samePictureTwice: "the same picture twice",
            sameWordTwice: `the same ${language} word twice`,
            noWord: `no ${language} word`,
            wordTooLong: `the ${language} word is too long`,
          };
          if (language === "en" || code === "sameWordTwice" || code === "noWord" || code === "wordTooLong") {
            problems.push(`${where}${pair ? ` pair ${pair}` : ""}: ${english[code]}`);
          }
        }
      }
    });
    return problems;
  }
  set.rounds.forEach((round, r) => {
    if (round.cards.length !== CARDS_PER_ROUND) problems.push(`${set.id} round ${r + 1}: ${round.cards.length} cards, not ${CARDS_PER_ROUND}`);
    round.cards.forEach((card) => {
      const where = `${set.id} round ${r + 1} ${card.picture}`;
      if (!(KIDS_PICTURES as readonly string[]).includes(card.picture)) problems.push(`${where}: no such picture`);
      for (const language of ["en", "pt"] as const) {
        const word = card.say[language] ?? "";
        const choices = card.choices[language];
        const answer = card.answer[language];
        // The same card rules as a teacher's activity (letterCardProblems below),
        // written out in English for the person adding a built-in set.
        for (const code of letterCardProblems(word, choices, answer)) {
          const english: Record<LetterCardProblem, string> = {
            noWord: `nothing to say in ${language}`,
            wordTooLong: `the ${language} word is too long`,
            answerNotAChoice: `the answer "${answer}" is not one of the ${language} choices`,
            sameChoiceTwice: `the same ${language} choice twice`,
            wrongNumberOfChoices: `${choices.length} ${language} choices`,
            choiceNotALetter: `a ${language} choice that is not one lower-case letter`,
            answerNotFirstLetter: `"${answer}" is not the first letter of "${word}"`,
          };
          problems.push(`${where}: ${english[code]}`);
        }
      }
      if (card.say.pt.trim().toLowerCase() === card.say.en.trim().toLowerCase()) {
        problems.push(`${where}: the Portuguese word is the English one`);
      }
    });
  });
  return problems;
}

// --- The card rules, shared ---

export type LetterCardProblem =
  | "noWord" | "wordTooLong" | "answerNotAChoice" | "sameChoiceTwice"
  | "wrongNumberOfChoices" | "choiceNotALetter" | "answerNotFirstLetter";

/** A word longer than this would not fit under the picture. */
export const MAX_WORD_LENGTH = 30;

/**
 * Everything wrong with one "tap the first letter" card, as names rather than
 * words, so both the built-in check above and the teacher's form can say it in
 * their own way. Empty means the card is fine.
 */
export function letterCardProblems(word: string, choices: string[], answer: string): LetterCardProblem[] {
  const problems: LetterCardProblem[] = [];
  if (!word.trim()) problems.push("noWord");
  if (word.trim().length > MAX_WORD_LENGTH) problems.push("wordTooLong");
  if (choices.length < 2 || choices.length > 4) problems.push("wrongNumberOfChoices");
  if (choices.some((c) => !/^[a-z]$/.test(c))) problems.push("choiceNotALetter");
  if (new Set(choices).size !== choices.length) problems.push("sameChoiceTwice");
  if (!choices.includes(answer)) problems.push("answerNotAChoice");
  // Only worth saying once there is a word to take the letter from.
  else if (word.trim() && answer !== firstLetter(word.trim())) problems.push("answerNotFirstLetter");
  return problems;
}

export type CountRoundProblem =
  | "countOutOfRange" | "wrongNumberOfNumbers" | "numberOutOfRange" | "sameNumberTwice"
  | "countNotAChoice" | "noQuestion" | "questionTooLong";

/** A question longer than this would not fit above the pictures. */
export const MAX_QUESTION_LENGTH = 100;

const isWholeNumberInRange = (n: unknown) => Number.isInteger(n) && (n as number) >= MIN_COUNT && (n as number) <= MAX_COUNT;

/**
 * Everything wrong with one counting round, as names, for the built-in check
 * and the teacher's form alike. Empty means the round is fine.
 */
export function countRoundProblems(count: number, choices: number[], question: string): CountRoundProblem[] {
  const problems: CountRoundProblem[] = [];
  if (!isWholeNumberInRange(count)) problems.push("countOutOfRange");
  if (choices.length < 2 || choices.length > 4) problems.push("wrongNumberOfNumbers");
  if (choices.some((n) => !isWholeNumberInRange(n))) problems.push("numberOutOfRange");
  if (new Set(choices).size !== choices.length) problems.push("sameNumberTwice");
  if (!choices.includes(count)) problems.push("countNotAChoice");
  if (!question.trim()) problems.push("noQuestion");
  if (question.trim().length > MAX_QUESTION_LENGTH) problems.push("questionTooLong");
  return problems;
}

export type MatchRoundProblem = "wrongNumberOfPairs" | "samePictureTwice" | "sameWordTwice" | "noWord" | "wordTooLong";

/**
 * Everything wrong with one matching round, as names, for the built-in check
 * and the teacher's form alike. `pair` (counted from 1) says which pair, when
 * the problem belongs to one. Empty means the round is fine.
 */
export function matchRoundProblems(pairs: { picture: string; word: string }[]): { code: MatchRoundProblem; pair?: number }[] {
  const problems: { code: MatchRoundProblem; pair?: number }[] = [];
  if (pairs.length !== PAIRS_PER_ROUND) problems.push({ code: "wrongNumberOfPairs" });
  const pictures = pairs.map((p) => p.picture).filter(Boolean);
  if (new Set(pictures).size !== pictures.length) problems.push({ code: "samePictureTwice" });
  // Two cards saying the same word would make one picture match either.
  const words = pairs.map((p) => p.word.trim().toLowerCase()).filter(Boolean);
  if (new Set(words).size !== words.length) problems.push({ code: "sameWordTwice" });
  pairs.forEach((p, i) => {
    if (!p.word.trim()) problems.push({ code: "noWord", pair: i + 1 });
    if (p.word.trim().length > MAX_WORD_LENGTH) problems.push({ code: "wordTooLong", pair: i + 1 });
  });
  return problems;
}

// --- Activities a teacher makes, in the Kids studio ---
//
// A teacher fills in a form at /teacher/kids-activities and what comes out is
// the same "tap the first letter" activity as the built-in sets, played by the
// same screen. Two differences:
//
//   * It is written in ONE language, the one the teacher chose. What a teacher
//     types is never translated, so it is shown and spoken as written.
//   * It belongs to one class, and only that class's children are sent it.
//
// It is stored in the kids_activities table. Its stars go in kids_stars like
// any other set's, under the id "teacher-<number>".

/** At most this many rounds of four pictures. */
export const MAX_STUDIO_ROUNDS = 4;
export const MAX_TITLE_LENGTH = 60;
export const MAX_INSTRUCTION_LENGTH = 200;

/** One picture card, as the teacher filled it in. */
export interface StudioCard {
  picture: KidsPicture;
  word: string;
  choices: string[];
  answer: string;
}

/** One matching pair, as the teacher filled it in. */
export interface StudioMatchPair {
  picture: KidsPicture;
  word: string;
}

/** One counting round, as the teacher filled it in. The right number is `count`. */
export interface StudioCountRound {
  picture: KidsPicture;
  count: number;
  choices: number[];
  question: string;
}

interface StudioBase {
  form: string;
  subject: string;
  language: KidsLanguage;
  title: string;
  instruction: string;
}

/** Everything the teacher's form sends: what is stored, less who and when. */
export type StudioActivityDetails =
  | (StudioBase & { kind: "firstLetter"; rounds: { cards: StudioCard[] }[] })
  | (StudioBase & { kind: "count"; rounds: StudioCountRound[] })
  | (StudioBase & { kind: "match"; rounds: { pairs: StudioMatchPair[] }[] })
  | (StudioBase & { kind: "trace"; rounds: { character: TraceCharacter }[] });

export type StudioProblemCode =
  | "chooseKind" | "chooseClass" | "chooseSubject" | "chooseLanguage"
  | "noTitle" | "titleTooLong" | "noInstruction" | "instructionTooLong"
  | "noRounds" | "tooManyRounds" | "notFourCards" | "noPicture"
  | "noCharacter" | LetterCardProblem | CountRoundProblem | MatchRoundProblem;

/** A problem, and where it is: round and card count from 1, as a teacher would. */
export interface StudioProblem {
  code: StudioProblemCode;
  round?: number;
  card?: number;
}

/**
 * The card the form starts with when a teacher picks a picture: the picture's
 * own word in the activity's language, the letters the built-in sets offer
 * with it, and the right one. The teacher can change any of it.
 */
export function suggestedCard(picture: KidsPicture, language: KidsLanguage): StudioCard {
  const { word, choices } = WORDS[picture][language];
  return { picture, word, choices: [...choices], answer: firstLetter(word) };
}

/** The pair the form starts with when a teacher picks a picture: its own word, in the activity's language. */
export function suggestedMatchPair(picture: KidsPicture, language: KidsLanguage): StudioMatchPair {
  return { picture, word: WORDS[picture][language].word };
}

/**
 * The counting round the form starts with when a teacher picks a picture:
 * that many of it, number buttons around the count, and the picture's own
 * question in the activity's language.
 */
export function suggestedCountRound(picture: KidsPicture, count: number, language: KidsLanguage): StudioCountRound {
  return { picture, count, choices: suggestedNumbers(count), question: COUNT_QUESTIONS[picture][language] };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** A number the form sent, or NaN (which every range check refuses). */
function wholeNumber(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(n) ? n : NaN;
}

/**
 * Read what the form sent, tidy it (spaces trimmed, letters in lower case),
 * and check it. Builds a fresh object, so nothing the form did not ask for is
 * ever stored. Used by the form before sending and by the server on arrival.
 */
export function checkStudioActivity(input: unknown):
  { ok: true; details: StudioActivityDetails } | { ok: false; problems: StudioProblem[] } {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const problems: StudioProblem[] = [];

  // No kind at all is Look and say: the only kind there was before counting.
  const kind = raw.kind === "count" || raw.kind === "match" || raw.kind === "trace" ? raw.kind
    : raw.kind === undefined || raw.kind === null || raw.kind === "firstLetter" ? "firstLetter" : null;
  if (!kind) problems.push({ code: "chooseKind" });

  const form = text(raw.form);
  if (!KIDS_FORMS.includes(form)) problems.push({ code: "chooseClass" });
  const subject = text(raw.subject);
  if (!subjectEnum.safeParse(subject).success) problems.push({ code: "chooseSubject" });
  const language: KidsLanguage | null = raw.language === "en" ? "en" : raw.language === "pt" ? "pt" : null;
  if (!language) problems.push({ code: "chooseLanguage" });

  const title = text(raw.title);
  if (!title) problems.push({ code: "noTitle" });
  if (title.length > MAX_TITLE_LENGTH) problems.push({ code: "titleTooLong" });
  const instruction = text(raw.instruction);
  if (!instruction) problems.push({ code: "noInstruction" });
  if (instruction.length > MAX_INSTRUCTION_LENGTH) problems.push({ code: "instructionTooLong" });

  const rawRounds = Array.isArray(raw.rounds) ? raw.rounds : [];
  if (rawRounds.length === 0) problems.push({ code: "noRounds" });
  if (rawRounds.length > MAX_STUDIO_ROUNDS) problems.push({ code: "tooManyRounds" });

  // Counting: one picture, a count, number buttons and a question a round.
  const countRounds = rawRounds.slice(0, MAX_STUDIO_ROUNDS).map((rawRound, r) => {
    const round = (rawRound && typeof rawRound === "object" ? rawRound : {}) as Record<string, unknown>;
    const where = { round: r + 1 };
    const picture = text(round.picture);
    if (kind === "count" && !(KIDS_PICTURES as readonly string[]).includes(picture)) problems.push({ code: "noPicture", ...where });
    const count = wholeNumber(round.count);
    const choices = (Array.isArray(round.choices) ? round.choices : []).map(wholeNumber);
    const question = text(round.question);
    if (kind === "count") for (const code of countRoundProblems(count, choices, question)) problems.push({ code, ...where });
    return { picture: picture as KidsPicture, count, choices, question };
  });

  // Tracing: one letter or number a round. Its instruction is made from it.
  const traceRounds = kind !== "trace" ? [] : rawRounds.slice(0, MAX_STUDIO_ROUNDS).map((rawRound, r) => {
    const character = text((rawRound as { character?: unknown } | null)?.character).toLowerCase();
    if (!isTraceCharacter(character)) problems.push({ code: "noCharacter", round: r + 1 });
    return { character: character as TraceCharacter };
  });

  // Matching: three pictures, each with its word, a round.
  const matchRounds = kind !== "match" ? [] : rawRounds.slice(0, MAX_STUDIO_ROUNDS).map((rawRound, r) => {
    const rawPairs = rawRound && Array.isArray((rawRound as { pairs?: unknown }).pairs)
      ? (rawRound as { pairs: unknown[] }).pairs : [];
    // A few too many are still read, so "wrong number of pairs" is what is said.
    const pairs = rawPairs.slice(0, 10).map((rawPair, p) => {
      const pair = (rawPair && typeof rawPair === "object" ? rawPair : {}) as Record<string, unknown>;
      const picture = text(pair.picture);
      if (!(KIDS_PICTURES as readonly string[]).includes(picture)) problems.push({ code: "noPicture", round: r + 1, card: p + 1 });
      return { picture: picture as KidsPicture, word: text(pair.word) };
    });
    for (const { code, pair } of matchRoundProblems(pairs)) {
      problems.push({ code, round: r + 1, ...(pair ? { card: pair } : {}) });
    }
    return { pairs };
  });

  const rounds = kind !== "firstLetter" ? [] : rawRounds.slice(0, MAX_STUDIO_ROUNDS).map((rawRound, r) => {
    const rawCards = rawRound && Array.isArray((rawRound as { cards?: unknown }).cards)
      ? (rawRound as { cards: unknown[] }).cards : [];
    if (rawCards.length !== CARDS_PER_ROUND) problems.push({ code: "notFourCards", round: r + 1 });
    const cards = rawCards.slice(0, CARDS_PER_ROUND).map((rawCard, c) => {
      const card = (rawCard && typeof rawCard === "object" ? rawCard : {}) as Record<string, unknown>;
      const where = { round: r + 1, card: c + 1 };
      const picture = text(card.picture);
      if (!(KIDS_PICTURES as readonly string[]).includes(picture)) problems.push({ code: "noPicture", ...where });
      const word = text(card.word);
      const choices = (Array.isArray(card.choices) ? card.choices : []).map((x) => text(x).toLowerCase());
      const answer = text(card.answer).toLowerCase();
      for (const code of letterCardProblems(word, choices, answer)) problems.push({ code, ...where });
      return { picture: picture as KidsPicture, word, choices, answer };
    });
    return { cards };
  });

  if (problems.length > 0 || !language || !kind) return { ok: false, problems };
  const base = { form, subject, language, title, instruction };
  if (kind === "count") return { ok: true, details: { ...base, kind, rounds: countRounds } };
  if (kind === "match") return { ok: true, details: { ...base, kind, rounds: matchRounds } };
  if (kind === "trace") return { ok: true, details: { ...base, kind, rounds: traceRounds } };
  return { ok: true, details: { ...base, kind, rounds } };
}

/** "teacher-12": the set id a teacher's activity is played and starred under. */
export function studioSetId(id: number): string {
  return `teacher-${id}`;
}

/** The number in "teacher-12", or null for anything else (a built-in set). */
export function studioIdFrom(setId: string): number | null {
  const match = /^teacher-([1-9][0-9]{0,9})$/.exec(setId);
  return match ? Number(match[1]) : null;
}

/**
 * A stored teacher's activity as a set the Kids screens can play. Its one
 * language fills both language slots, and `language` tells the screen to show
 * and speak it in that language whatever the phone is set to.
 */
export function studioActivityToSet(id: number, details: StudioActivityDetails): KidsSet {
  const both = <T,>(value: T): InEachLanguage<T> => ({ en: value, pt: value });
  const base = {
    id: studioSetId(id),
    language: details.language,
    title: both(details.title),
    instruction: both(details.instruction),
  };
  if (details.kind === "count") {
    return {
      ...base,
      kind: "count",
      rounds: details.rounds.map((round) => ({
        picture: round.picture, count: round.count, choices: round.choices, question: both(round.question),
      })),
    };
  }
  if (details.kind === "trace") {
    return {
      ...base,
      kind: "trace",
      rounds: details.rounds.map((round) => ({
        character: round.character,
        instruction: both(traceInstruction(round.character, details.language)),
      })),
    };
  }
  if (details.kind === "match") {
    return {
      ...base,
      kind: "match",
      rounds: details.rounds.map((round) => ({
        pairs: round.pairs.map((pair) => ({ picture: pair.picture, word: both(pair.word) })),
      })),
    };
  }
  return {
    ...base,
    kind: "firstLetter",
    rounds: details.rounds.map((round) => ({
      cards: round.cards.map((card) => ({
        picture: card.picture,
        say: both(card.word),
        choices: both(card.choices),
        answer: both(card.answer),
      })),
    })),
  };
}
