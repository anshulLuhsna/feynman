import type { Metadata } from "next";
import { Settings } from "@/components/Settings";

export const metadata: Metadata = { title: "Settings · Feynman" };

export default function Page() {
  return <Settings />;
}
