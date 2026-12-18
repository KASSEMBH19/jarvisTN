import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OFFSET_KEY = "telegram.update_offset";
const API = "https://api.telegram.org";

export { OFFSET_KEY };

type TelegramEnvelope<T> = {
  ok: boolean;
  result?: T;
  description?: string;
  parameters?: { retry_after?: number };
};

export type TelegramUpdate = {
  update_id: number;
  message?: {
    text?: string;
    caption?: string;
    chat: { id: number };
    from?: { is_bot?: boolean };
  };
};

export type InboundMessage = {
  chatId: string;
  text: string;
};

function loadProjectEnv(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const path = join(root, ".env");
  if (existsSync(path)) process.loadEnvFile(path);
}

loadProjectEnv();

export function botToken(): string | undefined {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  return token ? token : undefined;
}

export function allowedChatId(): string | undefined {
  const chatId = process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
  return chatId ? chatId : undefined;
}

export function isAllowedChat(chatId: string): boolean {
  const allowed = allowedChatId();
  return allowed !== undefined && allowed === chatId;
}

export function inboundMessage(update: TelegramUpdate): InboundMessage | undefined {
  const message = update.message;
  if (!message || message.from?.is_bot) return undefined;
  const text = (message.text ?? message.caption)?.trim();
  if (!text) return undefined;
  return { chatId: String(message.chat.id), text };
}

class TelegramCallError extends Error {
  retryAfter?: number;
}

async function callTelegram<T>(
  method: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const token = botToken();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN est absent");
  const response = await fetch(`${API}/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const payload = (await response.json()) as TelegramEnvelope<T>;
  if (!payload.ok || payload.result === undefined) {
    const error = new TelegramCallError(payload.description ?? `Telegram ${method} a échoué`);
    error.retryAfter = payload.parameters?.retry_after;
    throw error;
  }
  return payload.result;
}

export function retryAfterSeconds(error: unknown): number | undefined {
  if (error instanceof TelegramCallError && error.retryAfter !== undefined) {
    return error.retryAfter;
  }
  return undefined;
}

export async function getUpdates(
  offset: number,
  signal: AbortSignal,
): Promise<TelegramUpdate[]> {
  return callTelegram<TelegramUpdate[]>(
    "getUpdates",
    { offset, timeout: 25, allowed_updates: ["message"] },
    signal,
  );
}

export async function sendTelegramMessage(chatId: string, text: string): Promise<void> {
  if (!isAllowedChat(chatId)) {
    throw new Error("Envoi refusé : ce chat Telegram n'est pas autorisé");
  }
  const chunks = splitText(text);
  for (const chunk of chunks) {
    await callTelegram("sendMessage", { chat_id: chatId, text: chunk });
  }
}

function splitText(text: string): string[] {
  const limit = 4000;
  if (text.length <= limit) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    const breakAt = rest.lastIndexOf("\n", limit);
    const cut = breakAt > 0 ? breakAt : limit;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  if (rest.length > 0) chunks.push(rest);
  return chunks;
}
