import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // O Rapier embute o WASM em base64; o aviso de tamanho padrão não se aplica.
    chunkSizeWarningLimit: 3000,
  },
});
