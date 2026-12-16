/**
 * On Point Kids: the activities, as data.
 *
 * An activity set is a list of rounds. Each round shows four picture cards, and
 * each card has a word to say aloud, a few big choices, and one right answer.
 * To make a new set, add one here. No screen code changes.
 *
 * `kind` says what the choices mean. Only "firstLetter" exists so far: tap the
 * first letter of the word. Later kinds (counting, matching, tap the right
 * picture) can reuse the same card layout with different choices.
 *
 * Everything that is said or chosen is given per language, because the answer
 * changes with the language: a bus is an "autocarro" in Portuguese, so its first
 * letter is "a", not "b". Letters are lower case, as children first meet them.
 *
 * The answers are in the page on purpose, unlike homework. The answer here is
 * the first letter of a word under a picture, so hiding it protects nothing,
 * and marking on the phone means "Check answers" is instant and keeps working
 * if the signal drops mid-round. Stars buy nothing yet, so they are not
 * protected either. If they ever buy something, the server must count the
 * tries itself.
 *
 * Pure: no database, no browser.
 */

import { KIDS_FORMS, subjectEnum } from "./schema";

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

export interface KidsSet {
  /** Stored with the stars, so never change one once it is in use. */
  id: string;
  kind: "firstLetter";
  title: InEachLanguage<string>;
  /** What the big Listen button says. */
  instruction: InEachLanguage<string>;
  rounds: KidsRound[];
  /**
   * Only on an activity a teacher made in the studio: the one language it was
   * written in. It is shown and spoken in that language whatever the phone is
   * set to, because what a teacher types is never translated. The built-in
   * sets have none, and follow the phone.
   */
  language?: KidsLanguage;
}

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
];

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

/** Everything the teacher's form sends: what is stored, less who and when. */
export interface StudioActivityDetails {
  form: string;
  subject: string;
  language: KidsLanguage;
  title: string;
  instruction: string;
  rounds: { cards: StudioCard[] }[];
}

export type StudioProblemCode =
  | "chooseClass" | "chooseSubject" | "chooseLanguage"
  | "noTitle" | "titleTooLong" | "noInstruction" | "instructionTooLong"
  | "noRounds" | "tooManyRounds" | "notFourCards" | "noPicture"
  | LetterCardProblem;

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

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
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

  const form = text(raw.form);
  if (!KIDS_FORMS.includes(form)) problems.push({ code: "chooseClass" });
  const subject = text(raw.subject);
  if (!subjectEnum.safeParse(subject).success) problems.push({ code: "chooseSubject" });
  const language = raw.language === "en" || raw.language === "pt" ? raw.language : null;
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

  const rounds = rawRounds.slice(0, MAX_STUDIO_ROUNDS).map((rawRound, r) => {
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

  if (problems.length > 0 || !language) return { ok: false, problems };
  return { ok: true, details: { form, subject, language, title, instruction, rounds } };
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
  return {
    id: studioSetId(id),
    kind: "firstLetter",
    language: details.language,
    title: both(details.title),
    instruction: both(details.instruction),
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
