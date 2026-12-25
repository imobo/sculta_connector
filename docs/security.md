# 安全

## 1. 信任边界

| 边界        | 两侧                          | 协议                           | 鉴权                                                   |
| ----------- | ----------------------------- | ------------------------------ | ------------------------------------------------------ |
| S1 数据面   | RAG orchestration ↔ Connector | MCP Streamable HTTP over https | `X-Internal-Secret` + `X-User-Assertion`，`aud=sculta` |
| S2 产物下载 | 平台下载代理 ↔ Connector      | HTTPS GET `/artifacts/:id`     | HMAC 签名 + TTL                                        |
| S3 上游     | Connector ↔ sculta-server     | loopback HTTP                  | 无（同 Pod，仅 127.0.0.1）                             |
| S4 产物卷   | Connector ↔ 本地卷            | 文件系统                       | 非 root、只读根文件系统、独立可写卷                    |

## 2. 鉴权与身份

- `X-Internal-Secret` 使用 SHA-256 哈希后恒定时间比较；缺失或错误返回 401。
- `X-User-Assertion`：
  - 算法固定 HS256；
  - `iss` 必须为 `cham-rag`（可配置）；
  - `aud` 必须为 `sculta`（可配置）；
  - `exp` 必须存在且剩余有效期 ≤ `ASSERTION_MAX_AGE_SECONDS + ASSERTION_CLOCK_SKEW_SECONDS`；
  - `jti`、`sub` 必须为非空字符串；
  - 时钟偏差容忍 ≤30s；
  - 校验失败一律 `AUTH_INVALID`，不降级放行。
- 用户身份只来自 `sub`；工具参数、请求体不接收 `user_id`。

## 3. 产物安全

- 产物 ID：16 字节随机数（32 位十六进制），不可枚举。
- 下载链接：`/artifacts/:id?exp=<unix>&sig=<hmac>`；签名绑定 `id` 与 `exp`，密钥由内部密钥域分离派生。
- 校验顺序：ID 格式（阻断路径穿越）→ 签名（恒定时间比较）→ `exp` 未过期 → 存储记录存在且未过期；任一失败统一 404 `ARTIFACT_NOT_FOUND`。
- 产物按调用者的 `sub` 记录 `user_id`；下载成功记录审计 `sculta_artifact_downloaded`。
- TTL 默认 1 小时；后台周期清理过期元数据与字节；过期与不存在不可区分。
- 文件名固定 `model.<format>`，不接受用户传入文件名，避免 `Content-Disposition` 注入与路径问题。
- 产物大小受 `ARTIFACT_MAX_BYTES` 限制。

## 4. 资源与 DoS 防护

- 单次工具调用 30s 硬超时；超时后 `AbortController` 主动取消 sculta-server 请求。
- 下游请求超时默认 25s，与 MCP 信号合并；不重试写请求。
- 请求参数与响应报文均按 256KB 预算计量；超限返回 `VALIDATION_ERROR`。
- 脚本 UTF-8 字节数受 `SCULTA_MAX_CODE_BYTES` 限制；sculta-server 侧另有 1024 语句上限与 16MiB body 上限。
- 每用户与全局并发闸限制同时执行的计算任务；超限返回 `RATE_LIMITED`。
- sculta-server worker 队列饱和返回 503，映射为 `UPSTREAM_BUSY`（retryable）。
- 容器资源配额与独立 sidecar 隔离；sidecar 仅监听 loopback、`allow_fs_import=false`。

## 5. 日志、审计与脱敏

- pino 结构化日志 + 统一 `REDACT_PATHS`；`X-Internal-Secret`、`X-User-Assertion`、`Authorization`、`Cookie`、`sig` 永不落盘。
- 工具参数只记录 `args_digest`（canonical JSON 的 SHA-256），不记录完整脚本。
- 审计事件：
  - `sculta_tool_call`：`user_id`、`tool`、`args_digest`、`result`、`reason`、`duration_ms`；
  - `sculta_artifact_downloaded`：`user_id`、`artifact_id`。
- 错误响应不回传上游原始响应体；`SCRIPT_ERROR` 仅携带单行化、截断后的脚本诊断。

## 6. 上游与 GPL 边界

- 仓库 `wrong-nebula/sculta` 为 GPL-3.0-or-later。
- 本仓库不修改、不复制上游源码；以独立 sidecar 进程调用未修改二进制，仅内网使用。
- 禁止 fork `sculta-mcp` 或把上游源码嵌入本服务；如需修改上游，必须先完成法务确认并履行 GPL 义务。
- 上游版本固定 `0.5.0`；升级需更新契约测试与平台 manifest 审批。

## 7. 威胁与控制

| 威胁                  | 控制                                                                                |
| --------------------- | ----------------------------------------------------------------------------------- |
| 伪造调用方            | 内部密钥 + HS256 断言 + 恒定时间比较                                                |
| 越权读取他人产物      | 随机 ID + HMAC 签名 + TTL；按 `sub` 记录归属；不提供列表接口                        |
| 路径穿越读取文件      | 产物 ID 正则校验；文件名固定生成；不接收用户路径                                    |
| 恶意脚本消耗 CPU/内存 | 30s 硬超时 + AbortController；并发闸；代码大小上限；sidecar 资源配额；1024 语句上限 |
| 超大响应拖垮平台      | 256KB 响应预算；超限拒绝                                                            |
| 上游返回异常数据      | zod 契约校验；响应头校验；失败映射 `UPSTREAM_ERROR`                                 |
| 密钥泄漏到日志        | pino redact + 统一脱敏规则；审计仅记录摘要                                          |
| 上游供应链/许可       | 固定版本镜像；不修改源码；法务确认前置                                              |
