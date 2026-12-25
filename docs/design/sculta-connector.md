# Sculta Connector 设计

> 状态：一期实现已落地。
> 范围：Connector 侧模块、契约、安全与部署；RAG 平台侧只描述集成边界。
> 真源：本文件是仓库内设计真源；MCP 工具细节见 [../api/mcp-tools.md](../api/mcp-tools.md)。

## 0. 工单 #1 决策对齐

本仓库实现对应 Gitea 工单 `ruancuishan/sculta_connector#1`（《可行性评估与实现建议：将 sculta 包装为 OA_connector 同形态 MCP 微服务》）的推荐方案。工单中的待确认决策在一期按以下结论落地：

| 主题                  | 一期结论                   | 说明                                                                                           |
| --------------------- | -------------------------- | ---------------------------------------------------------------------------------------------- |
| 有状态建模（tx 快照） | 一期不支持                 | 平台每次 `list_tools`/`call_tool` 都是新会话；sculta 鼓励整段脚本一次 `eval`，无状态模式可闭环 |
| 产物下载              | Connector 签名直链         | 产物写本地卷，返回带 TTL 的 HMAC 签名 URL；平台无需先改造 artifact 存储即可集成                |
| GPL 边界              | 未修改二进制 + 进程隔离    | 不 fork `sculta-mcp`，不修改/分发上游源码；法务确认仍是上线前置项                              |
| 存储拓扑              | 无 Redis/Postgres          | 去掉了 OA Connector 的凭据库、绑定 API、会话池与幂等存储；一期单活跃副本                       |
| 上游版本              | 固定 `sculta-server 0.5.0` | 契约测试锁定响应形状；升级会改变平台 manifest 审批                                             |

## 1. 目标与非目标

目标：

- **标准接入**：以 MCP Streamable HTTP 暴露 `eval` / `inspect` / `export`，复用 RAG 平台的 MCP 注册、清单哈希、审批、审计与写审批。
- **无状态自洽**：单次调用即可完成建模/导出，不在 Connector 内维护 scene 状态。
- **规范可按需获取**：把 Sculta-Pipe 规范从工具描述移到 `inspect(topic=...)`，避免平台 512 字符截断导致 LLM 拿不到语法参考。
- **产物可控交付**：二进制不内联到 MCP 响应；产物按 `sub` 隔离、带 TTL、签名下载、防枚举。
- **预算与风控**：30s 硬超时 + 主动取消下游、256KB 响应预算、代码大小上限、每用户/全局并发闸。
- **可测试**：core 通过 `FakeScultaGateway` 与 `InMemoryArtifactStore` 测试，不依赖真实 sculta-server。

非目标：

- 不提供 `tx` / checkpoint / rollback / undo / reset；
- 不做按用户 scene 池；
- 不提供 REST 工具面（只有健康检查与签名产物下载）；
- 不 fork 或修改 `sculta-mcp` / `sculta-server`；
- 不修改 RAG 平台的 MCP 客户端、注册审批与审批引擎。

## 2. 术语

领域术语以 [../../GLOSSARY.md](../../GLOSSARY.md) 为准。

## 3. 架构与信任边界

```text
┌──────────────────────── RAG 平台 ────────────────────────┐
│ orchestration ── MCP Streamable HTTP ──┐                 │
│ 产物下载代理 ──── 签名下载链接 ─────────┤                 │
└───────────────────────┬──────────────────────────────────┘
                        │ https
                        ▼
┌──────────────── sculta-connector ────────────────────────┐
│ McpAdapter :8443/mcp（无状态）                           │
│   ├─ EvalService / InspectService / ExportService        │
│   ├─ ArtifactService / ConcurrencyGate                   │
│   └─ ToolContract（纯契约，无 I/O）                      │
│                       │                                  │
│              ScultaGateway（seam）                       │
│              ├─ HttpScultaGateway（生产）                │
│              └─ FakeScultaGateway（测试）                │
└───────────────────────┬──────────────────────────────────┘
                        │ localhost HTTP
                        ▼
              sculta-server sidecar（0.5.0）
              无状态 / 无 fs 访问 / 1024 语句 / 503 背压
```

信任边界：

| 边界        | 两侧                      | 协议                           | 鉴权                                                   |
| ----------- | ------------------------- | ------------------------------ | ------------------------------------------------------ |
| S1 数据面   | orchestration ↔ Connector | MCP Streamable HTTP over https | `X-Internal-Secret` + `X-User-Assertion`，`aud=sculta` |
| S2 产物下载 | 平台下载代理 ↔ Connector  | HTTPS GET `/artifacts/:id`     | HMAC 签名 + TTL（无内部断言）                          |
| S3 上游     | core ↔ sculta-server      | loopback HTTP                  | 无（同 Pod 网络命名空间，sidecar 只监听 127.0.0.1）    |
| S4 产物卷   | core ↔ 本地卷             | 文件系统                       | 非 root 运行、只读根文件系统、独立可写卷               |

