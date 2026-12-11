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
    // Dev: /dangbo/ chuyển sang dev server site Đảng bộ (npm run dev:dangbo, cổng 5174)
    // → cùng origin như trên v75.io.vn, dùng chung phiên đăng nhập.
    proxy: {
      '/dangbo': { target: 'http://localhost:5174', ws: true, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    // KHÔNG bật sourcemap ở bản production: file .map lộ toàn bộ mã nguồn trên hosting.
    sourcemap: false,
  },
})
