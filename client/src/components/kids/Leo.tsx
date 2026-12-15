/**
 * Leo the lion, On Point Kids' mascot.
 *
 * Deliberately simple: one drawing whose face changes with the mood, and a
 * small hop when he is pleased. Rich animation comes later.
 */

export type LeoMood = "happy" | "cheer" | "thinking";

export function Leo({ mood = "happy", size = 96 }: { mood?: LeoMood; size?: number }) {
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      role="img"
      aria-label="Leo"
      data-testid="kids-leo"
      data-mood={mood}
      // A new key restarts the hop each time he cheers.
      key={mood}
      className={mood === "cheer" ? "kids-hop" : mood === "thinking" ? "kids-tilt" : undefined}
    >
      {/* Mane */}
      <g fill="#E8892B">
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return <circle key={i} cx={60 + Math.cos(a) * 38} cy={62 + Math.sin(a) * 38} r={16} />;
        })}
        <circle cx={60} cy={62} r={40} />
      </g>
      {/* Ears and face */}
      <circle cx={36} cy={34} r={10} fill="#F6C453" />
      <circle cx={84} cy={34} r={10} fill="#F6C453" />
      <circle cx={60} cy={64} r={32} fill="#F6C453" />
      <ellipse cx={60} cy={78} rx={16} ry={11} fill="#FBE3A0" />
      {/* Eyes */}
      {mood === "cheer" ? (
        <g stroke="#3B2A1A" strokeWidth={3.5} strokeLinecap="round" fill="none">
          <path d="M42 58 q6 -7 12 0" />
          <path d="M66 58 q6 -7 12 0" />
        </g>
      ) : (
        <g fill="#3B2A1A">
          <circle cx={48} cy={57} r={4.5} />
          <circle cx={72} cy={57} r={4.5} />
          <circle cx={49.5} cy={55.5} r={1.5} fill="#fff" />
          <circle cx={73.5} cy={55.5} r={1.5} fill="#fff" />
        </g>
      )}
      {/* Nose */}
      <path d="M54 70 h12 l-6 6 z" fill="#8A4B2A" />
      {/* Mouth */}
      {mood === "cheer" && <path d="M48 80 q12 16 24 0 z" fill="#C0392B" />}
      {mood === "happy" && <path d="M50 80 q10 9 20 0" stroke="#3B2A1A" strokeWidth={3} fill="none" strokeLinecap="round" />}
      {/* A small "oh", never a frown: getting it wrong is part of learning. */}
      {mood === "thinking" && <ellipse cx={60} cy={84} rx={4.5} ry={5.5} fill="#3B2A1A" />}
      {/* Cheeks */}
      <circle cx={40} cy={72} r={5} fill="#F4A6A0" opacity={0.7} />
      <circle cx={80} cy={72} r={5} fill="#F4A6A0" opacity={0.7} />
    </svg>
  );
}
