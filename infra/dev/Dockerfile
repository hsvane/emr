# infra/dev/Dockerfile — development container for machines without Node (script/dev.sh).
#
# The repository is bind-mounted at /workspace and the usual tooling runs inside:
# ./script/reconfigure.sh, ./script/service.sh, pnpm test… Node version from .nvmrc (24).
FROM node:24

ENV DEBIAN_FRONTEND=noninteractive
# socat publishes the panel: Vite listens on 127.0.0.1 only (apps/adminpanel/vite.config.ts),
# which Docker's port publishing cannot reach. mariadb-client is for `pnpm db:*` debugging.
RUN apt-get update \
  && apt-get install -y --no-install-recommends socat mariadb-client \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable

COPY entrypoint.sh /usr/local/bin/emr-dev-entrypoint
RUN chmod 755 /usr/local/bin/emr-dev-entrypoint
WORKDIR /workspace
ENTRYPOINT ["/usr/local/bin/emr-dev-entrypoint"]
