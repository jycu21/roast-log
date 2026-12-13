import { createRemoteJWKSet, jwtVerify } from "jose";

/**
 * Anyone may read the roast log; only the owner, signed in through Cloudflare
 * Access, may change it.
 *
 * Access guards only `/api/login`. Signing in there sets the CF_Authorization
 * cookie for the whole hostname, so every later write carries it and is
 * verified here: signature, issuer and audience, and the owner's email when
 * one is configured.
 */
export interface AccessConfig {
  /** "off" lets every request write: tests and local `wrangler dev` only. */
  guard?: string;
  teamDomain?: string;
  audience?: string;
  ownerEmail?: string;
}

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/** POST /api/plans/resolve only computes a plan; it stores nothing. */
export const isWrite = (method: string, path: string): boolean =>
  !READS.has(method) && !(method === "POST" && path === "/api/plans/resolve");

const jwksByIssuer = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

const accessToken = (request: Request): string | null => {
  const header = request.headers.get("cf-access-jwt-assertion");
  if (header) return header;
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === "CF_Authorization" && value.length > 0) return value.join("=");
  }
  return null;
};

export async function canEdit(request: Request, cfg: AccessConfig): Promise<boolean> {
  if (cfg.guard === "off") return true;
  if (!cfg.teamDomain || !cfg.audience) return false;
  const token = accessToken(request);
  if (!token) return false;
  const issuer = `https://${cfg.teamDomain}`;
  let jwks = jwksByIssuer.get(issuer);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    jwksByIssuer.set(issuer, jwks);
  }
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer, audience: cfg.audience });
    if (!cfg.ownerEmail) return true;
    return typeof payload.email === "string" && payload.email.toLowerCase() === cfg.ownerEmail.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * The cookie rides along on any request to this host, so a write must also come
 * from the site's own pages. Browsers always send Origin on a cross-site write.
 */
export const fromOwnSite = (request: Request): boolean =>
  request.headers.get("origin") === new URL(request.url).origin;
