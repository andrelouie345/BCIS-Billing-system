import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@bcis/shared': resolve(__dirname, './packages/shared/src/index.ts'),
      '@bcis/domain': resolve(__dirname, './packages/domain/src/index.ts'),
      '@bcis/database': resolve(__dirname, './database/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['packages/**/*.test.ts', 'tests/**/*.test.ts', 'apps/**/*.test.ts'],
  },
});
