// deploy/ecosystem.config.cjs — PM2 processes on the production host (no containers, spec §8.5).
// Shipped inside every release and started by deploy/release.sh from the `current` link. The
// processes read apps/api/.env (a symlink to env/api.env, spec §5.5); nothing secret lives here.
//
// Both processes are the same bundle, one per entry point (apps/api/tsup.config.ts). They listen
// on 127.0.0.1 only; Apache proxies to them (docs/runbooks/deploy-production.md).
const path = require('node:path');

const apiDir = path.join(__dirname, '..', 'apps', 'api');

module.exports = {
  apps: [
    {
      name: 'emr-api',
      cwd: apiDir,
      script: 'dist/main.js',
      interpreter: 'node',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_memory_restart: '700M',
      min_uptime: '10s',
      kill_timeout: 15000,
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'emr-worker',
      cwd: apiDir,
      script: 'dist/worker.js',
      interpreter: 'node',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_memory_restart: '700M',
      min_uptime: '10s',
      kill_timeout: 15000,
      env: { NODE_ENV: 'production' },
    },
  ],
};
