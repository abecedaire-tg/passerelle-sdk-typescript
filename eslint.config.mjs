import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig } from 'eslint/config';
import n from 'eslint-plugin-n';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['dist/', 'coverage/', 'docs/api/', 'node_modules/'] },

  js.configs.recommended,

  // Code source et tests TypeScript : règles strictes avec typage.
  {
    files: ['src/**/*.ts', 'test/unit/**/*.ts', 'test/types/**/*.ts', 'test/live/**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      // Les nombres dans les messages (statut HTTP, tentatives) sont légitimes.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Les getters statiques `errorName` sont volontaires (voir core/error-base.ts).
      '@typescript-eslint/class-literal-property-style': 'off',
    },
  },

  // Code publié : rien de postérieur à Node 14.18 (doublon volontaire de lib ES2020 + @types/node 14).
  {
    files: ['src/**/*.ts'],
    plugins: { n },
    settings: { n: { version: '>=14.18.0' } },
    rules: {
      'n/no-unsupported-features/es-builtins': 'error',
      // Syntaxe abaissée par tsc (target ES2020) et esbuild (node14.18).
      'n/no-unsupported-features/es-syntax': 'off',
      'n/no-unsupported-features/node-builtins': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='at']",
          message: 'Array.prototype.at est absent de Node 14.18.',
        },
        {
          selector: "CallExpression[callee.property.name='replaceAll']",
          message: 'String.prototype.replaceAll est absent de Node 14.18.',
        },
        {
          selector: "CallExpression[callee.property.name='hasOwn']",
          message: 'Object.hasOwn est absent de Node 14.18.',
        },
        {
          selector:
            'NewExpression[callee.name=/^(Error|TypeError|RangeError|SyntaxError)$/][arguments.length>1]',
          message:
            'Error.cause natif est absent de Node 14.18 : passer par PasserelleError({ cause }).',
        },
      ],
    },
  },

  // Fichiers de configuration TypeScript : sans typage (hors du tsconfig principal).
  {
    files: ['*.config.ts'],
    extends: [tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
  },

  // Tests de fumée en JavaScript pur, exécutés jusqu'à Node 14.18.
  {
    files: ['test/smoke/**/*.{cjs,mjs}', '*.config.mjs'],
    languageOptions: { globals: globals.node },
  },

  prettier,
);
