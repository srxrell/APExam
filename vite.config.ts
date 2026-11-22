import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 8100,
    host: true,
    proxy: {
      '/apu-open-ws': {
        target: 'https://s3-ap-southeast-1.amazonaws.com/open-ws',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/apu-open-ws/, ''),
      },
    },
  },
  build: {
    target: 'esnext',
    outDir: 'dist',
  },
  optimizeDeps: {
    esbuildOptions: {
      target: 'esnext',
    },
  },
});
