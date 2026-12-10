// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, buttonDangerClass } from "./forms";

export default function SignatureUpload({ hasSignature, userId }: { hasSignature: boolean; userId: string }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cacheBust, setCacheBust] = useState(0);
  // Mirrors the server value but flips immediately on upload/delete instead
  // of waiting on router.refresh() to re-render the parent server component.
  const [hasSig, setHasSig] = useState(hasSignature);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/profile/signature", { method: "POST", body: form });
    if (res.ok) {
      setCacheBust(Date.now());
      setHasSig(true);
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Upload failed.");
    }
    setBusy(false);
  }

  return (
    <div className="rounded-2xl border border-surface-700 bg-surface-900 p-6">
      <h2 className="font-semibold">Signature</h2>
      <p className="mt-1 text-sm text-ink-500">
        Printed on every timesheet PDF next to your name. Required before you can submit.
      </p>
      <div className="mt-4">
        {hasSig ? (
          <div className="inline-block rounded-xl bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/signatures/${userId}?v=${cacheBust}`}
              alt="Your signature"
              className="max-h-24 max-w-64"
              // The stored file can go missing behind the app's back (e.g.
              // deleted directly in blob storage) — the API 404s and cleans
              // up the DB record in that case, so just reflect that here.
              onError={() => setHasSig(false)}
            />
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-warn-400/40 bg-warn-400/5 px-4 py-6 text-center text-sm text-warn-400">
            No signature uploaded yet
          </div>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload(file);
          e.target.value = "";
        }}
      />
      {error && <p className="mt-3 text-sm text-danger-400">{error}</p>}
      <div className="mt-4 flex gap-3">
        <button className={buttonClass} disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? "Working…" : hasSig ? "Replace signature" : "Upload signature"}
        </button>
        {hasSig && (
          <button
            className={buttonDangerClass}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const res = await fetch("/api/profile/signature", { method: "DELETE" });
              if (res.ok) {
                setHasSig(false);
                router.refresh();
              } else {
                setError("Could not delete signature.");
              }
              setBusy(false);
            }}
          >
            Delete signature
          </button>
        )}
      </div>
      <p className="mt-3 text-xs text-ink-500">PNG or JPG. A dark signature on white/transparent background prints best.</p>
    </div>
  );
}
