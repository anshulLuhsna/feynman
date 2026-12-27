import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Feynman",
  description: "A strict voice coach that will not let jargon pass for understanding.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;1,9..144,500&family=Noto+Sans:wght@400;500;600;700&family=Noto+Sans+Mono:wght@500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-bg font-sans text-[16px] leading-[1.6] text-ink">{children}</body>
    </html>
  );
}
