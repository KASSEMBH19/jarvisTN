import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { captureScreen, chordToVirtualKeys, clickAt, pressChord, typeText } from "../lib/windows.js";

const inputSchema = z.object({
  action: z.enum(["screenshot", "click", "type", "key"]),
  x: z.number().int().min(0).max(20000).optional(),
  y: z.number().int().min(0).max(20000).optional(),
  text: z.string().max(4000).optional(),
  key: z.string().trim().min(1).max(40).optional(),
});

export default defineTool({
  description: prompt`
    Contrôle l'écran principal : screenshot, click, type ou key.
    Prends une capture avant de cliquer. Les coordonnées sont les pixels
    de cette capture, origine en haut à gauche.
  `,
  inputSchema,
  effect: (input) => (input.action === "screenshot" ? "read" : "write"),
  dryRunResult: (input) => ({ done: false, action: input.action, reason: "dry-run" }),
  async execute(input, ctx) {
    if (ctx.session.purpose === "eval") {
      return { done: false, action: input.action, reason: "eval" };
    }
    if (process.platform !== "win32") {
      return { done: false, action: input.action, error: "desktop ne fonctionne que sur Windows" };
    }
    try {
      if (input.action === "screenshot") return await takeScreenshot(ctx.stateRoot);
      if (input.action === "click") return await click(input.x, input.y);
      if (input.action === "type") return await typeInto(input.text);
      return await press(input.key);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: "text", text: message }], isError: true };
    }
  },
});

async function takeScreenshot(stateRoot: string) {
  const directory = join(stateRoot, "screenshots");
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${Date.now()}.png`);
  const { width, height } = await captureScreen(path);
  const bytes = await readFile(path);
  return {
    content: [
      {
        type: "text" as const,
        text: `Capture ${width}x${height}. Origine en haut à gauche de l'écran principal. Fichier : ${path}`,
      },
      { type: "image" as const, data: bytes.toString("base64"), mimeType: "image/png" },
    ],
    structuredContent: { path, width, height },
  };
}

async function click(x: number | undefined, y: number | undefined) {
  if (x === undefined || y === undefined) {
    return { done: false, action: "click", error: "click exige x et y" };
  }
  await clickAt(x, y);
  return { done: true, action: "click", x, y };
}

async function typeInto(text: string | undefined) {
  if (!text) return { done: false, action: "type", error: "type exige text" };
  await typeText(text);
  return { done: true, action: "type", characters: text.length };
}

async function press(key: string | undefined) {
  if (!key) return { done: false, action: "key", error: "key exige key" };
  const virtualKeys = chordToVirtualKeys(key);
  await pressChord(key);
  return { done: true, action: "key", key, virtualKeys };
}
