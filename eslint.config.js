import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// No rule here needs the types, so no project is necessary: `pnpm typecheck` checks the types.
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/test-results/**',
      // A mutation run that stops leaves its copy of the code.
      '**/.stryker-tmp/**',
      '**/reports/mutation/**',
      // Build copies: `pnpm build` writes them from the source.
      'packages/cli/assets/payload/**',
      'packages/cli/assets/analysis/**',
      'packages/cli/assets/design-review/core.js',
      'packages/cli/assets/runtime/markdown.js',
      // Files that the tests of the analysis read: each one has code to find a problem in.
      'analysis/tests/quality/fixtures/**',
      'packages/cli/tests/**/fixtures/**',
      // Pages and assets that the CLI writes, and the bundled copies of Mermaid.
      'docs/**',
      'site/examples/**',
      'site/docs/**',
      'skills/**',
      // Locked copies: the footer kit and the Scribe palette.
      'scripts/workbench-footer/**',
      'scripts/scribe-palette/build-index.mjs',
      'site/vendor/**',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        // `const { closed, ...rest }` takes a key away.
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      // Each control character in a pattern is there on purpose: the code finds one in a link, or
      // uses one as a mark in a text.
      'no-control-regex': 'off',
    },
  },
  {
    files: ['**/*.mjs', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    // It also has functions that run in the page.
    files: ['site/_src/shots.mjs'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['packages/cli/assets/**/*.js', 'site/site.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, mermaid: 'readonly' } },
  },
  {
    // The build puts these scripts into each page of a host repo, and into the examples and the docs
    // of this repo. A change of style here changes each of those pages, so the rules for style
    // are open. An empty `catch` is for a browser that blocks its storage.
    files: ['packages/cli/assets/**/*.js'],
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      '@typescript-eslint/no-unused-expressions': [
        'error',
        { allowShortCircuit: true, allowTernary: true },
      ],
      '@typescript-eslint/no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  {
    // A test reads the JSON of a page or a record, and `expect` checks its form.
    files: ['**/tests/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
)
