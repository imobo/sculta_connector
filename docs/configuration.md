# 配置

配置只从环境变量读取，`src/config/index.ts` 在启动时用 zod 校验；缺失必填项或约束冲突直接启动失败，禁止运行期静默回退。

## 1. 变量清单

### 运行时

| 变量                  | 默认          | 说明                                  |
| --------------------- | ------------- | ------------------------------------- |
| `NODE_ENV`            | `development` | `development` / `test` / `production` |
| `LOG_LEVEL`           | `info`        | pino 日志级别                         |
| `LOG_FORMAT`          | `json`        | `json` / `pretty`                     |
| `SHUTDOWN_TIMEOUT_MS` | `10000`       | 优雅停机强制退出上限                  |

### MCP 监听

| 变量                     | 默认      | 说明                            |
| ------------------------ | --------- | ------------------------------- |
| `MCP_HOST`               | `0.0.0.0` | 监听地址                        |
| `MCP_PORT`               | `8443`    | 监听端口                        |
| `MCP_TLS_CERT_FILE`      | 无        | TLS 证书路径；生产必填          |
| `MCP_TLS_KEY_FILE`       | 无        | TLS 私钥路径；生产必填          |
| `MCP_MAX_RESPONSE_BYTES` | `262144`  | 单次 MCP 请求/响应预算（256KB） |
| `MCP_CALL_TIMEOUT_MS`    | `30000`   | 单次工具调用硬超时（30s）       |

### 鉴权

| 变量                           | 默认       | 说明                                                                      |
| ------------------------------ | ---------- | ------------------------------------------------------------------------- |
| `CHAM_RAG_INTERNAL_SECRET`     | 无（必填） | 与平台共享的内部密钥，≥32 字符；同时用于断言 HS256 与产物下载签名密钥派生 |
| `ASSERTION_ISSUER`             | `cham-rag` | 断言 `iss`                                                                |
| `ASSERTION_AUDIENCE`           | `sculta`   | 断言 `aud`                                                                |
| `ASSERTION_MAX_AGE_SECONDS`    | `60`       | 断言最大剩余有效期（上限 60）                                             |
| `ASSERTION_CLOCK_SKEW_SECONDS` | `30`       | 时钟偏差容忍（上限 30）                                                   |

### sculta-server 上游

| 变量                            | 默认    | 说明                                                       |
| ------------------------------- | ------- | ---------------------------------------------------------- |
| `SCULTA_ADAPTER`                | `http`  | `http`（真实 sidecar）/ `fake`（本地开发与测试；生产禁止） |
| `SCULTA_BASE_URL`               | 无      | `SCULTA_ADAPTER=http` 时必填；例如 `http://127.0.0.1:8080` |
| `SCULTA_REQUEST_TIMEOUT_MS`     | `25000` | 下游请求超时；与 MCP 硬超时合并为 `AbortSignal`            |
| `SCULTA_MAX_CODE_BYTES`         | `65536` | 单次脚本 UTF-8 字节上限                                    |
| `SCULTA_PER_USER_CONCURRENCY`   | `2`     | 每用户并发上限                                             |
| `SCULTA_GLOBAL_MAX_CONCURRENCY` | `8`     | 全局并发上限；必须 ≥ 每用户上限                            |

### 产物

| 变量                                | 默认               | 说明                                                                          |
| ----------------------------------- | ------------------ | ----------------------------------------------------------------------------- |
| `ARTIFACT_DIR`                      | `./data/artifacts` | 产物本地卷目录；容器内默认 `/var/lib/sculta-connector/artifacts`              |
| `ARTIFACT_TTL_SECONDS`              | `3600`             | 产物与签名链接有效期                                                          |
| `ARTIFACT_MAX_BYTES`                | `16777216`         | 单产物大小上限（16MiB）                                                       |
| `ARTIFACT_PUBLIC_BASE_URL`          | 无                 | 下载链接基址；未设置时按请求 `Host` + `X-Forwarded-Proto`（默认 `https`）推导 |
| `ARTIFACT_CLEANUP_INTERVAL_SECONDS` | `300`              | 过期产物清理周期                                                              |

### 可观测性

| 变量                          | 默认               | 说明                                                   |
| ----------------------------- | ------------------ | ------------------------------------------------------ |
| `METRICS_ENABLED`             | `true`             | 是否暴露 `/metrics` 与采集进程默认指标                 |
| `OTEL_ENABLED`                | `false`            | 是否启用 OpenTelemetry                                 |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | 无                 | OTLP/HTTP base 端点；启用时必填，自动追加 `/v1/traces` |
| `OTEL_SERVICE_NAME`           | `sculta-connector` | OTel service name                                      |

## 2. 启动校验规则

- `CHAM_RAG_INTERNAL_SECRET` 长度 <32 → 启动失败。
- `SCULTA_ADAPTER=http` 且未配置 `SCULTA_BASE_URL` → 启动失败；URL 必须是 `http/https`。
- `SCULTA_PER_USER_CONCURRENCY > SCULTA_GLOBAL_MAX_CONCURRENCY` → 启动失败。
- `NODE_ENV=production` 时：
  - 禁止 `SCULTA_ADAPTER=fake`；
  - 必须配置 `MCP_TLS_CERT_FILE` 与 `MCP_TLS_KEY_FILE`；
  - `CHAM_RAG_INTERNAL_SECRET` 不得包含 `replace-with` 或 `changeme`。
- `OTEL_ENABLED=true` 且未配置 `OTEL_EXPORTER_OTLP_ENDPOINT` → 启动失败。
- 所有 URL 类变量必须为 `http/https`。

## 3. 密钥与签名

- 产物下载签名密钥由 `CHAM_RAG_INTERNAL_SECRET` 经域分离派生：`HMAC-SHA256(secret, "sculta-connector-artifact-download-v1")`，不新增独立密钥配置，也不落盘。
- 断言与内部密钥比较使用恒定时间算法。
- 日志与审计统一脱敏 `X-Internal-Secret`、`X-User-Assertion`、`Authorization`、`Cookie`、`sig`。

## 4. 本地示例

见仓库根 [.env.example](../.env.example)。本地无 sidecar 时：

```dotenv
SCULTA_ADAPTER=fake
CHAM_RAG_INTERNAL_SECRET=local-development-secret-0123456789abcdef
```
