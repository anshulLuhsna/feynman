import type { Metadata } from "next";
import { Knowledge } from "@/components/Knowledge";

export const metadata: Metadata = { title: "Knowledge · Feynman" };

export default function Page() {
  return <Knowledge />;
}
