import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  server: {
    port: 5175,
    proxy: {
      "/settings.json": process.env.KAMAJI_URL ?? "http://kamaji:8080",
      "/api/v1/readings": process.env.KAMAJI_URL ?? "http://kamaji:8080",
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
})
