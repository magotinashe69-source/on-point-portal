/** On Point Kids home: Leo, hello, and one big button to play. */

import { Link } from "wouter";
import { Volume2 } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useLanguage, useT } from "@/lib/i18n";
import { speak } from "@/lib/kids-sound";
import { KidsShell } from "@/components/kids/KidsShell";
import { Leo } from "@/components/kids/Leo";

export default function KidsHome() {
  const t = useT();
  const { language } = useLanguage();
  const { student } = useAuth();
  const firstName = student?.fullName.trim().split(/\s+/)[0] ?? "";
  const hello = t.kids.hello(firstName);

  return (
    <KidsShell>
      <div className="flex flex-col items-center gap-6 pt-6 text-center">
        <Leo mood="happy" size={180} />
        <button
          type="button"
          onClick={() => speak(hello, language === "pt" ? "pt" : "en")}
          className="flex items-center gap-3 rounded-full bg-white/80 px-6 h-16 text-3xl font-extrabold shadow-sm active:scale-95"
          data-testid="kids-hello"
        >
          <Volume2 className="h-8 w-8 text-sky-600" aria-hidden="true" />
          {hello}
        </button>
        <Link
          href="/kids/lessons"
          className="flex items-center justify-center rounded-full bg-orange-500 text-white w-full max-w-sm h-20 text-3xl font-extrabold shadow-md active:scale-95"
          data-testid="kids-lets-play"
        >
          {t.kids.letsPlay}
        </Link>
      </div>
    </KidsShell>
  );
}
