# 工作台与 Bunny API

在 MiniMax Code 内打开「设置 → API 文档」。模型选择器位于消息栏，模型和访问权限来自当前 V-Scheduler 账号。

- **项目任务。** 打开「工作区文件」，新建或进入一个文件夹，选择「在此开始新任务」。该目录成为任务的工作目录。用左栏工作区选择器和搜索筛选最近任务。打开任务以继续对话，或用「重命名」修改任务名。升级前的任务位于「资料空间」。
- **工作区文件。** 逐级浏览文件夹，上传、下载、预览或将已有文件「加入消息」。支持的文本文件可预览至 1 MiB。Markdown 渲染为富文本，HTML 显示源代码。上传保留原名，每个文件最多 10 MiB。遇到同名文件时，修改本地文件名后重试。
- **后台对话。** 发送消息后可离开页面。重新打开应用会接回当前账号最近一轮正在运行的对话，也可用「转入后台」切换到其他任务，之后从左栏接回运行中的任务。已结束的对话可从最近任务查看。用停止按钮请求取消。运行期间 VOS 服务须保持在线。
- **Bunny。** 选好项目和模型，打开 Bunny 工作台，输入目标并「生成计划」。展开拟定子任务，可编辑名称和执行指令，审阅后选择「确认并行执行」。展开执行结果可继续子任务会话或查看交付物。每个子任务有独立的产出目录。选择「汇总交付物」可根据子任务报告核对目标、结果和缺口。失败或中断时，先检查已产生的文件，再对未完成事项生成新计划。

## 鉴权与格式

以下路径以已安装 MiniMax Code 的 VOS 站点为基址。通过 VOS OAuth2 授权码与 PKCE 流程取得应用访问令牌，发送 `Authorization: Bearer <VOS_TOKEN>`。网关核验身份后访问该账号自己的文件、任务与 V-Scheduler 权限。应用没有额外的角色切换。JSON 请求使用 `Content-Type: application/json`，JSON 响应以 UTF-8 编码。查询参数需做 URL 编码。

路径和名称区分大小写，使用相对工作区路径和斜杠分隔，整条路径最多 1,024 字符，每段最多 255 UTF-8 字节。空目录或工作区代表资料空间。不需要指定可选字段时请省略。绝对路径、空段、点路径、反斜杠和控制字符无效。符号链接不在支持范围内。新调用方使用响应中的相对文件路径。

## 工作区和任务

| 方法及路径 | 请求 | 成功响应 |
| --- | --- | --- |
| GET `/__mc/api/v1/files` | 可选 `directory`（字符串，默认空）。 | 200 `{directory,entries,truncated}`。先按类型、再按名称排序。每项有 `name`、`path`（字符串）和 `kind`（`directory` 或 `file`）。超过 1,000 项时布尔值 `truncated` 为 true。空目录返回 `entries:[]`。 |
| POST `/__mc/api/v1/folders` | `{name,directory?}`，名称必须是单个非空路径段。 | 201 `{path}`（字符串）。创建一层目录。 |
| POST `/__mc/api/v1/files` | `{name,contentBase64,directory?}`。名称必须是单个非空路径段。内容为标准带填充 Base64，解码后最大 10 MiB，空内容创建空文件。 | 200 `{name,path,relativePath,size}`。`size` 为字节数，`path` 为兼容旧调用方保留的服务端路径。同名时保留已有文件。 |
| GET `/__mc/api/v1/files/download` | 查询参数 `path` 必填，指向工作区内的普通文件。 | 200 二进制流。响应头为 `Content-Type: application/octet-stream`、`Content-Disposition: attachment`、`Content-Length`（字节）。 |
| GET `/__mc/api/v1/conversations` | 无输入。 | 200 `{conversations}`，最多 40 项，按最近使用时间倒序。无记录时返回空数组。 |
| PATCH `/__mc/api/v1/conversations` | `{id,title}` 均为字符串。ID 来自任务列表，标题去除首尾空白后为 1–60 字符。 | 200 `{conversation}`。相同名称可重复提交。 |

任务包含字符串 `id,title,workspace`，Unix 毫秒整数 `createdAt,updatedAt`，及最多 400 项的 `messages`。消息包含 `role`（`user` 或 `assistant`），`text`（历史中最多 20,000 字符）和数值计数 `reasoning,tools,shell`（缺省为 0）。重命名不改变最近使用时间。文件面板通过下载接口读取文本预览。

## 对话和断线重连

`POST /__mc/api/v1/chat` 请求字段：

- `prompt` 必填非空字符串。整个 JSON 请求最多 1,000,000 字节。
- `modelId` 可选字符串，取自 `GET /__mc/api/v1/models`。省略、空或未知值使用首个可用模型。
- `sessionId` 可选字符串，空值 null 或省略时创建新会话。继续原任务时使用原工作区。其他账号的会话 ID 返回 404。
- `workspace` 可选字符串，新任务默认为资料空间。继续原会话时，如显式提供，必须匹配原工作区。
- `files` 可选字符串数组，默认空，最多 20 项。每项指向普通文件；兼容当前账号工作区内从上传接口返回的旧版绝对路径。
- `permissionMode` 可选。`smart` 使用自动工具权限策略，`full` 完全放行，`off` 禁用工具。省略或 null 使用账号设置，未知值返回 400。
- `background` 可选布尔值，默认 false。true 表示断开连接后继续，false 表示断开时取消。

