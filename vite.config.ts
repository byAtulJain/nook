import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
    },
  },
  build: {
    outDir: 'dist/renderer',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        notch: resolve(__dirname, 'index-notch.html'),
        dashboard: resolve(__dirname, 'index-dashboard.html'),
        capture: resolve(__dirname, 'index-capture.html'),
        tutorial: resolve(__dirname, 'index-tutorial.html'),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
