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
#!/usr/bin/env bash
exec "$NODE_PATH" "$HOST_SCRIPT" "\$@"
EOF
chmod +x "$LAUNCHER_PATH"
chmod +x "$HOST_SCRIPT"

MANIFEST_DIR="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
mkdir -p "$MANIFEST_DIR"
MANIFEST_PATH="$MANIFEST_DIR/$HOST_NAME.json"

cat > "$MANIFEST_PATH" <<EOF
{
  "name": "$HOST_NAME",
  "description": "Thunderbird Local AI Writer Native Messaging Host (Codex / Claude / Antigravity)",
  "path": "$LAUNCHER_PATH",
  "type": "stdio",
  "allowed_extensions": [
    "$EXTENSION_ID"
  ]
}
EOF

echo "============================================================"
echo "Thunderbird Local AI Writer Native Host を登録しました。"
echo "  Node.js   : $NODE_PATH"
echo "  Launcher  : $LAUNCHER_PATH"
echo "  Manifest  : $MANIFEST_PATH"
echo "============================================================"
