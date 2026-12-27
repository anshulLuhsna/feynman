// The floating drawings behind the home page.

const DOODLES = [
  {
    size: 84, stroke: "var(--blue)", left: "6%", top: "16%", opacity: 0.5, turn: "-8deg", float: "7s ease-in-out 0.0s infinite",
    art: (
      <>
        <circle cx="26" cy="26" r="15" />
        <path d="M37 37 L55 55" />
        <path d="M18 22a9 9 0 0 1 7-6" />
      </>
    ),
  },
  {
    size: 96, stroke: "var(--ink2)", left: "15%", top: "50%", opacity: 0.42, turn: "12deg", float: "9s ease-in-out 0.7s infinite",
    art: (
      <>
        <ellipse cx="32" cy="32" rx="26" ry="10" />
        <ellipse cx="32" cy="32" rx="26" ry="10" transform="rotate(60 32 32)" />
        <ellipse cx="32" cy="32" rx="26" ry="10" transform="rotate(120 32 32)" />
        <circle cx="32" cy="32" r="3" />
      </>
    ),
  },
  {
    size: 72, stroke: "var(--blue)", left: "6%", top: "76%", opacity: 0.5, turn: "-14deg", float: "11s ease-in-out 1.4s infinite",
    art: (
      <>
        <path d="M12 52C12 28 28 12 52 12c0 24-16 40-40 40z" />
        <path d="M12 52 L40 24" />
        <path d="M24 40h10" />
        <path d="M30 34v-9" />
      </>
    ),
  },
  {
    size: 80, stroke: "var(--ink2)", left: "85%", top: "13%", opacity: 0.42, turn: "10deg", float: "7s ease-in-out 2.1s infinite",
    art: (
      <>
        <path d="M32 7a17 17 0 0 0-10 30.5c2 1.6 3 4 3 6.5V47h14v-3c0-2.5 1-4.9 3-6.5A17 17 0 0 0 32 7z" />
        <path d="M25 53h14" />
        <path d="M28 58h8" />
        <path d="M32 47V33l-5-5M32 33l5-5" />
      </>
    ),
  },
  {
    size: 100, stroke: "var(--blue)", left: "89%", top: "44%", opacity: 0.5, turn: "-18deg", float: "9s ease-in-out 2.8s infinite",
    art: (
      <>
        <circle cx="32" cy="32" r="13" />
        <ellipse cx="32" cy="32" rx="28" ry="8" transform="rotate(-20 32 32)" />
        <circle cx="52" cy="10" r="1.5" />
        <circle cx="9" cy="52" r="1" />
      </>
    ),
  },
  {
    size: 76, stroke: "var(--ink2)", left: "82%", top: "72%", opacity: 0.42, turn: "6deg", float: "11s ease-in-out 3.5s infinite",
    art: (
      <>
        <path d="M24 46V16l26-6v30" />
        <path d="M24 24l26-6" />
        <ellipse cx="18" cy="46" rx="6" ry="5" />
        <ellipse cx="44" cy="40" rx="6" ry="5" />
      </>
    ),
  },
  {
    size: 64, stroke: "var(--blue)", left: "92%", top: "84%", opacity: 0.5, turn: "14deg", float: "7s ease-in-out 4.2s infinite",
    art: (
      <>
        <path d="M23 23a9 9 0 1 1 13 8c-3 1.8-4 3.6-4 7" />
        <circle cx="32" cy="47" r="1.6" />
      </>
    ),
  },
  {
    size: 70, stroke: "var(--ink2)", left: "13%", top: "5%", opacity: 0.42, turn: "4deg", float: "9s ease-in-out 4.9s infinite",
    art: (
      <>
        <path d="M6 16h18a8 8 0 0 1 8 8v28a6 6 0 0 0-6-6H6z" />
        <path d="M58 16H40a8 8 0 0 0-8 8v28a6 6 0 0 1 6-6h20z" />
      </>
    ),
  },
];

export function Doodles() {
  return DOODLES.map((d) => (
    <svg
      key={d.left + d.top}
      aria-hidden="true"
      width={d.size}
      height={d.size}
      viewBox="0 0 64 64"
      fill="none"
      stroke={d.stroke}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="fy-doodle pointer-events-none absolute"
      style={{
        left: d.left,
        top: d.top,
        opacity: d.opacity,
        transform: `rotate(${d.turn})`,
        animation: `fy-float ${d.float}`,
        ["--r" as string]: d.turn,
      }}
    >
      {d.art}
    </svg>
  ));
}
