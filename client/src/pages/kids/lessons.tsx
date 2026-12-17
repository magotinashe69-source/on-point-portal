/**
 * My lessons: one big picture tile per activity set, with its best stars.
 * The activities this child's teachers made come first, then the built-in sets.
 */

import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { KIDS_SETS, maxStars, picturePath, setTile, type KidsSet } from "@shared/kids-activities";
import { useLanguage, useT } from "@/lib/i18n";
import { KidsShell, useKidsStars } from "@/components/kids/KidsShell";

export default function KidsLessons() {
  const t = useT();
  const { language } = useLanguage();
  const lang = language === "pt" ? "pt" : "en";
  const { data: stars } = useKidsStars(true);
  // Asked for again each time the page opens, so an activity a teacher has
  // just made, changed or removed shows without signing out and in.
  const { data: fromTeachers } = useQuery<{ activities: KidsSet[] }>({
    queryKey: ["/api/kids/activities"],
    staleTime: 0,
    refetchOnMount: "always",
  });
  const sets = [...(fromTeachers?.activities ?? []), ...KIDS_SETS];

  return (
    <KidsShell>
      <div className="grid grid-cols-2 gap-4 pt-4">
        {sets.map((set) => {
          const best = stars?.bySet[set.id] ?? 0;
          const most = maxStars(set);
          // A tracing activity has no picture: its tile shows its first letter, big.
          const tile = setTile(set);
          return (
            <Link key={set.id} href={`/kids/play/${set.id}`}
              className="rounded-3xl bg-white p-4 shadow-md flex flex-col items-center gap-2 active:scale-95"
              data-testid={`kids-set-${set.id}`}>
              {"picture" in tile
                ? <img src={picturePath(tile.picture)} alt="" className="h-24 w-24" />
                : <span className="flex h-24 w-24 items-center justify-center text-7xl font-extrabold text-violet-500"
                    aria-hidden="true" data-testid={`kids-set-letter-${set.id}`}>{tile.character}</span>}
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
