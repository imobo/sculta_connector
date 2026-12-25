# 部署

## 1. 形态

一个 Pod 内两个容器：

| 容器               | 镜像                                                       | 职责                            | 监听                            |
| ------------------ | ---------------------------------------------------------- | ------------------------------- | ------------------------------- |
| `sculta-connector` | 本仓库 `Dockerfile` 构建                                   | MCP、鉴权、预算、并发、产物存储 | `0.0.0.0:8443`（TLS）           |
| `sculta-server`    | 固定版本 `sculta-server:0.5.0`（上游 `FROM scratch` 镜像） | 无状态建模计算                  | `127.0.0.1:8080`（仅 loopback） |

- 两容器共享 Pod 网络命名空间；Connector 通过 `SCULTA_BASE_URL=http://127.0.0.1:8080` 访问 sidecar。
- sidecar 启动参数：`--bind 127.0.0.1:8080 --workers 4`；仅监听 loopback，不暴露到 Pod 外。
- 上游镜像必须固定版本并镜像到内部 Harbor（`192.168.167.4/opsadmin/sculta-server:0.5.0`）；禁止 `latest`。
- 上游二进制不修改；GPL 合规边界见 [security.md](security.md)。

## 2. 构建 Connector 镜像

```bash
docker build -t 192.168.167.4/opsadmin/sculta-connector:0.1.0 .
```

- 多阶段构建，运行时基于 `node:24-bookworm-slim`（内网代理镜像），非 root（`node` 用户），仅复制 `dist`、`node_modules`、`package.json`。
- 运行时 `ARTIFACT_DIR=/var/lib/sculta-connector/artifacts`。
- 暴露 `8443`；健康检查使用 `/healthz`。

## 3. Kubernetes 清单

模板在 [deploy/gitops/sculta-connector](../../deploy/gitops/sculta-connector/README.md)：

| 文件                 | 用途                                                                     |
| -------------------- | ------------------------------------------------------------------------ |
| `namespace.yaml`     | `sculta-connector` 命名空间                                              |
| `configmap.yaml`     | 非敏感配置（上游地址、并发、产物 TTL 等）                                |
| `deployment.yaml`    | 单副本 `Recreate`、双容器（Connector + sculta-server sidecar）、TLS 探针 |
| `service.yaml`       | ClusterIP `sculta-connector:8443`                                        |
| `networkpolicy.yaml` | 仅允许 `cham-rag` 命名空间访问 8443                                      |

部署前置：

1. Secret `sculta-connector-secrets`（Opaque）包含 `CHAM_RAG_INTERNAL_SECRET`，值必须与 RAG 平台一致。
2. Secret `sculta-connector-tls`（`kubernetes.io/tls`）包含 `tls.crt` / `tls.key`，SAN 至少覆盖：
   - `sculta-connector.sculta-connector.svc`
   - `sculta-connector.sculta-connector.svc.cluster.local`
3. 平台 `cham-ca` 信任锚已包含该证书（与 OA Connector 同流程）。

## 4. 副本与产物卷

- 一期使用 `replicas: 1` + `strategy: Recreate`：产物落 Pod 本地 `emptyDir`，签名下载链接指向 ClusterIP；多副本会导致下载请求落到没有该产物的 Pod。
- `emptyDir` 在 Pod 重启/重建后清空，既有下载链接会提前失效（返回 404），属预期行为；TTL 到期由 Connector 周期清理。
- 后续需要多副本时，先把 `ArtifactStore` 适配器替换为对象存储，再评估滚动更新。

## 5. 探针与资源

- `readinessProbe`：`HTTPS GET /readyz:8443`，检查 sculta-server `/health`（有界 2s）。
- `livenessProbe`：`HTTPS GET /healthz:8443`，不触达上游。
- 资源建议：
  - Connector：requests `100m/256Mi`，limits `500m/512Mi`；
  - sculta-server：requests `100m/64Mi`，limits `2/512Mi`（CSG boolean/高细分渲染可能吃 CPU，按实际负载调整）。
- `securityContext`：Pod `runAsNonRoot: true`、`runAsUser: 1000`、`fsGroup: 1000`；容器 `allowPrivilegeEscalation: false`、`readOnlyRootFilesystem: true`、`capabilities.drop: ["ALL"]`。
- 两容器均挂载 `/tmp` 与产物卷（仅 Connector 需要产物卷）。

## 6. NetworkPolicy

- 仅允许 `cham-rag` 命名空间的 Pod 访问 Connector 的 `8443/TCP`（MCP 调用与产物下载代理）。
- Connector 不需要访问集群外网络；sidecar 只在 Pod 内 loopback 通信。
- 不暴露 ingress/NodePort，只提供 ClusterIP Service。

## 7. 平台侧集成（cham_rag）

- `settings.yml`：
  - `mcp.allowed_private_hosts` 增加 `sculta-connector.sculta-connector.svc`；
  - `mcp.read_only_tools` 增加 `mcp__sculta__inspect`；
  - `export` 按 artifact 或 write（`write_policy` 默认 auto）。
- 管理员在 `McpServersPage` 注册/测试/审批 `slug=sculta`，`trust_level=verified`、`schema_fixed`。
- 产物下载：平台后端代理下载签名 URL，或扩展 `artifact_storage.py` 白名单（`.glb/.svg/.step/.3mf/.png`）。
- 平台 MCP 客户端只取 `content.text`，PNG 预览走 URL 由前端渲染。

## 8. 升级与回滚

- 上游 `sculta-server` 升级会改变响应契约，必须：
  1. 固定新版本并更新镜像 tag；
  2. 更新契约测试与 `docs/api/mcp-tools.md`；
  3. 平台重新审批 manifest hash。
- Connector 工具定义（名称/描述/inputSchema）变化同样触发平台重新审批。
- 回滚通过 GitOps 回退镜像 tag 与 ConfigMap；产物为短生命周期，无需数据迁移。
