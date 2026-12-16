/**
 * One Count the objects round in the teacher's studio form: the picture, how
 * many to show (1 to 10), the number buttons and the question.
 *
 * The right number is not a separate box: it is always how many are shown,
 * so the two can never disagree and teach a child a wrong answer. Choosing
 * "how many" fills the number buttons in again around it.
 */

import { ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n";
import {
  MAX_COUNT, MIN_COUNT, picturePath, pictureWord, suggestedNumbers,
  type KidsLanguage, type KidsPicture,
} from "@shared/kids-activities";

/** A counting round while it is being filled in: the number boxes hold text. */
export interface DraftCountRound {
  picture: KidsPicture;
  count: number;
  choices: string[];
  question: string;
}

export function numberBoxes(count: number): string[] {
  return suggestedNumbers(count).map(String);
}

export function StudioCountRound({
  round, index, language, hasProblem, onPick, onChange,
}: {
  round: DraftCountRound | null;
  index: number;
  language: KidsLanguage;
  hasProblem: boolean;
  onPick: () => void;
  onChange: (update: (r: DraftCountRound) => DraftCountRound) => void;
}) {
  const t = useT();
  const ring = hasProblem ? "border-destructive ring-1 ring-destructive" : "";

  if (!round) {
    return (
      <button type="button" onClick={onPick}
        className={`flex h-40 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed text-muted-foreground hover-elevate ${ring}`}
        data-testid={`studio-count-slot-${index}`} data-problem={hasProblem ? "yes" : ""}>
        <ImagePlus className="h-8 w-8" aria-hidden="true" />
        {t.kidsStudio.choosePicture}
      </button>
    );
  }

  const counts = Array.from({ length: MAX_COUNT - MIN_COUNT + 1 }, (_, i) => MIN_COUNT + i);

  return (
    <div className={`space-y-3 rounded-lg border p-3 ${ring}`} data-testid={`studio-count-round-${index}`}
      data-problem={hasProblem ? "yes" : ""}>
      <div className="space-y-1">
        <Label className="text-xs">{t.kidsStudio.pictureLabel}</Label>
        <button type="button" onClick={onPick} className="block rounded-lg hover-elevate"
          aria-label={t.kidsStudio.choosePicture} data-testid={`studio-count-slot-${index}`}>
          <img src={picturePath(round.picture)} alt={pictureWord(round.picture, language)} className="h-16 w-16" />
        </button>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">{t.kidsStudio.howManyLabel}</Label>
        <div className="flex flex-wrap gap-1.5">
          {counts.map((n) => (
            <Button key={n} type="button" size="sm" className="h-10 w-10 text-base"
              variant={round.count === n ? "default" : "outline"} aria-pressed={round.count === n}
              onClick={() => onChange((r) => ({ ...r, count: n, choices: numberBoxes(n) }))}
              data-testid={`button-studio-count-${index}-${n}`}>
              {n}
            </Button>
          ))}
        </div>
        {/* What the child will see, small. */}
        <div className="flex flex-wrap gap-1 pt-1" data-testid={`studio-count-preview-${index}`} data-count={round.count}>
          {Array.from({ length: round.count }, (_, i) => (
            <img key={i} src={picturePath(round.picture)} alt="" className="h-8 w-8" />
          ))}
        </div>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">{t.kidsStudio.numbersLabel}</Label>
        <div className="flex gap-2">
          {round.choices.map((value, i) => (
            <Input key={i} className="h-10 w-14 text-center text-lg" value={value} inputMode="numeric" maxLength={2}
              aria-label={`${t.kidsStudio.numbersLabel} ${i + 1}`}
              onChange={(e) => {
                const typed = e.target.value.replace(/[^0-9]/g, "").slice(0, 2);
                onChange((r) => ({ ...r, choices: r.choices.map((old, j) => (j === i ? typed : old)) }));
              }}
              data-testid={`input-studio-number-${index}-${i}`} />
          ))}
        </div>
        <p className="text-xs text-muted-foreground" data-testid={`text-studio-right-number-${index}`}>
          {t.kidsStudio.rightNumberNote(round.count)}
        </p>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`studio-question-${index}`} className="text-xs">{t.kidsStudio.questionLabel}</Label>
        <Input id={`studio-question-${index}`} className="h-10" value={round.question} maxLength={100}
          onChange={(e) => { const question = e.target.value; onChange((r) => ({ ...r, question })); }}
          data-testid={`input-studio-question-${index}`} />
      </div>
    </div>
  );
}
