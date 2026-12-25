#!/usr/bin/env bash
set -euo pipefail

echo "== npm ci =="
npm ci

echo "== format:check =="
npm run format:check

echo "== typecheck =="
npm run typecheck

echo "== lint =="
npm run lint

echo "== test:coverage =="
npm run test:coverage

echo "== build =="
npm run build

echo "quality gates passed"
