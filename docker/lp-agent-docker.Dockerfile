# lp-agent-docker — the per-project isolation box image (migration 0054 feature).
#
# One image, baked once per fleet machine, reused by every isolated project. It holds
# everything a provider CLI / terminal / VS Code needs so cold-start is fast and the
# container only ever sees the single project mounted at /workspace.
#
# Build (per machine — pin the box user's uid/gid to the host user so --user lines up
# with the Linuxbrew volume owner and /workspace writes land as the host uid):
#   docker build -t lp-agent-docker:latest \
#     --build-arg HOST_UID=$(id -u) --build-arg HOST_GID=$(id -g) \
#     -f docker/lp-agent-docker.Dockerfile .
#
# The launched provider command strings are UNCHANGED from the host (invariant #2/#4):
# agent.ts uses `~/.local/bin/claude`, `/opt/homebrew/bin/codex`, `/opt/homebrew/bin/gemini`;
# terminal-server uses `"$HOME/.local/bin/claude"`, bare `codex`, bare `gemini`. The
# COMPAT SYMLINKS below make all of those resolve inside the box, so no command-string
# divergence is needed.

FROM node:20-bookworm

ARG HOST_UID=1000
ARG HOST_GID=1000

# ── System packages: build toolchain, git, tmux, python, common native libs ──
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential git tmux curl ca-certificates procps sudo \
      python3 python3-pip python3-venv \
      ffmpeg imagemagick libpq-dev \
    && rm -rf /var/lib/apt/lists/*

# ── Non-root box user, uid/gid pinned to the host (see build note) ──
RUN groupadd -g ${HOST_GID} box 2>/dev/null || true \
    && useradd -m -u ${HOST_UID} -g ${HOST_GID} -s /bin/bash box 2>/dev/null || true \
    && mkdir -p /home/box/.local/bin /opt/homebrew/bin /workspace \
    && chown -R ${HOST_UID}:${HOST_GID} /home/box /workspace /opt/homebrew

# ── code-server: the ONLY in-container web app (VS Code surface, invariant #1) ──
RUN curl -fsSL https://code-server.dev/install.sh | sh

# ── Provider CLIs, installed onto PATH (bare `codex`/`gemini`/`claude` all work) ──
# Claude Code + Codex are distributed via npm; Gemini CLI likewise. Pin-free here so a
# scheduled image rebuild picks up updates (see §7 note on CLI version churn).
RUN npm install -g @anthropic-ai/claude-code @openai/codex @google/gemini-cli \
    && npm cache verify || true

# ── COMPAT SYMLINKS — make the host launch strings resolve in-box (load-bearing) ──
#   ~/.local/bin/claude  and  $HOME/.local/bin/claude   → the claude binary
#   /opt/homebrew/bin/codex  and bare `codex`           → the codex binary
#   /opt/homebrew/bin/gemini and bare `gemini`          → the gemini binary
RUN set -eux; \
    CLAUDE="$(command -v claude || true)"; \
    CODEX="$(command -v codex || true)"; \
    GEMINI="$(command -v gemini || true)"; \
    [ -n "$CLAUDE" ] && ln -sf "$CLAUDE" /home/box/.local/bin/claude || true; \
    [ -n "$CODEX" ]  && ln -sf "$CODEX"  /opt/homebrew/bin/codex      || true; \
    [ -n "$GEMINI" ] && ln -sf "$GEMINI" /opt/homebrew/bin/gemini     || true; \
    chown -h ${HOST_UID}:${HOST_GID} /home/box/.local/bin/claude /opt/homebrew/bin/codex /opt/homebrew/bin/gemini || true

# ── Linuxbrew (the one baked userspace package manager — `userspace` mode) ──
# Installed under /home/box/.linuxbrew and owned by the box user, so `brew install`
# works WITHOUT root and a per-project named volume mounted here persists installs
# across stop/rm (invariant #9). On first run Docker seeds the empty volume from this
# image content, preserving the box-user ownership so writes succeed.
USER box
ENV HOME=/home/box
RUN /bin/bash -c 'NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"' || true
ENV PATH="/home/box/.linuxbrew/bin:/home/box/.local/bin:/opt/homebrew/bin:${PATH}"

WORKDIR /workspace
# Idle init: keep the container alive; tmux sessions + code-server start on demand via
# `docker exec` from the host terminal-server (no in-container terminal server needed).
CMD ["tail", "-f", "/dev/null"]
