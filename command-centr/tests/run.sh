#!/bin/sh
# Runs the Command Centr tests: sh command-centr/tests/run.sh [file ...]
# They cover the modules that need no Herdr: register.js, scope.js, evidence.js, actions.js, seen.js and talk.js,
# and the decision skill's command, skill/decision.mjs.
cd "$(dirname "$0")" || exit 1
[ $# -gt 0 ] || set -- ./*.test.mjs
exec node --test "$@"
