// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import NavLinks from "./NavLinks";
import LogoutButton from "./LogoutButton";

/*
THESIS: One portal, two clear workspaces; preserve Logify's existing task navigation.
OWN-WORLD: Existing dark surfaces, violet accent, Inter, thin borders and compact controls.
STORY: Choose a workspace, finish the task, access personal settings without losing context.
FIRST VIEWPORT: Small sticky header, contextual tabs, then the existing centered content.
FORM: User-specified left burger and sidebar; bottom Settings and Logout. No new visual identity.
*/
export default function PortalShell({ user, companyName, demo = false, children }: {
  user: { firstName: string; lastName: string; role: string };
  companyName: string;
  demo?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const timeoff = pathname.startsWith("/timeoff");
  const settings = pathname === "/settings" || pathname === "/profile";
  const admin = user.role === "admin";
  const logifyHref = admin ? "/admin/timesheets" : "/timesheets";
  const links = settings ? [] : timeoff
    ? [{ href: "/timeoff", label: "My time off", exact: true }, ...(admin ? [{ href: "/timeoff/team", label: "Team overview" }] : [])]
    : admin
      ? [
          { href: "/admin/timesheets", label: "Timesheets" }, { href: "/admin/merge", label: "Merge" },
          { href: "/admin/users", label: "People" }, { href: "/admin/clients", label: "Clients" },
          { href: "/admin/projects", label: "Projects" }, { href: "/timesheets", label: "My hours" },
        ]
      : [{ href: "/timesheets", label: "My hours" }];

  function close() { dialog.current?.close(); setOpen(false); }
  useEffect(() => { dialog.current?.close(); setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);
  function show() { dialog.current?.showModal(); setOpen(true); }

  const workspaceClass = (active: boolean) =>
    "flex min-h-12 items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-400 " +
    (active ? "bg-accent-600/20 text-accent-400" : "text-ink-300 hover:bg-surface-800 hover:text-ink-100");

  return <div className="min-h-screen">
    <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-accent-600 focus:px-4 focus:py-3">Skip to content</a>
    {demo && <div role="note" className="bg-warn-400/15 px-4 py-1.5 text-center text-xs font-medium text-warn-400">
      Demo mode: local only, fictional sample data. Not for real use.
    </div>}
    <header className="sticky top-0 z-40 border-b border-surface-700 bg-surface-950/95">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:gap-5">
        <button ref={trigger} type="button" onClick={show} aria-label="Open navigation" aria-expanded={open} aria-controls="portal-navigation"
          className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-300 hover:bg-surface-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-400">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <Link href={settings ? "/settings" : timeoff ? "/timeoff" : logifyHref} className="shrink-0 text-lg font-bold tracking-tight">
          {settings ? "Settings" : timeoff ? <><span className="text-accent-400">Time</span>off</> : <><span className="text-accent-400">Log</span>ify</>}
        </Link>
        <div className="min-w-0 flex-1"><NavLinks links={links} /></div>
        <Link href="/settings" className="hidden shrink-0 text-sm text-ink-300 hover:text-ink-100 md:block">
          {user.firstName} {user.lastName}
          {admin && <span className="ml-2 rounded-full bg-accent-600/20 px-2 py-0.5 text-[11px] font-semibold text-accent-400">Admin</span>}
        </Link>
      </div>
    </header>
    <dialog ref={dialog} id="portal-navigation" aria-label="Portal navigation"
      onClose={() => { setOpen(false); trigger.current?.focus(); }}
      onClick={(event) => {
        if (event.target !== dialog.current) return;
        const rect = dialog.current!.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
      }}
      className="portal-drawer fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[90vw] border-r border-surface-700 bg-surface-900 p-0 text-ink-100">
      <div className="flex h-full flex-col p-4">
        <div className="mb-6 flex h-10 items-center justify-between px-3">
          <span className="text-sm font-semibold text-ink-300">{companyName}</span>
          <button type="button" autoFocus onClick={close} aria-label="Close navigation" className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-300 hover:bg-surface-800">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
          </button>
        </div>
        <nav aria-label="Workspaces" className="space-y-2">
          <Link href={logifyHref} onClick={close} aria-current={!timeoff && !settings ? "page" : undefined} className={workspaceClass(!timeoff && !settings)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>Logify
          </Link>
          <Link href="/timeoff" onClick={close} aria-current={timeoff ? "page" : undefined} className={workspaceClass(timeoff)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 11h18m-13 5 2 2 4-4"/></svg>Timeoff
          </Link>
        </nav>
        <div className="mt-auto border-t border-surface-700 pt-4">
          <p className="mb-3 px-4 text-sm text-ink-300">{user.firstName} {user.lastName}</p>
          <Link href="/settings" onClick={close} aria-current={settings ? "page" : undefined} className={workspaceClass(settings)}>Settings</Link>
          <div className="mt-1"><LogoutButton label="Logout" sidebar /></div>
        </div>
      </div>
    </dialog>
    <main id="main-content" className="mx-auto max-w-6xl px-4 py-8">{children}</main>
  </div>;
}
