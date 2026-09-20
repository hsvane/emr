#!/usr/bin/env node
// Placeholder for root scripts whose implementation arrives in a later stage of plan/.
// Usage: node script/stage-gate.mjs <stage> <script-name>
const [stage, name] = process.argv.slice(2);
process.stdout.write(
  `${name ?? 'this command'} is not available until Stage ${stage ?? '?'} (see plan/).\n`,
);
process.exit(0);
