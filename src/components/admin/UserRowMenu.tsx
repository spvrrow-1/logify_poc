// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { buttonClass, buttonSecondaryClass } from "../forms";

const MENU_WIDTH = 184;
const ITEM_HEIGHT = 34;

export interface UserRowAction {
  label: string;
  // What to send to PATCH /api/admin/users/[id]. Omitted for link items.
  body?: Record<string, unknown>;
  // Navigates instead of patching — the way to the detail page.
  href?: string;
  // Shown in a confirmation dialog before the action fires.
  confirm?: { title: string; message: string; button: string };
  danger?: boolean;
}

// Same pattern as TimesheetRowMenu: fixed positioning keeps the menu out of
// the table's overflow clipping, and it flips upwards near the viewport
// bottom.
export default function UserRowMenu({
  actions,
  busy,
  onAction,
}: {
  actions: UserRowAction[];
  busy: boolean;
  onAction: (body: Record<string, unknown>) => void;
}) {
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [pending, setPending] = useState<UserRowAction | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const menuHeight = actions.length * ITEM_HEIGHT + 8;

  function toggleMenu(e: React.MouseEvent<HTMLButtonElement>) {
    if (menuPos) {
      setMenuPos(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const flipUp = rect.bottom + menuHeight + 8 > window.innerHeight;
    setMenuPos({
      top: flipUp ? rect.top - menuHeight - 4 : rect.bottom + 4,
      left: Math.max(8, rect.right - MENU_WIDTH),
    });
  }

  useEffect(() => {
    if (!menuPos) return;
    const closeOnOutside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenuPos(null);
    };
    const close = () => setMenuPos(null);
    document.addEventListener("mousedown", closeOnOutside);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [menuPos]);

  if (actions.length === 0) return null;

  return (
    <div ref={ref}>
      <button
        onClick={toggleMenu}
        disabled={busy}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 transition hover:bg-surface-700 hover:text-ink-100 disabled:opacity-50"
        aria-label="Account actions"
      >
        {busy ? "…" : "⋮"}
      </button>
      {menuPos && (
        <div
          style={{ position: "fixed", top: menuPos.top, left: menuPos.left, width: MENU_WIDTH }}
          className="z-40 overflow-hidden rounded-xl border border-surface-600 bg-surface-800 py-1 shadow-xl"
        >
          {actions.map((a) => {
            const cls = `block w-full px-4 py-2 text-left text-sm transition hover:bg-surface-700 ${
              a.danger ? "text-danger-400 hover:text-danger-400" : "text-ink-300 hover:text-ink-100"
            }`;
            if (a.href) {
              return (
                <Link key={a.label} href={a.href} className={cls} onClick={() => setMenuPos(null)}>
                  {a.label}
                </Link>
              );
            }
            return (
              <button
                key={a.label}
                className={cls}
                onClick={() => {
                  setMenuPos(null);
                  // Anything with a confirm goes through the dialog; the rest
                  // fire straight away.
                  if (a.confirm) setPending(a);
                  else if (a.body) onAction(a.body);
                }}
              >
                {a.label}
              </button>
            );
          })}
        </div>
      )}

      {pending?.confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setPending(null)}>
          <div className="fade-up w-full max-w-sm rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold">{pending.confirm.title}</h2>
            <p className="mt-2 text-sm text-ink-300">{pending.confirm.message}</p>
            <div className="mt-6 flex justify-end gap-3">
              <button className={buttonSecondaryClass} onClick={() => setPending(null)}>Cancel</button>
              <button
                className={buttonClass}
                onClick={() => {
                  const body = pending.body;
                  setPending(null);
                  if (body) onAction(body);
                }}
              >
                {pending.confirm.button}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
