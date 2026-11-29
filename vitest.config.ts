import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  define: {
    __SDK_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'node',
    typecheck: {
      enabled: true,
      include: ['test/types/**/*.test-d.ts'],
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/types/**', 'src/index.ts', 'src/webhooks/index.ts'],
      reporter: ['text', 'lcov'],
      thresholds: {
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
        'src/core/**': { lines: 95, branches: 95, functions: 95, statements: 95 },
        'src/webhooks/**': { lines: 95, branches: 95, functions: 95, statements: 95 },
      },
    },
  },
});
