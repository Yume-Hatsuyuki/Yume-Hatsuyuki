#!/usr/bin/env bash
set -euo pipefail

# Workers Builds runs without root. Prepare Chrome and its libraries in a temporary directory.
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"/{browser,apt/lists/partial,apt/cache/archives/partial,apt/conf,debs,sys,font-cache}

export PLAYWRIGHT_BROWSERS_PATH="$work/browser"
npx --yes playwright install --no-shell chromium
chrome=$(find "$PLAYWRIGHT_BROWSERS_PATH" -type f -name chrome -print -quit)
if [[ -z "$chrome" || ! -x "$chrome" ]]; then
  echo 'Cloudflare 构建：未找到 Chromium 可执行文件。' >&2
  exit 1
fi

# Let the installed Playwright version discover its dependencies using the runner's signed APT sources.
export APT_CONFIG="$work/apt.conf"
cat > "$APT_CONFIG" <<CONFIG
Dir::State::lists "$work/apt/lists";
Dir::Cache "$work/apt/cache";
Dir::Etc::parts "$work/apt/conf";
Debug::NoLocking "true";
CONFIG
apt-get update -qq
status=0
report=$(LC_ALL=C npx --yes playwright install-deps --dry-run chromium 2>&1) || status=$?
packages=()
if [[ "$status" == 1 ]]; then
  count=$(sed -nE 's/^Missing system dependencies \(([0-9]+)\):$/\1/p' <<< "$report")
  mapfile -t packages < <(awk '
    /^Missing system dependencies \([0-9]+\):$/ { active=1; next }
    active && /^[[:blank:]]+[a-z0-9][-a-z0-9+.:]*[[:blank:]]*$/ { print $1; next }
    active { exit }
  ' <<< "$report")
  if [[ ! "$count" =~ ^[0-9]+$ || "$count" != "${#packages[@]}" ]]; then
    printf '%s\n' "$report" >&2
    exit 1
  fi
elif [[ "$status" != 0 ]] || ! grep -Fq 'All system dependencies are installed.' <<< "$report"; then
  printf '%s\n' "$report" >&2
  exit 1
fi
# Noto CJK is a website snapshot requirement, not a Chromium dependency.
plan=$(LC_ALL=C apt-get -s --no-install-recommends install "${packages[@]}" fonts-noto-cjk)
# Download new packages only; never replace the runner's installed system libraries.
mapfile -t missing < <(awk '/^Inst / && $3 !~ /^\[/ && $2 !~ /^(libc6|libc-bin)(:.*)?$/ {print $2}' <<< "$plan")
if ((${#missing[@]})); then
  echo "Cloudflare 构建：准备 ${#missing[@]} 个用户态软件包。"
  (cd "$work/debs"; apt-get download "${missing[@]}")
  for deb in "$work/debs/"*.deb; do dpkg-deb -x "$deb" "$work/sys"; done
fi

# Keep these libraries and font settings local to the screenshot browser.
libdir="$work/sys/usr/lib/x86_64-linux-gnu:$work/sys/lib/x86_64-linux-gnu"
export FONTCONFIG_FILE="$work/fonts.conf"
cat > "$FONTCONFIG_FILE" <<CONFIG
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <dir>$work/sys/usr/share/fonts</dir>
  <cachedir>$work/font-cache</cachedir>
</fontconfig>
CONFIG

libraries=$(LD_LIBRARY_PATH="$libdir${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ldd "$chrome")
if grep -q 'not found' <<< "$libraries"; then
  echo 'Cloudflare 构建：Chromium 仍缺少系统库：' >&2
  grep 'not found' <<< "$libraries" >&2
  exit 1
fi

# Only the Cloudflare build container uses this launcher; local builds keep the normal browser.
cat > "$work/launch-chrome" <<LAUNCH
#!/usr/bin/env bash
export LD_LIBRARY_PATH="$libdir\${LD_LIBRARY_PATH:+:\$LD_LIBRARY_PATH}"
exec "$chrome" "\$@"
LAUNCH
chmod +x "$work/launch-chrome"

probe=(--headless --disable-gpu --disable-dev-shm-usage --no-first-run "--user-data-dir=$work/probe" --dump-dom about:blank)
if ! timeout 30s "$work/launch-chrome" "${probe[@]}" > /dev/null 2> "$work/browser.log"; then
  if [[ "${WORKERS_CI:-}" == 1 ]] && grep -Eqi 'no usable sandbox|setuid sandbox|failed to move to new namespace|running as root without --no-sandbox' "$work/browser.log"; then
    # Workers Builds is already an isolated CI environment; this flag is never used for local browsing.
    sed -i 's/"\$@"/--no-sandbox "$@"/' "$work/launch-chrome"
    timeout 30s "$work/launch-chrome" "${probe[@]}" > /dev/null
  else
    cat "$work/browser.log" >&2
    exit 1
  fi
fi

CHROME_PATH="$work/launch-chrome" npm run build
