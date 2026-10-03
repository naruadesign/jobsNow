import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the API runs separately on :3000 (server/api: npm run dev).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:3000" } },
});
