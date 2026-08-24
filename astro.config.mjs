import node from '@astrojs/node';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'server',
  adapter: node({
    mode: 'standalone',
    bodySizeLimit: 27 * 1024 * 1024,
  }),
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
