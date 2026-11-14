// Where the agent keeps its refresh token: one JSON file readable by the user only (0600, in a 0700 directory).
//
//   Linux and others   $XDG_CONFIG_HOME/yeet/agent-access.json, else ~/.config/yeet/agent-access.json
//   macOS              ~/Library/Application Support/yeet/agent-access.json
//   Windows            %APPDATA%\yeet\agent-access.json
//   YEET_AGENT_CONFIG_DIR replaces the directory on every system.
//
// The file holds the refresh token and the app id it belongs to, nothing else. The 15 minute signing key Privy
// returns is never written anywhere: it lives in memory for one run.
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";

export const FILE_NAME = "agent-access.json";

export function configDir(env = process.env, platform = process.platform, home = homedir()) {
  if (env.YEET_AGENT_CONFIG_DIR) return env.YEET_AGENT_CONFIG_DIR;
  if (platform === "win32") return join(env.APPDATA || join(home, "AppData", "Roaming"), "yeet");
  if (platform === "darwin") return join(home, "Library", "Application Support", "yeet");
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "yeet");
}
export const tokenPath = (env, platform, home) => join(configDir(env, platform, home), FILE_NAME);

/** -> {app_id, refresh_token, saved_at} or null when there is none. */
export async function readToken(path) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  let saved;
  try {
    saved = JSON.parse(text);
  } catch {
    throw Error(`${path} is damaged. Run logout, then login again.`);
  }
  return saved && typeof saved.refresh_token === "string" && saved.refresh_token ? saved : null;
}

/**
 * Writes the token: a new file next to the old one, 0600 from its creation, then renamed over it. Privy rotates the
 * refresh token on every use, so the new one must be on disk before anything else happens.
 */
export async function writeToken(path, { appId, refreshToken }, now = Date.now()) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  const body = JSON.stringify({ app_id: appId, refresh_token: refreshToken, saved_at: new Date(now).toISOString() }, null, 2) + "\n";
  await writeFile(temp, body, { mode: 0o600, flag: "wx" });
  try {
    await chmod(temp, 0o600);
    await rename(temp, path);
  } catch (e) {
    await rm(temp, { force: true });
    throw e;
  }
}

/** Deletes the token file. -> true when there was one. */
export async function deleteToken(path) {
  try {
    await rm(path);
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}
