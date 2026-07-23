import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          // React core
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          // Editor (largest chunk)
          'vendor-codemirror': [
            'codemirror',
            '@codemirror/view',
            '@codemirror/state',
            '@codemirror/lang-cpp',
            '@codemirror/lang-python',
            '@codemirror/lang-json',
            '@codemirror/lang-rust',
            '@codemirror/lang-markdown',
            '@codemirror/theme-one-dark',
            '@codemirror/autocomplete',
            '@codemirror/commands',
          ],
          // Charts
          'vendor-recharts': ['recharts'],
          // State + utils
          'vendor-utils': ['zustand', 'axios', 'clsx'],
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
      },
    },
  },
});
