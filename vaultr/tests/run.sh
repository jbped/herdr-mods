#!/bin/sh
# Runs the Vaultr tests: sh vaultr/tests/run.sh [file ...]
# The herdr and gpui modules are shims (register.mjs, copied from brunr/tests), so the kit and
# open-as code run under Node too.
cd "$(dirname "$0")" || exit 1
[ $# -gt 0 ] || set -- ./*.test.mjs
exec node --import ./register.mjs --test "$@"
