import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@emperor-sim/shared': path.resolve(rootDir, 'packages/shared/src/index.ts'),
      '@emperor-sim/content': path.resolve(rootDir, 'packages/content/src/index.ts'),
      '@emperor-sim/sim-core': path.resolve(rootDir, 'packages/sim-core/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    environment: 'node',
  },
});
