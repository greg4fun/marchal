#!/usr/bin/env bash
#
# marshal-board-agent.sh — sample wrapper
#
# Launch an interactive board-agent CLI session with the agent's persona
# (role + personality + guardrails) injected via the appropriate mechanism
# for each provider:
#
#   claude -> --append-system-prompt '<persona>'
#   codex  -> AGENTS.md in a per-agent workdir, then cd + exec codex
#   gemini -> Antigravity CLI (agy) when installed, else classic gemini-cli;
#             persona via -i '<persona>' (--prompt-interactive) either way
#   other  -> exec the CLI bare (persona not injected; add a branch here)
#
# Usage:
#   marshal-board-agent.sh --agent-id <id> [--auto-write 0|1]
#
# Requires LAUNCHPAD_URL and LAUNCHPAD_TOKEN in the environment. If they
# aren't already set, the script sources ~/.config/launchpad/env (the same
# env file the fleet agent script uses) to pick them up.
# Requires jq + curl on PATH.
#
# This is a sample. Wire it into apps/web/src/components/Board/BoardPage.tsx
# by replacing the per-provider flag logic with a single call like:
#   marshal-board-agent.sh --agent-id <agent.id> --auto-write <0|1>

set -uo pipefail

die() { echo "$@" >&2; exit "${2:-2}"; }

# ─── args ──────────────────────────────────────────────────────────────────
AGENT_ID=""
AUTO_WRITE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --agent-id)   AGENT_ID="$2";   shift 2 ;;
    --auto-write) AUTO_WRITE="$2"; shift 2 ;;
    -h|--help)    sed -n '2,20p' "$0"; exit 0 ;;
    *) die "unknown arg: $1" ;;
  esac
done

if [[ -z "$AGENT_ID" ]]; then die "missing --agent-id"; fi

# Load LAUNCHPAD_URL / LAUNCHPAD_TOKEN from the fleet env file if they aren't
# already in the inherited environment (the terminal-server launchd job does
# not source it, and neither does an interactive shell by default).
ENV_FILE="$HOME/.config/launchpad/env"
if [[ -z "${LAUNCHPAD_URL:-}" || -z "${LAUNCHPAD_TOKEN:-}" ]] && [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

if [[ -z "${LAUNCHPAD_URL:-}"   ]]; then die "LAUNCHPAD_URL not set (checked env and $ENV_FILE)";   fi
if [[ -z "${LAUNCHPAD_TOKEN:-}" ]]; then die "LAUNCHPAD_TOKEN not set (checked env and $ENV_FILE)"; fi
command -v jq   >/dev/null || die "jq required"
command -v curl >/dev/null || die "curl required"

# ─── fetch agent ───────────────────────────────────────────────────────────
agent_json=$(curl -fsS -H "Authorization: Bearer $LAUNCHPAD_TOKEN" \
  "$LAUNCHPAD_URL/api/board/agents" \
  | jq --arg id "$AGENT_ID" '.[] | select(.id == $id)')

if [[ -z "$agent_json" ]]; then die "agent $AGENT_ID not found" 1; fi

provider=$(jq -r    '.provider    // "claude"' <<<"$agent_json")
cli_cmd=$(jq -r     '.cli_command // ""'       <<<"$agent_json")
model=$(jq -r       '.model       // ""'       <<<"$agent_json")
role=$(jq -r        '.role        // ""'       <<<"$agent_json")
personality=$(jq -r '.personality // ""'       <<<"$agent_json")
guardrails=$(jq -r  '.guardrails  // ""'       <<<"$agent_json")
name=$(jq -r        '.name        // "agent"'  <<<"$agent_json")

# ─── default CLI per provider ──────────────────────────────────────────────
if [[ -z "$cli_cmd" ]]; then
  case "$provider" in
    claude) cli_cmd="$HOME/.local/bin/claude" ;;
    codex)  cli_cmd="/opt/homebrew/bin/codex" ;;
    gemini)
      # Prefer Antigravity CLI (agy, gemini-cli's successor) when installed;
      # fall back to classic gemini-cli otherwise.
      if [[ -x "$HOME/.local/bin/agy" ]]; then
        cli_cmd="$HOME/.local/bin/agy"
      elif command -v agy >/dev/null 2>&1; then
        cli_cmd="$(command -v agy)"
      else
        cli_cmd="/opt/homebrew/bin/gemini"
      fi
      ;;
    *)      cli_cmd="$provider" ;;
  esac
