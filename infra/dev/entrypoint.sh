#!/usr/bin/env bash
# infra/dev/entrypoint.sh — prepares the development container and keeps it running.
set -euo pipefail

# node_modules are named volumes (Windows bind mounts are slow and handle pnpm's links badly);
# Docker creates them as root, the tooling runs as `node`.
find /workspace -maxdepth 3 -type d -name node_modules -prune -exec chown node:node {} + 2>/dev/null || true
mkdir -p /home/node/.local/share/pnpm && chown -R node:node /home/node/.local

# Publish the panel: Vite binds 127.0.0.1:5173, so forward the container address to it.
socat "TCP-LISTEN:5173,bind=$(hostname -i | awk '{print $1}'),fork,reuseaddr" TCP:127.0.0.1:5173 &

echo 'emr-dev: ready — ./script/dev.sh setup (first time), then ./script/dev.sh start'
exec sleep infinity
