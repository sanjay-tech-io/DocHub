import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Read the repository's single .env. Only VITE_* variables reach the browser.
  envDir: '..',
  server: { port: 5173, strictPort: true },
});
