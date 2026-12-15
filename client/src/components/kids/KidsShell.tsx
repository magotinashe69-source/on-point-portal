/**
 * The frame every On Point Kids screen sits in: its own bright theme, and a
 * simple top bar with Home, My lessons, the star count, and the child's avatar.
 *
 * It also keeps the area for the youngest classes only: nobody signed in goes
 * to the Kids sign-in (a card, no typing), and an older pupil goes back to
 * their normal home screen.
 */

import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Home, LogOut, Star } from "lucide-react";
import { isKidsForm } from "@shared/schema";
import { useAuth } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import { LanguageToggle } from "@/components/language-toggle";

export interface KidsStarsReply {
  success: boolean;
  total: number;
  bySet: Record<string, number>;
}

/** The child's stars. The cache is cleared when the person changes (auth.tsx). */
export function useKidsStars(enabled: boolean) {
  return useQuery<KidsStarsReply>({ queryKey: ["/api/kids/stars"], enabled });
}

// A colour for the avatar, picked from the pupil's id so it never changes.
const AVATAR_COLOURS = ["bg-pink-400", "bg-sky-400", "bg-emerald-400", "bg-violet-400", "bg-orange-400"];

export function KidsShell({ children }: { children: ReactNode }) {
  const t = useT();
  const [, setLocation] = useLocation();
  const { student, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const allowed = !!student && isKidsForm(student.form);

  useEffect(() => {
    if (!student) setLocation("/kids/login");
    else if (!isKidsForm(student.form)) setLocation("/student/dashboard");
  }, [student, setLocation]);

  const { data: stars } = useKidsStars(allowed);

  if (!allowed) return null;

  const firstName = student.fullName.trim().split(/\s+/)[0] ?? "";
  const navButton = "flex items-center gap-2 rounded-full bg-white/80 px-4 h-12 text-lg font-bold shadow-sm active:scale-95";

  return (
    <div className="kids-theme min-h-screen" data-testid="kids-area">
      <header className="flex items-center gap-2 p-3 flex-wrap">
        <Link href="/kids" className={navButton} data-testid="kids-nav-home" aria-label={t.kids.home}>
          <Home className="h-6 w-6 text-sky-600" aria-hidden="true" />
          <span className="hidden sm:inline">{t.kids.home}</span>
        </Link>
        <Link href="/kids/lessons" className={navButton} data-testid="kids-nav-lessons" aria-label={t.kids.myLessons}>
          <BookOpen className="h-6 w-6 text-emerald-600" aria-hidden="true" />
          <span className="hidden sm:inline">{t.kids.myLessons}</span>
        </Link>
        <div className="flex-1" />
        <div className={navButton} aria-label={t.kids.stars} data-testid="kids-star-count" data-stars={stars?.total ?? ""}>
          <Star className="h-6 w-6 fill-amber-400 text-amber-500" aria-hidden="true" />
          <span>{stars?.total ?? "…"}</span>
        </div>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className={`h-12 w-12 rounded-full text-white text-2xl font-extrabold shadow-sm active:scale-95 ${AVATAR_COLOURS[student.id % AVATAR_COLOURS.length]}`}
            aria-label={t.kids.me}
            aria-expanded={menuOpen}
            data-testid="kids-avatar"
          >
            {firstName.charAt(0).toUpperCase()}
          </button>
          {/* For the grown-up helping: the language, and signing out on a shared phone. */}
          {menuOpen && (
            <div className="absolute right-0 top-full mt-2 z-10 w-64 rounded-3xl bg-white p-4 shadow-lg space-y-3" data-testid="kids-menu">
              <p className="font-bold text-lg">{student.fullName}</p>
              <LanguageToggle />
              <button
                type="button"
                onClick={() => { logout(); setLocation("/kids/login"); }}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-rose-100 h-12 font-bold text-rose-700"
                data-testid="kids-sign-out"
              >
                <LogOut className="h-5 w-5" aria-hidden="true" />
                {t.kids.signOut}
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="px-3 pb-8 max-w-3xl mx-auto">{children}</main>
    </div>
  );
}