fi
# tilde-expand if the configured value starts with ~/
if [[ "$cli_cmd" == "~/"* ]]; then cli_cmd="${HOME}/${cli_cmd#~/}"; fi

# split cli_cmd on whitespace so things like "ollama run" work
read -ra CLI_PARTS <<<"$cli_cmd"

# ─── build persona text ────────────────────────────────────────────────────
persona=""
if [[ -n "$role"        ]]; then persona+="# Your Role"$'\n'"You are acting as: $role"$'\n\n'; fi
if [[ -n "$personality" ]]; then persona+="# Expertise & Approach"$'\n'"$personality"$'\n\n'; fi
if [[ -n "$guardrails"  ]]; then persona+="# Your Guardrails"$'\n'"You MUST follow these rules:"$'\n'"$guardrails"$'\n\n'; fi

echo "[marshal-board-agent] provider=$provider name=$name persona_chars=${#persona}" >&2

# ─── dispatch ──────────────────────────────────────────────────────────────
case "$provider" in
  claude)
    args=()
    if [[ -n "$model"    ]]; then args+=( --model "$model" ); fi
    # mirrors BoardPage behavior: skip permissions unless agent runs in auto_write mode
    if [[ "$AUTO_WRITE" != "1" ]]; then args+=( --dangerously-skip-permissions ); fi
    if [[ -n "$persona"  ]]; then args+=( --append-system-prompt "$persona" ); fi
    exec "${CLI_PARTS[@]}" "${args[@]}"
    ;;

  codex)
    # codex has no --system-prompt flag, but reads AGENTS.md from cwd as
    # durable project-level instructions. Give each agent its own workdir.
    workdir="${TMPDIR:-/tmp}/lp-board-${AGENT_ID:0:12}"
    mkdir -p "$workdir"
    if [[ -n "$persona" ]]; then
      printf '%s' "$persona" > "$workdir/AGENTS.md"
    else
      rm -f "$workdir/AGENTS.md"
    fi
    cd "$workdir"
    exec "${CLI_PARTS[@]}"
    ;;

  gemini)
    args=()
    if [[ "$(basename "${CLI_PARTS[0]}")" == "agy" ]]; then
      # Google Antigravity CLI (`agy`), gemini-cli's successor. Verified flags
      # (agy v1.0.14): --dangerously-skip-permissions (auto-approve tool
      # calls), -i/--prompt-interactive (run persona prompt then stay
      # interactive), --model. agy has NO --skip-trust/--yolo; trust is
      # managed via ~/.gemini/trustedFolders.json. Auth/config live in ~/.gemini.
      if [[ -n "$model" ]]; then args+=( --model "$model" ); fi
      if [[ "$AUTO_WRITE" != "1" ]]; then args+=( --dangerously-skip-permissions ); fi
    else
      # Classic gemini-cli fallback (agy not installed).
      # --skip-trust: pre-trust the current workspace so Gemini doesn't block
      # on the interactive trust-folder prompt (board sessions are unattended).
      args=( --skip-trust )
    fi
    # -i / --prompt-interactive: run the prompt, then stay interactive
    if [[ -n "$persona" ]]; then args+=( -i "$persona" ); fi
    exec "${CLI_PARTS[@]}" "${args[@]}"
    ;;

  *)
    # No persona injection path defined for this provider yet — launch bare.
    exec "${CLI_PARTS[@]}"
    ;;
esac
