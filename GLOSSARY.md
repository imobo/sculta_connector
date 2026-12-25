# 术语表

| 术语          | 英文/标识符         | 含义                                                                                                           |
| ------------- | ------------------- | -------------------------------------------------------------------------------------------------------------- |
| Sculta        | Sculta              | 纯 Rust 无头 3D 建模引擎，支持 CLI / WASM / MCP / HTTP 服务。                                                  |
| sculta-server | sculta-server       | 上游无状态 HTTP 服务，提供 `/health`、`/spec`、`/v1/eval`、`/v1/process`。                                     |
| Sculta-Pipe   | Sculta-Pipe         | sculta 的建模脚本语言；默认 Z-up、水密校验、单位默认米。                                                       |
| Connector     | sculta-connector    | 本仓库实现的薄 MCP 微服务，位于 RAG 平台与 sculta-server 之间。                                                |
| 内部断言      | internal assertion  | 平台签发的 HS256 JWT，承载 `sub`（用户身份）、`aud=sculta`、`exp`、`jti`。                                     |
| 观察          | observation         | `/v1/eval format=json` 的返回：`ok`、`elapsed_ms`、`text`、`parts`、`diff`、`warnings`。                       |
| 不变量        | invariants          | 网格几何质量指标：`watertight`、`non_manifold_edges`、`verts`、`faces` 等。                                    |
| 规范 topic    | spec topic          | `inspect` 按需返回的领域语言规范：`deform`、`curves`、`uv`、`normals`、`remesh`、`scene`、`stdlib`、`limits`。 |
| 产物          | artifact            | `export` 生成并写入本地卷的二进制文件（`.glb/.svg/.step/.3mf/.png`）。                                         |
| 产物回执      | export receipt      | `export` 返回的 `{download_url, filename, size_bytes, format, expires_at, invariants}`。                       |
| 签名下载链接  | signed download url | 由内部密钥域分离派生的 HMAC 签名链接，绑定产物 ID 与过期时间。                                                 |
| 并发闸        | concurrency gate    | 单副本进程内限制每用户与全局同时执行的 sculta 计算任务。                                                       |
| 响应预算      | response budget     | 单次 MCP 响应按实际报文计量不超过 256KB；单次调用不超过 30s。                                                  |
| 上游          | upstream            | 本仓库语境下指 `sculta-server`。                                                                               |
| 平台          | platform            | RAG 平台（cham_rag），通过 MCP 客户端调用 Connector。                                                          |
