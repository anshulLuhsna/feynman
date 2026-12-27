// Pictures from the design: the gradient descent scenes, and the loading, empty and error drawings.

const SHAPE =
  "16,30.0 20,36.4 24,42.7 28,48.8 32,54.8 36,60.6 40,66.2 44,71.7 48,77.1 52,82.3 56,87.3 60,92.2 64,96.9 68,101.5 72,105.9 76,110.2 80,114.3 84,118.3 88,122.1 92,125.8 96,129.3 100,132.7 104,135.9 108,138.9 112,141.9 116,144.6 120,147.2 124,149.6 128,151.9 132,154.1 136,156.1 140,157.9 144,159.6 148,161.1 152,162.5 156,163.7 160,164.8 164,165.7 168,166.5 172,167.1 176,167.5 180,167.8 184,168.0 188,168.0 192,167.8 196,167.5 200,167.1 204,166.5 208,165.7 212,164.8 216,163.7 220,162.5 224,161.1 228,159.6 232,157.9 236,156.1 240,154.1 244,151.9 248,149.6 252,147.2 256,144.6 260,141.9 264,138.9 268,135.9 272,132.7 276,129.3 280,125.8 284,122.1 288,118.3 292,114.3 296,110.2 300,105.9 304,101.5 308,96.9 312,92.2 316,87.3 320,82.3 324,77.1 328,71.7 332,66.2 336,60.6 340,54.8 344,48.8 348,42.7 352,36.4 356,30.0";
const SMOOTH =
  "16,30.0 22,39.6 28,48.8 34,57.7 40,66.2 46,74.4 52,82.3 58,89.8 64,96.9 70,103.7 76,110.2 82,116.4 88,122.1 94,127.6 100,132.7 106,137.4 112,141.9 118,145.9 124,149.6 130,153.0 136,156.1 142,158.8 148,161.1 154,163.1 160,164.8 166,166.1 172,167.1 178,167.7 184,168.0 190,167.9 196,167.5 202,166.8 208,165.7 214,164.3 220,162.5 226,160.4 232,157.9 238,155.1 244,151.9 250,148.4 256,144.6 262,140.4 268,135.9 274,131.0 280,125.8 286,120.2 292,114.3 298,108.1 304,101.5 310,94.6 316,87.3 322,79.7 328,71.7 334,63.4 340,54.8 346,45.8 352,36.4";

