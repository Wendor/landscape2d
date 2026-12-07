import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    VitePWA({
      injectRegister: 'script',
      manifest: {
        name: 'Ландшафтный план 2D',
        short_name: 'План участка',
        description: 'Редактор ландшафтных планов с экспортом в PDF',
        lang: 'ru',
        display: 'standalone',
        theme_color: '#eaf0e8',
        background_color: '#eaf0e8',
        icons: [
          { src: 'icons/plan-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/plan-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        clientsClaim: true,
        globPatterns: ['**/*.{html,js,css,ttf,txt}'],
      },
    }),
  ],
  optimizeDeps: { include: ['pdf-lib', '@pdf-lib/fontkit'] },
  test: { include: ['tests/**/*.test.ts'] },
})
