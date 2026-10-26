import { defineConfig } from 'vite';

// BASE_PATH lets the same build run at a domain root ("/") or a sub-path such as
// GitHub Pages ("/fox-fighters/").  Example: BASE_PATH=/fox-fighters/ npm run build
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    assetsInlineLimit: 0,
  },
  server: { host: true },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    environment: 'node',
  },
} as any);
