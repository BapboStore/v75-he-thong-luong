// Tailwind cho site Đảng bộ: cùng token với web lương (components/ui dùng
// chung), quét thêm src-dangbo/ và src-dangbo/index.html. Màu chủ đạo đặt ở
// src-dangbo/index.css (đỏ cờ #B91C1C, vàng đồng #D97706, nền #F8FAFC).
import base from './tailwind.config.js'

/** @type {import('tailwindcss').Config} */
export default {
  ...base,
  content: [
    './src-dangbo/index.html',
    './src-dangbo/**/*.{ts,tsx}',
    './src/components/ui/**/*.{ts,tsx}',
    './src/components/AppSwitcher.tsx',
  ],
  theme: {
    ...base.theme,
    extend: {
      ...base.theme.extend,
      colors: {
        ...base.theme.extend.colors,
        party: { red: '#B91C1C', 'red-dark': '#7F1D1D', gold: '#D97706', 'gold-light': '#FCD34D', bg: '#F8FAFC' },
      },
      fontFamily: { sans: ['Inter', 'Roboto', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Arial', 'sans-serif'] },
    },
  },
}
