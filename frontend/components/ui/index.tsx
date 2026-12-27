import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, Logo, WAVE, type IconName } from "./Icon";
import { ThemeToggle } from "./ThemeToggle";
import { Connection } from "./Trouble";

export { Icon, Logo } from "./Icon";
export type { IconName } from "./Icon";
export { ThemeToggle } from "./ThemeToggle";

export const CARD = "rounded-[20px] border border-line bg-card shadow-soft";

// ---------- badges and buttons ----------

const TONES = {
  blue: "bg-blue-tint text-blue-deep",
  green: "bg-green-tint text-green-text",
  amber: "bg-amber-tint text-amber-text",
  sand: "bg-sand text-ink2",
  red: "bg-red-tint text-red-text",
};
export type Tone = keyof typeof TONES;

const badge = "inline-flex h-7 max-w-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-semibold";

export function Badge({ tone = "sand", icon, children, onClick, label }: {
  tone?: Tone;
  icon?: IconName;
  children: ReactNode;
  onClick?: () => void;
  label?: string;
}) {
  const inside = (
    <>
      {icon && <Icon name={icon} />}
      <span className="truncate">{children}</span>
    </>
  );
  return onClick ? (
    <button type="button" aria-label={label} onClick={onClick} className={`${badge} ${TONES[tone]} hover:brightness-95`}>
      {inside}
    </button>
  ) : (
    <span className={`${badge} ${TONES[tone]}`}>{inside}</span>
  );
}

const KINDS = {
  primary: "border-blue bg-blue text-white hover:border-blue-hover hover:bg-blue-hover hover:text-white",
  secondary: "border-edge bg-card text-ink hover:bg-sand hover:text-ink",
  quiet: "border-transparent bg-transparent text-blue-deep hover:bg-blue-tint",
};
const SIZES = { small: "h-10 px-3.5 text-[15px]", normal: "h-12 px-5 text-[16px]" };

type ButtonProps = {
  kind?: keyof typeof KINDS;
  size?: keyof typeof SIZES;
  icon?: IconName;
  after?: IconName;
  wide?: boolean;
  children: ReactNode;
};

const button = ({ kind = "secondary", size = "normal", wide }: Omit<ButtonProps, "children">) =>
  `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border font-semibold no-underline transition-colors disabled:cursor-default disabled:opacity-60 ${KINDS[kind]} ${SIZES[size]} ${wide ? "w-full" : ""}`;

export function Button({ kind, size, icon, after, wide, children, ...rest }: ButtonProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={button({ kind, size, wide })}>
      {icon && <Icon name={icon} size={20} />}
      <span>{children}</span>
      {after && <Icon name={after} size={20} />}
    </button>
  );
}

export function ButtonLink({ href, kind, size, icon, after, wide, children, download }: ButtonProps & { href: string; download?: boolean }) {
  const inside = (
    <>
      {icon && <Icon name={icon} size={20} />}
      <span>{children}</span>
      {after && <Icon name={after} size={20} />}
    </>
  );
  const className = button({ kind, size, wide });
  return download ? (
    <a href={href} download className={className}>{inside}</a>
  ) : (
    <Link href={href} className={className}>{inside}</Link>
  );
}

const square =
  "inline-flex items-center justify-center rounded-xl border border-line bg-card p-0 text-ink2 no-underline transition-colors hover:border-edge hover:text-ink2";

export function IconButton({ icon, label, size = "h-10 w-10", glyph = 20, ...rest }: {
  icon: IconName;
  label: string;
  size?: string;
  glyph?: number;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} title={label} {...rest} className={`${square} ${size}`}>
      <Icon name={icon} size={glyph} />
    </button>
  );
}

export function IconLink({ icon, label, href, size = "h-11 w-11" }: { icon: IconName; label: string; href: string; size?: string }) {
  return (
    <Link href={href} aria-label={label} title={label} className={`${square} ${size}`}>
      <Icon name={icon} size={20} />
    </Link>
  );
}

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`flex h-[30px] w-[52px] flex-none rounded-full border-[1.5px] p-0.5 transition-colors ${
        on ? "justify-end border-blue bg-blue" : "justify-start border-edge bg-sand"
      }`}
    >
      <span className={`h-[23px] w-[23px] rounded-full ${on ? "bg-white" : "bg-edge"}`} />
    </button>
  );
}

// ---------- page parts ----------

export function Page({ children, fixed }: { children: ReactNode; fixed?: boolean }) {
  return (
    <div className={`flex flex-col bg-bg text-ink ${fixed ? "h-[100dvh] overflow-hidden" : "min-h-[100dvh]"}`}>{children}</div>
  );
}

