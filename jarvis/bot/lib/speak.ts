import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "speak.ps1");
const SPEAK_LIMIT = 1500;

let queue: Promise<void> = Promise.resolve();

export function speakOnPc(text: string): Promise<void> {
  const spoken = text.replace(/\s+/g, " ").trim().slice(0, SPEAK_LIMIT);
  if (!spoken || process.env.JARVIS_VOICE === "0" || process.platform !== "win32") {
    return Promise.resolve();
  }
  const turn = queue.then(() => say(spoken));
  queue = turn.catch(() => undefined);
  return turn;
}

function say(text: string): Promise<void> {
  const encoded = Buffer.from(text, "utf8").toString("base64");
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, "-TextBase64", encoded],
      { windowsHide: true },
    );
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("La lecture vocale a dépassé le délai"));
    }, 90_000);
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `Lecture vocale terminée avec le code ${code}`));
    });
  });
}
