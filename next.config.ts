// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import type { NextConfig } from "next";

// The Content-Security-Policy is set per request in src/middleware.ts, because
// it carries a fresh script nonce each time.
const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["puppeteer", "@prisma/client"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
