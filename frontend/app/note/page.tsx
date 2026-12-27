import type { Metadata } from "next";
import { NoteView } from "@/components/NoteView";

export const metadata: Metadata = { title: "Note · Feynman" };

export default function Page() {
  return <NoteView />;
}
