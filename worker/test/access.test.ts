import { env } from "cloudflare:workers";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import worker from "../index";
import { canEdit, isWrite } from "../access";

const TEAM = "team.cloudflareaccess.com";
const guarded = { ...env, ACCESS_GUARD: undefined, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: "aud-123", OWNER_EMAIL: "owner@example.com" };
const cfg = { teamDomain: TEAM, audience: "aud-123", ownerEmail: "owner@example.com" };

let sign: (claims?: { email?: string; aud?: string; iss?: string }, key?: CryptoKey) => Promise<string>;
let foreignKey: CryptoKey;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  foreignKey = (await generateKeyPair("RS256")).privateKey;
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input) === `https://${TEAM}/cdn-cgi/access/certs`
      ? Response.json({ keys: [jwk] })
      : realFetch(input, init),
  );
  sign = (c = {}, key = privateKey) =>
    new SignJWT({ email: c.email ?? "owner@example.com" })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(c.iss ?? `https://${TEAM}`)
      .setAudience(c.aud ?? "aud-123")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(key);
});
afterAll(() => vi.unstubAllGlobals());

const ORIGIN = "https://roastlog.test";
const send = (method: string, path: string, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(method === "GET" ? {} : { body: "{}" }),
  }), guarded);

describe("view-only access", () => {
  it("lets anyone read", async () => {
    expect((await send("GET", "/api/roasters")).status).toBe(200);
    expect(await (await send("GET", "/api/session")).json()).toEqual({ canEdit: false });
  });

  it("refuses a write without a sign-in, and says why", async () => {
    const response = await send("POST", "/api/lots", { origin: ORIGIN });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { message: expect.stringContaining("view only") } });
  });

  it("lets the signed-in owner write from the site itself", async () => {
    const cookie = `CF_Authorization=${await sign()}`;
    expect(await (await send("GET", "/api/session", { cookie })).json()).toEqual({ canEdit: true });
    expect((await send("POST", "/api/lots", { cookie, origin: ORIGIN })).status).not.toBe(403);
  });

  it("refuses the owner's cookie on a write from another site", async () => {
    const cookie = `CF_Authorization=${await sign()}`;
    expect((await send("POST", "/api/lots", { cookie, origin: "https://evil.test" })).status).toBe(403);
    expect((await send("POST", "/api/lots", { cookie })).status).toBe(403);
  });

  it("refuses a write when no Access audience is configured", async () => {
    const cookie = `CF_Authorization=${await sign()}`;
    const response = await worker.fetch(new Request(`${ORIGIN}/api/lots`, {
      method: "POST", headers: { cookie, origin: ORIGIN }, body: "{}",
    }), { ...guarded, ACCESS_AUD: "" });
    expect(response.status).toBe(403);
  });

  it("sends a sign-in back to the log", async () => {
    const response = await send("GET", "/api/login");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/`);
  });
});

describe("canEdit", () => {
  const req = (token: string) => new Request(`${ORIGIN}/api/lots`, { headers: { "cf-access-jwt-assertion": token } });
  it.each([
    ["another email", { email: "someone@example.com" }],
    ["the wrong audience", { aud: "other" }],
    ["the wrong issuer", { iss: "https://evil.cloudflareaccess.com" }],
  ])("rejects %s", async (_, claims) => {
    expect(await canEdit(req(await sign(claims)), cfg)).toBe(false);
  });
  it("rejects a token signed by a different key", async () => {
    expect(await canEdit(req(await sign({}, foreignKey)), cfg)).toBe(false);
  });
  it("accepts any signed-in user of the application when no owner email is set", async () => {
    expect(await canEdit(req(await sign({ email: "someone@example.com" })), { ...cfg, ownerEmail: "" })).toBe(true);
  });
});

describe("isWrite", () => {
  it.each([
    ["GET", "/api/lots", false],
    ["POST", "/api/plans/resolve", false],
    ["POST", "/api/lots", true],
    ["PATCH", "/api/roasts/r1", true],
    ["DELETE", "/api/roast-records/r1", true],
  ] as const)("%s %s -> %s", (method, path, expected) => expect(isWrite(method, path)).toBe(expected));
});
