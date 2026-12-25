# sculta-connector GitOps 清单

本目录是 Sculta Connector 的 Kubernetes 清单模板；生产真源建议放入 GitOps 仓库的 `sculta-connector/` 目录，由 ArgoCD 同步。

## 文件

| 文件                 | 用途                                                                     |
| -------------------- | ------------------------------------------------------------------------ |
| `namespace.yaml`     | `sculta-connector` 命名空间                                              |
| `configmap.yaml`     | 非敏感配置（上游地址、并发、产物 TTL、TLS 路径）                         |
| `deployment.yaml`    | 单副本 `Recreate`、双容器（Connector + sculta-server sidecar）、TLS 探针 |
| `service.yaml`       | ClusterIP `sculta-connector:8443`                                        |
| `networkpolicy.yaml` | 仅允许 `cham-rag` 命名空间访问 8443                                      |

## 部署前置

### 1. Secret `sculta-connector-secrets`（Opaque）

至少包含：

- `CHAM_RAG_INTERNAL_SECRET`：必须与 RAG 平台现有值一致；同时用于断言 HS256 与产物下载签名密钥派生。

示例变量见 [deploy/secrets/sculta-connector-secrets.env.example](../../../deploy/secrets/sculta-connector-secrets.env.example)。生产应通过 SealedSecret / 外部密钥管理注入，禁止提交明文。

### 2. Secret `sculta-connector-tls`（`kubernetes.io/tls`）

包含 `tls.crt` / `tls.key`；SAN 至少覆盖：

- `sculta-connector.sculta-connector.svc`
- `sculta-connector.sculta-connector.svc.cluster.local`

证书信任注入方式与 OA Connector 相同（平台 `cham-ca` 固定信任锚）。

### 3. 镜像

- Connector：`192.168.167.4/opsadmin/sculta-connector:<tag>`（本仓库 `Dockerfile` 构建）。
- sidecar：`192.168.167.4/opsadmin/sculta-server:0.5.0`（上游 `FROM scratch` 镜像，需提前同步到 Harbor，固定版本，禁止 `latest`）。
- `harbor-secret` 镜像拉取凭据需存在于 `sculta-connector` 命名空间。

## 产物卷与副本

- Connector 使用 `emptyDir` 挂载 `/var/lib/sculta-connector/artifacts`；Pod 重建后旧链接提前失效（404），属预期行为。
- 一期 `replicas: 1` + `Recreate`，避免多副本签名链接落到没有产物的 Pod。
- 过期产物由 Connector 按 `ARTIFACT_CLEANUP_INTERVAL_SECONDS` 周期清理。

## 平台侧配合

- `cham_rag` 的 `settings.yml` 增加 `allowed_private_hosts`、`read_only_tools: mcp__sculta__inspect`。
- 管理员在 `McpServersPage` 注册/测试/审批 `slug=sculta`（`trust_level=verified`、`schema_fixed`）。
- 产物下载由平台后端代理签名 URL，或扩展 `artifact_storage.py` 白名单。
