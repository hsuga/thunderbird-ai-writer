#!/usr/bin/env bash
set -euo pipefail

HOST_NAME="com.tb_local_ai_writer.host"
EXTENSION_ID="local-ai-writer@hsuga.github.io"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
NATIVE_HOST_DIR="$REPO_ROOT/native-host"
HOST_SCRIPT="$NATIVE_HOST_DIR/host.mjs"

if [ ! -f "$HOST_SCRIPT" ]; then
  echo "エラー: host.mjs が見つかりません: $HOST_SCRIPT" >&2
  exit 1
fi

NODE_PATH="${1:-}"
if [ -z "$NODE_PATH" ]; then
  NODE_PATH="$(command -v node || true)"
fi

if [ -z "$NODE_PATH" ]; then
  for candidate in /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.nvm/current/bin/node"; do
    if [ -x "$candidate" ]; then
      NODE_PATH="$candidate"
      break
    fi
  done
fi

if [ -z "$NODE_PATH" ] || [ ! -x "$NODE_PATH" ]; then
  echo "エラー: Node.js が見つかりませんでした。Node.js をインストールするか引数でパスを指定してください。" >&2
  exit 1
fi

LAUNCHER_PATH="$NATIVE_HOST_DIR/host.sh"
cat > "$LAUNCHER_PATH" <<EOF
#!/bin/bash
exec "$NODE_PATH" "$HOST_SCRIPT" "\$@"
EOF
chmod +x "$LAUNCHER_PATH"
chmod +x "$HOST_SCRIPT"

MANIFEST_JSON="$("$NODE_PATH" -e '
const [name, launcherPath, extensionId] = process.argv.slice(1);
console.log(JSON.stringify({
  name,
  description: "Thunderbird Local AI Writer Native Messaging Host (Codex / Claude / Antigravity)",
  path: launcherPath,
  type: "stdio",
  allowed_extensions: [extensionId],
}, null, 2));
' "$HOST_NAME" "$LAUNCHER_PATH" "$EXTENSION_ID")"

# macOS の Thunderbird はユーザー領域の Native Messaging マニフェストを
# ~/Library/Mozilla/NativeMessagingHosts から読み込む（Firefox の Application Support 配下とは異なる）。
# 互換性のため両方に配置する。
MANIFEST_DIRS=(
  "$HOME/Library/Mozilla/NativeMessagingHosts"
  "$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
)

INSTALLED_MANIFESTS=()
for dir in "${MANIFEST_DIRS[@]}"; do
  mkdir -p "$dir"
  manifest_path="$dir/$HOST_NAME.json"
  printf '%s\n' "$MANIFEST_JSON" > "$manifest_path"
  INSTALLED_MANIFESTS+=("$manifest_path")
done

echo "============================================================"
echo "Thunderbird Local AI Writer Native Host を登録しました。"
echo "  Node.js   : $NODE_PATH"
echo "  Launcher  : $LAUNCHER_PATH"
for manifest_path in "${INSTALLED_MANIFESTS[@]}"; do
  echo "  Manifest  : $manifest_path"
done
echo "============================================================"
