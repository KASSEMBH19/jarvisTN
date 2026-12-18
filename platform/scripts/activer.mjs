import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";

const args = process.argv.slice(2);

function option(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

const code = option("--code")?.trim().toUpperCase();
const out = option("--out");
const base = (option("--url") ?? "http://127.0.0.1:5173").replace(/\/$/, "");
const force = args.includes("--force");

if (!code || !out) {
  console.error("Usage: node scripts/activer.mjs --code CODE --out chemin\\.env [--url http://127.0.0.1:5173] [--force]");
  process.exit(1);
}

if (existsSync(out) && !force) {
  console.error(`Le fichier existe déjà : ${out}`);
  console.error("Relancez avec --force seulement si vous voulez le remplacer.");
  process.exit(1);
}

const response = await fetch(`${base}/api/pair`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ code }),
});
const payload = await response.json();
if (!response.ok) {
  console.error(payload.error ?? "Association refusée.");
  process.exit(1);
}

const token = String(payload.telegramToken ?? "");
const chatId = String(payload.telegramChatId ?? "");
if (!token || !chatId) {
  console.error("La plateforme n'a pas renvoyé de configuration complète.");
  process.exit(1);
}

const previous = existsSync(out) ? readFileSync(out, "utf8") : "";
const kept = previous
  .split(/\r?\n/)
  .filter((line) => line.trim() && !line.startsWith("TELEGRAM_BOT_TOKEN=") && !line.startsWith("TELEGRAM_ALLOWED_CHAT_ID="))
  .join("\n");
const body = `${kept}${kept ? "\n" : ""}TELEGRAM_BOT_TOKEN=${token}\nTELEGRAM_ALLOWED_CHAT_ID=${chatId}\n`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, body);
console.log(`Configuration écrite dans ${out}`);
console.log("Relancez Jarvis sur cette machine pour prendre en compte le fichier.");
