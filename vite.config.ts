import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      injectRegister: null,
      manifest: {
        name: 'Transaction Flow',
        short_name: 'Transaction Flow',
        description: 'Track income and expenses offline on this device.',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f5f7fa',
        theme_color: '#102d50',
        icons: [{ src: '/transactionflow-logo.png', sizes: '1024x1024', type: 'image/png' }],
      },
      workbox: {
        // Include lazy PDF chunks and both login themes, never account data or API responses.
        globPatterns: ['index.html', 'assets/**/*.{js,css}', 'ledger-*.png'],
        navigateFallback: '/index.html',
        navigateFallbackAllowlist: [/^\/(index\.html)?(\?.*)?$/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        // Let open tabs finish using their current build before switching versions.
        skipWaiting: false,
      },
    }),
  ],
})
