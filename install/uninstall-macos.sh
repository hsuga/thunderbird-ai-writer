#!/usr/bin/env bash
set -euo pipefail

HOST_NAME="com.tb_local_ai_writer.host"
MANIFEST_PATH="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts/$HOST_NAME.json"

if [ -f "$MANIFEST_PATH" ]; then
  rm -f "$MANIFEST_PATH"
  echo "マニフェストを削除しました: $MANIFEST_PATH"
fi

echo "アンインストールが完了しました。"
