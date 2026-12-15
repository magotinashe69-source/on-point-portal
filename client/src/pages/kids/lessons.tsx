/** My lessons: one big picture tile per activity set, with its best stars. */

import { Link } from "wouter";
import { Star } from "lucide-react";
import { KIDS_SETS, maxStars, picturePath } from "@shared/kids-activities";
import { useLanguage, useT } from "@/lib/i18n";
import { KidsShell, useKidsStars } from "@/components/kids/KidsShell";

export default function KidsLessons() {
  const t = useT();
  const { language } = useLanguage();
  const lang = language === "pt" ? "pt" : "en";
  const { data: stars } = useKidsStars(true);

  return (
    <KidsShell>
      <div className="grid grid-cols-2 gap-4 pt-4">
        {KIDS_SETS.map((set) => {
          const best = stars?.bySet[set.id] ?? 0;
          const most = maxStars(set);
          return (
            <Link key={set.id} href={`/kids/play/${set.id}`}
              className="rounded-3xl bg-white p-4 shadow-md flex flex-col items-center gap-2 active:scale-95"
              data-testid={`kids-set-${set.id}`}>
              <img src={picturePath(set.rounds[0].cards[0].picture)} alt="" className="h-24 w-24" />
              <span className="text-xl font-extrabold text-center">{set.title[lang]}</span>
              <span className="flex" aria-label={t.kids.starsOutOf(best, most)} data-testid={`kids-set-stars-${set.id}`} data-stars={best}>
                {Array.from({ length: most }, (_, i) => (
                  <Star key={i} className={`h-6 w-6 ${i < best ? "fill-amber-400 text-amber-500" : "text-slate-300"}`} aria-hidden="true" />
                ))}
              </span>
            </Link>
          );
        })}
      </div>
    </KidsShell>
  );
}
