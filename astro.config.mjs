import vercel from '@astrojs/vercel';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'server',
  adapter: vercel({ maxDuration: 60 }),
  server: {
    host: 'localhost',
    port: 4000,
    open: false,
  },
  security: {
    checkOrigin: true,
  },
  vite: {
    server: {
      strictPort: true,
    },
  },
});
