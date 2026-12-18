import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "data");
const dbPath = join(dataDir, "db.json");
const envPath = join(root, ".env");

function loadEnvFile() {
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

if (!process.env.PLATFORM_SECRET) {
  const secret = randomBytes(32).toString("hex");
  const line = `PLATFORM_SECRET=${secret}\n`;
  const previous = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  writeFileSync(envPath, previous.replace(/\s*$/, previous ? "\n" : "") + line);
  process.env.PLATFORM_SECRET = secret;
}

const key = scryptSync(process.env.PLATFORM_SECRET, "jarvis-platform", 32);

export function encrypt(plain) {
  if (!plain) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decrypt(payload) {
  if (!payload) return "";
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function emptyDb() {
  return { users: [], sessions: [] };
}

export function readDb() {
  mkdirSync(dataDir, { recursive: true });
  if (!existsSync(dbPath)) return emptyDb();
  try {
    const parsed = JSON.parse(readFileSync(dbPath, "utf8"));
    return { users: parsed.users ?? [], sessions: parsed.sessions ?? [] };
  } catch {
    return emptyDb();
  }
}

export function writeDb(db) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(dbPath, JSON.stringify(db, null, 2));
}

export function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  return { salt, hash: scryptSync(password, salt, 32).toString("hex") };
}

export function verifyPassword(password, salt, hash) {
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    paid: Boolean(user.paid),
    paidAt: user.paidAt ?? null,
    hasTelegram: Boolean(user.telegramToken),
    telegramChatId: user.telegramChatId ?? "",
    pairingCode: user.paid && user.telegramToken ? user.pairingCode ?? null : null,
  };
}

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function pairingCode() {
  const bytes = randomBytes(8);
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
}
