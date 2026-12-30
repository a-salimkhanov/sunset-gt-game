#!/usr/bin/env bash
# Rebuilds every car model: npm run models [-- <preview dir> [car]]
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p blend ../../public/models
blender -b --factory-startup --python-exit-code 1 --python cars.py -- "$PWD/../../public/models" "$PWD/blend" "${1:--}" "${@:2}" | { grep -E '^CAR|Error|error' || true; }
