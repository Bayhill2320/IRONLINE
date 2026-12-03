import { defineConfig } from 'vite';
// base './' so the build works from any folder (itch.io, Cloudflare Pages, GitHub Pages)
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 2000 } });