const VALLEY = [
  {
    alt: "A valley-shaped curve; the bottom is the lowest error",
    art: (
      <>
        <path d="M186 172 V 186" stroke="var(--edge)" />
        <text x="186" y="206" textAnchor="middle" fontSize="12" fill="var(--mute)">lowest error</text>
        <text x="30" y="20" fontSize="12" fill="var(--mute)">more mistakes</text>
      </>
    ),
  },
  {
    alt: "A ball on the slope; a dashed tangent shows uphill and an arrow points downhill",
    art: (
      <>
        <path d="M29.8 59.2 L 110.2 148.3" stroke="var(--amber-text)" strokeWidth="1.5" strokeDasharray="4 4" />
        <path d="M86.0 89.7 L 122.0 129.7" stroke="var(--blue)" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M122.0 129.7 l -8 -10 M 122.0 129.7 l -12 2" stroke="var(--blue)" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="70.0" cy="94.7" r="9" fill="var(--blue)" />
        <circle cx="70.0" cy="94.7" r="9" fill="none" stroke="var(--sand)" strokeWidth="2" />
        <text x="24" y="24" fontSize="12" fill="var(--amber-text)">slope points uphill</text>
        <text x="128" y="137" fontSize="12" fill="var(--blue-deep)">so step downhill</text>
      </>
    ),
  },
  {
    alt: "A ball steps down a valley-shaped curve, taking smaller steps as the slope flattens",
    art: (
      <>
        <path d="M36 42.6 L 84 100.3" stroke="var(--mute)" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.6" />
        <path d="M84 100.3 L 120 129.2" stroke="var(--mute)" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.6" />
        <path d="M120 129.2 L 146 142.4" stroke="var(--mute)" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.6" />
        <path d="M146 142.4 L 163 147.5" stroke="var(--mute)" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.6" />
        <path d="M163 147.5 L 174 149.3" stroke="var(--mute)" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.6" />
        <path d="M174 149.3 L 180 149.8" stroke="var(--mute)" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.6" />
        <circle cx="36" cy="51.6" r="3" fill="var(--blue)" opacity="0.25" />
        <circle cx="84" cy="109.3" r="3" fill="var(--blue)" opacity="0.35" />
        <circle cx="120" cy="138.2" r="3" fill="var(--blue)" opacity="0.45" />
        <circle cx="146" cy="151.4" r="3" fill="var(--blue)" opacity="0.55" />
        <circle cx="163" cy="156.5" r="3" fill="var(--blue)" opacity="0.65" />
        <circle cx="174" cy="158.3" r="3" fill="var(--blue)" opacity="0.75" />
        <circle cx="180" cy="158.8" r="3" fill="var(--blue)" opacity="0.85" />
        <text x="186" y="194" textAnchor="middle" fontSize="11" fill="var(--mute)">lowest error</text>
        <path d="M186 176 V 184" stroke="var(--edge)" strokeWidth="1" />
        <g style={{ animation: "fy-descend 7s cubic-bezier(0.2,0,0,1) infinite" }}>
        <circle cx="180" cy="158.8" r="9" fill="var(--blue)" />
        <circle cx="180" cy="158.8" r="9" fill="none" stroke="var(--card)" strokeWidth="2" />
        </g>
      </>
    ),
  },
  {
    alt: "With too big a step the ball bounces back and forth across the valley",
    art: (
      <>
        <path d="M56.0 78.3 L 320.0 73.3 L 70.0 94.7 L 300.0 96.9 L 90.0 115.0 L 280.0 116.8" fill="none" stroke="var(--red)" strokeWidth="1.5" strokeDasharray="4 4" />
        <circle cx="56.0" cy="78.3" r="3" fill="var(--red)" opacity="0.5" />
        <circle cx="320.0" cy="73.3" r="3" fill="var(--red)" opacity="0.5" />
        <circle cx="70.0" cy="94.7" r="3" fill="var(--red)" opacity="0.5" />
        <circle cx="300.0" cy="96.9" r="3" fill="var(--red)" opacity="0.5" />
        <circle cx="90.0" cy="115.0" r="3" fill="var(--red)" opacity="0.5" />
        <circle cx="280.0" cy="116.8" r="9" fill="var(--red)" />
        <circle cx="280.0" cy="116.8" r="9" fill="none" stroke="var(--sand)" strokeWidth="2" />
        <text x="186" y="40" textAnchor="middle" fontSize="12" fill="var(--red-text)">step too big: bounces across</text>
      </>
    ),
  },
  {
    alt: "The ball rests at the bottom where the ground is flat",
    art: (
      <>
        <circle cx="186.0" cy="159.0" r="9" fill="var(--green)" />
        <circle cx="186.0" cy="159.0" r="9" fill="none" stroke="var(--sand)" strokeWidth="2" />
        <path d="M178 132 l6 6 l12 -12" fill="none" stroke="var(--green)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <text x="186" y="112" textAnchor="middle" fontSize="12" fill="var(--green-text)">flat ground: stop</text>
      </>
    ),
  },
];

/** Scene 2 is the rolling ball, which the design draws a little less tall. */
export function Valley({ scene }: { scene: number }) {
  const { alt, art } = VALLEY[Math.min(VALLEY.length - 1, Math.max(0, scene))];
  const rolling = scene === 2;
  return (
    <svg role="img" aria-label={alt} viewBox={`0 0 372 ${rolling ? 200 : 210}`} width="100%" className="block overflow-visible">
      <path d={`M16 ${rolling ? 186 : 192} H 356`} stroke="var(--line-art)" strokeWidth="1" />
      <polyline points={rolling ? SMOOTH : SHAPE} fill="none" stroke="var(--ink2)" strokeWidth="2" strokeLinecap="round" />
      {art}
    </svg>
  );
}

