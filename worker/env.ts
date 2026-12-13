export interface Env {
  DB: D1Database;
  ARTIFACTS: R2Bucket;
  ASSETS: Fetcher;
  /** "off" disables the owner check: tests and local `wrangler dev` only. */
  ACCESS_GUARD?: string;
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's audience tag. Unset, nobody can write. */
  ACCESS_AUD?: string;
  /** Optional secret: when set, only this Access email may write. */
  OWNER_EMAIL?: string;
}
