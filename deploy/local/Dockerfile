# deploy/local/Dockerfile — a local replica of the production host (Virtualmin, Debian 13).
#
# Not a way to run production in Docker: it reproduces the host so a release can be rehearsed
# before `production` is pushed (script/local-release.sh, docs/runbooks/local-release.md).
# Same pieces as the host: Debian 13, Apache 2.4 from Debian with a Virtualmin-like vhost
# (AllowOverride All, +SymLinksIfOwnerMatch, docroot ~/public_html), MariaDB from Debian, the
# deploy user `rotafeliz` with nvm/Node 24, corepack pnpm and PM2 installed exactly as the
# runbook (docs/runbooks/deploy-production.md) says, reached over SSH with a key.
FROM debian:trixie

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    apache2 mariadb-server openssh-server ca-certificates curl git openssl procps tini xz-utils \
  && rm -rf /var/lib/apt/lists/*

# Apache: the modules the runbook enables, plus TLS for the local certificate.
RUN a2enmod rewrite proxy proxy_http headers ssl >/dev/null \
  && a2dissite 000-default >/dev/null \
  && mkdir -p /etc/ssl/emr-local \
  && openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
    -keyout /etc/ssl/emr-local/key.pem -out /etc/ssl/emr-local/cert.pem \
    -subj '/CN=emr.localhost' -addext 'subjectAltName=DNS:emr.localhost' 2>/dev/null
COPY vhost.conf /etc/apache2/sites-available/emr-local.conf
RUN a2ensite emr-local >/dev/null

# SSH: keys only, like the production host for the deploy user.
RUN mkdir -p /run/sshd \
  && printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' \
    > /etc/ssh/sshd_config.d/emr-local.conf

# The deploy user, as Virtualmin creates it: its own group, which Apache's user belongs to.
RUN useradd -m -s /bin/bash rotafeliz \
  && usermod -aG rotafeliz www-data \
  && chmod 750 /home/rotafeliz

USER rotafeliz
WORKDIR /home/rotafeliz
SHELL ["/bin/bash", "-c"]
# Runbook "As the deploy user": nvm, Node 24, corepack, PM2, and the nvm block at the very top of
# ~/.bashrc so non-interactive SSH sessions (the deploy) find node, pnpm and pm2.
RUN curl -fsSo- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash \
  && printf '%s\n' 'export NVM_DIR="$HOME/.nvm"' \
    '[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"' \
    'export COREPACK_ENABLE_DOWNLOAD_PROMPT=0' | cat - ~/.bashrc > ~/.bashrc.new \
  && mv ~/.bashrc.new ~/.bashrc \
  && source ~/.nvm/nvm.sh \
  && nvm install 24 && nvm alias default 24 \
  && corepack enable \
  && npm install -g pm2 \
  && mkdir -p ~/cleft-emr/{incoming,releases,env,shared/data,shared/logs} ~/.ssh \
  && chmod 750 ~/cleft-emr && chmod 700 ~/cleft-emr/env ~/cleft-emr/shared/data ~/.ssh

USER root
WORKDIR /
COPY entrypoint.sh /usr/local/bin/emr-local-entrypoint
RUN chmod 755 /usr/local/bin/emr-local-entrypoint
EXPOSE 22 8443
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/emr-local-entrypoint"]
