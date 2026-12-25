# Issue tracker: Gitea

本仓库的 issue 记录在自建 Gitea（`http://192.168.167.3/ruancuishan/sculta_connector`）。`origin` 同时推送到 Gitea 与 GitHub（`https://github.com/imobo/sculta_connector.git`），issue 与 PR 以 Gitea 为准。本机未安装 tea/gh/glab，统一使用 Gitea REST API。

## 认证

从 git credential helper 动态获取，避免明文落盘：

```powershell
$env:GIT_TERMINAL_PROMPT = '0'
$lines = ("protocol=http`nhost=192.168.167.3`n" | git credential fill)
$user = ($lines | Where-Object { $_ -like 'username=*' }) -replace '^username=',''
$pass = ($lines | Where-Object { $_ -like 'password=*' }) -replace '^password=',''
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$user`:$pass"))
```

API Base：`http://192.168.167.3/api/v1/repos/ruancuishan/sculta_connector`

## 约定

- **创建 issue**：`POST $API/issues`，body `{"title":"...","body":"..."}`
- **读取 issue**：`GET $API/issues/<n>`；评论 `GET $API/issues/<n>/comments`
- **列出 issue**：`GET $API/issues?state=open`，支持 `labels=` / `assignee=` 过滤
- **评论**：`POST $API/issues/<n>/comments`，body `{"body":"..."}`
- **打/去标签**：`PUT $API/issues/<n>/labels`，body `{"labels":[<数字ID>]}`（全量替换；ID 从 `GET $API/labels` 获取；`PATCH` + 名字数组在本 Gitea 版本静默不生效）
- **认领**：先 `GET $API/issues/<n>` 确认无他人，再 `PATCH` body `{"assignees":["<login>"]}`；回读校验；不生效用 `POST $API/issues/<n>/assignees` 兜底
- **关闭**：`PATCH $API/issues/<n>`，body `{"state":"closed"}`
- **创建标签**：`POST $API/labels`，body `{"name":"...","color":"RRGGBB"}`

## 中文内容编码

PowerShell 5 的 `Invoke-RestMethod` 默认编码会把中文变成 `?`。统一做法：

1. JSON 请求体保存为 UTF-8（无 BOM）；
2. 用 `curl.exe --data-binary "@body.json"`，显式带 `Content-Type: application/json; charset=utf-8`；
3. 写入后 `GET` 回读，确认中文正常。

长正文跨越 UTF-8 4KB 边界时可能出现 `U+FFFD`（cham_rag 已实际观测）。写入后统计替换字符；如需规避，在正文前加 ASCII 前缀 `<!--pad-->` 后重试。

## Pull requests 作为请求面

**否**。

## 当技能说 "publish to the issue tracker"

创建一条 Gitea issue。

## 当技能说 "fetch the relevant ticket"

`GET $API/issues/<number>`。
