// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
// Company details printed in the PDF header and shown in the UI. They come from
// the environment so the code carries no real company data. Server-only: client
// components get the name passed in as a prop.
export const COMPANY = {
  name: process.env.COMPANY_NAME?.trim() || "Example GmbH",
  addressLine:
    process.env.COMPANY_ADDRESS_LINE?.trim() || "Example Street 1 | 12345 Example City | www.example.com",
};
