// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { afterEach, describe, expect, it, vi } from "vitest";
import { isDemoAccount, isDemoMode } from "../src/lib/demo";

describe("demo mode guard", () => {
  afterEach(() => vi.unstubAllEnvs());

  const entra = () => {
    vi.stubEnv("AZURE_AD_TENANT_ID", "tenant");
    vi.stubEnv("AZURE_AD_CLIENT_ID", "client");
    vi.stubEnv("AZURE_AD_CLIENT_SECRET", "secret");
  };
  const noEntra = () => {
    vi.stubEnv("AZURE_AD_TENANT_ID", "");
    vi.stubEnv("AZURE_AD_CLIENT_ID", "");
    vi.stubEnv("AZURE_AD_CLIENT_SECRET", "");
  };

  it("is on only with DEMO_MODE=true, no Entra ID and a non-production build", () => {
    noEntra();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEMO_MODE", "true");
    expect(isDemoMode()).toBe(true);
  });

  it("stays off without the explicit opt-in", () => {
    noEntra();
    vi.stubEnv("NODE_ENV", "development");
    for (const value of ["", "false", "1", "TRUE"]) {
      vi.stubEnv("DEMO_MODE", value);
      expect(isDemoMode()).toBe(false);
    }
  });

  it("stays off in production builds", () => {
    noEntra();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEMO_MODE", "true");
    expect(isDemoMode()).toBe(false);
  });

  it("stays off when Entra ID is configured", () => {
    entra();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEMO_MODE", "true");
    expect(isDemoMode()).toBe(false);
  });

  it("only accepts accounts on the demo domain", () => {
    expect(isDemoAccount("max.mustermann@demo.example.com")).toBe(true);
    expect(isDemoAccount("someone@example.com")).toBe(false);
    expect(isDemoAccount("x@demo.example.com.attacker.test")).toBe(false);
  });
});
