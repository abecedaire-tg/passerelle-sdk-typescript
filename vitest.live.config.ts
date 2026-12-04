import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// test:live lit sa configuration dans .env (PASSERELLE_API_KEY, PASSERELLE_PROD_KEY).
if (existsSync('.env')) process.loadEnvFile('.env');

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  define: {
    __SDK_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    include: ['test/live/**/*.test.ts'],
    environment: 'node',
    testTimeout: 90_000,
    hookTimeout: 90_000,
    // Les fichiers s'exécutent l'un après l'autre : l'API limite le débit par route.
    fileParallelism: false,
  },
});
