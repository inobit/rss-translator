# RSS Translator — Makefile
#
# 架构：CF Worker（纯读 + 转发 KV 成品）+ box 服务（唯一解析/翻译执行者，裸跑 Node）
#
# 服务端手动部署：
#   make build
#   将 dist-box/box-server.js 与 .env（参考 .env.example）放到目标机器同一目录，
#   node --env-file=.env box-server.js
#   进程托管自选（systemd / nohup / pm2 均可），重启即重新执行上述命令。
#
# 常用：
#   make build          构建 box 产物 dist-box/box-server.js（自包含单文件）
#   make run            本地运行构建产物（--env-file=.env）
#   make push-config    推送 config.yaml 到 Cloudflare RSS_CONFIG KV
#   make deploy-worker 部署 Worker（Git 集成已配置时可跳过）
#   make clean          清理构建产物

.PHONY: all build run push-config deploy-worker clean help

all: build

help: ## 显示帮助
	@echo "RSS Translator — Makefile"
	@echo ""
	@echo "  make build          构建 box 产物 dist-box/box-server.js"
	@echo "  make run            本地运行构建产物（--env-file=.env）"
	@echo "  make push-config    推送 config.yaml 到 Cloudflare RSS_CONFIG KV"
	@echo "  make deploy-worker  部署 Worker（pnpm run deploy，亦可由 Git 集成自动部署）"
	@echo "  make clean          清理构建产物"
	@echo ""
	@echo "服务端手动部署：make build 后将 dist-box/box-server.js 与 .env"
	@echo "放到目标机器同一目录，执行 node --env-file=.env box-server.js"

build: ## 构建 box 产物（dist-box/box-server.js，自包含）
	pnpm run build:box

run: build ## 本地运行 box 服务（读取同目录 .env）
	node --env-file=.env dist-box/box-server.js

push-config: ## 推送 config.yaml 到 RSS_CONFIG KV
	pnpm run push-config

deploy-worker: ## 部署 Cloudflare Worker
	pnpm run deploy

clean: ## 清理构建产物
	rm -rf dist-box/
