import { node } from '@mjolnir/eslint-config/node';

// Root config lints the loose files at the root (scripts, configs); each package has its own.
export default [
  ...node,
  { ignores: ['apps/**', 'packages/**', 'infra/**', 'data/**', 'logs/**', '.run/**'] },
];
