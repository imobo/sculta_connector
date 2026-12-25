# 文档索引

本目录是 Sculta Connector 的仓库内文档唯一入口。文档与代码同 PR 维护，不依赖仓库外文档。

## 顶层文档

| 文档                                          | 内容                                 | 何时阅读        |
| --------------------------------------------- | ------------------------------------ | --------------- |
| [readme.md](../readme.md)                     | 项目门面、能力边界、快速开始、端口   | 初次上手        |
| [AGENTS.md](../AGENTS.md)                     | AI 代理入口、工作流闸门、文档导航    | 开工前          |
| [CODING_STANDARDS.md](../CODING_STANDARDS.md) | 编码、错误处理、安全、测试、交付规范 | 写代码前        |
| [GLOSSARY.md](../GLOSSARY.md)                 | 领域术语与禁用同义词                 | 讨论设计/命名时 |

## 设计与决策

| 文档                                                     | 内容                                 |
| -------------------------------------------------------- | ------------------------------------ |
| [design/sculta-connector.md](design/sculta-connector.md) | 架构、模块与接缝、关键流程与一期决策 |

## API 契约

| 文档                                 | 内容                               |
| ------------------------------------ | ---------------------------------- |
| [api/mcp-tools.md](api/mcp-tools.md) | MCP 工具定义、产物下载契约与错误码 |

## 配置与部署

| 文档                                                                                    | 内容                                                 |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [configuration.md](configuration.md)                                                    | 环境变量、默认值、启动校验、密钥与签名               |
| [deployment.md](deployment.md)                                                          | 镜像、sculta-server sidecar、K8s、TLS、NetworkPolicy |
| [deploy/gitops/sculta-connector/README.md](../deploy/gitops/sculta-connector/README.md) | K8s 清单、Secret、产物卷                             |
| [.env.example](../.env.example)                                                         | 本地开发环境变量模板                                 |

## 运维与安全

| 文档                       | 内容                           |
| -------------------------- | ------------------------------ |
| [security.md](security.md) | 信任边界、威胁与控制、GPL 边界 |

## 工程与测试

| 文档                                                                 | 内容                 |
| -------------------------------------------------------------------- | -------------------- |
| [agents/local-testing-playbook.md](agents/local-testing-playbook.md) | 本地开发、测试与门禁 |
| [agents/pr-workflow.md](agents/pr-workflow.md)                       | Gitea PR 审查合并    |

## Agent skills

| 文档                                               | 内容                         |
| -------------------------------------------------- | ---------------------------- |
| [agents/issue-tracker.md](agents/issue-tracker.md) | Gitea issue tracker 操作约定 |
| [agents/triage-labels.md](agents/triage-labels.md) | 五类 triage 标签映射         |
| [agents/domain.md](agents/domain.md)               | GLOSSARY / 设计决策消费规则  |

## 约定

- 文档中的路径均为仓库内相对路径；不引用仓库外文档作为规范真源。
- 新增端点、工具、错误码、配置项、架构决策时，同一 PR 更新对应文档与索引。
- 设计文档与 API 契约是实现的真源；实现与文档不一致时，以文档评审结论为准并同 PR 修正。
