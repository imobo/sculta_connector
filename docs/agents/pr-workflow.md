# PR 审查合并工作流（Gitea）

> 适用于 Gitea 上的同仓分支与 fork PR。合并前必须通过 `pr-quality` 门禁与人工评审。

## 1. 开工前

1. 认领 issue：确认 `assignees` 为空或仅本人；未认领不开工。详见 [issue-tracker.md](issue-tracker.md)。
2. 建隔离分支/worktree：

   ```bash
   git worktree add .worktrees/issue-<n> -b feat/issue-<n>-<slug>
   ```

3. 读 [../../CODING_STANDARDS.md](../../CODING_STANDARDS.md) 与相关设计/契约文档。

## 2. 获取 fork PR

```bash
git fetch origin refs/pull/<n>/head:pr-<n>
git checkout pr-<n>
```

或：

```bash
git fetch origin pull/<n>/head:pr-<n>
```

以实际 Gitea 支持的 ref 为准；获取后确认 head SHA 与 PR 页面一致。

## 3. 合并判定

以 head SHA 是否为 `main` 的祖先为准：

```bash
git fetch origin main
git merge-base --is-ancestor <head-sha> origin/main
echo $?   # 0 = 已合入
```

不要只看 PR 页面状态；API/页面可能滞后。

## 4. 评审清单

- [ ] PR 标题带 issue 号，正文首行 `Closes #<n>`；
- [ ] 变更范围与描述一致，无顺手重构；
- [ ] 质量门禁通过；
- [ ] 契约/工具定义变化已更新文档与快照，并提示重新审批；
- [ ] 安全边界：内部密钥、断言、日志脱敏、跨用户、产物签名与 TTL、并发与预算；
- [ ] 回归风险与验证命令写清；
- [ ] 无密钥、真实断言、签名 URL、敏感 fixture。

## 5. 本地合并

Gitea 的 manually-merged API 不可用时，由有合并权限的评审者使用本地合并：

```bash
git fetch origin main
git checkout main
git merge --no-ff pr-<n> -m "merge: 合入 PR #<n>（issue #<n>）"
git push origin main
```

要求：

- 合并提交信息带 PR 号与 issue 号；
- 不 squash 掉评审历史，除非团队明确要求；
- 合并后跑一次 main 质量门禁；
- 作者不得合并自己的 PR。

## 6. 冲突处理

- 先 rebase/merge `origin/main` 到 PR 分支，解决冲突后再评审；
- 跨 PR 的功能冲突不能只看文本冲突；必须跑相关测试；
- 冲突解决后重新跑质量门禁；
- 不要在合并提交里混入无关修复。

## 7. 保护分支

- `main` 禁止直接 push；
- 必须通过 required check（`pr-quality`）；
- 默认要求至少 1 名评审；**禁止作者直接合并自己的 PR**；
- 项目管理员维护保护规则；任何例外操作须记录原因与审计。

## 8. 合并后

```bash
git worktree remove .worktrees/issue-<n>
git branch -d feat/issue-<n>-<slug>
```

- 确认 issue 已关闭；
- 如契约变化，确认平台已重新审批；
- 如部署变化，按 [../deployment.md](../deployment.md) 发布。

## 9. 相关文档

- [issue-tracker.md](issue-tracker.md)
- [triage-labels.md](triage-labels.md)
- [local-testing-playbook.md](local-testing-playbook.md)
- [../configuration.md](../configuration.md)
- [../deployment.md](../deployment.md)
- [../security.md](../security.md)
- [../../CODING_STANDARDS.md](../../CODING_STANDARDS.md)