硬约束：

- 用户身份只来自 `X-User-Assertion.sub`；不接受请求体或工具参数传入的 `user_id`。
- Connector 不假设“被调用 = 已审批”；`export` 仍要校验断言、预算、并发与产物大小。
- 产物下载链接是 bearer 凭证：只返回给发起调用的用户，TTL 到期即失效；过期与不存在统一 404。
- sculta-server 不暴露到 Pod 外，只监听 loopback。

## 4. 模块与接缝

沿用 deep module 词汇：**module / interface / implementation / seam / adapter**。

| Seam                 | Interface       | Adapter（生产 / 测试）                        | 为什么是真实 seam                                            |
| -------------------- | --------------- | --------------------------------------------- | ------------------------------------------------------------ |
| core ↔ sculta-server | `ScultaGateway` | `HttpScultaGateway` / `FakeScultaGateway`     | 真实实现与测试替身两个 adapter；上游版本升级只需替换 adapter |
| core ↔ 产物存储      | `ArtifactStore` | `FileArtifactStore` / `InMemoryArtifactStore` | 本地卷与测试内存实现；后续可换对象存储                       |

深模块：

- `EvalService`：代码字节上限、并发闸、`/v1/eval format=json` 观察结果映射、`ok=false` 诊断收敛。
- `InspectService`：把规范查询收敛为只读 topic 取数。
- `ExportService`：二进制导出、产物落库、签名下载链接生成；响应不内联二进制。
- `ArtifactService`：产物大小上限、TTL、签名 URL 生成/校验、过期与不存在统一语义。
- `ConcurrencyGate`：单副本进程内每用户/全局并发限制与异常释放。

不设置的 seam：

- 不做通用 Tool 框架；
- 不做有状态 session 池（一期无需求）；
- 不做 REST 工具面（没有第二个消费方）。

### 4.1 关键接口

```ts
interface ScultaGateway {
  health(options?: GatewayCallOptions): Promise<ScultaHealth>;
  spec(topic: ScultaSpecTopic | undefined, options?: GatewayCallOptions): Promise<string>;
  evalJson(request: ScultaEvalJsonRequest, options?: GatewayCallOptions): Promise<ScultaObservation>;
  evalBinary(request: ScultaEvalBinaryRequest, options?: GatewayCallOptions): Promise<ScultaBinaryResult>;
}

interface ArtifactStore {
  put(input: ArtifactCreateInput & { createdAt: string; expiresAt: string }): Promise<ArtifactRecord>;
  get(id: string): Promise<(ArtifactRecord & { bytes: Buffer }) | null>;
  purgeExpired(nowMs: number): Promise<number>;
}

interface ArtifactServicePort {
  create(input: ArtifactCreateInput): Promise<ArtifactRecord>;
  download(id: string, exp: number, sig: string): Promise<ArtifactDownload>;
  downloadUrl(record: ArtifactRecord, publicBaseUrl: string): string;
  purgeExpired(): Promise<number>;
}

interface EvalServicePort {
  eval(userId: string, input: EvalInput, options?: GatewayCallOptions): Promise<EvalResult>;
}

interface InspectServicePort {
  inspect(input: InspectInput, options?: GatewayCallOptions): Promise<InspectResult>;
}

interface ExportServicePort {
  export(
    userId: string,
    input: ExportInput,
    options: { publicBaseUrl: string; signal?: AbortSignal },
  ): Promise<ExportResult>;
}
```

## 5. 关键流程

### 5.1 鉴权

```text
orchestration POST /mcp（X-Internal-Secret + X-User-Assertion）
  → 恒定时间比较内部密钥
  → jose 校验 HS256 / iss=cham-rag / aud=sculta / exp≤60s / jti / sub / 时钟偏差≤30s
  → requestContext(userId=sub, jti, publicBaseUrl)
  → 每请求新建 McpServer + StreamableHTTPServerTransport（无状态）
```

### 5.2 eval

```text
MCP eval(code, strict=true, unit?, part?)
  → 请求参数 ≤256KB
  → 30s 硬超时（AbortController）
  → EvalService：code 字节 ≤ SCULTA_MAX_CODE_BYTES
  → ConcurrencyGate（每用户/全局）
  → HttpScultaGateway POST /v1/eval { code, strict, format: "json", unit?, part? }
  → 200 JSON 观察结果契约校验
  → 响应报文 ≤256KB → 返回 snake_case payload
```

### 5.3 inspect

```text
MCP inspect(topic?)
  → HttpScultaGateway GET /spec 或 /spec?topic=<topic>
  → 返回 { topic: string|null, spec: string }
```

### 5.4 export 与产物下载

