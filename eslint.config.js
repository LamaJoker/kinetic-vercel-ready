// @ts-check
import js from '@eslint/js';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import importPlugin from 'eslint-plugin-import';
import globals from 'globals';

/** @type {import('eslint').Linter.FlatConfig[]} */
export default [
  js.configs.recommended,

  // ─── TypeScript source ───────────────────────────────────────
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        project: [
          './tsconfig.json',
          './apps/web/tsconfig.json',
          './packages/*/tsconfig.json',
          './tsconfig.edge.json',
        ],
        tsconfigRootDir: import.meta.dirname,
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        Alpine: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      import: importPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],

      // ─── Discipline d'imports (résolveur Node par défaut) ───
      'import/no-duplicates': 'error',
      'import/no-self-import': 'error',

      // ─── Complexité & taille (warnings non bloquants) ────────
      // 35 → 30 en v9.61.0 (six fonctions découpées : synchro, charge proposée, bilan
      // mensuel, semaine, rapport PDF). Bloquant en pratique (--max-warnings 0).
      // Palier suivant : 25, plan dans docs/architecture/code-quality.md.
      complexity: ['warn', 30],
      'max-depth': ['warn', 6],
      'max-params': ['warn', 7],

      // ─── Bonnes pratiques ────────────────────────────────────
      eqeqeq: ['error', 'smart'],
      'no-debugger': 'error',
      'no-throw-literal': 'error',
      'prefer-const': 'error',

      // Interdit les magic-strings kinetic: (forcer STORAGE_KEYS)
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/^kinetic:[a-z]/]',
          message:
            "Utilise STORAGE_KEYS.<KEY> depuis @kinetic/core au lieu d'une string littérale.",
        },
        {
          selector: 'TemplateLiteral > TemplateElement[value.cooked=/^kinetic:[a-z]/]',
          message:
            "Utilise STORAGE_KEYS.<KEY>(…) depuis @kinetic/core au lieu d'un template littéral.",
        },
      ],
    },
  },

  // ─── Frontières de l'architecture hexagonale (QA-12) ─────────
  // Le core est pur : ni adaptateur, ni app, ni SDK de plateforme. (Sa lib TS n'a pas
  // non plus le DOM : packages/core/tsconfig.json.)
  {
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: '@kinetic/adapters-web', message: 'Le core ne dépend d’aucun adaptateur.' },
            { name: 'idb-keyval', message: 'Stockage : passer par StoragePort (adaptateur).' },
          ],
          patterns: [
            {
              group: ['**/adapter-web/**', '**/apps/**', '@supabase/*', '@capacitor/*'],
              message: 'Le core ne dépend ni des adaptateurs, ni de l’app, ni d’un SDK.',
            },
          ],
        },
      ],
    },
  },
  // Les pages passent par getDeps() (storage, clock…) ou ids.ts (identifiants) au lieu
  // d'instancier les adaptateurs. Exceptions : auth-callback et profile (client
  // d'authentification : échange du code OAuth, déconnexion, suppression du compte).
  {
    files: ['apps/web/src/pages/**/*.ts'],
    ignores: ['apps/web/src/pages/auth-callback.page.ts', 'apps/web/src/pages/profile.page.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@kinetic/adapters-web',
              message: 'Une page passe par getDeps() (deps.ts) au lieu d’un adaptateur.',
            },
          ],
        },
      ],
    },
  },

  // ─── Fichiers de config (pas de projet TS) ───────────────────
  {
    // page-includes.ts, csp.ts… : outils de build (Node) importés par vite.config.ts ; typés via
    // les tests (tsconfig.tests.json), qui les importent.
    files: [
      '**/*.config.{js,mjs,ts}',
      'scripts/**/*.{js,mjs}',
      'tests/android/*.mjs',
      'apps/web/{page-includes,page-groups,csp,ast,storage-names}.ts',
    ],
    languageOptions: {
      globals: globals.node,
      parserOptions: { project: false },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },

  // ─── Lu par de vieux systèmes : syntaxe ES5 exigée ────────────
  {
    files: ['apps/web/public/compat.js'],
    languageOptions: {
      ecmaVersion: 5,
      sourceType: 'script',
      globals: globals.browser,
      parserOptions: { project: false },
    },
  },

  // ─── Tests ───────────────────────────────────────────────────
  {
    files: ['tests/**/*.ts'],
    languageOptions: {
      parserOptions: { project: false },
      globals: globals.browser,
    },
    rules: {
      'no-restricted-syntax': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-unsafe-function-type': 'off',
      'no-undef': 'off',
      complexity: 'off',
      'max-depth': 'off',
      'max-params': 'off',
      'import/no-duplicates': 'off',
      'import/no-self-import': 'off',
    },
  },

  // ─── Exclusions ──────────────────────────────────────────────
  {
    ignores: [
      'dist/**',
      '**/dist/**',
      'apps/web/dist-e2e-friends/**',
      '**/node_modules/**',
      'apps/web/android/**',
      'apps/web/ios/**',
      'apps/web/public/sw.js',
      'packages/adapter-web/src/supabase/database.types.ts',
      // storage-keys.ts is the definitions file — it must declare the literal strings
      'packages/core/src/constants/storage-keys.ts',
      // Points d'entrée Deno des Edge Functions (imports distants, global Deno) :
      // vérifiés par `deno check`. La logique (`_shared/`, `*/handler.ts`) est lintée.
      'supabase/functions/*/index.ts',
      'supabase/functions/_deno/**',
      'tests/coverage/**',
      'playwright-report/**',
    ],
  },
];
