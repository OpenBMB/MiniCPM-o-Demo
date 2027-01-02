# SubAgent 沙箱

SubAgent 的上传、工具调用、进度和 tool result 回灌沿用原有流程，执行环境使用 E2B 沙箱。

- 浏览器沿用 `minicpmo_client_id`，服务器用 HttpOnly cookie 校验归属；每个 client 对应一个独立 workspace/sandbox。
- 文件留在沙箱内；刷新页面、结束语音会话不会删除它。服务重启后从 `SUBAGENT_STATE_DIR` 重连已有沙箱。
- 沙箱默认 1 小时无活动后到期，活动时续期；到期后创建空沙箱，文件不作永久保存。任务事件暂存内存，服务重启后不恢复。
- 同一 workspace 的任务串行。Claude Code 允许工作区读写、WebSearch/WebFetch，禁用 Bash。

## 配置

| 环境变量 | 内容 |
|---|---|
| `E2B_API_KEY` | E2B API Key，只在服务端配置 |
| `E2B_DOMAIN` | E2B 服务域名；使用自托管服务时填写 |
| `SUBAGENT_E2B_TEMPLATE` | 沙箱模板名，模板内需包含工作区和所需的 Claude Code 运行环境 |
| `SUBAGENT_CLAUDE_SETTINGS` | 仓库外 JSON，`env` 含 `ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN` |
| `SUBAGENT_STATE_DIR` | 持久运行目录，保存身份关联和沙箱连接信息 |
| `SUBAGENT_MODEL` | 可选，Claude CLI 模型名 |
| `SUBAGENT_BOOTSTRAP_CLAUDE_VERSION` | 可选，基础模板缺 CLI 时安装指定版本和 Node 22 到沙箱用户目录 |

未配置必需项时，`subagent` 场景关闭并返回 503，其余场景不受影响。首次创建沙箱可能需要安装 CLI；页面工作区就绪后可先上传文件，再开始语音对话委派任务。

## API

API 前缀为 `/api/demos/subagent`，所有请求携带 `X-Client-ID` 和同源 cookie：

1. `POST /identity` 获取当前用户的 workspace，并设置 cookie。
2. `POST /workspaces/:id` 打开/重连沙箱。
3. `POST /workspaces/:id/files` 上传 `{name, content_base64}`，单文件上限 20 MiB。
4. `POST /tasks` 提交 `{workspace_id, tool_call_id, name, arguments, language}`。
5. `GET /tasks/:id/events?after=0` 轮询 `progress/result/error`。
6. `GET /workspaces/:id/files` 列文件；`DELETE /workspaces/:id` 销毁空闲沙箱。

client ID 是匿名浏览器标识，不是账号登录；清理浏览器存储后不能找回原工作区。凭据只在服务端和沙箱执行进程中使用，不传入前端构建。
