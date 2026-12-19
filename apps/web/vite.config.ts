import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 3001,
    // Without Caddy the browser asks this server for product images and the store logo; send
    // those to the api. The Host header is kept, which is how the api picks the store.
    proxy: {
      '/api/v1/store/media': { target: 'http://localhost:3000', changeOrigin: false },
      '/api/v1/store/logo': { target: 'http://localhost:3000', changeOrigin: false },
      // The shopper's cart is called from the browser; in production Caddy routes it.
      '/api/v1/store/cart': { target: 'http://localhost:3000', changeOrigin: false },
    },
  },
  plugins: [
    tailwindcss(),
    // Route components are code-split (lazy-loaded) by default in Start.
    tanstackStart(),
    // Must come after tanstackStart().
    viteReact(),
  ],
});
