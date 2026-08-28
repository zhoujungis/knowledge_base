import js from '@eslint/js';
import react from 'eslint-plugin-react';

const browserGlobals = {
  window: 'readonly', document: 'readonly', localStorage: 'readonly', fetch: 'readonly',
  URL: 'readonly', DOMParser: 'readonly', NodeFilter: 'readonly', Image: 'readonly',
  AbortController: 'readonly', DOMException: 'readonly', FormData: 'readonly', Blob: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  requestAnimationFrame: 'readonly', navigator: 'readonly', TextDecoder: 'readonly',
};
const workerGlobals = {
  crypto: 'readonly', btoa: 'readonly', atob: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly',
  AbortSignal: 'readonly', console: 'readonly', URL: 'readonly', Response: 'readonly', Request: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', fetch: 'readonly', process: 'readonly',
};

export default [
  { ignores: ['frontend/dist/**', 'node_modules/**', '.wrangler/**'] },
  js.configs.recommended,
  {
    files: ['worker/**/*.mjs', 'functions/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: workerGlobals },
    rules: {
      'no-unused-vars': 'warn', 'no-undef': 'error', 'no-empty': 'off',
      'no-control-regex': 'off', 'no-misleading-character-class': 'off',
      'no-irregular-whitespace': 'off', 'no-useless-escape': 'off',
    },
  },
  {
    files: ['frontend/src/**/*.{js,jsx,mjs}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } }, globals: browserGlobals },
    plugins: { react },
    settings: { react: { version: 'detect' } },
    rules: {
      'no-unused-vars': 'warn', 'no-undef': 'error', 'no-empty': 'off',
      'react/react-in-jsx-scope': 'off', 'react/jsx-uses-react': 'off', 'react/jsx-uses-vars': 'error', 'react/prop-types': 'off',
    },
  },
];
