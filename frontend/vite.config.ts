import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { readFileSync } from 'node:fs'
import path from 'node:path'

// The built site is previewed, and so browser-tested, with the rule CloudFront sends
const { contentSecurityPolicy } = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../terraform/modules/cdn/headers.json'), 'utf8'),
)

export default defineConfig({
  preview: { headers: { 'Content-Security-Policy': contentSecurityPolicy } },
  plugins: [
    tanstackRouter({ autoCodeSplitting: true, routesDirectory: './src/routes', generatedRouteTree: './src/routeTree.gen.ts' }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
})
