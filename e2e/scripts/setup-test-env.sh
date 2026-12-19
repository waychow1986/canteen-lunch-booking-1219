#!/usr/bin/env bash
# 测试环境准备命令（部署声明 testEnvironmentSetupCommands）：可重复执行、只建不清。
set -euo pipefail
cd "$(dirname "$0")"
exec node setup-test-env.mjs
