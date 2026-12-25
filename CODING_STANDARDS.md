# CODING_STANDARDS

> 适用范围：Sculta Connector 仓库全部源码、测试、部署与文档。
> 本文件只记录代码无法自解释的约定；格式化、lint、类型等可自动检查的规则以仓库配置为准。AI 代理写代码前必须先读本文件。

## 0. 顶层原则

- **风格对齐存量**：新代码与相邻代码同构；即使旧写法有一般性坏味道，也不在本 PR 顺手重构。只有直接触及安全、数据一致性缺陷时才修正，并隔离在同 PR 的独立提交。
- **最小修改**：能不动的不动；禁止借机重命名、格式化、搬目录。
- **反对过度设计（YAGNI）**：不为假想需求预留抽象、开关或通用框架。只有出现第二个真实实现/消费方，或测试替身确有必要时，才新增接缝。
- **单一事实来源**：错误码、DTO/JSON Schema、配置项、审计事件名、工具定义各只有一处定义；其余位置引用，不复制。
- **默认安全**：鉴权、产物下载、日志一律 fail-closed；任何不确定都拒绝，不静默降级。
- **无硬编码**：禁止裸写 URL、端口、密钥、超时、大小上限、文件路径；来自配置或具名常量。
- **不改上游**：`sculta-server` 以未修改二进制 + 独立进程/sidecar 调用，不 fork、不内嵌修改上游源码。

## 1. 语言、命名与注释

- 注释、JSDoc、日志、提交信息、文档使用**中文**；技术术语保留英文（MCP、JWT、TTL、GLB、PNG）。
- 标识符使用英文；禁止拼音与无意义缩写。领域词统一用：`observation`、`invariant`、`artifact`、`receipt`、`assertion`、`topic`。
- 模块头、导出的类/函数/类型必须有 JSDoc：写“做什么 + 为什么 + 副作用/边界”，不重复签名。
- 命名约定：

| 对象         | 规则             | 示例                               |
| ------------ | ---------------- | ---------------------------------- |
| 文件/目录    | kebab-case       | `artifact-service.ts`、`sculta/`   |
| 类/接口/类型 | PascalCase       | `EvalService`、`ScultaObservation` |
| 函数/变量    | camelCase        | `downloadUrl`、`maxCodeBytes`      |
| 模块级常量   | UPPER_SNAKE_CASE | `MAX_UPSTREAM_ERROR_CHARS`         |
| 错误码       | UPPER_SNAKE_CASE | `SCRIPT_LIMIT_EXCEEDED`            |
| 环境变量     | UPPER_SNAKE_CASE | `CHAM_RAG_INTERNAL_SECRET`         |
| 审计事件     | snake_case       | `sculta_tool_call`                 |

- 对外 JSON 字段用 snake_case（与平台/MCP 契约一致）；内部 TS 变量用 camelCase，在 `transport/mappers.ts` 边界显式映射，禁止把上游字段名直接透传到对外契约。
- 禁止注释掉的代码与“暂时保留”的废弃分支；不用的代码直接删除。需要留痕的用 `TODO(#issue): 原因`。

## 2. 工程基线与代码风格

- 运行时：Node.js LTS（基线 24.x，以 `package.json engines` 固定）；包管理统一 npm，提交 `package-lock.json`，禁止混用 pnpm/yarn。
- 模块体系：ESM（`"type": "module"`）；TypeScript 5.x 及以上稳定版。
- `tsconfig` 必须开启 `strict`、`noImplicitOverride`、`noFallthroughCasesInSwitch`、`forceConsistentCasingInFileNames`；禁止用 `// @ts-ignore` 绕过类型错误，确需忽略用 `// @ts-expect-error` 并写原因。
- 格式统一 Prettier：2 空格、单引号、分号、`printWidth=120`、`trailingComma="all"`、LF。
- Lint 统一 ESLint flat config + typescript-eslint；CI 中新增 error 必须清零，warning 不作为通过依据。
- 禁止 `any`；外部输入先用 `unknown`，经 schema/类型守卫收窄。JSON 边界（HTTP body、MCP 工具参数、sculta-server 响应、环境变量）必须运行时校验。
- `contracts/` 内的 schema（推荐 zod，与 MCP SDK 同源）是 DTO 与 JSON Schema 的唯一来源；MCP `inputSchema` 由 schema 派生或做快照测试，禁止手写两份。
- import 规则：Node 内置模块加 `node:` 前缀；相对导入带 `.js` 后缀（NodeNext）；类型导入用 `import type`；禁止循环依赖。
- 异步规则：所有 Promise 必须 await/return 或显式 `void` 并注释；禁止 floating promise；对外 I/O 必须带超时（`AbortSignal`）。
- 时间、随机数、UUID 生成通过注入的 port 或适配器获取，core 不直接调用宿主 API，保证测试可确定性。
- 禁止全局可变状态；唯一的组装根是 `src/main.ts`，依赖通过构造函数注入。
- 供应链：CI 用 `npm ci`；提交 `package-lock.json`；依赖升级单独 PR 并用 `npm audit` 评估；生产镜像固定基础镜像 digest、非 root、只读根文件系统。

