# AGENTS.md

面向 AI 编码代理的常驻入口。写代码前先读 `CODING_STANDARDS.md`；设计/契约变更先读 `docs/design/sculta-connector.md` 与 `docs/api/`。

## 仓库速览

Sculta Connector 是 RAG 平台的独立 MCP 微服务，把 `sculta-server`（纯 Rust 无头 3D 建模 HTTP 服务）包装为与 OA Connector 同形态的 Streamable HTTP MCP 服务。

- 一期代码在 `src/`（Fastify + MCP SDK + core + adapters）；测试在 `tests/`。
- 一个监听：8443 `/mcp`（`aud=sculta`），同一监听提供 `/artifacts/:id` 签名下载与 `/healthz`、`/readyz`、`/metrics`。
- 一期无状态：不提供 `tx`/checkpoint/rollback；每次 MCP 调用新建会话。
- 产物落本地卷（`ARTIFACT_DIR`），按用户 `sub` 隔离、带 TTL、签名下载。
- 内部密钥、断言、下载签名永不进入日志、返回值、工具参数。
- 文档真源：`docs/design/sculta-connector.md`、`docs/api/`；编码约束：`CODING_STANDARDS.md`。

## 工作流闸门

1. **认领 issue**：确认 `assignees` 为空或仅本人，再写入并回读确认；未认领不开工。详见 `docs/agents/issue-tracker.md`。
2. **隔离分支**：禁止直接改 `main`；`git worktree add .worktrees/issue-<n> -b <feat|fix|docs|test|chore>/issue-<n>-<slug>`。
3. **读规范**：写代码前读 `CODING_STANDARDS.md`；涉及鉴权、契约、部署时读对应文档。
4. **门禁自查**：`bash scripts/ci/quality_gates.sh`；契约/工具定义变化必须更新快照与 `docs/api/`。
5. **提 PR**：标题带 issue 号，正文首行 `Closes #<n>`，写清变更范围、验证命令、回归风险；必须经评审后合并，禁止作者直接合并。详见 `docs/agents/pr-workflow.md`。

## 文档导航

| 文档                                       | 内容                                   | 何时阅读         |
| ------------------------------------------ | -------------------------------------- | ---------------- |
| `readme.md`                                | 项目门面、端口、快速开始               | 初次上手         |
| `docs/README.md`                           | 全量文档索引                           | 查找文档         |
| `docs/design/sculta-connector.md`          | 架构、模块、关键流程、决策             | 设计/实现前      |
| `docs/api/mcp-tools.md`                    | MCP 工具契约                           | 改工具/schema 前 |
| `docs/configuration.md`                    | 环境变量与启动校验                     | 新增配置/部署前  |
| `docs/deployment.md`                       | 镜像、sidecar、K8s、TLS、NetworkPolicy | 部署/发布前      |
| `docs/security.md`                         | 信任边界、威胁与控制、GPL 边界         | 安全评审时       |
| `docs/agents/local-testing-playbook.md`    | 本地开发与测试                         | 本地验证时       |
| `docs/agents/pr-workflow.md`               | Gitea PR 审查合并                      | 提 PR 前         |
| `deploy/gitops/sculta-connector/README.md` | K8s 清单、Secret、产物卷               | 部署/密钥轮换时  |

## Agent skills

### Domain docs

single-context：根 `GLOSSARY.md` + `docs/design/sculta-connector.md`。见 `docs/agents/domain.md`。

### Issue tracker

Issues 记录在自建 Gitea（`192.168.167.3/ruancuishan/sculta_connector`），使用 Gitea REST API。见 `docs/agents/issue-tracker.md`。

### Triage labels

默认五个标签：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。见 `docs/agents/triage-labels.md`。
