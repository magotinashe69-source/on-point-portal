/**
 * Playing one activity set, then the stars it earned.
 *
 * The stars are sent with an id made on this phone, so pressing "Save my
 * stars" again after a failed send can never count them twice.
 */

import { useState } from "react";
import { Link, Redirect, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { findKidsSet, studioIdFrom, type KidsSet } from "@shared/kids-activities";
import { newClientId } from "@shared/offline";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useLanguage, useT } from "@/lib/i18n";
import { speak } from "@/lib/kids-sound";
import { KidsShell } from "@/components/kids/KidsShell";
import { LookAndSay } from "@/components/kids/LookAndSay";
import { CountObjects } from "@/components/kids/CountObjects";
import { MatchPairs } from "@/components/kids/MatchPairs";
import { TraceLetter } from "@/components/kids/TraceLetter";
import { Leo } from "@/components/kids/Leo";

type Finish = { stars: number; finishId: string; saved: "saving" | "saved" | "failed" };

export default function KidsPlay() {
  const t = useT();
  const { language } = useLanguage();
  const { id } = useParams<{ id: string }>();
  const builtIn = findKidsSet(id ?? "");
  // "teacher-12": an activity a teacher made, fetched from the school. The
  // server only sends one from this child's own class.
  const fromTeacher = !builtIn && studioIdFrom(id ?? "") !== null;
  const { data, isLoading } = useQuery<{ activity: KidsSet }>({
    queryKey: ["/api/kids/activities", id ?? ""],
    enabled: fromTeacher,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const set = builtIn ?? data?.activity;
  // A new key starts the set again from round 1.
  const [game, setGame] = useState(0);
  const [finish, setFinish] = useState<Finish | null>(null);

  if (fromTeacher && isLoading) {
    return (
      <KidsShell>
        <div className="flex justify-center pt-10" data-testid="kids-loading"><Leo mood="thinking" size={140} /></div>
      </KidsShell>
    );
  }
  // Not a set, removed, or another class's: back to the list.
  if (!set) return <Redirect to="/kids/lessons" />;

  async function save(stars: number, finishId: string) {
    setFinish({ stars, finishId, saved: "saving" });
    try {
      await apiRequest("POST", "/api/kids/stars", { setId: set!.id, stars, clientFinishId: finishId });
      setFinish({ stars, finishId, saved: "saved" });
      await queryClient.invalidateQueries({ queryKey: ["/api/kids/stars"] });
    } catch {
      setFinish({ stars, finishId, saved: "failed" });
    }
  }

  function finished(stars: number) {
    speak(t.kids.youEarned(stars), language === "pt" ? "pt" : "en");
    void save(stars, newClientId());
  }

  return (
    <KidsShell>
      {finish ? (
        <div className="flex flex-col items-center gap-4 pt-6 text-center" data-testid="kids-finished" data-stars={finish.stars}>
          <Leo mood="cheer" size={160} />
          <div className="flex gap-2">
            {Array.from({ length: finish.stars }, (_, i) => (
              <Star key={i} className="h-12 w-12 fill-amber-400 text-amber-500 kids-star-fall" style={{ animationDelay: `${i * 150}ms` }} aria-hidden="true" />
            ))}
          </div>
          <p className="text-3xl font-extrabold">{t.kids.youEarned(finish.stars)}</p>
          {finish.saved === "failed" && (
            <div className="space-y-2" data-testid="kids-stars-not-saved">
              <p className="text-lg font-bold text-rose-700">{t.kids.starsNotSaved}</p>
              <button type="button" onClick={() => void save(finish.stars, finish.finishId)}
                className="rounded-full bg-rose-500 text-white px-6 h-12 text-xl font-bold" data-testid="kids-save-again">
                {t.kids.saveAgain}
              </button>
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => { setFinish(null); setGame((g) => g + 1); }}
              className="rounded-full bg-orange-500 text-white px-6 h-16 text-2xl font-extrabold shadow-md" data-testid="kids-play-again">
              {t.kids.playAgain}
            </button>
            <Link href="/kids/lessons" className="flex items-center rounded-full bg-white px-6 h-16 text-2xl font-extrabold shadow-md" data-testid="kids-back-to-lessons">
              {t.kids.myLessons}
            </Link>
          </div>
        </div>
      ) : (
        // Each kind of activity has its own screen; the stars work the same.
        set.kind === "count" ? <CountObjects key={game} set={set} onFinished={finished} />
          : set.kind === "match" ? <MatchPairs key={game} set={set} onFinished={finished} />
          : set.kind === "trace" ? <TraceLetter key={game} set={set} onFinished={finished} />
          : <LookAndSay key={game} set={set} onFinished={finished} />
      )}
    </KidsShell>
  );
}
