# Domain Docs

工程技能在探索代码库前如何消费本仓库的领域文档。

## 探索前先读

- 根目录 `GLOSSARY.md`；
- `docs/design/sculta-connector.md`（架构、模块与一期决策）；
- `docs/adr/` 中与当前工作相关的 ADR（目录尚不存在时静默跳过）。

文件不存在时静默跳过，不要提示缺失或建议立即创建；由 `/domain-modeling` 在真正产生术语或决策时惰性创建。

## 文件结构（single-context）

```text
/
├── GLOSSARY.md
├── docs/
│   ├── design/sculta-connector.md
│   └── adr/          # 当前无；由 /domain-modeling 按需创建
└── src/
```

## 使用术语表词汇

输出中的领域概念（issue 标题、重构提案、假设、测试名）必须使用 `GLOSSARY.md` 的定义，不要漂移到它明确避免的同义词。若概念不在表中，先判断是否在发明项目不用的语言；若是真实缺口，留给 `/domain-modeling`。

## 标记 ADR 冲突

若输出与现有 ADR（或 `docs/design/sculta-connector.md` 中的一期决策）矛盾，显式指出，不要静默覆盖：

> _与 ADR-0007（...）冲突，但值得重新讨论，因为……_
