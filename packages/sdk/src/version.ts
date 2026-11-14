/**
 * Public, unauthenticated endpoints of the server: `GET /version` and the OAuth protected-resource metadata the
 * 401 of the MCP endpoint points to. Objects are loose: the server may add fields; the ones named here are relied on
 * by this repo (README "Limits", `npm run verify`).
 */
import { z } from "zod";
import { Usdc } from "./generated.js";

/** One XP tier and the buy limits it sets. */
export const VersionTier = z.looseObject({
  name: z.string().min(1),
  /** The XP at which the tier starts. */
  min_xp: z.int().min(0),
  /** The most USDC one buy may spend. A basket counts as one trade. */
  max_trade_usdc: Usdc,
  /** The most USDC bought in a day. */
  daily_cap_usdc: Usdc,
});
export type VersionTier = z.infer<typeof VersionTier>;

export const VersionLimits = z.looseObject({
  /** The top tier's limits. */
  max_trade_usdc: Usdc,
  daily_cap_usdc: Usdc,
  /** The least USDC one coin of a basket gets. */
  min_leg_usdc: Usdc,
  tiers: z.array(VersionTier).min(1),
});
export type VersionLimits = z.infer<typeof VersionLimits>;

/** `GET /version`. */
export const Version = z.looseObject({
  service: z.literal("yeet"),
  /** The commit of the server's own (private) repository. */
  server_commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  /** The commit of the public repository its cards, router and tool contract were built from. */
  yeet_win_commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  /** Whether trades are accepted right now. */
  trading: z.enum(["live", "paused"]),
  limits: VersionLimits,
  /** How many coins the catalogue lists. */
  catalog_coins: z.int().min(1),
});
export type Version = z.infer<typeof Version>;

/** `GET /.well-known/oauth-protected-resource` (RFC 9728): who signs people in and which scopes exist. */
export const ProtectedResource = z.looseObject({
  resource: z.url(),
  authorization_servers: z.array(z.url()).min(1),
  scopes_supported: z.array(z.string().min(1)).min(1),
  bearer_methods_supported: z.array(z.string()).optional(),
});
export type ProtectedResource = z.infer<typeof ProtectedResource>;
