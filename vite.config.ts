import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
  build: {
    outDir: 'dist',
    // KHÔNG bật sourcemap ở bản production: file .map lộ toàn bộ mã nguồn trên hosting.
    sourcemap: false,
  },
})
