import { stripTypeScriptTypes } from 'node:module';

// Type errors are covered by `tsc`. To lint the runtime code without extra parser
// dependencies, types are replaced with whitespace (which keeps line and column numbers).
const stripTypes = {
  preprocess: (code) => [{ text: stripTypeScriptTypes(code), filename: 'code.js' }],
  postprocess: (messages) => messages.flat(),
};

const globals = Object.fromEntries(
  ['Buffer', 'console', 'fetch', 'process', 'setTimeout', 'URL'].map((name) => [name, 'readonly']),
);

const rules = [
  'constructor-super',
  'for-direction',
  'no-async-promise-executor',
  'no-class-assign',
  'no-compare-neg-zero',
  'no-cond-assign',
  'no-const-assign',
  'no-constant-binary-expression',
  'no-constant-condition',
  'no-control-regex',
  'no-debugger',
  'no-dupe-args',
  'no-dupe-class-members',
  'no-dupe-else-if',
  'no-dupe-keys',
  'no-duplicate-case',
  'no-empty',
  'no-empty-pattern',
  'no-eval',
  'no-ex-assign',
  'no-fallthrough',
  'no-func-assign',
  'no-implied-eval',
  'no-import-assign',
  'no-loss-of-precision',
  'no-new-func',
  'no-prototype-builtins',
  'no-redeclare',
  'no-self-assign',
  'no-shadow-restricted-names',
  'no-sparse-arrays',
  'no-this-before-super',
  'no-undef',
  'no-unreachable',
  'no-unsafe-finally',
  'no-unsafe-negation',
  'no-unsafe-optional-chaining',
  'no-unused-labels',
  'no-useless-catch',
  'no-useless-escape',
  'no-var',
  'prefer-const',
  'require-yield',
  'use-isnan',
  'valid-typeof',
  'eqeqeq',
];

export default [
  { ignores: ['node_modules/', 'data/'] },
  { files: ['**/*.ts'], processor: stripTypes },
  {
    files: ['**/*.js', '**/*.ts'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals },
    rules: Object.fromEntries(rules.map((rule) => [rule, 'error'])),
  },
];
