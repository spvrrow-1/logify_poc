// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
// "erika muster" / "ERIKA MUSTER" -> "Erika Muster". Also handles hyphenated
// parts ("anna-lena" -> "Anna-Lena") since those are legal name forms.
export function normalizeNamePart(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) =>
      word
        .split("-")
        .map((p) => (p ? p.charAt(0).toLocaleUpperCase("de-DE") + p.slice(1).toLocaleLowerCase("de-DE") : p))
        .join("-")
    )
    .join(" ");
}

export function fullName(user: { firstName: string; lastName: string }): string {
  return `${user.firstName} ${user.lastName}`;
}

// Company addresses are usually name.surname@example.com, so the local part is a
// usable first guess when Entra returns no given_name/family_name claims.
// Only the first dot splits: "max.peter.mustermann" -> "Max" / "Peter Mustermann". Whatever
// comes out is a guess — the owner confirms it on /welcome before it reaches
// a PDF.
export function namesFromEmail(email: string): { firstName: string; lastName: string } {
  const local = email.split("@")[0] ?? "";
  const dot = local.indexOf(".");
  const first = dot === -1 ? local : local.slice(0, dot);
  const rest = dot === -1 ? "" : local.slice(dot + 1);
  return {
    firstName: normalizeNamePart(first.replace(/[._-]+/g, " ")),
    lastName: normalizeNamePart(rest.replace(/[._-]+/g, " ")),
  };
}
