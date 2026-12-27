import type { Metadata } from "next";
import { StudyDoc } from "@/components/StudyDoc";

export const metadata: Metadata = { title: "Study doc · Feynman" };

export default function Page() {
  return <StudyDoc />;
}
