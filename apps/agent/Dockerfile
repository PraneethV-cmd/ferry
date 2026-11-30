FROM oven/bun:1.4 AS workspace
WORKDIR /app
COPY . .
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile
RUN cd apps/guest && bun run build

FROM oven/bun:1.4-slim AS vm-image
ARG FIRECRACKER_VERSION=v1.10.1
ARG CI_ASSETS=https://s3.amazonaws.com/spec.ccfc.min/firecracker-ci/v1.10
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl e2fsprogs \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /assets
RUN arch="$(uname -m)" \
  && curl -fsSL "https://github.com/firecracker-microvm/firecracker/releases/download/${FIRECRACKER_VERSION}/firecracker-${FIRECRACKER_VERSION}-${arch}.tgz" | tar -xz \
  && mv "release-${FIRECRACKER_VERSION}-${arch}/firecracker-${FIRECRACKER_VERSION}-${arch}" firecracker \
  && rm -rf release-* \
  && curl -fsSL -o vmlinux "${CI_ASSETS}/${arch}/vmlinux-6.1.102" \
  && curl -fsSL -o rootfs.ext4 "${CI_ASSETS}/${arch}/ubuntu-22.04.ext4"
COPY --from=workspace /app/apps/guest/dist /guest
COPY apps/guest/ferry-guest.service apps/guest/rootfs.debugfs /guest/
RUN truncate -s +512M rootfs.ext4 \
  && (e2fsck -fy rootfs.ext4 || [ $? -le 1 ]) \
  && resize2fs rootfs.ext4 \
  && debugfs -w -f /guest/rootfs.debugfs rootfs.ext4 \
  && debugfs -R "stat /opt/ferry/agent" rootfs.ext4 | grep -q "Mode:  0755"

FROM oven/bun:1.4-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends iproute2 iptables procps socat \
  && rm -rf /var/lib/apt/lists/*
COPY --from=workspace /app /app
COPY --from=vm-image /assets /var/lib/ferry/assets
ENV NODE_ENV=production FERRY_ASSETS_DIR=/var/lib/ferry/assets FERRY_RUN_DIR=/var/lib/ferry/run
WORKDIR /app/apps/agent
CMD ["bun", "src/index.ts"]
