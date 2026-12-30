import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'dist-command/'] },
  js.configs.recommended,
  {
    rules: { 'no-var': 'error', 'prefer-const': 'error', eqeqeq: ['error', 'always'] },
  },
  {
    files: ['popup.js', 'lib/**', 'scripts/command-deck.js'],
    languageOptions: { globals: { ...globals.browser, chrome: 'readonly' } },
  },
  {
    files: ['scripts/*.mjs', 'test/**'],
    languageOptions: { globals: globals.node },
  },
];
