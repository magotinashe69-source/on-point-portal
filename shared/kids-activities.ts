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

const FIRST_LETTER_INSTRUCTION: InEachLanguage<string> = {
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
        const choices = card.choices[language];
        const answer = card.answer[language];
        if (!card.say[language]?.trim()) problems.push(`${where}: nothing to say in ${language}`);
        if (!choices.includes(answer)) problems.push(`${where}: the answer "${answer}" is not one of the ${language} choices`);
        if (new Set(choices).size !== choices.length) problems.push(`${where}: the same ${language} choice twice`);
        if (choices.length < 2 || choices.length > 4) problems.push(`${where}: ${choices.length} ${language} choices`);
        if (choices.some((c) => !/^[a-z]$/.test(c))) problems.push(`${where}: a ${language} choice that is not one lower-case letter`);
        if (set.kind === "firstLetter" && answer !== firstLetter(card.say[language])) {
          problems.push(`${where}: "${answer}" is not the first letter of "${card.say[language]}"`);
        }
      }
      if (card.say.pt.trim().toLowerCase() === card.say.en.trim().toLowerCase()) {
        problems.push(`${where}: the Portuguese word is the English one`);
      }
    });
  });
  return problems;
}
