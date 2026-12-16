/**
 * One Match the pairs round in the teacher's studio form: three pictures,
 * each with the word the child must join it to.
 *
 * Picking a picture fills its word in, in the activity's language; the
 * teacher can change it. The children see the words in a mixed order, so the
 * order here is only the order the pictures go down the screen.
 */

import { ImagePlus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n";
import { MAX_WORD_LENGTH, picturePath, type StudioMatchPair } from "@shared/kids-activities";

/** A matching round while it is being filled in: a slot is empty until a picture is picked. */
export type DraftMatchRound = (StudioMatchPair | null)[];

export function StudioMatchRound({
  round, index, hasProblem, onPick, onChangeWord,
}: {
  round: DraftMatchRound;
  index: number;
  /** Which pairs (counted from 0) have a problem, to ring them in red. */
  hasProblem: (pair: number) => boolean;
  onPick: (pair: number) => void;
  onChangeWord: (pair: number, word: string) => void;
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" data-testid={`studio-match-round-${index}`}>
      {round.map((pair, p) => {
        const ring = hasProblem(p) ? "border-destructive ring-1 ring-destructive" : "";
        if (!pair) {
          return (
            <button key={p} type="button" onClick={() => onPick(p)}
              className={`flex h-40 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed text-muted-foreground hover-elevate ${ring}`}
              data-testid={`studio-match-slot-${index}-${p}`} data-problem={hasProblem(p) ? "yes" : ""}>
              <ImagePlus className="h-8 w-8" aria-hidden="true" />
              {t.kidsStudio.choosePicture}
            </button>
          );
        }
        return (
          <div key={p} className={`space-y-2 rounded-lg border p-3 ${ring}`} data-testid={`studio-match-pair-${index}-${p}`}
            data-problem={hasProblem(p) ? "yes" : ""}>
            <button type="button" onClick={() => onPick(p)} className="mx-auto block rounded-lg hover-elevate"
              aria-label={t.kidsStudio.choosePicture} data-testid={`studio-match-slot-${index}-${p}`}>
              <img src={picturePath(pair.picture)} alt={pair.word} className="h-16 w-16" />
            </button>
            <div className="space-y-1">
              <Label htmlFor={`studio-match-word-${index}-${p}`} className="text-xs">{t.kidsStudio.matchWordLabel}</Label>
              <Input id={`studio-match-word-${index}-${p}`} className="h-10 text-center text-lg" value={pair.word}
                maxLength={MAX_WORD_LENGTH}
                onChange={(e) => onChangeWord(p, e.target.value)}
                data-testid={`input-studio-match-word-${index}-${p}`} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