export function TopBar({ context, home, lost }: { context?: string; home?: boolean; lost?: boolean }) {
  return (
    <>
      <header className="flex flex-none flex-wrap items-center justify-between gap-4 border-b border-bg bg-bg px-8 py-3 max-sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-4 max-sm:gap-x-4 max-sm:gap-y-0">
          <Link href="/" className="flex h-11 items-center gap-2.5 text-ink no-underline hover:text-ink">
            <Logo />
            <span className="font-display text-[24px] font-semibold tracking-[-0.01em]">Feynman</span>
          </Link>
          {home && (
            <Link href="/" className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-card px-4 text-[15px] font-semibold text-ink no-underline transition-colors hover:border-edge hover:text-ink">
              <Icon name="home" size={18} />
              Home
            </Link>
          )}
          {context && <span className="min-w-0 text-[15px] font-medium text-mute">{context}</span>}
        </div>
        <div className="flex items-center gap-2">
          <IconLink icon="graph" label="Knowledge" href="/knowledge/" />
          <ThemeToggle />
          <IconLink icon="sliders" label="Settings" href="/settings/" />
        </div>
      </header>
      <Connection lost={lost} />
    </>
  );
}

/** A full-page message, for loading, empty and error states. */
export function Notice({ art, title, children }: { art?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center px-6 pb-24 pt-10">
      <div className="flex w-full max-w-[520px] flex-col items-center gap-5 text-center">
        {art && <div className="w-full max-w-[372px]">{art}</div>}
        <h1 className="m-0 text-[32px] leading-[1.2]">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex min-h-12 items-center gap-2.5 rounded-xl bg-red-tint px-3 py-2.5 text-left text-[14px] font-semibold leading-[1.45] text-red-text">
      <Icon name="close" />
      <span>{children}</span>
    </div>
  );
}

// ---------- the listener ----------

export type Mood = "idle" | "listening" | "speaking" | "thinking" | "done";

const REST = "M2 12 C 5 11, 8 11, 11 12 S 17 13, 20 12";

/** Feynman's face: 32 px in messages, 96 on stage, 150 on the mastered page. */
export function Avatar({ mood, size }: { mood: Mood; size: number }) {
  const done = mood === "done";
  const rings = mood === "speaking" || done;
  const line = size < 50 ? 1.8 : size < 130 ? 1.4 : 1.6;
  const width = size < 112 ? 1.6 : size < 150 ? 1.9 : 2.5;
  return (
    <div className="relative flex-none" style={{ width: size, height: size }}>
      {rings && [0, 0.8].map((delay) => (
        <div
          key={delay}
          aria-hidden="true"
          className={`absolute inset-0 rounded-full border-[1.5px] opacity-[0.22] ${done ? "border-green" : "border-blue"}`}
          style={{ transform: `scale(${delay ? 1.26 : 1.12})`, animation: `fy-ring 1.6s cubic-bezier(0.45,0,0.55,1) ${delay}s infinite` }}
        />
      ))}
      {mood === "listening" && size > 50 && (
        <div aria-hidden="true" className="absolute -inset-1.5 rounded-full border-2 border-dashed border-blue opacity-50" />
      )}
      <div
        className={`absolute inset-0 flex items-center justify-center rounded-full border-solid ${
          done ? "border-green bg-green-tint" : "border-blue bg-blue-tint"
        }`}
        style={{ borderWidth: width }}
      >
        {done ? (
          <svg aria-hidden="true" width={size * 0.46} height={size * 0.46} viewBox="0 0 24 24" fill="none" className="block">
            <path d="M5 12.5 10 17 19 7" stroke="var(--green)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : mood === "thinking" ? (
          <svg aria-hidden="true" width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" className="block">
            {[7, 12, 17].map((x, i) => (
              <circle key={x} cx={x} cy="12" r="1.6" fill="var(--blue)" opacity={1 - i * 0.35} style={{ animation: `fy-think 1.2s ease-in-out ${i * 0.2}s infinite` }} />
            ))}
          </svg>
        ) : (
          <svg aria-hidden="true" width={size * 0.55} height={size * 0.55} viewBox="0 0 22 24" fill="none" className="block" opacity={mood === "idle" ? 0.55 : 1}>
            <path d={mood === "idle" ? REST : WAVE} stroke="var(--blue)" strokeWidth={line} strokeLinecap="round" />
          </svg>
        )}
      </div>
    </div>
  );
}
