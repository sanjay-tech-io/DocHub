import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Read the repository's single .env. Only VITE_* variables reach the browser.
  envDir: '..',
  server: {
    port: 5173,
    strictPort: true,
    // Admin calls use this site's own address, as they do on Vercel (see vercel.json), so the
    // session cookie is first-party. Locally the dev server forwards them to the API.
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
