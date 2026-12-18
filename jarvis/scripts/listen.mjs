import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const project = join(root, "..");
const base = (process.env.JARVIS_URL ?? "http://127.0.0.1:3000/jarvis").replace(/\/$/, "");
const sessionFile = join(project, ".voice-session.json");

function loadSession() {
  if (!existsSync(sessionFile)) return {};
  try {
    return JSON.parse(readFileSync(sessionFile, "utf8"));
  } catch {
    return {};
  }
}

function saveSession(session) {
  writeFileSync(sessionFile, JSON.stringify(session));
}

function speak(text) {
  const encoded = Buffer.from(text, "utf8").toString("base64");
  return new Promise((resolve) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(root, "speak.ps1"), "-TextBase64", encoded],
      { windowsHide: true },
    );
    child.on("close", () => resolve());
    child.on("error", () => resolve());
  });
}

async function request(path, body) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, payload };
}

async function replyText(sessionId, after) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${base}/v1/session/${sessionId}/events?format=json`);
    if (response.ok) {
      const body = await response.json();
      const events = Array.isArray(body) ? body : body.events ?? [];
      const fresh = events.slice(after).findLast((event) => {
        return event.type === "message.completed" && event.data?.finishReason === "stop" && event.data?.text;
      });
      if (fresh) return String(fresh.data.text).trim();
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return "";
}

async function eventCount(sessionId) {
  const response = await fetch(`${base}/v1/session/${sessionId}/events?format=json`);
  if (!response.ok) return 0;
  const body = await response.json();
  const events = Array.isArray(body) ? body : body.events ?? [];
  return events.length;
}

async function ask(message) {
  const saved = loadSession();
  const before = saved.sessionId ? await eventCount(saved.sessionId) : 0;
  if (saved.sessionId && saved.continuationToken) {
    const follow = await request(`/v1/session/${saved.sessionId}`, {
      message,
      continuationToken: saved.continuationToken,
      title: "Voix",
    });
    if (follow.ok) {
      saveSession({
        sessionId: saved.sessionId,
        continuationToken: follow.payload.continuationToken ?? saved.continuationToken,
      });
      return replyText(saved.sessionId, before);
    }
  }
  const created = await request("/v1/session", { message, title: "Voix" });
  if (!created.ok) {
    throw new Error(created.payload.message ?? "Jarvis ne répond pas. Vérifiez qu'il est lancé.");
  }
  saveSession({
    sessionId: created.payload.sessionId,
    continuationToken: created.payload.continuationToken,
  });
  return replyText(created.payload.sessionId, 0);
}

function startEar() {
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "listen.ps1")],
    { windowsHide: false },
  );
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) void onLine(trimmed);
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    const text = String(chunk).trim();
    if (text) console.error(text);
  });
  child.on("close", (code) => {
    console.error(`Écoute arrêtée (${code ?? 0}). Nouvel essai dans 3 s.`);
    setTimeout(startEar, 3000);
  });
}

let busy = false;

async function onLine(line) {
  if (line.startsWith("READY")) {
    console.log(`Écoute prête (${line.slice(6)}). Dites : Hey Jarvis.`);
    return;
  }
  if (line === "WAKE") {
    console.log("Réveillé.");
    return;
  }
  if (line === "EMPTY") {
    await speak("Je n'ai pas entendu.");
    return;
  }
  if (line.startsWith("ERROR")) {
    console.error(line);
    await speak("La dictée Windows n'est pas disponible.");
    return;
  }
  if (!line.startsWith("HEARD ") || busy) return;
  busy = true;
  const heard = Buffer.from(line.slice(6), "base64").toString("utf8");
  console.log(`Entendu : ${heard}`);
  try {
    const answer = await ask(heard);
    if (!answer) await speak("Je n'ai pas de réponse.");
    else {
      console.log(`Jarvis : ${answer}`);
      await speak(answer);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    await speak("Je n'arrive pas à joindre Jarvis.");
  } finally {
    busy = false;
  }
}

console.log("Jarvis écoute le micro. Laissez cette fenêtre ouverte.");
startEar();
