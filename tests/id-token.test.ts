// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import fc from "fast-check";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { CLOCK_TOLERANCE_SECONDS, entraIssuer, entraJwksUrl, verifyIdToken } from "@/lib/idToken";

const TENANT = "11111111-2222-3333-4444-555555555555";
const OTHER_TENANT = "99999999-8888-7777-6666-555555555555";
const CLIENT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const cfg = { tenantId: TENANT, clientId: CLIENT, clientSecret: "unused" };
const NONCE = "n-0123456789abcdef";

let key: CryptoKey;
let otherKey: CryptoKey;
let jwks: JSONWebKeySet;
let keys: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  const other = await generateKeyPair("RS256", { extractable: true });
  key = pair.privateKey;
  otherKey = other.privateKey;
  const pub: JWK = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  jwks = { keys: [pub] };
  keys = createLocalJWKSet(jwks);
});

const now = () => Math.floor(Date.now() / 1000);

function baseClaims(): Record<string, unknown> {
  return {
    iss: entraIssuer(TENANT),
    aud: CLIENT,
    tid: TENANT,
    nonce: NONCE,
    iat: now() - 10,
    nbf: now() - 10,
    exp: now() + 3600,
    email: "max.mustermann@example.com",
    groups: ["g1"],
  };
}

async function sign(claims: Record<string, unknown>, opts: { kid?: string; signer?: CryptoKey; alg?: string } = {}) {
  return new SignJWT(claims as never)
    .setProtectedHeader({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "k1", typ: "JWT" })
    .sign(opts.signer ?? key);
}

describe("Entra endpoints", () => {
  it("builds the v2 issuer and key URL for the tenant", () => {
    expect(entraIssuer(TENANT)).toBe(`https://login.microsoftonline.com/${TENANT}/v2.0`);
    expect(entraJwksUrl(TENANT)).toBe(`https://login.microsoftonline.com/${TENANT}/discovery/v2.0/keys`);
  });
});

describe("verifyIdToken accepts", () => {
  it("a correctly signed token for this app and tenant", async () => {
    const result = await verifyIdToken(await sign(baseClaims()), cfg, NONCE, keys);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.claims.email).toBe("max.mustermann@example.com");
      expect(result.claims.groups).toEqual(["g1"]);
    }
  });

  it("an audience array that contains the client id", async () => {
    const result = await verifyIdToken(await sign({ ...baseClaims(), aud: [CLIENT, "other"] }), cfg, NONCE, keys);
    expect(result.ok).toBe(true);
  });

  it.each([1, 30, CLOCK_TOLERANCE_SECONDS - 5])("a token that expired %i s ago (clock tolerance)", async (ago) => {
    const result = await verifyIdToken(await sign({ ...baseClaims(), exp: now() - ago }), cfg, NONCE, keys);
    expect(result.ok).toBe(true);
  });

  it("a token without nbf", async () => {
    const claims = baseClaims();
    delete claims.nbf;
    expect((await verifyIdToken(await sign(claims), cfg, NONCE, keys)).ok).toBe(true);
  });
});

