# MCP 工具契约

> MCP 工具是数据面接口，只由 RAG 平台 orchestration 调用。工具定义（名称/描述/inputSchema）变化会改变 manifest hash，平台会回到 `pending` 并要求重新审批。

## 1. 通用规则

- Server slug：`sculta`；平台侧工具名为 `mcp__sculta__{tool}`。
- 传输：MCP Streamable HTTP，仅 https；无状态，每次调用新建会话。
- 鉴权：`X-Internal-Secret` + `X-User-Assertion`；Connector 校验 `iss=cham-rag`、`aud=sculta`、`exp≤60s`、`jti` 非空、`sub` 非空，时钟偏差 ≤30s。
- 用户身份只来自断言 `sub`；工具参数不接受 `user_id`。
- 工具参数永不含密码、内部密钥或断言原文。
- 工具描述只写能力，不写指令，长度 ≤512 字符。
- 单次响应 ≤256KB；超限返回 `VALIDATION_ERROR` 并提示缩小范围；单次调用 ≤30 秒，超时主动中止下游请求。
- 错误返回使用 MCP SDK 的 `isError: true`；`content.text` 为 `{code}: {message}`，`structuredContent` 为 `{code, message, retryable, details?}`。不回传上游原始响应体。
- 平台 MCP 客户端只取 `content.text`，因此 `eval` 的脚本失败诊断会进入 `message`（单行、有界），而不是只放在 `structuredContent`。
- `eval` / `inspect` 为只读工具（`readOnlyHint=true`）；`export` 为写产物工具（`readOnlyHint=false`）。`export` 不假设“被调用 = 已审批”。

## 2. 工具清单

| 工具      | 能力                                        | 写/读            | 上游                         |
| --------- | ------------------------------------------- | ---------------- | ---------------------------- |
| `eval`    | 执行 Sculta-Pipe 脚本，返回观察与部件不变量 | 只读（无副作用） | `POST /v1/eval format=json`  |
| `inspect` | 只读获取 Sculta-Pipe 规范                   | 只读             | `GET /spec[?topic=]`         |
| `export`  | 执行脚本并导出 glb/svg/step/3mf/png 产物    | 写产物（本地卷） | `POST /v1/eval format=<ext>` |

一期不提供 `tx` / checkpoint / rollback / undo / reset。

## 3. `eval`（只读）

用途：执行一段 Sculta-Pipe 脚本，返回观察文本、部件几何不变量、差异与警告；不导出二进制、不落盘。

Annotations：`readOnlyHint=true`、`destructiveHint=false`、`idempotentHint=true`、`openWorldHint=false`。

```json
{
  "name": "eval",
  "description": "执行 Sculta-Pipe 脚本并返回观察文本、部件几何不变量、差异与警告；strict 默认开启，失败自动回滚；不导出二进制文件。Sculta-Pipe 语法可用 inspect 获取。",
  "inputSchema": {
    "type": "object",
    "properties": {
      "code": { "type": "string", "minLength": 1, "maxLength": 65536 },
      "strict": { "type": "boolean", "default": true },
      "unit": { "type": "string", "enum": ["m", "cm", "mm", "um", "in", "ft"] },
      "part": { "type": "string", "minLength": 1, "maxLength": 128 }
    },
    "required": ["code"],
    "additionalProperties": false
  }
}
```

输出：

```json
{
  "ok": true,
  "boolean_approximate": false,
  "elapsed_ms": 12.34,
  "text": "part p: WT=ok NM=0 ...",
  "parts": {
    "p": {
      "verts": 8,
      "faces": 6,
      "watertight": true,
      "non_manifold_edges": 0
    }
  },
  "diff": "",
  "warnings": []
}
```

错误：`VALIDATION_ERROR`（参数非法、脚本/请求/响应超预算）、`SCRIPT_ERROR`（语法/运行/严格不变量失败、`ok=false`）、`SCRIPT_LIMIT_EXCEEDED`（语句数超限）、`RATE_LIMITED`、`UPSTREAM_BUSY`、`UPSTREAM_ERROR`、`AUTH_INVALID`。

约束：

- `code` UTF-8 字节数 ≤ `SCULTA_MAX_CODE_BYTES`（默认 65536）；
- `strict` 默认 `true`；`ok=false` 时返回 `SCRIPT_ERROR`，`message` 携带单行化、截断后的诊断；
- 不内联二进制，不写文件。

## 4. `inspect`（只读）

用途：按需返回 Sculta-Pipe 规范；不传 `topic` 返回基础速查，传 `topic` 返回领域规范。

Annotations：`readOnlyHint=true`、`destructiveHint=false`、`idempotentHint=true`、`openWorldHint=false`。

```json
{
  "name": "inspect",
  "description": "只读获取 Sculta-Pipe 语言规范：不传 topic 返回基础速查；传 topic 返回 deform、curves、uv、normals、remesh、scene、stdlib 或 limits 领域规范。",
  "inputSchema": {
    "type": "object",
    "properties": {
      "topic": {
        "type": "string",
        "enum": ["deform", "curves", "uv", "normals", "remesh", "scene", "stdlib", "limits"]
      }
    },
    "additionalProperties": false
  }
}
```

