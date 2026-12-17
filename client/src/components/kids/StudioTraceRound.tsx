/**
 * One Trace the letter round in the teacher's studio form: tap the letter or
 * number the children will trace. A small picture of its shape, with its
 * start dot, shows what they will see. The instruction ("Trace the letter a")
 * is made from the letter, in the activity's language, so there is nothing
 * to type and nothing to get wrong.
 */

import { TRACE_CHARACTERS, traceInstruction, traceShape, type KidsLanguage, type TraceCharacter } from "@shared/kids-activities";
import { useT } from "@/lib/i18n";

export function StudioTraceRound({
  character, index, language, hasProblem, onChoose,
}: {
  character: TraceCharacter | null;
  index: number;
  language: KidsLanguage;
  hasProblem: boolean;
  onChoose: (character: TraceCharacter) => void;
}) {
  const t = useT();
  const ring = hasProblem ? "border-destructive ring-1 ring-destructive" : "";
  return (
    <div className={`space-y-3 rounded-lg border p-3 ${ring}`} data-testid={`studio-trace-round-${index}`}
      data-character={character ?? ""} data-problem={hasProblem ? "yes" : ""}>
      <p className="text-xs font-medium">{t.kidsStudio.traceChooseLabel}</p>
      <div className="flex flex-wrap gap-1.5">
        {TRACE_CHARACTERS.map((c) => (
          <button key={c} type="button" onClick={() => onChoose(c)} aria-pressed={character === c}
            className={`h-10 w-10 rounded-md border text-lg font-bold ${character === c ? "bg-primary text-primary-foreground" : "bg-background hover-elevate"}`}
            data-testid={`button-studio-trace-${index}-${c}`}>
            {c}
          </button>
        ))}
      </div>
      {character ? (
        <div className="flex items-center gap-3">
          {/* What the child will trace, small. */}
          <svg viewBox="0 0 100 100" className="h-20 w-20 rounded-md border bg-white" data-testid={`studio-trace-preview-${index}`}>
            {traceShape(character).map((stroke, i) => (
              <polyline key={i} points={stroke.map((p) => p.join(",")).join(" ")} fill="none" stroke="#cbd5e1"
                strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" />
            ))}
            <circle cx={traceShape(character)[0][0][0]} cy={traceShape(character)[0][0][1]} r={6} fill="#10b981" />
          </svg>
          <p className="text-sm text-muted-foreground" data-testid={`text-studio-trace-instruction-${index}`}>
            {t.kidsStudio.traceSays(traceInstruction(character, language))}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t.kidsStudio.traceNoneYet}</p>
      )}
    </div>
  );
}
