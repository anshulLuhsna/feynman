import type { AvatarState } from "@/lib/contract";

const LABEL: Record<AvatarState, string> = {
  idle: "Waiting",
  listening: "Listening",
  thinking: "Thinking",
  skeptical: "Not buying it",
  probing: "Your turn to be precise",
  impressed: "That landed",
  mastered: "You own this",
};

export function Avatar({ state }: { state: AvatarState }) {
  const skeptical = state === "skeptical";
  const thinking = state === "thinking";
  const listening = state === "listening";
  const warm = state === "impressed" || state === "mastered";
  const probing = state === "probing";

  return (
    <div className="flex flex-col items-center gap-3">
      <svg viewBox="0 0 220 240" className="h-56 w-52" aria-label={`Feynman is ${LABEL[state]}`}>
        <ellipse cx="110" cy="214" rx="62" ry="10" fill="rgba(0,0,0,0.28)" />
        <g transform={skeptical ? "rotate(-6 110 120)" : listening ? "rotate(3 110 120)" : undefined}>
          <path d="M58 168c8-38 28-58 52-58s44 20 52 58" fill="#2a241c" />
          <circle cx="110" cy="108" r="62" fill="#e7c9a4" />
          <path d="M52 96c8-40 34-62 58-62 28 0 52 20 60 58-18-10-36-14-60-14s-42 6-58 18z" fill="#3b2a1d" />
          <path d="M70 78c18-8 62-10 82 4" stroke="#2a1d14" strokeWidth="6" fill="none" />
          <ellipse cx="86" cy="112" rx={listening ? 8 : 7} ry={thinking ? 5 : 8} fill="#1a140f" />
          <ellipse cx="134" cy="112" rx={listening ? 8 : 7} ry={thinking ? 5 : 8} fill="#1a140f" />
          {thinking && <circle cx="148" cy="92" r="3" fill="#1a140f" />}
          <path
            d={skeptical ? "M74 96c10-8 20-8 28-2" : "M76 98c8-4 18-4 26 0"}
            stroke="#3b2a1d"
            strokeWidth="4"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d={skeptical ? "M120 94c10-8 22-6 30 2" : "M118 98c8-4 18-4 26 0"}
            stroke="#3b2a1d"
            strokeWidth="4"
            fill="none"
            strokeLinecap="round"
          />
          <path d="M110 118c-2 10-2 16 2 20" stroke="#c4926a" strokeWidth="3" fill="none" />
          <path
            d={
              warm
                ? "M88 150c10 12 34 12 44 0"
                : skeptical
                  ? "M90 154c12-6 28-6 40 0"
                  : probing
                    ? "M94 152h32"
                    : "M92 152c10 6 26 6 36 0"
            }
            stroke="#7a3d2a"
            strokeWidth="4"
            fill="none"
            strokeLinecap="round"
          />
        </g>
      </svg>
      <p className="font-display text-lg text-amber">{LABEL[state]}</p>
    </div>
  );
}
