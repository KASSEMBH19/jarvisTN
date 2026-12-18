import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { openApp } from "../lib/windows.js";

export default defineTool({
  description: "Ouvre une application Windows par son nom, par exemple notepad, calc ou explorer.",
  inputSchema: z.object({
    app: z.string().trim().min(1).max(200),
  }),
  effect: "write",
  dryRunResult: ({ app }) => ({ opened: false, app, reason: "dry-run" }),
  async execute({ app }, ctx) {
    if (ctx.session.purpose === "eval") {
      return { opened: false, app, reason: "eval" };
    }
    if (process.platform !== "win32") {
      return { opened: false, app, error: "open_app ne fonctionne que sur Windows" };
    }
    if (/[\r\n\0]/.test(app)) {
      return { opened: false, app, error: "Nom d'application invalide" };
    }
    try {
      await openApp(app);
      return { opened: true, app };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { opened: false, app, error: message };
    }
  },
});
