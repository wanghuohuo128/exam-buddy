import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

/**
 * ESLint 扁平配置（ESLint 9）。
 * - 只启用「高信噪比」规则：未使用变量、可疑写法、Hooks 规则。
 * - react-hooks 只取 rules-of-hooks + exhaustive-deps：
 *   v7 的 recommended-latest 还带 react-compiler 系列规则（purity / immutability …），
 *   本项目是 React 18 + 手写 memo，开全集会产生大量噪音。
 */
export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'logs/**',
      'coverage/**',
      // 手写 Service Worker 跑在 worker 全局作用域下，不套浏览器/模块规则
      'public/sw.js',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',

      // 生产代码不允许 console.log；warn/error 放行（约定见 lib/copy-guard.ts）
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      // 领域层大量 `catch { /* 静默降级 */ }` 是有意为之
      'no-empty': ['error', { allowEmptyCatch: true }],
      eqeqeq: ['error', 'smart'],
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    files: ['tests/**/*.ts', 'scripts/**/*.{mjs,js}'],
    rules: {
      'no-console': 'off',
    },
  },
);