```text
MCP export(code, format, strict=true, unit?, part?, size?)
  → 30s 硬超时 + ConcurrencyGate + code 字节上限
  → HttpScultaGateway POST /v1/eval { ..., format: "glb|svg|step|3mf|png", size? }
  → 读取二进制 + X-Sculta-* 不变量响应头
  → ArtifactService：产物大小 ≤ ARTIFACT_MAX_BYTES，写本地卷，TTL
  → HMAC 签名下载链接
  → 返回 { download_url, filename, size_bytes, format, expires_at, invariants }

平台下载代理 GET /artifacts/:id?exp=&sig=
  → 校验 id 格式、签名、exp、产物记录 TTL
  → 返回二进制（Content-Disposition + 正确 Content-Type）
```

### 5.5 超时与取消

- MCP 层 `MCP_CALL_TIMEOUT_MS`（默认 30s）到时：`AbortController.abort()` 并立即返回 `UPSTREAM_ERROR`。
- 下游 `SCULTA_REQUEST_TIMEOUT_MS`（默认 25s）与 MCP 信号通过 `AbortSignal.any` 合并；任一路径触发都会中断 `fetch`，避免平台已超时但 sidecar 仍在消耗 CPU。
- 上游 503（worker 队列饱和）映射为 `UPSTREAM_BUSY`（retryable）；422 中 `maximum statement limit` 映射为 `SCRIPT_LIMIT_EXCEEDED`，`SCULTA_BOOLEAN_APPROXIMATE` 映射为 `SCRIPT_ERROR`。

### 5.6 产物清理

- 启动后按 `ARTIFACT_CLEANUP_INTERVAL_SECONDS` 周期调用 `ArtifactService.purgeExpired()`。
- `FileArtifactStore` 扫描 `${id}.json` 元数据，删除过期产物字节与元数据；ID 必须匹配 `^[a-f0-9]{32}$` 才处理，阻断路径穿越。
- 过期产物下载统一返回 `ARTIFACT_NOT_FOUND`（404），避免泄露存在性。

## 6. 上游契约

对接 `sculta-server 0.5.0`：

- `GET /health` → `{"status":"ok","version":"0.5.0","workers":N}`；
- `GET /spec[?topic=...]` → `text/plain`；topic ∈ `deform|curves|uv|normals|remesh|scene|stdlib|limits`；
- `POST /v1/eval`：
  - `format=json` → `{ ok, boolean_approximate, elapsed_ms, text, parts, diff, warnings }`；
  - `format=glb|svg|step|3mf|png` → 二进制 + `X-Sculta-Exec-Ms`、`X-Sculta-Watertight`、`X-Sculta-NonManifold`、`X-Sculta-Verts`、`X-Sculta-Faces`；
  - 422 错误体 `{ ok: false, error: string }`；503 `worker queue saturated`。
- 请求必须带 `Content-Length`；`sculta-server` 拒绝 chunked。

适配器用 zod 校验观察结果形状；响应头缺失或非法视为 `UPSTREAM_ERROR`。上游升级需更新契约测试与平台 manifest 审批。

## 7. 平台侧集成边界（cham_rag）

本仓库不修改 `cham_rag`，但上线需要平台侧配合：

- `settings.yml`：`mcp.allowed_private_hosts` 增加 Connector 主机；`mcp.read_only_tools` 增加 `mcp__sculta__inspect`；`export` 按 artifact 或 write（`write_policy` 默认 auto）。
- 产物下载：现有 `services/orchestration/utils/artifact_storage.py` 白名单仅 `.dxf/.png`，需扩展（`.glb/.svg/.step/.3mf/.png`）或直接复用 Connector 签名下载链接；MCP 适配层不透传 image content，PNG 预览走 URL 由前端渲染或扩展适配层。
- 管理员在 `McpServersPage` 注册/测试/审批 `slug=sculta`，`trust_level=verified`、`schema_fixed`，与 OA 同流程。
- 平台 MCP 客户端只取 `content.text`，因此 `eval` 的脚本失败诊断会进入 `message`（有界、单行化），而不是只放在 `structuredContent`。

## 8. 风险与缓解

| 风险                  | 缓解                                                                          |
| --------------------- | ----------------------------------------------------------------------------- |
| GPL-3.0-or-later 合规 | 只调用未修改二进制 + sidecar 隔离；不 fork；上线前法务确认                    |
| 上游破坏性变更        | 固定 0.5.0；zod 契约校验；升级触发平台重新审批                                |
| CPU/内存型 DoS        | 30s 硬超时 + AbortController 取消下游；并发闸；代码字节上限；sidecar 资源配额 |
| 产物生命周期与越权    | 随机 128 位 ID + HMAC 签名 + TTL + 定期清理 + 路径穿越校验                    |
| 多副本产物不一致      | 一期单副本 `Recreate`；后续引入对象存储后再评估多副本                         |
| 工具描述截断          | 规范移到 `inspect(topic=...)` 按需获取                                        |
| 无状态语义限制        | 文档明确一期不支持 `tx`；二期再评估按用户 scene 池                            |
