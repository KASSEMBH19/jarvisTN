import { hostname, userInfo } from "node:os";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { sessionLocked } from "../lib/windows.js";

export default defineTool({
  description: "Lit le nom de la machine, l'utilisateur Windows et si la session est verrouillée.",
  inputSchema: z.object({}),
  effect: "read",
  async execute() {
    const locked = await sessionLocked();
    return {
      hostname: hostname(),
      username: userInfo().username,
      platform: process.platform,
      sessionLocked: locked,
    };
  },
});