HTTP 200 SSE 响应的每个 `data:` 行包含 JSON。后台请求返回响应头 `X-MiniMax-Run-ID`。CLI 事件按原载荷转发，页面使用 `item.started`、`item.updated`、`item.completed` 和 `turn.completed`。结束事件 `gateway.done` 含可为 null 的字符串 `sessionId`、可为 null 的整数 `exitCode`（0 表示成功），停止时另有 `stopped:true`。网关异常以 `gateway.error` 结束，含字符串 `code` 和 `message`。

| 方法及路径 | 请求与响应 |
| --- | --- |
| GET `/__mc/api/v1/runs` | 无输入。200 `{runs}` 列出当前账号的后台运行。每项包含字符串 `id,prompt,workspace` 和可为 null 的字符串 `sessionId`。 |
| GET `/__mc/api/v1/runs?id=...` | 按顺序回放缓存的 SSE 事件后继续直播。缓存最多保留 2 MiB 的 CLI 事件。`gateway.replay_truncated` 表示回放省略了部分事件。结束 10 分钟后不可再接入。 |
| DELETE `/__mc/api/v1/runs?id=...` | 请求异步停止。202 `{stopping}`，仍在运行时布尔值为 true。 |

每账号最多同时运行 4 轮后台对话，同一个已保存会话最多同时运行一轮。运行时超时配置默认 30 分钟。容器重启会中断运行。浏览器断线后重新连接原运行，避免重复提交相同工作。

## Bunny

`GET /__mc/api/v1/bunny` 无查询参数，响应 200 `{jobs}`，只展示最近 50 组。向 `POST /__mc/api/v1/bunny` 发送以下其中一个 JSON 动作，请求最多 24,000 字节。

| `action` | 必填字段 | 可选字段 | 成功响应 |
| --- | --- | --- | --- |
| `plan` | `objective`（去除首尾空白后 1–4,000 字符）、`modelId`（对话模型 ID） | `workspace`（字符串，默认空） | 201 `{job}`（草稿）。调用一次 V-Scheduler，模型请求超时 90 秒，允许 1–4 个可并行事项。 |
| `approve` | `id`（计划 ID）、`modelId`（与草稿相同） | `tasks`（1–4 个对象，各含非空字符串 `title,prompt`；省略使用草稿） | 202 `{job}`，仅能确认一次；创建各自的产出目录，在后台按智能工具权限执行。 |
| `stop` | `id`（执行中的任务组 ID） | — | 202 `{stopping:true}`，请求停止。 |
| `review` | `id`（有结果的终态任务组）、`modelId`（与草稿相同） | — | 200 `{job}`。调用一次模型汇总已有报告，指出缺口。重复请求返回已保存的汇总。 |

任务组含字符串 `id,objective,workspace,modelId,status`、Unix 毫秒 `createdAt`、可为 null 的字符串 `review`（最多 20,000 字符）和子任务数组 `tasks`。子任务含字符串 `title,prompt,status`，`workspace,sessionId,result` 分别为产出目录、会话 ID 和结果，生成以前为 null。标题最多 120 字符，指令最多 4,000 字符，结果最多 20,000 字符。

任务组从 `draft`（待确认）到 `running`（运行中），终态为 `completed`（全部成功）、`failed`（有失败）、`stopped`（用户取消）或 `interrupted`（服务重启中断）。子任务从 `draft` 经 `queued`（待执行）和 `running` 到相同终态。中断后可查阅已有结果，不能直接恢复。每账号同时最多执行一个任务组。轮询 GET 查看进度。重复生成计划会追加草稿，重复确认返回 409。

## 错误与示例

JSON 错误含字符串 `error`，部分错误另有字符串 `detail`。401 时重新取得 VOS 授权，403 时检查账号权限。无法路由的请求返回 404，工作台不支持的 HTTP 方法返回 405，网关未处理的错误返回 500 `internal_error`。

| HTTP 状态 | 错误与处理 |
| --- | --- |
| 400 | `invalid_path`、`invalid_name`、`invalid_attachment`、`invalid_conversation`、`invalid_permission_mode`、`empty_prompt`、`invalid_job`、`invalid_objective`、`invalid_request`、`invalid_plan` 或 JSON 解析错误。修正请求字段后重试。 |
| 404 | `path_not_found`、`conversation_not_found`、`run_not_found` 或 `job_not_found`。刷新列表并确认账号。 |
| 409 | `file_exists`（改名后重试）、`workspace_mismatch`（使用原工作区）、`run_busy` 或 `bunny_busy`（等当前任务完成或停止）、`bunny_not_draft`、`bunny_not_running` 或 `bunny_not_reviewable`（刷新状态）、`no_models` 或 `no_model`（检查并选择可用模型）。 |
| 502 | `scheduler_unavailable`、`bunny_plan_failed` 或 `bunny_review_failed`。检查 V-Scheduler 和所选模型，或重写目标再生成计划。 |

SSE 运行时错误码为 `empty_prompt`、`no_model`、`runtime_start_failed`、`runtime_failed`。CLI 非零退出码表示失败。可先查看诊断和当前任务历史，再决定是否重试。

```bash
curl -H "Authorization: Bearer $VOS_TOKEN" "$VOS_BASE/__mc/api/v1/files?directory=reports"
curl -H "Authorization: Bearer $VOS_TOKEN" -H 'Content-Type: application/json' \
  -d '{"action":"plan","objective":"整理入门指南大纲和示例","modelId":"<catalog-id>","workspace":"reports"}' \
  "$VOS_BASE/__mc/api/v1/bunny"
```

空目录示例 `{"directory":"reports","entries":[],"truncated":false}`。同名上传返回 HTTP 409，响应 `{"error":"file_exists"}`。
