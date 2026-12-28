#!/bin/bash
# SILLAGE の台を動かす。このファイルをダブルクリックするだけ。
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  node が入っていません。"
  echo "  https://nodejs.org を開いて、左側の大きいボタンから入れてください。"
  echo "  入れ終わったら、このファイルをもう一度ダブルクリックしてください。"
  echo ""
  read -r -p "  Enter で閉じます "
  exit 1
fi

node server.js
echo ""
read -r -p "  Enter で閉じます "
