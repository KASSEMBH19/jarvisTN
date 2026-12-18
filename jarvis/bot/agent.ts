import { homedir } from "node:os";
import { join } from "node:path";
import { defineAgent } from "@grok/agent-sdk";

export default defineAgent({
  name: "Jarvis",
  description:
    "Assistant personnel local. Il agit sur ce PC Windows et répond sur Telegram.",
  model: {
    id: "claude-opus-5-5",
    params: [
      { id: "reasoning_effort", value: "Xhigh" },
      { id: "fast", value: "true" },
    ],
  },
  hosting: {
    egressDomains: ["api.telegram.org"],
    secretNames: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_ALLOWED_CHAT_ID"],
  },
  builtinTools: { reminders: true },
  tools: ["shell", "read", "edit", "grep", "glob", "ls"],
  local: {
    cwd: join(homedir(), ".cache", "jarvis"),
  },
});
