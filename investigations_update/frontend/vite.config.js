import { defineConfig } from "vite";

// Dev and preview servers forward /api to the FastAPI backend.
const api = { "/api": { target: "http://127.0.0.1:8000", changeOrigin: true } };

export default defineConfig({
  server: { port: 5173, proxy: api },
  preview: { port: 4173, proxy: api },
});