输出：

```json
{
  "topic": "deform",
  "spec": "Sculta-Pipe // Deform, Solidify & Smooth SDF Blending: ..."
}
```

`topic` 为 `null` 时返回基础规范。错误：`VALIDATION_ERROR`、`RATE_LIMITED`、`UPSTREAM_BUSY`、`UPSTREAM_ERROR`、`AUTH_INVALID`。

## 5. `export`（写产物）

用途：执行脚本并导出 `glb` / `svg` / `step` / `3mf` / `png` 产物；写入本地卷后返回带 TTL 的签名下载链接、文件名、字节数与几何不变量。

Annotations：`readOnlyHint=false`、`destructiveHint=false`、`idempotentHint=false`、`openWorldHint=false`。

```json
{
  "name": "export",
  "description": "执行 Sculta-Pipe 脚本并导出 glb、svg、step、3mf 或 png 产物；返回带时效的下载链接、文件名、字节数与几何不变量，不在响应中内联二进制。",
  "inputSchema": {
    "type": "object",
    "properties": {
      "code": { "type": "string", "minLength": 1, "maxLength": 65536 },
      "strict": { "type": "boolean", "default": true },
      "unit": { "type": "string", "enum": ["m", "cm", "mm", "um", "in", "ft"] },
      "part": { "type": "string", "minLength": 1, "maxLength": 128 },
      "format": { "type": "string", "enum": ["glb", "svg", "step", "3mf", "png"] },
      "size": {
        "type": "integer",
        "minimum": 64,
        "maximum": 2048,
        "description": "PNG 渲染尺寸，默认 512；仅 png 生效"
      }
    },
    "required": ["code", "format"],
    "additionalProperties": false
  }
}
```

输出：

```json
{
  "download_url": "https://sculta-connector.sculta-connector.svc:8443/artifacts/0123456789abcdef0123456789abcdef?exp=1800000000&sig=...",
  "filename": "model.glb",
  "size_bytes": 123456,
  "format": "glb",
  "expires_at": "2026-12-25T11:00:00.000Z",
  "invariants": {
    "watertight": true,
    "non_manifold": 0,
    "verts": 1234,
    "faces": 2468,
    "exec_ms": 12.34
  }
}
```

错误：`VALIDATION_ERROR`（参数非法、脚本/产物超预算）、`SCRIPT_ERROR`（含布尔近似导出被拒绝）、`SCRIPT_LIMIT_EXCEEDED`、`RATE_LIMITED`、`UPSTREAM_BUSY`、`UPSTREAM_ERROR`、`AUTH_INVALID`。

约束：

- 产物大小 ≤ `ARTIFACT_MAX_BYTES`（默认 16MiB），否则 `VALIDATION_ERROR`；
- 文件名固定 `model.<format>`；内容类型由格式决定；
- 每次调用生成新产物与新签名链接；`idempotentHint=false`；
- 响应不内联二进制。

## 6. 产物下载

`GET /artifacts/:id?exp=<unix-seconds>&sig=<hmac-base64url>`

- 无内部鉴权；安全依赖 HMAC 签名、128 位随机 ID 与 TTL。
- `sig = base64url(HMAC-SHA256(HMAC-SHA256(CHAM_RAG_INTERNAL_SECRET, "sculta-connector-artifact-download-v1"), "<id>\n<exp>"))`。
- 校验失败、过期、不存在统一返回 `404` `{ "code": "ARTIFACT_NOT_FOUND", "message": "产物不存在或已过期", "retryable": false }`。
- 成功返回二进制，`Content-Type` 按格式设置，`Content-Disposition: attachment; filename="model.<format>"`，`Cache-Control: private, no-store`。

## 7. 错误码

| code                    | HTTP | retryable | 说明                                        |
| ----------------------- | ---: | --------- | ------------------------------------------- |
| `VALIDATION_ERROR`      |  400 | 否        | 参数/格式非法、请求/响应/产物超预算         |
| `AUTH_INVALID`          |  401 | 否        | 内部密钥或断言校验失败                      |
| `ARTIFACT_NOT_FOUND`    |  404 | 否        | 产物不存在、签名非法或已过期                |
| `SCRIPT_ERROR`          |  422 | 否        | 脚本执行/严格不变量失败、布尔近似导出被拒绝 |
| `SCRIPT_LIMIT_EXCEEDED` |  422 | 否        | 语句数超过 sculta-server 上限               |
| `RATE_LIMITED`          |  429 | 是        | 每用户/全局并发超限                         |
| `UPSTREAM_BUSY`         |  503 | 是        | sculta-server worker 队列饱和               |
| `UPSTREAM_ERROR`        |  502 | 是        | sculta-server 不可用、超时或契约不符        |
| `CONNECTOR_UNAVAILABLE` |  503 | 是        | Connector 内部未预期错误                    |
