# Sculta Connector

Sculta Connector 是 RAG 平台的独立 MCP 微服务，把纯 Rust 无头 3D 建模引擎 [sculta](https://github.com/wrong-nebula/sculta) 的 `sculta-server` 包装为与 OA Connector 同形态的 Streamable HTTP MCP 服务。

> 当前状态：一期实现已落地（`src/`、`tests/`、`deploy/`、`docs/`）。

## 能力边界

- **MCP 工具（数据面）**：`eval`、`inspect`、`export`，平台侧拼为 `mcp__sculta__eval` / `mcp__sculta__inspect` / `mcp__sculta__export`。
- **一期无状态**：平台每次调用都是新会话，不提供 `tx`/checkpoint/rollback；sculta 鼓励整段脚本一次 `eval`，无状态模式可闭环。
- **产物交付**：`export` 把二进制写入 Connector 本地卷，返回带 TTL 的签名下载链接；响应不内联二进制。
- **只读规范查询**：`inspect` 只读返回 Sculta-Pipe 基础规范或 `deform/curves/uv/normals/remesh/scene/stdlib/limits` 领域规范，避免工具描述被平台截断到 512 字符后丢失语法参考。
- **非目标**：不 fork `sculta-mcp`、不做有状态 scene 池、不提供 REST 工具面、不把 sculta 逻辑写进 RAG 主仓。

## 架构

```text
┌──────────────────────── RAG 平台 ────────────────────────┐
│ orchestration ── MCP Streamable HTTP ──┐                 │
│ 产物下载代理 ──── 签名下载链接 ─────────┤                 │
└───────────────────────┬──────────────────────────────────┘
                        │ https
                        ▼
┌──────────────── sculta-connector (Node/TS + Fastify) ────┐
│ McpAdapter :8443/mcp（无状态，每请求新建 MCP 会话）      │
│            └──────────┬──────────┘                       │
│  core: EvalService / InspectService / ExportService      │
│        ArtifactService / ConcurrencyGate                 │
│        ToolContract（纯契约，无 I/O）                    │
│                       │                                  │
│              ScultaGateway（seam）                       │
│              ├─ HttpScultaGateway（生产）                │
│              └─ FakeScultaGateway（测试）                │
│                       │ localhost HTTP                   │
│                       ▼                                  │
│           sculta-server sidecar（固定版本原生二进制）    │
│           无状态 / 无 fs 访问 / 1024 语句上限 / 503 背压 │
└──────────────────────────────────────────────────────────┘
```

设计细节见 [docs/design/sculta-connector.md](docs/design/sculta-connector.md)。

## 技术基线

- Node.js 24 LTS、TypeScript strict、ESM、npm、Fastify。
- 官方 MCP TypeScript SDK、zod、jose、pino、prom-client、OpenTelemetry。
- 无 Redis/Postgres：一期单活跃副本，产物落本地卷；多副本与对象存储留待后续评估。
- vitest（契约、单元、适配器与传输测试）。
- TLS、Kubernetes、ClusterIP + NetworkPolicy，不暴露 ingress/NodePort。

## 快速开始

本地无 sidecar 时用 `SCULTA_ADAPTER=fake` 启动（内存产物存储、内置 Fake 网关）：

```powershell
npm ci
Copy-Item .env.example .env
# 编辑 .env：SCULTA_ADAPTER=fake，并替换 CHAM_RAG_INTERNAL_SECRET
npm run dev
```

接入真实 `sculta-server` 时，先启动 sidecar（默认 `127.0.0.1:8080`），再把 `SCULTA_ADAPTER=http` 并配置 `SCULTA_BASE_URL`。

常用命令：

- `npm run test` / `npm run test:coverage`：单元与集成测试；
- `npm run typecheck`、`npm run lint`、`npm run format:check`、`npm run build`；
- `bash scripts/ci/quality_gates.sh`：完整门禁。

## 端口与健康检查

| 监听     | 默认端口 | 路径                              | 说明                                                     |
| -------- | -------: | --------------------------------- | -------------------------------------------------------- |
| MCP      |     8443 | `/mcp`                            | `X-Internal-Secret` + `X-User-Assertion`（`aud=sculta`） |
| 产物下载 |     8443 | `/artifacts/:id?exp=&sig=`        | 签名 + TTL，无内部鉴权，防越权枚举                       |
| 健康     |     8443 | `/healthz`、`/readyz`、`/metrics` | 不挂业务鉴权，不返回敏感配置                             |

- `GET /healthz`：进程存活检查，不触达 sculta-server。
- `GET /readyz`：有界检查 sculta-server `/health`；不可用时返回 503。

## 配置

配置只从环境变量读取，启动时用 schema 校验，缺失必填项直接启动失败。完整清单见 [docs/configuration.md](docs/configuration.md) 与 [.env.example](.env.example)。

敏感项没有默认值：`CHAM_RAG_INTERNAL_SECRET`。

## 目录结构

```text
deploy/               # K8s 清单模板与 Secret 示例
docs/                 # 设计、API、配置、部署、安全、Agent 文档
src/
  contracts/          # DTO、错误码、zod schema、工具定义
  core/               # Eval/Inspect/Export/Artifact 服务与端口
  adapters/           # auth / sculta gateway / artifact store
  observability/      # 日志、指标、追踪、审计、脱敏
  transport/          # Fastify + MCP SDK + 鉴权 + 产物下载
  config/             # 环境变量 schema 与启动校验
  main.ts             # 组装根
tests/                # unit / integration
```

## 文档

| 文档                                                                           | 内容                                   |
| ------------------------------------------------------------------------------ | -------------------------------------- |
| [docs/README.md](docs/README.md)                                               | 全量文档索引                           |
| [docs/design/sculta-connector.md](docs/design/sculta-connector.md)             | 架构、模块、关键流程与决策             |
| [docs/api/mcp-tools.md](docs/api/mcp-tools.md)                                 | MCP 工具契约                           |
| [docs/configuration.md](docs/configuration.md)                                 | 环境变量与启动校验                     |
| [docs/deployment.md](docs/deployment.md)                                       | 镜像、sidecar、K8s、TLS、NetworkPolicy |
| [docs/security.md](docs/security.md)                                           | 信任边界、威胁与控制                   |
| [docs/agents/local-testing-playbook.md](docs/agents/local-testing-playbook.md) | 本地开发与测试                         |
| [docs/agents/pr-workflow.md](docs/agents/pr-workflow.md)                       | Gitea PR 审查合并                      |
| [CODING_STANDARDS.md](CODING_STANDARDS.md)                                     | 编码规范                               |
| [AGENTS.md](AGENTS.md)                                                         | AI 代理入口                            |
| [GLOSSARY.md](GLOSSARY.md)                                                     | 领域术语表                             |

## 安全摘要

- Connector 与 RAG 平台共享 `CHAM_RAG_INTERNAL_SECRET`；MCP 调用校验 `X-Internal-Secret` 与 HS256 用户断言（`iss=cham-rag`、`aud=sculta`、`exp≤60s`、`jti`/`sub` 非空、时钟偏差 ≤30s）。
- 用户身份只来自 `X-User-Assertion.sub`；产物按 `sub` 隔离，不接受请求体或工具参数传入的 `user_id`。
- 产物下载链接使用由内部密钥域分离派生的 HMAC 签名，带 TTL；ID 为 128 位随机数，读取前校验格式阻断路径穿越。
- `sculta-server` 以独立 sidecar 容器运行，仅监听 loopback，关闭宿主文件访问，固定上游版本，不修改上游源码以规避 GPL 分发义务。
- 单次调用 30s 硬超时并 `AbortController` 主动中断下游；响应 ≤256KB；每用户与全局并发有界。
- 详见 [docs/security.md](docs/security.md)。

## 路线图

- **一期**：`eval` / `inspect` / `export`，无状态、签名产物下载、并发与预算保护。
- **二期**：按用户 scene 池以支持多轮建模与 `tx` 快照；对象存储与多副本；上游版本升级需重新走平台 manifest 审批。
- **平台侧改动**：`settings.yml` 增加 `allowed_private_hosts`、`read_only_tools: mcp__sculta__inspect`；`artifact_storage.py` 白名单扩展 `.glb/.svg/.step/.3mf/.png` 或复用签名链接；管理员在 `McpServersPage` 注册/审批 `slug=sculta`。
