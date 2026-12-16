/**
 * The pieces every Kids activity screen shares, so Look and say and Count the
 * objects look and behave exactly alike: where the child is ("2 of 4" and a
 * bar), and Leo beside the big Listen button.
 */

import { Volume2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { Leo, type LeoMood } from "./Leo";

/** "1 of 4", and a bar that fills as rounds are finished. `round` counts from 0. */
export function KidsProgress({ round, rounds, roundDone }: { round: number; rounds: number; roundDone: boolean }) {
  const t = useT();
  const progress = ((round + (roundDone ? 1 : 0)) / rounds) * 100;
  return (
    <div className="flex items-center gap-3" data-testid="kids-progress" data-round={round + 1} data-rounds={rounds}>
      <span className="text-xl font-extrabold whitespace-nowrap">{t.kids.round(round + 1, rounds)}</span>
      <div className="h-4 flex-1 rounded-full bg-white/80 overflow-hidden">
        <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
}

/** Leo, in his mood, and the big Listen button. */
export function KidsListenRow({ mood, onListen }: { mood: LeoMood; onListen: () => void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3">
      <Leo mood={mood} size={88} />
      <button
        type="button"
        onClick={onListen}
        className="flex flex-1 items-center justify-center gap-3 rounded-full bg-sky-500 text-white h-16 text-2xl font-extrabold shadow-md active:scale-95"
        data-testid="kids-listen"
      >
        <Volume2 className="h-8 w-8" aria-hidden="true" />
        {t.kids.listen}
      </button>
    </div>
  );
}
