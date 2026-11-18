import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['mesa-icon.svg'],
      manifest: {
        name: 'Mesa Cloud · Punto de venta',
        short_name: 'Mesa',
        description: 'Punto de venta y pantalla de cocina para restaurantes',
        theme_color: '#163b32',
        background_color: '#f4f5f1',
        display: 'standalone',
        start_url: '/',
        icons: [{ src: '/mesa-icon.svg', sizes: 'any', type: 'image/svg+xml' }]
      },
      workbox: { navigateFallbackDenylist: [/^\/api\//, /^\/hubs\//] }
    })
  ],
  server: { port: 5175, strictPort: true }
})
