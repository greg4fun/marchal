import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../../packages/shared'),
    },
  },
  server: {
    proxy: {
      '/api': {
        // Default: local wrangler pages dev. Override to test the UI against
        // real data, e.g. VITE_API_TARGET=https://marshal.example.com npm run dev
        target: process.env.VITE_API_TARGET || 'http://localhost:8787',
        changeOrigin: true,
        // Let the prod lp_session cookie stick to localhost when proxying to prod.
        cookieDomainRewrite: '',
        secure: false,
      },
      '/scanner': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/scanner/, ''),
      },
      '/terminal': {
        target: 'http://localhost:3002',
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/terminal/, ''),
      },
    },
  },
});