describe("verifyIdToken refuses", () => {
  const claimCases: [string, (c: Record<string, unknown>) => void][] = [
    ["another audience", (c) => (c.aud = "someone-else")],
    ["an audience array without this app", (c) => (c.aud = ["a", "b"])],
    ["an empty audience", (c) => (c.aud = "")],
    ["no audience", (c) => delete c.aud],
    ["another issuer", (c) => (c.iss = "https://evil.example/v2.0")],
    ["the v1 issuer", (c) => (c.iss = `https://sts.windows.net/${TENANT}/`)],
    ["the issuer of another tenant", (c) => (c.iss = entraIssuer(OTHER_TENANT))],
    ["the common issuer", (c) => (c.iss = "https://login.microsoftonline.com/common/v2.0")],
    ["no issuer", (c) => delete c.iss],
    ["another tenant id", (c) => (c.tid = OTHER_TENANT)],
    ["no tenant id", (c) => delete c.tid],
    ["a tenant id with extra characters", (c) => (c.tid = TENANT + "0")],
    ["a numeric tenant id", (c) => (c.tid = 1)],
    ["an expired token", (c) => (c.exp = now() - CLOCK_TOLERANCE_SECONDS - 60)],
    ["a token expired a day ago", (c) => (c.exp = now() - 86_400)],
    ["no expiry", (c) => delete c.exp],
    ["a non-numeric expiry", (c) => (c.exp = "tomorrow")],
    ["a token not valid yet", (c) => (c.nbf = now() + CLOCK_TOLERANCE_SECONDS + 600)],
    ["no issued-at", (c) => delete c.iat],
    ["a nonce from another sign-in", (c) => (c.nonce = "n-other")],
    ["no nonce", (c) => delete c.nonce],
    ["an empty nonce", (c) => (c.nonce = "")],
    ["a numeric nonce", (c) => (c.nonce = 12345)],
  ];

  it.each(claimCases)("%s", async (_name, mutate) => {
    const claims = baseClaims();
    mutate(claims);
    const result = await verifyIdToken(await sign(claims), cfg, NONCE, keys);
    expect(result.ok).toBe(false);
  });

  it("a token signed with a different key under the same kid", async () => {
    expect((await verifyIdToken(await sign(baseClaims(), { signer: otherKey }), cfg, NONCE, keys)).ok).toBe(false);
  });

  it("a token whose kid is unknown", async () => {
    expect((await verifyIdToken(await sign(baseClaims(), { kid: "nope" }), cfg, NONCE, keys)).ok).toBe(false);
  });

  it("an unsigned token (alg none)", async () => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const token = `${enc({ alg: "none", typ: "JWT" })}.${enc(baseClaims())}.`;
    expect((await verifyIdToken(token, cfg, NONCE, keys)).ok).toBe(false);
  });

  it("an HS256 token keyed with the public key", async () => {
    const pubJson = JSON.stringify(jwks.keys[0]);
    const token = await new SignJWT(baseClaims() as never)
      .setProtectedHeader({ alg: "HS256", kid: "k1" })
      .sign(new TextEncoder().encode(pubJson));
    expect((await verifyIdToken(token, cfg, NONCE, keys)).ok).toBe(false);
  });

  it("a token whose payload was changed after signing", async () => {
    const token = await sign(baseClaims());
    const [h, , s] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...baseClaims(), groups: ["admins"] })).toString("base64url");
    expect((await verifyIdToken(`${h}.${forged}.${s}`, cfg, NONCE, keys)).ok).toBe(false);
  });

  it("a token whose signature was cut off", async () => {
    const token = await sign(baseClaims());
    expect((await verifyIdToken(token.slice(0, token.lastIndexOf(".") + 1), cfg, NONCE, keys)).ok).toBe(false);
  });

  it("any check when no nonce was saved for the sign-in", async () => {
    expect((await verifyIdToken(await sign(baseClaims()), cfg, "", keys)).ok).toBe(false);
  });

  it.each(["", "abc", "a.b", "a.b.c", "...", "x".repeat(5000), "eyJhbGciOiJSUzI1NiJ9.e30.", "null", "{}"])(
    "malformed token %j",
    async (token) => {
      const result = await verifyIdToken(token, cfg, NONCE, keys);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(typeof result.reason).toBe("string");
    }
  );

  it("any single-character change to a valid token (property)", async () => {
    const token = await sign(baseClaims());
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: token.length - 1 }), fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"), async (i, ch) => {
        fc.pre(token[i] !== ch && token[i] !== ".");
        const changed = token.slice(0, i) + ch + token.slice(i + 1);
        // Base64url padding bits: a change in the last character of a segment
        // can decode to the same bytes, which is the same token.
        const same = Buffer.from(changed.split(".").map((p) => Buffer.from(p, "base64url").toString("hex")).join(".")).equals(
          Buffer.from(token.split(".").map((p) => Buffer.from(p, "base64url").toString("hex")).join("."))
        );
        fc.pre(!same);
        expect((await verifyIdToken(changed, cfg, NONCE, keys)).ok).toBe(false);
      }),
      { numRuns: 150 }
    );
  });

  it("any nonce other than the saved one (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1, maxLength: 40 }), async (nonce) => {
        fc.pre(nonce !== NONCE);
        const result = await verifyIdToken(await sign({ ...baseClaims(), nonce }), cfg, NONCE, keys);
        expect(result.ok).toBe(false);
      }),
      { numRuns: 60 }
    );
  });

  it("any audience other than the client id (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uuid(), async (aud) => {
        fc.pre(aud !== CLIENT);
        expect((await verifyIdToken(await sign({ ...baseClaims(), aud }), cfg, NONCE, keys)).ok).toBe(false);
      }),
      { numRuns: 60 }
    );
  });
});