## 3. 目录与模块边界

```text
src/
  contracts/          # DTO、错误码、schema、工具定义（纯契约，无 I/O）
  core/               # 领域逻辑与 port 接口：Eval/Inspect/Export/Artifact/ConcurrencyGate
  adapters/
    auth/             # 内部密钥与断言校验
    sculta/           # HttpScultaGateway（生产）、FakeScultaGateway（测试）
    artifact/         # FileArtifactStore（生产）、InMemoryArtifactStore（测试）
  observability/      # 日志、指标、追踪、审计、脱敏
  transport/          # MCP Streamable HTTP、产物下载、健康检查薄适配器
  config/             # 环境变量 schema 与启动校验
  main.ts             # 组装根：读配置、构造依赖、启动监听
tests/
  unit/ integration/ fixtures/
```

- 依赖方向固定：`main → transport/adapters → core → contracts`；`core` 不得 import `adapters`/`transport`/MCP/HTTP 框架；`contracts` 不依赖任何运行时实现。
- core 只依赖 port 接口（`ScultaGateway`、`ArtifactStore`、`Clock`、`AuditLogger` 等），生产实现与测试替身都在 adapters。
- 适配器只做协议转换、鉴权校验、输入校验与错误映射，不放业务规则；业务规则下沉 core。
- 新增接缝的条件：存在第二个真实实现、或确需测试替身。禁止为“未来可能的 REST 工具面”预建通用 Tool 框架。
- 用户身份只来自 `X-User-Assertion.sub`；core 方法必须显式接收 `userId`，禁止从全局上下文/请求体/工具参数隐式获取。
- 对外响应不得包含上游原始错误体、内部 URL、内部密钥、断言原文或完整脚本。

### 3.1 模块、接缝与深度

本节沿用 deep module 的统一词汇：**module / interface / implementation / seam / adapter**，不用 component、service、boundary 等替代词。

- `ScultaGateway` 是 core 与 sculta-server 之间的 seam；`HttpScultaGateway`（生产）与 `FakeScultaGateway`（测试）是满足同一 interface 的两个 adapter，因此是真实 seam。
- `ArtifactStore` 是 core 与产物存储之间的 seam；`FileArtifactStore`（生产）与 `InMemoryArtifactStore`（测试）是两个 adapter。
- `EvalService`、`InspectService`、`ExportService`、`ArtifactService`、`ConcurrencyGate` 必须是深模块：interface 只暴露调用方必须知道的少数方法，大小校验、并发控制、签名、TTL、错误收敛都藏在 implementation 内。
- interface 即测试面：core 测试只通过 module interface 驱动，不 mock 内部步骤；需要越过 interface 去测试内部步骤时，先检查 module 形状是否错误。
- 删除测试：新增 module 前先问“删掉它，复杂度会不会回到 N 个调用点”；不会回归的就是 pass-through，不建。

## 4. 错误处理与错误码

- 统一领域错误类型 `ScultaConnectorError`，字段：`code`、`message`（面向用户的安全文案）、`retryable`、`details`（可选，禁止放内部密钥/断言/上游完整响应体）、`cause`（内部根因，仅日志）。
- 错误码唯一来源在 `contracts/errors.ts`；禁止在适配器里另建字符串常量或平行映射。
- 适配器边界统一翻译：
  - HTTP（健康/产物下载）：HTTP 状态 + `{ code, message, retryable, details? }`；
  - MCP：按 SDK 错误格式返回 `isError: true`，文本只描述能力与下一步，不回传上游响应体。
