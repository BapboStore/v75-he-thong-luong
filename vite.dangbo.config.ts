// =====================================================================
// V75 — Cổng thông tin Đảng bộ (Module 9, GĐ0) — build riêng
//   npm run dev:dangbo     → http://localhost:5174/dangbo/
//   npm run build:dangbo   → dist-dangbo/  (deploy vào public_html/dangbo → v75.io.vn/dangbo)
// Dùng chung src/ (Supabase client, AuthContext, components/ui) qua alias @;
// trang gốc src-dangbo/index.html, file tĩnh ở dangbo/public/,
// code riêng của site Đảng bộ nằm ở src-dangbo/ (alias @dangbo).
// =====================================================================
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'

export default defineConfig({
  // Chạy dưới đường dẫn con của web lương: https://v75.io.vn/dangbo/
  base: '/dangbo/',
  root: path.resolve(__dirname, 'src-dangbo'),
  publicDir: path.resolve(__dirname, 'dangbo/public'),
  // .env đặt ở thư mục gốc dự án (chung VITE_SUPABASE_* với web lương)
  envDir: __dirname,
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@dangbo': path.resolve(__dirname, './src-dangbo'),
    },
  },
  css: {
    postcss: {
      plugins: [tailwindcss({ config: path.resolve(__dirname, 'tailwind.dangbo.config.js') }), autoprefixer()],
    },
  },
  server: { port: 5174, strictPort: true },
  preview: { port: 4174 },
  build: {
    outDir: path.resolve(__dirname, 'dist-dangbo'),
    emptyOutDir: true,
    sourcemap: false,
  },
})
