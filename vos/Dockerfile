# MiniMax Code container for the VOS platform.
#
# Build context is the repository root:
#   docker build -f vos/Dockerfile -t minimax-code .
#
# The image carries two things: the built MiniMax Code CLI (dist/) and the VOS
# gateway that fronts it (vos/gateway). The gateway is the only process the
# platform talks to; it authenticates the VOS user, lists the models that
# account added in V-Scheduler, and runs headless CLI turns on that user's
# behalf.
#
# The base image is overridable so the build host can pull it from SWR instead
# of Docker Hub; build_image.sh mirrors it once and reuses it afterwards.
ARG BASE_IMAGE=node:24.22.3-bookworm-slim

# ============================================================
# Stage: build the CLI
# ============================================================
FROM ${BASE_IMAGE} AS builder

ARG NPM_REGISTRY=https://registry.npmmirror.com
ARG APT_MIRROR=mirrors.huaweicloud.com
# node-gyp downloads the Node headers before it compiles the native modules.
# The upstream host answers with kilobyte-sized chunks from the build network,
# which stalls the install for hours, so the headers come from the same mirror
# family as the npm registry.
ARG NODE_DIST_URL=https://cdn.npmmirror.com/binaries/node

ENV npm_config_registry=${NPM_REGISTRY} COREPACK_NPM_REGISTRY=${NPM_REGISTRY} npm_config_disturl=${NODE_DIST_URL}

WORKDIR /build

# pnpm is pinned to the repository's own version (packageManager in
# package.json) so the dependency tree resolves the same way on every host.
RUN corepack enable

# Build toolchain: three workspace dependencies install native code
# (better-sqlite3, node-pty) and fall back to node-gyp when no prebuilt
# binary matches the target architecture. Without gcc/make/python3 the
# install fails on the architectures that have no prebuilt binary.
RUN if [ -n "${APT_MIRROR}" ]; then \
      for source in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
        if [ -f "$source" ]; then \
          sed -i "s|deb.debian.org|${APT_MIRROR}|g; s|security.debian.org|${APT_MIRROR}|g" "$source"; \
        fi; \
      done; \
    fi \
 && apt-get update \
 && apt-get install -y --no-install-recommends build-essential python3 \
 && rm -rf /var/lib/apt/lists/*

# Manifests first: the dependency install is the slow layer, and it only
# changes when the lockfile does.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY patches/ patches/
COPY packages/ packages/
COPY third_party/ third_party/
COPY scripts/ scripts/
COPY schemas/ schemas/
COPY tsconfig*.json ./

RUN pnpm install --frozen-lockfile --registry="${NPM_REGISTRY}"

COPY . .
RUN pnpm build

# The runtime image only needs the CLI's external modules, not the whole
# development tree. A second install with the same lockfile produces exactly
# that closure; it is done here so the runtime stage never needs a compiler.
# patches/ has to travel with the manifests: the root package.json declares a
# patched dependency and pnpm reads the patch file while it installs.
FROM builder AS runtime-deps
RUN mkdir -p /deps \
 && cp package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc /deps/ \
 && cp -R packages third_party patches /deps/ \
 && cd /deps \
 && pnpm install --frozen-lockfile --prod --registry="${NPM_REGISTRY}"

# ============================================================
# Stage: runtime image
# ============================================================
FROM ${BASE_IMAGE}

ARG NPM_REGISTRY=https://registry.npmmirror.com
ARG APT_MIRROR=mirrors.huaweicloud.com

ENV NODE_ENV=production \
    DATA_ROOT=/data \
    PORT=8080 \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    MINIMAX_CLI=/app/dist/cli.js \
    NPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    COREPACK_NPM_REGISTRY=${NPM_REGISTRY}

WORKDIR /app

# git is a product requirement: the agent's workspace tools clone repositories.
# ca-certificates and curl back the gateway's own health check and the
# V-Scheduler calls it makes over the internal network.
RUN if [ -n "${APT_MIRROR}" ]; then \
      for source in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
        if [ -f "$source" ]; then \
          sed -i "s|deb.debian.org|${APT_MIRROR}|g; s|security.debian.org|${APT_MIRROR}|g" "$source"; \
        fi; \
      done; \
    fi \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates curl git jq procps ripgrep unzip tini \
 && rm -rf /var/lib/apt/lists/*

COPY --from=builder /build/dist/ /app/dist/
COPY --from=runtime-deps /deps/node_modules/ /app/node_modules/
COPY --from=runtime-deps /deps/packages/ /app/packages/
COPY --from=runtime-deps /deps/third_party/ /app/third_party/
COPY vos/ /app/vos/

RUN chmod 0755 /app/dist/cli.js

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/__mc/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--", "node", "/app/vos/gateway/server.mjs"]