- 错误码基线（新增需评审；HTTP 映射供健康/产物路由使用，MCP 只返回 `code`）：

| code                    | HTTP | retryable | 触发场景                                         |
| ----------------------- | ---: | --------- | ------------------------------------------------ |
| `VALIDATION_ERROR`      |  400 | 否        | 请求体/参数格式非法、代码/请求/响应/产物超出预算 |
| `AUTH_INVALID`          |  401 | 否        | 内部密钥缺失/错误、断言无效/过期/`aud` 不符      |
| `ARTIFACT_NOT_FOUND`    |  404 | 否        | 产物不存在、签名非法或已过期                     |
| `SCRIPT_ERROR`          |  422 | 否        | 脚本语法/运行/严格不变量失败、布尔近似导出被拒绝 |
| `SCRIPT_LIMIT_EXCEEDED` |  422 | 否        | 脚本语句数超过 sculta-server 上限                |
| `RATE_LIMITED`          |  429 | 是        | 每用户/全局并发超限                              |
| `UPSTREAM_BUSY`         |  503 | 是        | sculta-server worker 队列饱和（503）             |
| `UPSTREAM_ERROR`        |  502 | 是        | sculta-server 不可用、超时或返回契约不符         |
| `CONNECTOR_UNAVAILABLE` |  503 | 是        | Connector 内部未预期错误                         |

- catch 规则：禁止空 catch；确需降级的（如错误体读取失败按状态码兜底）必须写注释说明触发条件与等价性，并有测试覆盖。日志只在边界记录一次，避免 core 与 adapter 双重打印。
- 鉴权失败、断言缺失/过期/`aud` 不符一律拒绝，禁止降级放行。

## 5. 安全红线

- 日志与审计统一脱敏：`X-Internal-Secret`、`X-User-Assertion`、`Authorization`、`Cookie`、`sig` 永不落盘；工具参数只记录 `args_digest`，不记录完整脚本。
- 断言校验：HS256、`iss`、`aud=sculta`、`exp`≤60 秒、`jti` 非空、`sub` 非空；时钟偏差 ≤30 秒；密钥比较使用恒定时间算法。
- 用户身份只来自 `X-User-Assertion.sub`；产物按 `sub` 隔离；不接受请求体或工具参数传入的 `user_id`。
- 产物下载：签名绑定产物 ID 与过期时间；ID 为 128 位随机数，读取/清理前校验格式阻断路径穿越；过期与不存在统一返回 404，避免枚举。
- 产物 TTL 默认 1 小时，按 `ARTIFACT_CLEANUP_INTERVAL_SECONDS` 周期清理；单产物大小受 `ARTIFACT_MAX_BYTES` 限制。
- 下游调用：单次调用 30s 硬超时，超时通过 `AbortController` 主动中断 sculta-server 请求；请求/响应 ≤256KB；每用户与全局并发有界。
- `sculta-server` 以独立 sidecar 容器运行、仅监听 loopback、`allow_fs_import=false`、`max_statements=1024`；Connector 不向它传递宿主文件路径。
- GPL 边界：只做未修改二进制 + 进程隔离调用；不 fork `sculta-mcp`，不复制上游源码进本仓库。
- 审计事件至少覆盖：`sculta_tool_call`、`sculta_artifact_downloaded`。每条至少记录：事件名、`user_id`、`tool`、`args_digest`、`result`、`duration_ms`、`reason`、`artifact_id`（如适用）。

## 6. MCP 工具契约

- Server slug 固定 `sculta`；工具名 snake_case，平台侧拼为 `mcp__sculta__{tool}`。
- 工具描述只写“能做什么”，不写指令、不诱导调用，长度 ≤512 字符；参数、返回、错误码以 `contracts/` 为准。
- `inputSchema` 必须 `additionalProperties: false`，并给出 `minimum`/`maximum`/`default` 等约束；工具参数永不含密码、密钥或断言。
- 工具能力声明与平台 `ToolCapability` 对齐：`eval` / `inspect` 为只读工具（`readOnlyHint=true`、`destructiveHint=false`、`idempotentHint=true`、`openWorldHint=false`）；`export` 为写产物工具（`readOnlyHint=false`、`destructiveHint=false`、`idempotentHint=false`、`openWorldHint=false`）。
- 单次响应 ≤256KB，按 MCP 实际报文（`content.text` + `structuredContent`）计量；超限返回 `VALIDATION_ERROR` 并提示缩小范围；单次调用 ≤30 秒。
- 工具定义（名称/描述/inputSchema）变化会改变 manifest hash 并触发重新审批；禁止无意义改描述、改字段顺序或改默认值。
- 一期暴露 `eval`、`inspect`、`export`；不提供 `tx`/checkpoint/rollback。
- 写工具（`export`）不假设“被调用 = 已审批”；Connector 侧仍要校验断言、预算与并发，不信任调用方。

