#!/bin/sh
# Preserve the former foreground "astro build && pagefind --site dist" chain.
# Stage diagnostics must never change a command's status.
stage() {
  # Also isolate a signal from writing to a disconnected diagnostic pipe.
  (printf '[site-build] stage=%s outcome=%s reason=%s status=%s\n' "$1" "$2" "$3" "$4" >&2) || :
}

failed_stage() {
  # The shell does not distinguish a child signal from an explicit high exit.
  # Treat neither as proof of OOM.
  if [ "$2" -gt 128 ]; then
    stage "$1" failure signal-or-high-exit "$2"
  else
    stage "$1" failure command-exit "$2"
  fi
}

# Best-effort POSIX df available KiB; omit filesystem names, paths, and errors.
disk_usage() {
  [ "${GITHUB_ACTIONS:-}" = true ] || return 0
  disk_row=$(LC_ALL=C df -Pk . 2>/dev/null) || return 0
  disk_bytes=$(printf '%s\n' "$disk_row" | LC_ALL=C awk '
    NR == 2 && NF >= 6 && $2 ~ /^[0-9]+$/ && $3 ~ /^[0-9]+$/ && $5 ~ /^[0-9]+%$/ && $4 ~ /^[0-9]+$/ && length($4) <= 13 && $4 + 0 <= 8796093022207 {
      bytes = sprintf("%.0f", $4 * 1024)
    }
    END { if (NR != 2 || bytes == "") exit 1; print bytes }
  ' 2>/dev/null) || return 0
  (printf '[site-build] stage=%s outcome=%s workspace_available_bytes=%s\n' "$1" "$2" "$disk_bytes" >&2) || :
}

# Optional Linux GNU time. Its wait4 maximum RSS is the largest reported
# process high-water mark, not simultaneous tree or runner memory.
time_binary=/usr/bin/time

read_usage() {
  [ -f "$1" ] && [ ! -L "$1" ] || return 1
  # The extra byte makes an oversized prefix distinguishable from EOF.
  # END must follow one complete line; unterminated or extra bytes are rejected.
  # Keep LC_ALL on the parser, never the measured legal-data command.
  (head -c 97 "$1" && printf 'END\n') 2>/dev/null | LC_ALL=C awk '
    NR == 1 && /^[0-9]+[.][0-9][0-9] [0-9]+$/ && length($1) <= 13 && length($2) <= 15 {
      report = $0
    }
    NR == 2 && $0 == "END" { complete = 1 }
    END {
      if (NR != 2 || !complete || !report) exit 1
      print report
    }
  ' 2>/dev/null
}

emit_usage() {
  usage=$(read_usage "$2") || return 0
  (printf '[site-build] stage=%s elapsed_seconds=%s wait4_maxrss_kib=%s\n' \
    "$1" "${usage%% *}" "${usage#* }" >&2) || :
}

run_stage() {
  measured_stage=$1
  shift
  if [ "${GITHUB_ACTIONS:-}" != true ] || [ ! -x "$time_binary" ] || [ "$(uname -s 2>/dev/null)" != Linux ]; then
    "$@"; return $?
  fi
  # Shell functions should still run in this shell, not through GNU time.
  executable=$(command -v "$1" 2>/dev/null) || executable=''
  case "$executable" in
    */*) ;;
    *) "$@"; return $? ;;
  esac
  measurement=$(mktemp "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/site-build-time.XXXXXXXX" 2>/dev/null) || {
    "$@"; return $?
  }
  # Probe the exact invocation and output before starting the real command.
  # Discard probe data so an incomplete command cannot emit stale numbers.
  if ! "$time_binary" -q -f '%e %M' -o "$measurement" -- /bin/true >/dev/null 2>&1 \
      || ! read_usage "$measurement" >/dev/null \
      || ! ( : >"$measurement" ) 2>/dev/null; then
    rm -f -- "$measurement" 2>/dev/null || :
    "$@"; return $?
  fi
  # Keep the original command token and argv for PATH/PNPM semantics (execvp).
  "$time_binary" -q -f '%e %M' -o "$measurement" -- "$@"
  measured_status=$?
  emit_usage "$measured_stage" "$measurement"
  rm -f -- "$measurement" 2>/dev/null || :
  return "$measured_status"
}

stage astro started command-start pending
disk_usage astro started
if NODE_OPTIONS='--max-old-space-size=16384' run_stage astro astro build; then
  stage astro success command-exit 0
  disk_usage astro success
else
  status=$?
  failed_stage astro "$status"
  disk_usage astro failure
  stage pagefind skipped astro-failed not-run
  exit "$status"
fi

stage pagefind started command-start pending
if run_stage pagefind pagefind --site dist "$@"; then
  stage pagefind success command-exit 0
  disk_usage pagefind success
  exit 0
else
  status=$?
  failed_stage pagefind "$status"
  disk_usage pagefind failure
  exit "$status"
fi
