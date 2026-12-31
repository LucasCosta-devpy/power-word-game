/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Os testes simulam o jogo inteiro; alguns rodam minutos de partida.
  test: { testTimeout: 30_000 },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // O Rapier embute o WASM em base64; o aviso de tamanho padrão não se aplica.
    chunkSizeWarningLimit: 3000,
  },
});
