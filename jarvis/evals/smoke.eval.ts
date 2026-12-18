import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "Une question sur l'état du PC appelle pc_status.",
  async test(t) {
    await t.send("Quel est l'état de ce PC ?");
    t.succeeded();
    t.calledTool("pc_status");
  },
});
