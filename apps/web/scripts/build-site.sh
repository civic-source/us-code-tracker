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

stage astro started command-start pending
if NODE_OPTIONS='--max-old-space-size=16384' astro build; then
  stage astro success command-exit 0
else
  status=$?
  failed_stage astro "$status"
  stage pagefind skipped astro-failed not-run
  exit "$status"
fi

stage pagefind started command-start pending
if pagefind --site dist "$@"; then
  stage pagefind success command-exit 0
  exit 0
else
  status=$?
  failed_stage pagefind "$status"
  exit "$status"
fi
