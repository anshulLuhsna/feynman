import type { AvatarState } from "@/lib/contract";

const LABEL: Record<AvatarState, string> = {
  idle: "Waiting",
  listening: "Listening",
  thinking: "Thinking",
  skeptical: "Not buying it",
  probing: "Be precise",
  impressed: "That landed",
  mastered: "You own this",
};

export function Avatar({
  state,
  speaking = false,
  level = 0,
}: {
  state: AvatarState;
  speaking?: boolean;
  level?: number;
}) {
  const skeptical = state === "skeptical";
  const thinking = state === "thinking";
  const listening = state === "listening";
  const approving = state === "impressed" || state === "mastered";
  const probing = state === "probing";
  const orbClass = speaking
    ? "orb-speak"
    : listening
      ? "orb-listen"
      : thinking
        ? "orb-think"
        : "orb-breathe";
  const tilt = skeptical ? -7 : listening ? 4 : thinking ? -3 : approving ? 2 : 0;
  const mouth = speaking
    ? "M96 156c8 10 28 10 36 0"
    : approving
      ? "M94 154c10 12 30 12 40 0"
      : skeptical
        ? "M96 158c12-7 24-7 36 0"
        : probing
          ? "M100 156h28"
          : "M98 155c9 6 23 6 32 0";

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative grid h-56 w-56 place-items-center">
        <div
          className={`absolute h-44 w-44 rounded-full bg-[#f0d2c4] ${orbClass}`}
          style={{ transform: `scale(${1 + Math.min(level, 1) * 0.08})` }}
        />
        <div className="absolute h-36 w-36 rounded-full bg-[#f7e7de]" />
        <svg viewBox="0 0 220 240" className="relative h-52 w-48" aria-label={`Feynman is ${LABEL[state]}`}>
          <g transform={`rotate(${tilt} 110 124)`}>
            <path d="M62 176c10-34 26-50 48-50s38 16 48 50" fill="#2c2926" />
            <circle cx="110" cy="112" r="58" fill="#f0d2bf" />
            <path
              d="M56 102c8-38 32-58 54-58 26 0 48 18 56 54-16-10-34-14-56-14s-38 6-54 18z"
              fill="#3a332e"
            />
            <path d="M74 84c16-8 56-10 74 2" stroke="#2c2926" strokeWidth="5" fill="none" />
            <ellipse cx="88" cy="116" rx={listening ? 7.5 : 6.5} ry={thinking ? 4.5 : 7.5} fill="#1f1e1d" />
            <ellipse cx="132" cy="116" rx={listening ? 7.5 : 6.5} ry={thinking ? 4.5 : 7.5} fill="#1f1e1d" />
            {thinking && <circle cx="148" cy="96" r="2.6" fill="#1f1e1d" />}
            <path
              d={skeptical ? "M76 100c10-8 20-8 28-1" : "M78 102c8-4 18-4 26 0"}
              stroke="#3a332e"
              strokeWidth="3.5"
              fill="none"
              strokeLinecap="round"
            />
            <path
              d={skeptical ? "M118 99c10-8 22-6 30 2" : "M116 102c8-4 18-4 26 0"}
              stroke="#3a332e"
              strokeWidth="3.5"
              fill="none"
              strokeLinecap="round"
            />
            <path d="M110 122c-2 9-2 14 2 18" stroke="#d7a48d" strokeWidth="2.5" fill="none" />
            <path d={mouth} stroke="#c4654a" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          </g>
        </svg>
      </div>
      <div className="text-center">
        <p className="font-display text-xl text-ink">{speaking ? "Speaking" : LABEL[state]}</p>
        <p className="mt-1 text-sm text-mute">
          {speaking
            ? "Tap to interrupt if you want the floor."
            : listening
              ? "Take your time. Plain words are enough."
              : thinking
                ? "A short pause while the idea settles."
                : skeptical
                  ? "That phrase needs unpacking."
                  : approving
                    ? "The explanation held together."
                    : "Ready when you are."}
        </p>
      </div>
    </div>
  );
}
