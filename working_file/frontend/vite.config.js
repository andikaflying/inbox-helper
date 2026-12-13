import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Calls to /api go to the Python backend on port 8000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
});