const SPOTS = {
  research: {
    alt: "Three source pages fanned above the listener, which is thinking",
    art: (
      <>
        <g transform="translate(-58 0) rotate(-10 186 120)">
        <rect x="160" y="70" width="52" height="68" rx="6" fill="var(--card)" stroke="var(--edge)" strokeWidth="1.5" />
        <path d="M170 88 H 202 M170 98 H 198 M170 108 H 202 M170 118 H 190" stroke="var(--line-art)" strokeWidth="1.5" strokeLinecap="round" />
        </g>
        <g transform="translate(0 0) rotate(0 186 120)">
        <rect x="160" y="70" width="52" height="68" rx="6" fill="var(--card)" stroke="var(--edge)" strokeWidth="1.5" />
        <path d="M170 88 H 202 M170 98 H 198 M170 108 H 202 M170 118 H 190" stroke="var(--line-art)" strokeWidth="1.5" strokeLinecap="round" />
        </g>
        <g transform="translate(58 0) rotate(10 186 120)">
        <rect x="160" y="70" width="52" height="68" rx="6" fill="var(--card)" stroke="var(--edge)" strokeWidth="1.5" />
        <path d="M170 88 H 202 M170 98 H 198 M170 108 H 202 M170 118 H 190" stroke="var(--line-art)" strokeWidth="1.5" strokeLinecap="round" />
        </g>
        <circle cx="186" cy="170" r="22" fill="var(--blue-tint)" stroke="var(--blue)" strokeWidth="1.8" />
        <circle cx="178" cy="170" r="2" fill="var(--blue)" className="[animation:fy-think_1.2s_ease-in-out_0.0s_infinite]" />
        <circle cx="186" cy="170" r="2" fill="var(--blue)" className="[animation:fy-think_1.2s_ease-in-out_0.2s_infinite]" opacity="0.6" />
        <circle cx="194" cy="170" r="2" fill="var(--blue)" className="[animation:fy-think_1.2s_ease-in-out_0.4s_infinite]" opacity="0.3" />
      </>
    ),
  },
  reading: {
    alt: "A document being scanned by a blue line, with a progress bar under it",
    art: (
      <>
        <rect x="146" y="36" width="80" height="104" rx="8" fill="var(--card)" stroke="var(--edge)" strokeWidth="1.5" />
        <path d="M160 60 H 212 M160 74 H 206 M160 88 H 212 M160 102 H 196 M160 116 H 208" stroke="var(--line-art)" strokeWidth="2" strokeLinecap="round" />
        <rect x="138" y="84" width="96" height="3" rx="1.5" fill="var(--blue)" className="[animation:fy-scan_2.4s_ease-in-out_infinite]" />
        <rect x="146" y="160" width="80" height="6" rx="3" fill="var(--sand)" />
        <rect x="146" y="160" width="46" height="6" rx="3" fill="var(--blue)" />
      </>
    ),
  },
  empty: {
    alt: "An empty knowledge graph: one solid node with a plus, surrounded by dotted empty nodes",
    art: (
      <>
        <path d="M186 118 L 110 70" stroke="var(--line-art)" strokeDasharray="3 4" />
        <circle cx="110" cy="70" r="12" fill="none" stroke="var(--edge)" strokeWidth="1.5" strokeDasharray="3 3" />
        <path d="M186 118 L 260 60" stroke="var(--line-art)" strokeDasharray="3 4" />
        <circle cx="260" cy="60" r="12" fill="none" stroke="var(--edge)" strokeWidth="1.5" strokeDasharray="3 3" />
        <path d="M186 118 L 90 160" stroke="var(--line-art)" strokeDasharray="3 4" />
        <circle cx="90" cy="160" r="12" fill="none" stroke="var(--edge)" strokeWidth="1.5" strokeDasharray="3 3" />
        <path d="M186 118 L 290 160" stroke="var(--line-art)" strokeDasharray="3 4" />
        <circle cx="290" cy="160" r="12" fill="none" stroke="var(--edge)" strokeWidth="1.5" strokeDasharray="3 3" />
        <path d="M186 118 L 186 40" stroke="var(--line-art)" strokeDasharray="3 4" />
        <circle cx="186" cy="40" r="12" fill="none" stroke="var(--edge)" strokeWidth="1.5" strokeDasharray="3 3" />
        <circle cx="186" cy="118" r="26" fill="var(--blue)" />
        <path d="M186 106 V 130 M174 118 H 198" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
      </>
    ),
  },
  blocked: {
    alt: "A microphone with a line through it",
    art: (
      <>
        <circle cx="186" cy="110" r="56" fill="var(--sand)" stroke="var(--edge)" strokeWidth="1.8" />
        <g transform="translate(162 86) scale(2)" fill="none" stroke="var(--mute)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <path d="M12 19v3" />
        </g>
        <path d="M146 70 L 226 150" stroke="var(--red)" strokeWidth="3" strokeLinecap="round" />
      </>
    ),
  },
};

export function Spot({ name, className = "" }: { name: keyof typeof SPOTS; className?: string }) {
  return (
    <svg role="img" aria-label={SPOTS[name].alt} viewBox="0 0 372 210" className={`block overflow-visible ${className}`}>
      {SPOTS[name].art}
    </svg>
  );
}

/** The green rays behind the listener when a topic is mastered. */
export function Rays() {
  return (
    <svg aria-hidden="true" width="280" height="280" viewBox="0 0 280 280" className="absolute inset-0">
      {Array.from({ length: 24 }, (_, i) => {
        const angle = (i * Math.PI) / 12;
        const at = (r: number) => `${(140 + r * Math.cos(angle)).toFixed(1)} ${(140 + r * Math.sin(angle)).toFixed(1)}`;
        return (
          <path
            key={i}
            d={`M${at(104)} L ${at(i % 2 ? 118 : 128)}`}
            stroke="var(--green)"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity={i % 2 ? 0.3 : 0.55}
          />
        );
      })}
    </svg>
  );
}
