import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const { CREWDESK_API_TARGET } = loadEnv(mode, '.', 'CREWDESK_')
  const target = CREWDESK_API_TARGET || 'http://localhost:8080'
  const proxy = { '/api': target, '/socket.io': { target, ws: true } }

  return {
    plugins: [react(), tailwindcss()],
    server: { proxy },
    preview: { proxy },
  }
})
