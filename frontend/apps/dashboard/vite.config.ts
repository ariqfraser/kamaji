import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwind from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [tailwind(), svelte()],
  resolve: { alias: { $lib: fileURLToPath(new URL('./lib', import.meta.url)) } },
  publicDir: '../../default',
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8080' } },
})
