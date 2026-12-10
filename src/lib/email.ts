// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { Resend } from "resend";

export async function sendSubmissionNotification(params: {
  developerName: string;
  monthLabel: string;
  clientName: string | null;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.ADMIN_NOTIFICATION_EMAIL;
  const forClient = params.clientName ? ` for ${params.clientName}` : "";
  const subject = `${params.developerName} submitted their ${params.monthLabel} timesheet${forClient}`;

  if (!apiKey || !to) {
    console.log(`[email skipped — RESEND_API_KEY not configured] ${subject}`);
    return;
  }

  try {
    const resend = new Resend(apiKey);
    await resend.emails.send({
      from: process.env.EMAIL_FROM ?? "Logify <onboarding@resend.dev>",
      to,
      subject,
      text: `${subject}.\n\nOpen Logify to review and print it.`,
    });
  } catch (err) {
    // Notification failure must not fail the submission itself.
    console.error("Failed to send submission notification:", err);
  }
}
