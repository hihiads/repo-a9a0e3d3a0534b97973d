import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [
      react(),
      {
        // index.html čita adresu API-ja za public/early.js; bez postavljene varijable ostaje prazna (isti origin)
        name: 'api-origin-meta',
        transformIndexHtml: { order: 'pre', handler: html => html.replaceAll('%VITE_API_URL%', env.VITE_API_URL ?? '') }
      }
    ],
    server: {
      port: 3000,
      proxy: {
        '/api': {
          target: 'http://localhost:3001',
          changeOrigin: true
        }
      }
    }
  };
})