## 7. 配置、日志与可观测性

- 配置只从环境变量读取，`src/config/` 用 schema 在启动时校验；缺失必填项直接启动失败，禁止运行期静默回退。
- 敏感项无默认值（`CHAM_RAG_INTERNAL_SECRET`）；非敏感项可在 `.env.example` 给默认值并注释用途。
- 环境变量命名统一 `UPPER_SNAKE_CASE`，按域前缀：`MCP_`（监听）、`SCULTA_`（上游）、`ARTIFACT_`（产物）、`ASSERTION_`（断言）、`OTEL_`（追踪）。
- 日志统一结构化 JSON（推荐 pino），至少含 `ts`、`level`、`event`、`user_id`、`tool`、`duration_ms`、`result`；错误日志必须带 `err`/`cause`。
- 禁止 `console.log`（测试与启动横幅除外）；日志脱敏规则集中定义，禁止各模块各写一套。
- 健康检查：`/healthz` 不触达 sculta-server；`/readyz` 有界检查 sculta-server `/health`；两者不挂业务鉴权，但不得暴露敏感配置。
- 指标至少覆盖：工具调用次数/耗时、鉴权失败次数、限流命中数、产物生成次数。

### 7.1 运行期与数据

- 启动时完成配置校验；失败即退出，由编排层重启。
- SIGTERM：停止接受新请求 → 等待在途请求（`SHUTDOWN_TIMEOUT_MS`）→ 关闭监听与追踪 → 退出。
- 请求路径禁止长任务；sculta-server 调用必须带超时；禁止放大全局超时来掩盖慢调用。
- 产物卷在 Pod 内为临时卷（emptyDir）；一期单副本 `Recreate`，避免多副本签名链接打到没有该产物的 Pod。

## 8. 测试与质量门禁

- 统一 vitest；测试文件命名 `*.test.ts`，放 `tests/unit/` 或 `tests/integration/`。
- 分层策略：
  - `contracts`：JSON Schema/错误码快照；
  - `core`：`FakeScultaGateway` + `InMemoryArtifactStore`，不碰 HTTP/文件系统；
  - `transport/McpAdapter`：官方 SDK 测试客户端，覆盖 tools/list、tools/call、鉴权失败、错误映射、响应预算、产物下载；
  - `HttpScultaGateway`：mock `fetch` + 上游响应 fixture，覆盖状态码映射、契约校验、超时中断；
  - `FileArtifactStore`：临时目录测试落盘、读取、清理与路径穿越拒绝；
  - 安全：缺失/伪造断言、跨用户、密钥不落日志、下载链接篡改、过期清理。
- 单测禁止真实网络与真实 sculta-server；fixture 必须脱敏。
- 每个 bug 修复先补失败用例；禁止只改实现不补回归用例。
- 质量门禁（CI 与本地一致）：`format:check → typecheck → lint → test:coverage → build`；全仓覆盖率阈值见 `vitest.config.ts`，只允许上调。详见 `docs/agents/local-testing-playbook.md`。

## 9. Git、评审与交付

- 禁止直接改 `main`；分支命名 `feat|fix|docs|test|chore/issue-<n>-<slug>`。
- 提交信息中文，格式 `<type>: <summary>（#issue）`；`type` ∈ `feat|fix|refactor|test|docs|chore|ci`；一个提交只做一件事。
- PR 标题带 issue 号；正文首行 `Closes #<n>`，写清变更范围、验证命令、回归风险；必须经评审后合并，禁止作者直接合并。
- 契约变更（错误码、DTO、工具定义）必须在 PR 描述中单列“契约影响”，并同步更新快照与本仓库契约文档；工具定义变化需提示平台重新审批。
- 镜像采用多阶段构建、非 root 运行、固定基础镜像 digest、不含密钥；健康检查使用 `/healthz`。
- 禁止提交密钥、真实凭据、录制的敏感响应；`.env` 只提交 `.env.example`。
