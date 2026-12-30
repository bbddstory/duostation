#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
failed=0
for test in tests/browser/*.cjs; do
  case "$test" in */fixture.cjs) continue ;; esac
  echo "$test"
  node --unhandled-rejections=strict "$test" || failed=1
done
exit "$failed"
