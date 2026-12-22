import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const PRELOADED_FONTS = ['fraunces-latin-wght-normal', 'manrope-latin-wght-normal'];

/**
 * Preloads the two Latin fonts in the built page, under the same hashed names the CSS asks for.
 * The build fails if a file is renamed, rather than preloading nothing. (Not used by the dev server.)
 */
function preloadFonts(): Plugin {
  return {
    name: 'docstore:preload-fonts',
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        const bundle = context.bundle;
        if (!bundle) return [];
        return PRELOADED_FONTS.map((font) => {
          const file = Object.keys(bundle).find((name) => name.includes(font));
          if (!file) throw new Error(`font to preload is missing from the build: ${font}`);
          return {
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              href: `/${file}`,
              crossorigin: true,
            },
            injectTo: 'head' as const,
          };
        });
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFonts()],
  // Read the repository's single .env. Only VITE_* variables reach the browser.
  envDir: '..',
  build: {
    // Fonts stay separate files, however small, so they load only when used and preloads match.
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
  },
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
