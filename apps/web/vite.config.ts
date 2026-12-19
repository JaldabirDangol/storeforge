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
      // What the browser calls itself (cart, checkout, account, media); in production Caddy
      // routes these to the api.
      '/api/v1/store': { target: 'http://localhost:3000', changeOrigin: false },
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
