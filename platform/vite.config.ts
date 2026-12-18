import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import app from "./server/app.mjs";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "jarvis-platform-api",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = req.url ?? "";
          if (!url.startsWith("/api")) return next();
          return app(req, res, next);
        });
      },
    },
  ],
  server: { port: 5173, strictPort: true },
});
