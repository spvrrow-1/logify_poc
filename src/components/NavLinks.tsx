// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function NavLinks({ links }: { links: { href: string; label: string; badge?: number; exact?: boolean }[] }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const drag = useRef({ active: false, moved: false, startX: 0, startScroll: 0 });

  function onPointerDown(e: React.PointerEvent) {
    drag.current = { active: true, moved: false, startX: e.clientX, startScroll: navRef.current?.scrollLeft ?? 0 };
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!drag.current.active || !navRef.current) return;
    const dx = e.clientX - drag.current.startX;
    if (Math.abs(dx) > 4) {
      drag.current.moved = true;
      navRef.current.setPointerCapture(e.pointerId);
    }
    navRef.current.scrollLeft = drag.current.startScroll - dx;
  }

  function onPointerUp() {
    drag.current.active = false;
  }

  // Swallow the click that ends a drag so links don't navigate mid-scroll.
  function onClickCapture(e: React.MouseEvent) {
    if (drag.current.moved) {
      e.preventDefault();
      e.stopPropagation();
      drag.current.moved = false;
    }
  }

  return (
    <nav
      ref={navRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClickCapture={onClickCapture}
      className="scrollbar-none flex cursor-grab items-center gap-1 overflow-x-auto active:cursor-grabbing"
    >
      {links.map((link) => {
        const active = pathname === link.href || (!link.exact && pathname.startsWith(link.href + "/"));
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            draggable={false}
            className={`flex select-none items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition ${
              active ? "bg-surface-800 font-medium text-ink-100" : "text-ink-500 hover:bg-surface-850 hover:text-ink-300"
            }`}
          >
            {link.label}
            {link.badge !== undefined && (
              <span className="rounded-full bg-accent-600 px-1.5 py-px text-[11px] font-bold text-white">
                {link.badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
