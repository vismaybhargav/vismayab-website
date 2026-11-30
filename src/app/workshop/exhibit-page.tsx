import type { ReactNode } from "react";
import Link from "next/link";
import type { Exhibit } from "./exhibits";

export default function ExhibitPage({ exhibit, children }: { exhibit: Exhibit; children: ReactNode }) {
  return (
    <main className="exhibit-page">
      <Link href="/">Back to simulation</Link>
      <h1>{exhibit.title}</h1>
      {children}
    </main>
  );
}
