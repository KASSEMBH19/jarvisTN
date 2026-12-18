import type { ChannelStartArgs, HostKvApi } from "@grok/agent-sdk";
import { defineChannel } from "@grok/agent-sdk/channels";
import { speakOnPc } from "../lib/speak.js";
import {
  OFFSET_KEY,
  botToken,
  getUpdates,
  inboundMessage,
  isAllowedChat,
  retryAfterSeconds,
  sendTelegramMessage,
  type TelegramUpdate,
} from "../lib/telegram.js";

type TelegramState = { chatId: string };

let stopped = false;
let inFlight: AbortController | undefined;
const announced = new Set<string>();

function chatIdOf(state: TelegramState, continuationToken: string | null): string {
  if (state.chatId) return state.chatId;
  if (continuationToken?.startsWith("tg:")) return continuationToken.slice(3);
  return "";
}

async function readOffset(kv: HostKvApi): Promise<number> {
  const raw = await kv.get(OFFSET_KEY);
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

async function poll(args: ChannelStartArgs): Promise<void> {
  stopped = false;
  while (!stopped && !botToken()) {
    args.logger("Jarvis: en attente de TELEGRAM_BOT_TOKEN.");
    await delay(5000);
  }
  if (stopped || !botToken()) return;
  args.logger("Jarvis: polling Telegram démarré.");
  let offset = await readOffset(args.host.kv);
  while (!stopped) {
    const controller = new AbortController();
    inFlight = controller;
    try {
      const updates = await getUpdates(offset, controller.signal);
      for (const update of updates) {
        if (stopped) return;
        try {
          await dispatch(update, args);
        } catch (error) {
          args.logger(`Jarvis: message Telegram non traité : ${errorText(error)}`);
        }
        offset = update.update_id + 1;
        await args.host.kv.put(OFFSET_KEY, offset);
      }
    } catch (error) {
      if (stopped) return;
      const pause = retryAfterSeconds(error) ?? 5;
      args.logger(`Jarvis: erreur Telegram, nouvel essai dans ${pause}s : ${errorText(error)}`);
      await delay(pause * 1000);
    } finally {
      if (inFlight === controller) inFlight = undefined;
    }
  }
}

async function dispatch(update: TelegramUpdate, args: ChannelStartArgs): Promise<void> {
  const inbound = inboundMessage(update);
  if (!inbound) return;
  if (!isAllowedChat(inbound.chatId)) {
    if (!announced.has(inbound.chatId)) {
      announced.add(inbound.chatId);
      const allowed = process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
      args.logger(
        allowed
          ? `Jarvis: chat ${inbound.chatId} ignoré. Seul ${allowed} est autorisé.`
          : `Jarvis: chat ${inbound.chatId} non autorisé. Définis TELEGRAM_ALLOWED_CHAT_ID=${inbound.chatId} puis relance. Aucune action.`,
      );
    }
    return;
  }
  await args.send(inbound.text, {
    continuationToken: `tg:${inbound.chatId}`,
    state: { chatId: inbound.chatId },
    title: "Telegram",
    admission: "coalesce",
  });
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default defineChannel<TelegramState>({
  state: { chatId: "" },
  onStart(args) {
    args.waitUntil(poll(args));
  },
  onStop() {
    stopped = true;
    inFlight?.abort();
  },
  events: {
    async "message.completed"(event, channel) {
      if (event.data.finishReason === "tool_call" || event.data.parentCallId) return;
      const text = event.data.text.trim();
      if (!text) return;
      const chatId = chatIdOf(channel.state, channel.continuationToken);
      if (!chatId || !isAllowedChat(chatId)) return;
      await sendTelegramMessage(chatId, text);
      try {
        await speakOnPc(text);
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
      }
    },
  },
});
