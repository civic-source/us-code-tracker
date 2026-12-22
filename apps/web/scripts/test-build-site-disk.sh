#!/bin/sh
# Runs only invented shell stand-ins, never Astro or Pagefind.
set -eu
subject=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)/build-site.sh
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/bin"
cat > "$tmp/bin/df" <<'FAKE'
#!/bin/sh
[ "$#" -eq 2 ] && [ "$1" = -Pk ] && [ "$2" = . ] || exit 23
case "$DF_CASE" in
  absent) printf 'header only\n'; exit 0 ;;
  error) printf '/private/mount-sensitive\n' >&2; exit 1 ;;
  junk) printf 'header\n/private/device-sensitive 1024 12 10 1%% /private/mount-sensitive\nextra\n'; exit 0 ;;
  zero) width=0 ;;
  *) width=123 ;;
esac
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/private/device-sensitive 1024 12 %s 1%% /private/mount-sensitive\n' "$width"
FAKE
printf '%s\n' '#!/bin/sh' 'printf "%s\n" astro >> "$COMMAND_LOG"' 'exit "$ASTRO_EXIT"' > "$tmp/bin/astro"
printf '%s\n' '#!/bin/sh' 'printf "%s\n" pagefind >> "$COMMAND_LOG"' 'exit "$PAGEFIND_EXIT"' > "$tmp/bin/pagefind"
chmod 700 "$tmp/bin/"*
export COMMAND_LOG="$tmp/commands"
export PATH="$tmp/bin:$PATH"
# Nonexistent temp dir forces measurement fallback without affecting command status.
export RUNNER_TEMP="$tmp/unavailable"
check() {
  : > "$COMMAND_LOG"
  status=0
  GITHUB_ACTIONS="$1" DF_CASE="$2" ASTRO_EXIT="$3" PAGEFIND_EXIT="$4" \
    sh "$subject" >"$tmp/stdout" 2>"$tmp/stderr" || status=$?
  [ "$status" = "$5" ]
  [ ! -s "$tmp/stdout" ]
  if grep -Fq "private/" "$tmp/stderr"; then return 1; fi
  [ "$(grep -c 'workspace_available_bytes=' "$tmp/stderr" || :)" = "$6" ]
  if [ "$3" -ne 0 ]; then
    [ "$(cat "$COMMAND_LOG")" = astro ]
  else
    [ "$(cat "$COMMAND_LOG")" = "$(printf 'astro\npagefind')" ]
  fi
}
check true normal 0 0 0 3
grep -Fxq '[site-build] stage=astro outcome=started workspace_available_bytes=125952' "$tmp/stderr"
grep -Fxq '[site-build] stage=astro outcome=success workspace_available_bytes=125952' "$tmp/stderr"
grep -Fxq '[site-build] stage=pagefind outcome=success workspace_available_bytes=125952' "$tmp/stderr"
check true zero 29 0 29 2
grep -Fxq '[site-build] stage=astro outcome=failure workspace_available_bytes=0' "$tmp/stderr"
check true normal 0 39 39 3
grep -Fxq '[site-build] stage=pagefind outcome=failure workspace_available_bytes=125952' "$tmp/stderr"
check true absent 0 0 0 0
check true error 0 0 0 0
check true junk 0 0 0 0
check false normal 0 0 0 0

printf 'Passed 7 invented workspace-disk scenarios\n'
