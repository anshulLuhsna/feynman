import type { Metadata } from "next";
import { SessionPage } from "@/components/session/SessionPage";

export const metadata: Metadata = { title: "Session · Feynman" };

export default function Page() {
  return <SessionPage />;
}
