"use client";

import "./globals.css";
import { THEME_SCRIPT } from "@/lib/theme";
import Crash from "./error";

/** The last resort, for when the layout itself crashed. It replaces the whole document. */
export default function GlobalCrash(props: { error: Error; reset: () => void }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>Feynman</title>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="bg-bg font-sans text-[16px] leading-[1.6] text-ink">
        <Crash {...props} />
      </body>
    </html>
  );
}
