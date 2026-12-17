// The Kids studio: a teacher makes an activity for one of their Kids classes
// (ECD A, ECD B, Stage 1, Stage 2) by filling in a form. No coding. Four kinds:
//
//   * Look and say: each round, four pictures from the built-in library. Each
//     comes with its word, three letters and the right one already filled in
//     (suggestedCard), in the language the teacher chose.
//   * Count the objects: each round, one picture, how many to show, number
//     buttons and the question, filled in too (StudioCountRound).
//   * Match the pairs: each round, three pictures, each with its word filled
//     in, which the children join up (StudioMatchRound).
//   * Trace the letter: each round, one letter or number to trace; its
//     instruction is made from it (StudioTraceRound).
//
// Every part can be changed. Preview plays it with the very screen the
// children use.
//
// The screen is tidiness; the server is the lock. Every rule (own classes
// only, a complete and correct activity) is checked again in server/routes.ts
// with the same checkStudioActivity(), whatever this page sends.

import { useEffect, useMemo, useState } from "react";
import { useLocation, Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Pencil, Trash2, Plus, Eye, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { QueryError } from "@/components/QueryError";
import { LookAndSay } from "@/components/kids/LookAndSay";
import { CountObjects } from "@/components/kids/CountObjects";
import { MatchPairs } from "@/components/kids/MatchPairs";
import { StudioMatchRound, type DraftMatchRound } from "@/components/kids/StudioMatchRound";
import { TraceLetter } from "@/components/kids/TraceLetter";
import { StudioTraceRound } from "@/components/kids/StudioTraceRound";
import { StudioCountRound, numberBoxes, type DraftCountRound } from "@/components/kids/StudioCountRound";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { serverMessage, SUBJECT_CODES, subjectName, useLanguage, useT, type Translation } from "@/lib/i18n";
import {
  CARDS_PER_ROUND, COUNT_INSTRUCTION, FIRST_LETTER_INSTRUCTION, KIDS_PICTURES, MATCH_INSTRUCTION, MAX_STUDIO_ROUNDS,
  PAIRS_PER_ROUND, checkStudioActivity, countQuestion, picturePath, pictureWord, studioActivityToSet, suggestedCard,
  suggestedMatchPair, TRACE_INSTRUCTION, type StudioMatchPair, type TraceCharacter,
  type KidsKind, type KidsLanguage, type KidsPicture, type StudioActivityDetails, type StudioCard,
  type StudioCountRound as SavedCountRound, type StudioProblem,
} from "@shared/kids-activities";
import type { KidsActivityRow } from "@shared/schema";
import logoPath from "@assets/logo.webp";

const QUERY_KEY = ["/api/kids-studio/activities"];

interface StudioReply {
  success: boolean;
  classes: string[];
  activities: KidsActivityRow[];
}

// Each language's name in its own language, as on the language toggle: these
// are names, not interface text, so they are not in the dictionaries.
const LANGUAGE_NAMES: Record<KidsLanguage, string> = { en: "English", pt: "Português" };

/** The sentence each kind starts with, in each language. */
const INSTRUCTIONS: Record<KidsKind, Record<KidsLanguage, string>> = {
  firstLetter: FIRST_LETTER_INSTRUCTION,
  count: COUNT_INSTRUCTION,
  match: MATCH_INSTRUCTION,
  trace: TRACE_INSTRUCTION,
};

/**
 * The form as it is being filled in. `rounds` are Look and say rounds (a card
 * is null until its picture is chosen); `countRounds` are Count the objects
 * rounds (null until the picture is chosen); `matchRounds` are Match the pairs
 * rounds (a pair is null until its picture is chosen); `traceRounds` are
 * Trace the letter rounds (null until a letter is chosen). Only the chosen
 * kind's are sent.
 */
interface Draft {
  kind: KidsKind;
  form: string;
  subject: string;
  language: KidsLanguage;
  title: string;
  instruction: string;
  rounds: { cards: (StudioCard | null)[] }[];
  countRounds: (DraftCountRound | null)[];
  matchRounds: DraftMatchRound[];
  traceRounds: (TraceCharacter | null)[];
}

function emptyMatchRound(): DraftMatchRound {
  return Array.from({ length: PAIRS_PER_ROUND }, () => null);
}

function emptyRound(): Draft["rounds"][number] {
  return { cards: Array.from({ length: CARDS_PER_ROUND }, () => null) };
}

function emptyDraft(language: KidsLanguage, kind: KidsKind = "firstLetter"): Draft {
  return {
    kind, form: "", subject: "", language, title: "",
    instruction: INSTRUCTIONS[kind][language],
    rounds: [emptyRound()],
    countRounds: [null],
    matchRounds: [emptyMatchRound()],
    traceRounds: [null],
  };
}

/** What is sent: an unchosen card or round as an empty one, and empty boxes left out. */
function toSend(draft: Draft): unknown {
  const { rounds, countRounds, matchRounds, traceRounds, ...rest } = draft;
  if (draft.kind === "trace") {
    return { ...rest, rounds: traceRounds.map((character) => ({ character: character ?? "" })) };
  }
  if (draft.kind === "match") {
    return { ...rest, rounds: matchRounds.map((round) => ({ pairs: round.map((pair) => pair ?? {}) })) };
  }
  if (draft.kind === "count") {
    return {
      ...rest,
      rounds: countRounds.map((round) => (round
        ? { ...round, choices: round.choices.filter((c) => c !== "").map(Number) }
        : {})),
    };
  }
  return {
    ...rest,
    rounds: rounds.map((round) => ({
      cards: round.cards.map((card) => (card ? { ...card, choices: card.choices.filter((c) => c !== "") } : {})),
    })),
  };
}

/** A saved activity back into the form, to change it. No kind saved is Look and say. */
function draftFrom(row: KidsActivityRow): Draft {
  const language: KidsLanguage = row.language === "pt" ? "pt" : "en";
  const base = {
    form: row.form, subject: row.subject, language, title: row.title, instruction: row.instruction,
  };
  if (row.kind === "trace") {
    return {
      ...base,
      kind: "trace",
      rounds: [emptyRound()],
      countRounds: [null],
      matchRounds: [emptyMatchRound()],
      traceRounds: (row.rounds as { character: TraceCharacter }[]).map((round) => round.character),
    };
  }
  if (row.kind === "match") {
    return {
      ...base,
      kind: "match",
      rounds: [emptyRound()],
      countRounds: [null],
      traceRounds: [null],
      matchRounds: (row.rounds as { pairs: StudioMatchPair[] }[]).map((round) => round.pairs.map((pair) => ({ ...pair }))),
    };
  }
  if (row.kind === "count") {
    return {
      ...base,
      kind: "count",
      rounds: [emptyRound()],
      matchRounds: [emptyMatchRound()],
      traceRounds: [null],
      countRounds: (row.rounds as SavedCountRound[]).map((round) => ({
        ...round,
        // Three number boxes, as a new round has, so there is room to add one back.
        choices: [...round.choices.map(String), "", ""].slice(0, Math.max(3, round.choices.length)),
      })),
    };
  }
  return {
    ...base,
    kind: "firstLetter",
    countRounds: [null],
    matchRounds: [emptyMatchRound()],
    traceRounds: [null],
    rounds: (row.rounds as { cards: StudioCard[] }[]).map((round) => ({
      // Three letter boxes, as a new card has, so there is room to add one back.
      cards: round.cards.map((card) => ({ ...card, choices: [...card.choices, "", ""].slice(0, Math.max(3, card.choices.length)) })),
    })),
  };
}

/** The letter on a saved tracing activity's line in the list. */
function firstCharacterOf(row: KidsActivityRow): string | undefined {
  return row.kind === "trace" ? (row.rounds[0] as { character?: string } | undefined)?.character : undefined;
}

/** The picture on a saved activity's line in the list. */
function firstPictureOf(row: KidsActivityRow): KidsPicture | undefined {
  const first = row.rounds[0] as { picture?: string; cards?: { picture: string }[]; pairs?: { picture: string }[] } | undefined;
  const picture = row.kind === "count" ? first?.picture
    : row.kind === "match" ? first?.pairs?.[0]?.picture : first?.cards?.[0]?.picture;
  return picture as KidsPicture | undefined;
}

/**
 * The problems worth showing. A card with no picture yet is "choose a
 * picture" only, not also "type the word", "give 2 or 3 letters" and so on.
 */
function problemsToShow(problems: StudioProblem[]): StudioProblem[] {
  const noPicture = new Set(problems.filter((p) => p.code === "noPicture").map((p) => `${p.round}-${p.card}`));
  return problems.filter((p) => p.code === "noPicture" || !noPicture.has(`${p.round}-${p.card}`));
}

/** The server's refusal, in the reader's language (see online-lessons.tsx). */
function refusalText(t: Translation, error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : "";
  const at = raw.indexOf(":");
  const body = at >= 0 ? raw.slice(at + 1).trim() : "";
  if (body.startsWith("{")) {
    try {
      return serverMessage(t, JSON.parse(body), fallback);
    } catch {
      // Not JSON after all: fall through.
    }
  }
  return fallback;
}

export default function TeacherKidsActivities() {
  const t = useT();
  const { language: uiLanguage } = useLanguage();
  const { toast } = useToast();
  const { teacher } = useAuth();
  const [, setLocation] = useLocation();
  const startLanguage: KidsLanguage = uiLanguage === "pt" ? "pt" : "en";

  const [draft, setDraft] = useState<Draft>(() => emptyDraft(startLanguage));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [problems, setProblems] = useState<StudioProblem[]>([]);
  const [serverProblem, setServerProblem] = useState<string | null>(null);
  // The card (or, for counting, the round: card -1) whose picture is being chosen.
  const [picking, setPicking] = useState<{ round: number; card: number } | null>(null);
  // The activity being previewed, and how many stars the preview ended with.
  const [preview, setPreview] = useState<StudioActivityDetails | null>(null);
  const [previewStars, setPreviewStars] = useState<number | null>(null);
  // Made once per preview, so the game is not handed a new activity on every redraw.
  const previewSet = useMemo(() => (preview ? studioActivityToSet(0, preview) : null), [preview]);

  useEffect(() => {
    if (!teacher) setLocation("/teacher/login");
  }, [teacher, setLocation]);

  const { data, isLoading, isError, error, refetch } = useQuery<StudioReply>({
    queryKey: QUERY_KEY,
    enabled: !!teacher,
  });
  const classes = data?.classes ?? [];
  const activities = data?.activities ?? [];

  /** Change the form, and clear the problems shown for the last try. */
  function change(update: (d: Draft) => Draft) {
    setDraft(update);
    setProblems([]);
    setServerProblem(null);
  }

  function changeCard(round: number, card: number, update: (c: StudioCard) => StudioCard) {
    change((d) => ({
      ...d,
      rounds: d.rounds.map((r, ri) => ri !== round ? r : {
        cards: r.cards.map((c, ci) => (ci === card && c ? update(c) : c)),
      }),
    }));
  }

  /**
   * A new language: the words, letters and instruction are filled in again in
   * it, because "bus" is "autocarro" in Portuguese and starts with another letter.
   * An instruction the teacher wrote themselves is kept.
   */
  function changeLanguage(language: KidsLanguage) {
    change((d) => ({
      ...d,
      language,
      instruction: d.instruction === INSTRUCTIONS[d.kind][d.language] || !d.instruction.trim()
        ? INSTRUCTIONS[d.kind][language] : d.instruction,
      rounds: d.rounds.map((r) => ({ cards: r.cards.map((c) => (c ? suggestedCard(c.picture, language) : c)) })),
      // "How many apples?" becomes "Quantas maçãs?"; the counts and numbers stay.
      countRounds: d.countRounds.map((r) => (r ? { ...r, question: countQuestion(r.picture, language) } : r)),
      // "cat" becomes "gato".
      matchRounds: d.matchRounds.map((r) => r.map((pair) => (pair ? suggestedMatchPair(pair.picture, language) : pair))),
    }));
  }

  /** A new kind of activity starts its rounds again, with that kind's instruction. */
  function changeKind(kind: KidsKind) {
    if (kind === draft.kind) return;
    change((d) => ({
      ...emptyDraft(d.language, kind),
      form: d.form, subject: d.subject, title: d.title,
    }));
  }

  function changeCountRound(round: number, update: (r: DraftCountRound) => DraftCountRound) {
    change((d) => ({ ...d, countRounds: d.countRounds.map((r, ri) => (ri === round && r ? update(r) : r)) }));
  }

  function changeMatchWord(round: number, pair: number, word: string) {
    change((d) => ({
      ...d,
      matchRounds: d.matchRounds.map((r, ri) => ri !== round ? r : r.map((p, pi) => (pi === pair && p ? { ...p, word } : p))),
    }));
  }

  function choosePicture(picture: KidsPicture) {
    if (!picking) return;
    const { round, card } = picking;
    if (draft.kind === "match") {
      // The picture's own word, in the activity's language; the teacher can change it.
      change((d) => ({
        ...d,
        matchRounds: d.matchRounds.map((r, ri) => ri !== round ? r
          : r.map((p, pi) => (pi === card ? suggestedMatchPair(picture, d.language) : p))),
      }));
    } else if (draft.kind === "count") {
      // A new picture keeps the count already chosen (3 to start with).
      change((d) => ({
        ...d,
        countRounds: d.countRounds.map((r, ri) => {
          if (ri !== round) return r;
          const count = r?.count ?? 3;
          return { picture, count, choices: r?.choices ?? numberBoxes(count), question: countQuestion(picture, d.language) };
        }),
      }));
    } else {
      change((d) => ({
        ...d,
        rounds: d.rounds.map((r, ri) => ri !== round ? r : {
          cards: r.cards.map((c, ci) => (ci === card ? suggestedCard(picture, d.language) : c)),
        }),
      }));
    }
    setPicking(null);
  }

  function startEditing(row: KidsActivityRow) {
    setEditingId(row.id);
    setDraft(draftFrom(row));
    setProblems([]);
    setServerProblem(null);
    // On a phone the form is above the list, out of sight.
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function stopEditing() {
    setEditingId(null);
    setDraft(emptyDraft(startLanguage));
    setProblems([]);
    setServerProblem(null);
  }

  /** The same check the server makes. Shows the problems, or hands back the activity. */
  function checked(): StudioActivityDetails | null {
    const result = checkStudioActivity(toSend(draft));
    if (!result.ok) {
      setProblems(problemsToShow(result.problems));
      return null;
    }
    return result.details;
  }

  function openPreview() {
    const details = checked();
    if (!details) return;
    setPreviewStars(null);
    setPreview(details);
  }

  const save = useMutation({
    mutationFn: async (details: StudioActivityDetails) => {
      const res = editingId === null
        ? await apiRequest("POST", "/api/kids-studio/activities", details)
        : await apiRequest("PUT", `/api/kids-studio/activities/${editingId}`, details);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: editingId === null ? t.kidsStudio.saved : t.kidsStudio.changed });
      stopEditing();
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) => setServerProblem(refusalText(t, err, t.kidsStudio.couldNotSave)),
  });

  const remove = useMutation({
    mutationFn: async (id: number) => (await apiRequest("DELETE", `/api/kids-studio/activities/${id}`)).json(),
    onSuccess: (_reply, id) => {
      toast({ title: t.kidsStudio.removed });
      if (editingId === id) stopEditing();
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) => toast({ title: refusalText(t, err, t.kidsStudio.couldNotSave), variant: "destructive" }),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const details = checked();
    if (details) save.mutate(details);
  }

  const cardHasProblem = (round: number, card: number) =>
    problems.some((p) => p.round === round + 1 && (p.card === card + 1 || p.card === undefined));

  if (!teacher) return null;

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
          <Link href="/teacher/dashboard" className="flex items-center gap-2">
            <ArrowLeft className="h-4 w-4" />
            <span className="text-sm">{t.submit.backToDashboard}</span>
          </Link>
          <div className="flex items-center gap-3">
            <img src={logoPath} alt="On Point" className="h-8 w-auto" />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 py-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold">{t.kidsStudio.title}</h1>
          <p className="text-muted-foreground">{t.kidsStudio.subtitle}</p>
          <p className="text-sm text-muted-foreground mt-1">{t.kidsStudio.childrenNote}</p>
        </div>

        {isLoading && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {isError && <QueryError error={error} onRetry={() => refetch()} variant="page" />}

        {data && classes.length === 0 && (
          <Card>
            <CardContent className="py-6" data-testid="text-studio-no-classes">{t.kidsStudio.noClasses}</CardContent>
          </Card>
        )}

        {data && classes.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{editingId === null ? t.kidsStudio.newTitle : t.kidsStudio.editTitle}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4" noValidate data-testid="studio-form">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="studio-class">{t.kidsStudio.classLabel}</Label>
                    <Select value={draft.form} onValueChange={(form) => change((d) => ({ ...d, form }))}>
                      <SelectTrigger id="studio-class" className="h-12 text-base" data-testid="select-studio-class">
                        <SelectValue placeholder={t.kidsStudio.choose} />
                      </SelectTrigger>
                      <SelectContent>
                        {classes.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="studio-subject">{t.kidsStudio.subjectLabel}</Label>
                    <Select value={draft.subject} onValueChange={(subject) => change((d) => ({ ...d, subject }))}>
                      <SelectTrigger id="studio-subject" className="h-12 text-base" data-testid="select-studio-subject">
                        <SelectValue placeholder={t.kidsStudio.choose} />
                      </SelectTrigger>
                      <SelectContent>
                        {SUBJECT_CODES.map((code) => <SelectItem key={code} value={code}>{subjectName(t, code)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>{t.kidsStudio.kindLabel}</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(["firstLetter", "count", "match", "trace"] as const).map((kind) => (
                      <Button key={kind} type="button" className="h-11 flex-1"
                        variant={draft.kind === kind ? "default" : "outline"}
                        aria-pressed={draft.kind === kind}
                        onClick={() => changeKind(kind)} data-testid={`button-studio-kind-${kind}`}>
                        {t.kidsStudio.kinds[kind]}
                      </Button>
                    ))}
                  </div>
                  <p className="text-sm text-muted-foreground">{t.kidsStudio.kindHint}</p>
                </div>

                <div className="space-y-1.5">
                  <Label>{t.kidsStudio.languageLabel}</Label>
                  <div className="flex gap-2">
                    {(["en", "pt"] as const).map((language) => (
                      <Button key={language} type="button" className="h-11 flex-1"
                        variant={draft.language === language ? "default" : "outline"}
                        aria-pressed={draft.language === language}
                        onClick={() => changeLanguage(language)} data-testid={`button-studio-language-${language}`}>
                        {LANGUAGE_NAMES[language]}
                      </Button>
                    ))}
                  </div>
                  <p className="text-sm text-muted-foreground">{t.kidsStudio.languageHint}</p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="studio-title">{t.kidsStudio.titleLabel}</Label>
                  <Input id="studio-title" className="h-12 text-base" value={draft.title} maxLength={60}
                    onChange={(e) => { const title = e.target.value; change((d) => ({ ...d, title })); }}
                    data-testid="input-studio-title" />
                </div>
                {/* Counting asks its own question each round, so it needs no instruction box. */}
                {draft.kind === "firstLetter" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="studio-instruction">{t.kidsStudio.instructionLabel}</Label>
                    <Input id="studio-instruction" className="h-12 text-base" value={draft.instruction} maxLength={200}
                      onChange={(e) => { const instruction = e.target.value; change((d) => ({ ...d, instruction })); }}
                      data-testid="input-studio-instruction" />
                  </div>
                )}

                {draft.kind === "count" && draft.countRounds.map((round, r) => (
                  <section key={r} className="space-y-2 rounded-lg border p-3" data-testid={`studio-round-${r}`}>
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold">{t.kidsStudio.round(r + 1)}</h3>
                      {draft.countRounds.length > 1 && (
                        <Button type="button" variant="ghost" size="sm" data-testid={`button-studio-remove-round-${r}`}
                          onClick={() => change((d) => ({ ...d, countRounds: d.countRounds.filter((_, i) => i !== r) }))}>
                          {t.kidsStudio.removeRound}
                        </Button>
                      )}
                    </div>
                    <StudioCountRound round={round} index={r} language={draft.language}
                      hasProblem={problems.some((p) => p.round === r + 1)}
                      onPick={() => setPicking({ round: r, card: -1 })}
                      onChange={(update) => changeCountRound(r, update)} />
                  </section>
                ))}

                {draft.kind === "match" && draft.matchRounds.map((round, r) => (
                  <section key={r} className="space-y-2 rounded-lg border p-3" data-testid={`studio-round-${r}`}>
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold">{t.kidsStudio.round(r + 1)}</h3>
                      {draft.matchRounds.length > 1 && (
                        <Button type="button" variant="ghost" size="sm" data-testid={`button-studio-remove-round-${r}`}
                          onClick={() => change((d) => ({ ...d, matchRounds: d.matchRounds.filter((_, i) => i !== r) }))}>
                          {t.kidsStudio.removeRound}
                        </Button>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">{t.kidsStudio.matchHint}</p>
                    <StudioMatchRound round={round} index={r} hasProblem={(p) => cardHasProblem(r, p)}
                      onPick={(p) => setPicking({ round: r, card: p })}
                      onChangeWord={(p, word) => changeMatchWord(r, p, word)} />
                  </section>
                ))}

                {draft.kind === "trace" && draft.traceRounds.map((character, r) => (
                  <section key={r} className="space-y-2 rounded-lg border p-3" data-testid={`studio-round-${r}`}>
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold">{t.kidsStudio.round(r + 1)}</h3>
                      {draft.traceRounds.length > 1 && (
                        <Button type="button" variant="ghost" size="sm" data-testid={`button-studio-remove-round-${r}`}
                          onClick={() => change((d) => ({ ...d, traceRounds: d.traceRounds.filter((_, i) => i !== r) }))}>
                          {t.kidsStudio.removeRound}
                        </Button>
                      )}
                    </div>
                    <StudioTraceRound character={character} index={r} language={draft.language}
                      hasProblem={problems.some((p) => p.round === r + 1)}
                      onChoose={(chosen) => change((d) => ({ ...d, traceRounds: d.traceRounds.map((c, i) => (i === r ? chosen : c)) }))} />
                  </section>
                ))}

                {draft.kind === "firstLetter" && draft.rounds.map((round, r) => (
                  <section key={r} className="space-y-2 rounded-lg border p-3" data-testid={`studio-round-${r}`}>
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold">{t.kidsStudio.round(r + 1)}</h3>
                      {draft.rounds.length > 1 && (
                        <Button type="button" variant="ghost" size="sm" data-testid={`button-studio-remove-round-${r}`}
                          onClick={() => change((d) => ({ ...d, rounds: d.rounds.filter((_, i) => i !== r) }))}>
                          {t.kidsStudio.removeRound}
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {round.cards.map((card, c) => (
                        <CardEditor key={c} card={card} round={r} index={c} language={draft.language}
                          hasProblem={cardHasProblem(r, c)}
                          onPick={() => setPicking({ round: r, card: c })}
                          onChange={(update) => changeCard(r, c, update)} />
                      ))}
                    </div>
                  </section>
                ))}

                {(draft.kind === "count" ? draft.countRounds.length
                  : draft.kind === "match" ? draft.matchRounds.length
                  : draft.kind === "trace" ? draft.traceRounds.length : draft.rounds.length) < MAX_STUDIO_ROUNDS && (
                  <Button type="button" variant="outline" className="w-full h-11" data-testid="button-studio-add-round"
                    onClick={() => change((d) => d.kind === "count" ? { ...d, countRounds: [...d.countRounds, null] }
                      : d.kind === "match" ? { ...d, matchRounds: [...d.matchRounds, emptyMatchRound()] }
                      : d.kind === "trace" ? { ...d, traceRounds: [...d.traceRounds, null] }
                      : { ...d, rounds: [...d.rounds, emptyRound()] })}>
                    <Plus className="h-4 w-4 mr-2" />{t.kidsStudio.addRound}
                  </Button>
                )}

                {problems.length > 0 && (
                  <div role="alert" className="rounded-md border border-destructive/50 p-3 text-sm text-destructive" data-testid="studio-problems">
                    <p className="font-medium">{t.kidsStudio.fixThese}</p>
                    <ul className="list-disc pl-5">
                      {problems.map((p, i) => (
                        <li key={i} data-testid={`studio-problem-${p.code}`}>
                          {p.round ? t.kidsStudio.where(p.round, p.card) : ""}{t.kidsStudio.problems[p.code]}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {serverProblem && (
                  <p role="alert" className="text-sm font-medium text-destructive" data-testid="text-studio-server-problem">{serverProblem}</p>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <Button type="button" variant="outline" size="lg" className="h-12 text-base" onClick={openPreview}
                    data-testid="button-studio-preview">
                    <Eye className="h-4 w-4 mr-2" />{t.kidsStudio.preview}
                  </Button>
                  <Button type="submit" size="lg" className="h-12 text-base" disabled={save.isPending}
                    data-testid="button-studio-save">
                    {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    {editingId === null ? t.kidsStudio.save : t.kidsStudio.saveChanges}
                  </Button>
                </div>
                {editingId !== null && (
                  <Button type="button" variant="outline" size="lg" className="w-full h-12 text-base"
                    onClick={stopEditing} data-testid="button-studio-stop-editing">
                    {t.kidsStudio.stopEditing}
                  </Button>
                )}
              </form>
            </CardContent>
          </Card>
        )}

        {data && classes.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">{t.kidsStudio.activities}</h2>
            {activities.length === 0 && <p className="text-muted-foreground" data-testid="text-studio-none">{t.kidsStudio.noActivities}</p>}
            {activities.map((row) => {
              const firstPicture = firstPictureOf(row);
              const firstCharacter = firstCharacterOf(row);
              return (
                <Card key={row.id} data-testid={`studio-activity-${row.id}`}>
                  <CardContent className="flex items-center gap-3 py-4">
                    {firstPicture && <img src={picturePath(firstPicture)} alt="" className="h-14 w-14 shrink-0" />}
                    {firstCharacter && (
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center text-4xl font-extrabold text-violet-500" aria-hidden="true">
                        {firstCharacter}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold truncate" data-testid={`text-studio-title-${row.id}`}>{row.title}</p>
                      <p className="text-sm text-muted-foreground">
                        {t.kidsStudio.kinds[row.kind === "count" || row.kind === "match" || row.kind === "trace" ? row.kind : "firstLetter"]} · {row.form} · {subjectName(t, row.subject)} · {LANGUAGE_NAMES[row.language === "pt" ? "pt" : "en"]} · {t.kidsStudio.rounds(row.rounds.length)}
                      </p>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => startEditing(row)}
                      data-testid={`button-studio-edit-${row.id}`}>
                      <Pencil className="h-4 w-4 mr-1" />{t.kidsStudio.edit}
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button type="button" variant="outline" size="sm" disabled={remove.isPending}
                          data-testid={`button-studio-remove-${row.id}`}>
                          <Trash2 className="h-4 w-4 mr-1" />{t.kidsStudio.remove}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{t.kidsStudio.removeTitle}</AlertDialogTitle>
                          <AlertDialogDescription>{t.kidsStudio.removeText}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>{t.kidsStudio.cancel}</AlertDialogCancel>
                          <AlertDialogAction onClick={() => remove.mutate(row.id)} data-testid="button-studio-confirm-remove">
                            {t.kidsStudio.remove}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </CardContent>
                </Card>
              );
            })}
          </section>
        )}
      </main>

      {/* The picture library. */}
      <Dialog open={picking !== null} onOpenChange={(open) => { if (!open) setPicking(null); }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="studio-picture-library">
          <DialogHeader>
            <DialogTitle>{t.kidsStudio.pictureLibrary}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-4 gap-2">
            {KIDS_PICTURES.map((picture) => (
              <button key={picture} type="button" onClick={() => choosePicture(picture)}
                className="flex flex-col items-center gap-1 rounded-lg border p-2 hover-elevate"
                data-testid={`studio-picture-${picture}`}>
                <img src={picturePath(picture)} alt="" className="h-14 w-14" />
                <span className="text-xs">{pictureWord(picture, draft.language)}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* The preview: the children's own screen, with nothing saved. */}
      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null); }}>
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto p-0" data-testid="studio-preview">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>{t.kidsStudio.preview}</DialogTitle>
            <DialogDescription>{t.kidsStudio.previewNote}</DialogDescription>
          </DialogHeader>
          <div className="kids-theme rounded-b-lg p-3">
            {previewSet && previewStars === null && (
              previewSet.kind === "count" ? <CountObjects set={previewSet} onFinished={setPreviewStars} />
                : previewSet.kind === "match" ? <MatchPairs set={previewSet} onFinished={setPreviewStars} />
                : previewSet.kind === "trace" ? <TraceLetter set={previewSet} onFinished={setPreviewStars} />
                : <LookAndSay set={previewSet} onFinished={setPreviewStars} />
            )}
            {previewStars !== null && (
              <div className="space-y-3 py-6 text-center">
                <p className="text-2xl font-extrabold" data-testid="studio-preview-finished" data-stars={previewStars}>
                  {t.kidsStudio.previewFinished(previewStars)}
                </p>
                <Button type="button" onClick={() => setPreview(null)} data-testid="button-studio-close-preview">
                  {t.kidsStudio.close}
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** One picture card in the form: the picture, its word, the letters and the right one. */
function CardEditor({
  card, round, index, language, hasProblem, onPick, onChange,
}: {
  card: StudioCard | null;
  round: number;
  index: number;
  language: KidsLanguage;
  hasProblem: boolean;
  onPick: () => void;
  onChange: (update: (c: StudioCard) => StudioCard) => void;
}) {
  const t = useT();
  const id = `${round}-${index}`;
  const ring = hasProblem ? "border-destructive ring-1 ring-destructive" : "";

  if (!card) {
    return (
      <button type="button" onClick={onPick}
        className={`flex h-40 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed text-muted-foreground hover-elevate ${ring}`}
        data-testid={`studio-slot-${id}`} data-problem={hasProblem ? "yes" : ""}>
        <ImagePlus className="h-8 w-8" aria-hidden="true" />
        {t.kidsStudio.choosePicture}
      </button>
    );
  }

  return (
    <div className={`space-y-2 rounded-lg border p-2 ${ring}`} data-testid={`studio-card-${id}`} data-problem={hasProblem ? "yes" : ""}>
      <button type="button" onClick={onPick} className="mx-auto block rounded-lg hover-elevate"
        aria-label={t.kidsStudio.choosePicture} data-testid={`studio-slot-${id}`}>
        <img src={picturePath(card.picture)} alt={pictureWord(card.picture, language)} className="h-20 w-20" />
      </button>
      <div className="space-y-1">
        <Label htmlFor={`studio-word-${id}`} className="text-xs">{t.kidsStudio.wordLabel}</Label>
        <Input id={`studio-word-${id}`} className="h-10" value={card.word} maxLength={30}
          onChange={(e) => { const word = e.target.value; onChange((c) => ({ ...c, word })); }}
          data-testid={`input-studio-word-${id}`} />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">{t.kidsStudio.lettersLabel}</Label>
        <div className="flex gap-2">
          {card.choices.map((letter, i) => (
            <Input key={i} className="h-10 w-12 text-center text-lg" value={letter} maxLength={1}
              aria-label={`${t.kidsStudio.lettersLabel} ${i + 1}`}
              onChange={(e) => {
                const value = e.target.value.trim().toLowerCase().slice(0, 1);
                onChange((c) => ({ ...c, choices: c.choices.map((old, j) => (j === i ? value : old)) }));
              }}
              data-testid={`input-studio-letter-${id}-${i}`} />
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">{t.kidsStudio.rightLetterLabel}</Label>
        <div className="flex gap-2">
          {card.choices.filter((c) => c !== "").map((letter, i) => (
            <Button key={`${letter}-${i}`} type="button" size="sm" className="h-10 w-12 text-lg"
              variant={card.answer === letter ? "default" : "outline"} aria-pressed={card.answer === letter}
              onClick={() => onChange((c) => ({ ...c, answer: letter }))}
              data-testid={`button-studio-right-${id}-${letter}`}>
              {letter}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
