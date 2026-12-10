// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";
import Link from "next/link";
export default function TimeOffError({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-2xl px-4 py-12 text-ink-100">
    <h1 className="text-xl font-semibold">Timeoff could not be loaded</h1>
    <p className="mt-3 text-ink-300">Try again, or return to Logify. Your saved records have not been changed by loading this page.</p>
    <div className="mt-6 flex gap-5"><button onClick={reset} className="rounded-lg bg-accent-600 px-4 py-2 font-medium">Try again</button><Link href="/" className="px-4 py-2 text-accent-400">Return to Logify</Link></div>
  </main>;
}
