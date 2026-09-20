import globals from 'globals';

import { base } from './index.js';

/** Configuration for Node packages (API, worker, config, db, ...). */
export const node = [
  ...base,
  {
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // CLI entry points are allowed to print to stdout.
    files: ['**/bin/**', '**/cli.ts', '**/cli.js', 'script/**'],
    rules: { 'no-console': 'off' },
  },
];

export default node;
