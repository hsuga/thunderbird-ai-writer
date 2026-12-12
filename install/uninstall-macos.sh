#!/usr/bin/env bash
set -euo pipefail

HOST_NAME="com.tb_local_ai_writer.host"
MANIFEST_PATHS=(
  "$HOME/Library/Mozilla/NativeMessagingHosts/$HOST_NAME.json"
  "$HOME/Library/Application Support/Mozilla/NativeMessagingHosts/$HOST_NAME.json"
)

for manifest_path in "${MANIFEST_PATHS[@]}"; do
  if [ -f "$manifest_path" ]; then
    rm -f "$manifest_path"
    echo "マニフェストを削除しました: $manifest_path"
  fi
done

echo "アンインストールが完了しました。"
