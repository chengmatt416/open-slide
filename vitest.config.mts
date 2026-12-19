import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const GPU_OFF = '\0open-slide-gpu-off';

export default defineConfig({
  plugins: [
    {
      name: 'open-slide:gpu-off',
      resolveId: (id) => (id === 'virtual:open-slide/gpu' ? GPU_OFF : null),
      load: (id) => (id === GPU_OFF ? 'export const gpuRuntime = null;' : null),
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./packages/core/src/app', import.meta.url)),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'packages/**/*.test.tsx', 'worker/**/*.test.ts'],
    environment: 'node',
  },
});
