# 本地开发与测试

## 1. 前置

- Node.js 24+（仓库基线 24.x）；npm（提交 `package-lock.json`）。
- 可选：真实 `sculta-server 0.5.0`（本地二进制或 Docker），或使用 `SCULTA_ADAPTER=fake`。

## 2. 安装与启动

```powershell
npm ci
Copy-Item .env.example .env
# 编辑 .env：SCULTA_ADAPTER=fake，替换 CHAM_RAG_INTERNAL_SECRET
npm run dev
```

启动后：

- `GET http://127.0.0.1:8443/healthz` → `{"status":"ok"}`；
- `GET http://127.0.0.1:8443/readyz` → fake 模式下直接 `{"status":"ready"}`；
- `POST http://127.0.0.1:8443/mcp` 需要 `X-Internal-Secret` 与 `X-User-Assertion`。

## 3. 接入真实 sculta-server（可选）

上游构建方式见 `wrong-nebula/sculta` 的 `docs/how-to/deploy-http-server.md`：

```bash
cargo build --release -p sculta-server
./target/release/sculta-server --bind 127.0.0.1:8080 --workers 4
```

或使用上游 `Dockerfile` 构建镜像后运行，并确保映射到本机 8080。随后在 `.env` 设置：

```dotenv
SCULTA_ADAPTER=http
SCULTA_BASE_URL=http://127.0.0.1:8080
```

`/readyz` 会检查 sculta-server `/health`，sidecar 未启动时返回 503。

## 4. 测试

```powershell
npm run test            # 全部单元与集成测试
npm run test:coverage   # 覆盖率与阈值
npm run test:integration # 仅 integration
```

- 单测禁止真实网络与真实 sculta-server：`HttpScultaGateway` 用 mock `fetch`；`FakeScultaGateway` 供 core/transport 测试。
- `tests/integration/mcp.test.ts` 使用官方 MCP SDK 测试客户端 + Fastify 随机端口，覆盖鉴权、工具调用、产物下载、错误映射、响应预算与超时。
- 修改工具定义（名称/描述/inputSchema）后运行 `npx vitest run -u tests/unit/contracts.test.ts` 更新快照，并同步 `docs/api/mcp-tools.md`。
- 新增/修改行覆盖率目标 ≥80%；全仓阈值见 `vitest.config.ts`。

## 5. 质量门禁

```bash
bash scripts/ci/quality_gates.sh
```

等价命令：

```powershell
npm ci
npm run format:check
npm run typecheck
npm run lint
npm run test:coverage
npm run build
```

## 6. 本地验证产物

fake 模式下 `export` 返回的 `download_url` 使用请求 `Host` + `X-Forwarded-Proto` 推导；若通过 MCP 客户端调用，记得带 `x-forwarded-proto: http` 或配置 `ARTIFACT_PUBLIC_BASE_URL`。集成测试已覆盖该路径。

## 7. 故障排查

| 现象         | 排查                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------- |
| `readyz` 503 | `SCULTA_ADAPTER=http` 时 sculta-server `/health` 是否可达；`SCULTA_BASE_URL` 是否正确                 |
| 启动失败     | 对照 [../configuration.md](../configuration.md) 启动校验规则；`CHAM_RAG_INTERNAL_SECRET` ≥32 字符     |
| MCP 鉴权失败 | `AUTH_INVALID`：`X-Internal-Secret` 是否匹配；断言 `iss`/`aud=sculta`/`exp≤60s`/时钟偏差              |
| 产物下载 404 | 产物是否过期被清理；签名是否被改写；`Host`/`X-Forwarded-Proto` 或 `ARTIFACT_PUBLIC_BASE_URL` 是否正确 |
| 并发超限     | `RATE_LIMITED`：检查 `SCULTA_PER_USER_CONCURRENCY` / `SCULTA_GLOBAL_MAX_CONCURRENCY`                  |
| 端口冲突     | 8443 是否被占用；改本地 `MCP_PORT`                                                                    |

## 8. 相关文档

- [pr-workflow.md](pr-workflow.md)
- [issue-tracker.md](issue-tracker.md)
- [../configuration.md](../configuration.md)
- [../deployment.md](../deployment.md)
- [../../CODING_STANDARDS.md](../../CODING_STANDARDS.md)
