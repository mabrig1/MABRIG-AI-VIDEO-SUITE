import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  root: 'src',
  base: './',
  plugins: [react()],
  resolve: { alias: { '@engine': path.resolve(__dirname, 'engine') } },
  server: { port: 5173, strictPort: true, fs: { allow: [path.resolve(__dirname)] } },
  build: { outDir: path.resolve(__dirname, 'dist'), emptyOutDir: true },
});
