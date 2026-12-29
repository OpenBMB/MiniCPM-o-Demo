"""subagent 场景的工具执行器：在 E2B Sandbox 内运行 headless Claude Code。

隔离边界（每个 client 工作区一个 Sandbox）：

- 每个工作区对应一个 E2B Sandbox 和一个独立远端目录 ``<root>/<workspace_id>/``；
- 用户上传文件直接写入该 Sandbox，不落宿主机业务目录；
- Claude Code 只能读写工作区、使用 WebSearch / WebFetch，Bash 被禁止；
- Claude 的 HOME 与配置目录固定在 Sandbox 内，不读取宿主机 ``~/.claude``；
- 网关地址 / 密钥由部署者指定的 settings 文件提供，只在执行命令时传给 Sandbox，
  不写仓库、不写日志，也不暴露给浏览器。

用谁的 Claude Code、谁的 E2B 模板和账号，必须由部署者显式配置。缺配置时整个
SubAgent 场景由 ``require_configured`` 返回 503，不会回退到宿主机 CLI 或任何人的默认账号。

回灌形态按 sub_agent 场景约定：

- ``delegate_task``：``PROGRESS:`` 行变成 standalone 进度；最终口语结论作为 tool result。
  同一工作区的委派排队，并在同一 Sandbox 中接续同一段 Claude 对话。
- ``web_search`` / ``calculate``：Claude 按 JSON 回答，由这里格式化成模型约定的扁平文本。
"""

from __future__ import annotations

import asyncio
import inspect
import json
import logging
import os
import re
import shlex
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Optional

logger = logging.getLogger("gallery.subagent")

TASK_TIMEOUT_SEC = float(os.environ.get("SUBAGENT_TASK_TIMEOUT_SEC") or 900)
SANDBOX_TIMEOUT_SEC = float(os.environ.get("SUBAGENT_E2B_SANDBOX_TIMEOUT_SEC") or 3600)
MAX_TURNS = int(os.environ.get("SUBAGENT_MAX_TURNS") or 40)
REMOTE_WORKSPACE_ROOT = os.environ.get("SUBAGENT_E2B_WORKSPACE_ROOT") or "/home/user/workspace"
REMOTE_CLAUDE_HOME = os.environ.get("SUBAGENT_E2B_CLAUDE_HOME") or "/home/user/.claude-config"

WORKSPACE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
PROGRESS_RE = re.compile(r"^\s*PROGRESS\s*[:：]\s*(.+?)\s*$")
HANDLED_TOOLS = ("delegate_task", "web_search", "calculate")
# 部署者必须显式提供；缺任何一个，本场景全部接口 503。
REQUIRED_ENV = (
    "E2B_API_KEY",
    "E2B_DOMAIN",
    "SUBAGENT_E2B_TEMPLATE",
    "SUBAGENT_CLAUDE_SETTINGS",
    "SUBAGENT_STATE_DIR",
)


def missing_config() -> list[str]:
    """未配置或配置不可读的必需项；用于在进入 SubAgent 前关闭场景。"""

    missing = [name for name in REQUIRED_ENV if not os.environ.get(name)]
    if "SUBAGENT_CLAUDE_SETTINGS" not in missing:
        try:
            _load_claude_settings_env()
        except RuntimeError:
            missing.append("SUBAGENT_CLAUDE_SETTINGS")
    return missing


EventKind = Literal["progress", "result", "error"]


@dataclass
class TaskEvent:
    """任务事件。progress → 前端以 standalone 注入；result → 以 tool result 回灌。"""

    seq: int
    kind: EventKind
    text: str


@dataclass
class Task:
    """一次工具调用的执行状态。"""

    task_id: str
    workspace_id: str
    tool_call_id: str
    tool_name: str
    arguments: dict[str, Any]
    language: str
    events: list[TaskEvent] = field(default_factory=list)
    done: bool = False
    started_at: float = field(default_factory=time.time)
    claude_session_id: Optional[str] = None
    event_lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def emit(self, kind: EventKind, text: str) -> None:
        # E2B 的 stdout callback 在线程池里执行；轮询协程会同时读取事件。
        with self.event_lock:
            self.events.append(TaskEvent(len(self.events), kind, text))
            if kind in ("result", "error"):
                self.done = True

    def events_after(self, after: int) -> tuple[list[TaskEvent], bool]:
        with self.event_lock:
            return [e for e in self.events if e.seq >= after], self.done

    def is_done(self) -> bool:
        with self.event_lock:
            return self.done


@dataclass
class Workspace:
    """一个用户工作区的 E2B Sandbox 与可接续的 Claude 对话。"""

    workspace_id: str
    path: str
    sandbox: Any = None
    sandbox_id: Optional[str] = None
    claude_session_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    claude_session_started: bool = False
    create_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    execute_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    tasks: list[str] = field(default_factory=list)


class SubagentRunner:
    """进程内的任务表；场景服务单进程，够用。"""

    def __init__(self) -> None:
        self.tasks: dict[str, Task] = {}
        self.workspaces: dict[str, Workspace] = {}

    def _metadata_path(self, workspace_id: str) -> Path:
        self._workspace_path(workspace_id)
        root = Path(os.environ["SUBAGENT_STATE_DIR"]) / "workspaces"
        root.mkdir(parents=True, exist_ok=True, mode=0o700)
        return root / f"{workspace_id}.json"

    def _save(self, ws: Workspace) -> None:
        path = self._metadata_path(ws.workspace_id)
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps({"sandbox_id": ws.sandbox_id,
            "claude_session_id": ws.claude_session_id,
            "claude_session_started": ws.claude_session_started}))
        temp.chmod(0o600)
        temp.replace(path)

    # ---------------------------------------------------------------- workspace

    @staticmethod
    def _workspace_path(workspace_id: str) -> str:
        if not WORKSPACE_ID_RE.match(workspace_id or ""):
            raise ValueError("workspace_id 只能是 8-64 位字母、数字、下划线或连字符")
        return f"{REMOTE_WORKSPACE_ROOT.rstrip('/')}/{workspace_id}"

    async def open_workspace(self, workspace_id: str) -> Workspace:
        """取或创建会话 Sandbox；返回 remote workspace 路径而不是宿主机路径。"""

        ws = self.workspaces.get(workspace_id)
        if ws is None:
            ws = Workspace(workspace_id=workspace_id, path=self._workspace_path(workspace_id))
            path = self._metadata_path(workspace_id)
            if path.exists():
                saved = json.loads(path.read_text())
                ws.sandbox_id = saved.get("sandbox_id")
                ws.claude_session_id = saved.get("claude_session_id") or ws.claude_session_id
                ws.claude_session_started = bool(saved.get("claude_session_started"))
            self.workspaces[workspace_id] = ws
        await self._ensure_sandbox(ws)
        return ws

    def workspace(self, workspace_id: str) -> Workspace:
        """读取已打开的工作区；用于同步校验和任务登记。"""

        self._workspace_path(workspace_id)
        ws = self.workspaces.get(workspace_id)
        if ws is None:
            raise ValueError("工作区尚未创建")
        return ws

    async def _ensure_sandbox(self, ws: Workspace) -> Any:
        async with ws.create_lock:
            if ws.sandbox is not None:
                if await asyncio.to_thread(ws.sandbox.is_running):
                    return ws.sandbox
                ws.sandbox = None
            from e2b_code_interpreter import Sandbox
            if ws.sandbox_id:
                try:
                    ws.sandbox = await asyncio.to_thread(Sandbox.connect, ws.sandbox_id,
                        timeout=int(SANDBOX_TIMEOUT_SEC), validate_api_key=False)
                    return ws.sandbox
                except Exception as exc:
                    from e2b.exceptions import NotFoundException
                    if not isinstance(exc, NotFoundException):
                        raise RuntimeError("暂时无法连接已有沙箱，请重试") from exc
                    logger.info("[subagent] sandbox expired workspace=%s", ws.workspace_id)
                    ws.sandbox_id = None
                    ws.claude_session_id = str(uuid.uuid4())
                    ws.claude_session_started = False
            try:
                ws.sandbox = await asyncio.to_thread(create_sandbox, ws.path)
            except Exception as exc:
                logger.error("[subagent] sandbox creation failed workspace=%s type=%s",
                    ws.workspace_id, type(exc).__name__)
                raise RuntimeError("沙箱创建失败，请稍后重试；详情见服务端日志") from exc
            ws.sandbox_id = ws.sandbox.sandbox_id
            self._save(ws)
            logger.info("[subagent] sandbox ready workspace=%s sandbox=%s", ws.workspace_id, ws.sandbox_id)
            return ws.sandbox

    async def list_files(self, workspace_id: str) -> list[dict[str, Any]]:
        ws = await self.open_workspace(workspace_id)
        async with ws.execute_lock:
            entries = await asyncio.to_thread(ws.sandbox.files.list, ws.path)
        files: list[dict[str, Any]] = []
        for entry in entries or []:
            if bool(getattr(entry, "is_dir", False)):
                continue
            entry_type = str(getattr(entry, "type", "") or "").lower()
            name = str(getattr(entry, "name", "") or "")
            path = str(getattr(entry, "path", "") or "")
            if entry_type and entry_type not in ("file", "filetype.file"):
                continue
            if not name:
                name = path.rstrip("/").rsplit("/", 1)[-1]
            if not name:
                continue
            files.append({"name": name, "size": int(getattr(entry, "size", 0) or 0)})
        return sorted(files, key=lambda item: item["name"])

    async def write_file(self, workspace_id: str, name: str, data: bytes) -> str:
        ws = await self.open_workspace(workspace_id)
        target = f"{ws.path.rstrip('/')}/{name}"
        async with ws.execute_lock:
            await asyncio.to_thread(ws.sandbox.files.write, target, data)
        return target

    async def close_workspace(self, workspace_id: str) -> bool:
        """Destroy the E2B sandbox and forget the in-process workspace.

        The operation is idempotent. A still-running command is interrupted by
        the remote kill; the API caller is ending the owning conversation.
        """
        self._workspace_path(workspace_id)
        ws = self.workspaces.get(workspace_id)
        metadata = self._metadata_path(workspace_id)
        if ws and any(not self.tasks[t].is_done() for t in ws.tasks):
            raise ValueError("任务进行中，暂时无法删除工作区")
        sandbox_id = ws.sandbox_id if ws else None
        if not sandbox_id and metadata.exists():
            sandbox_id = json.loads(metadata.read_text()).get("sandbox_id")
        if sandbox_id:
            from e2b_code_interpreter import Sandbox
            from e2b.exceptions import NotFoundException
            try:
                if ws and ws.sandbox:
                    await asyncio.to_thread(ws.sandbox.kill)
                else:
                    await asyncio.to_thread(Sandbox.kill, sandbox_id, validate_api_key=False)
            except NotFoundException:
                pass
        self.workspaces.pop(workspace_id, None)
        metadata.unlink(missing_ok=True)
        logger.info("[subagent] sandbox closed workspace=%s", workspace_id)
        return bool(sandbox_id)

    # ---------------------------------------------------------------- tasks

    def submit(self, *, workspace_id: str, tool_call_id: str, tool_name: str,
               arguments: dict[str, Any], language: str) -> Task:
        """登记并异步启动一次工具执行。"""

        if tool_name not in HANDLED_TOOLS:
            raise ValueError(f"subagent 不处理工具 {tool_name!r}（只处理 {', '.join(HANDLED_TOOLS)}）")
        ws = self.workspace(workspace_id)
        for existing_id in ws.tasks:
            existing = self.tasks[existing_id]
            if tool_call_id and existing.tool_call_id == tool_call_id:
                return existing
        task = Task(task_id=uuid.uuid4().hex[:16], workspace_id=workspace_id,
                    tool_call_id=tool_call_id, tool_name=tool_name,
                    arguments=dict(arguments or {}),
                    language="en" if language == "en" else "zh")
        self.tasks[task.task_id] = task
        ws.tasks.append(task.task_id)
        asyncio.get_running_loop().create_task(self._run(task, ws))
        return task

    def events_after(self, task_id: str, after: int) -> tuple[list[TaskEvent], bool]:
        task = self.tasks.get(task_id)
        if task is None:
            raise KeyError(task_id)
        return task.events_after(after)

    async def _run(self, task: Task, ws: Workspace) -> None:
        try:
            if task.tool_name == "delegate_task" and not str(task.arguments.get("message") or "").strip():
                task.emit("result", self._delegate_status(ws, task))
                return
            async with ws.execute_lock:
                await self._ensure_sandbox(ws)
                # Renew on activity; a crashed service still has a bounded remote lifetime.
                await asyncio.to_thread(ws.sandbox.set_timeout, int(SANDBOX_TIMEOUT_SEC))
                resume = task.tool_name == "delegate_task" and ws.claude_session_started
                await asyncio.to_thread(run_claude_in_sandbox, task, ws, resume=resume)
                if task.tool_name == "delegate_task" and task.events_after(0)[0][-1].kind == "result":
                    ws.claude_session_started = True
                self._save(ws)
            logger.info("[subagent] task finished workspace=%s task=%s", ws.workspace_id, task.task_id)
        except Exception as exc:
            logger.error("[subagent] task failed workspace=%s task=%s type=%s",
                ws.workspace_id, task.task_id, type(exc).__name__)
            if not task.is_done():
                task.emit("error", "沙箱任务执行失败，请稍后重试。")

    def _delegate_status(self, ws: Workspace, task: Task) -> str:
        """delegate_task 的查询形态（不带 message）：这里给一句如实的状态。"""

        running = [self.tasks[t] for t in ws.tasks
                   if t != task.task_id and self.tasks[t].tool_name == "delegate_task"
                   and not self.tasks[t].is_done()]
        if not running:
            return "当前没有进行中的后台任务。" if task.language == "zh" else "No background task is running."
        cur = running[-1]
        sec = int(time.time() - cur.started_at)
        n = sum(1 for e in cur.events_after(0)[0] if e.kind == "progress")
        if task.language == "zh":
            return f"后台任务进行中：已运行 {sec} 秒，已汇报 {n} 条进度。"
        return f"The background task is still running: {sec}s elapsed, {n} progress updates so far."


runner = SubagentRunner()


# -------------------------------------------------------------------- E2B


def create_sandbox(workspace_path: str) -> Any:
    """创建一个 E2B Sandbox，并初始化远端工作目录。"""

    try:
        from e2b_code_interpreter import Sandbox
    except ImportError as exc:
        raise RuntimeError("缺少 e2b-code-interpreter，请安装 gallery/requirements.txt") from exc

    kwargs: dict[str, Any] = {
        "template": os.environ["SUBAGENT_E2B_TEMPLATE"],
        "timeout": int(SANDBOX_TIMEOUT_SEC),
    }
    # Tencent's E2B-compatible control plane requires disabling the public-cloud
    # key validator. Current SDKs expose this through Sandbox.create's **opts;
    # tolerate older SDKs that reject the keyword.
    try:
        sandbox = Sandbox.create(validate_api_key=False, **kwargs)
    except TypeError as exc:
        if "validate_api_key" not in str(exc):
            raise
        sandbox = Sandbox.create(**kwargs)
    try:
        sandbox.files.make_dir(workspace_path)
        version = os.environ.get("SUBAGENT_BOOTSTRAP_CLAUDE_VERSION")
        if version:
            if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
                raise ValueError("Invalid Claude bootstrap version")
            sandbox.commands.run(
                f"npm install --prefix /home/user/.local node@22 @anthropic-ai/claude-code@{version} --no-audit --no-fund",
                timeout=240)
        return sandbox
    except BaseException:
        sandbox.kill()
        raise


def run_claude_in_sandbox(task: Task, ws: Workspace, *, resume: bool) -> None:
    """在线程池中执行一条 Claude CLI 命令，把 stream-json 转成任务事件。"""

    prompt, system = build_prompt(task.tool_name, task.arguments, task.language)
    cmd = [
        os.environ.get("SUBAGENT_CLAUDE_BIN") or "claude",
        "-p", prompt,
        "--output-format", "stream-json", "--verbose",
        "--settings", json.dumps(permission_settings(ws.path), ensure_ascii=False),
        "--setting-sources", "",
        "--max-turns", str(MAX_TURNS),
        "--append-system-prompt", system,
    ]
    if os.environ.get("SUBAGENT_BOOTSTRAP_CLAUDE_VERSION") and not os.environ.get("SUBAGENT_CLAUDE_BIN"):
        cmd[:1] = ["/home/user/.local/node_modules/.bin/claude"]
    if os.environ.get("SUBAGENT_MODEL"):
        cmd += ["--model", os.environ["SUBAGENT_MODEL"]]
    if task.tool_name == "delegate_task":
        cmd += ["--resume", ws.claude_session_id] if resume else ["--session-id", ws.claude_session_id]
        task.claude_session_id = ws.claude_session_id

    outcome: dict[str, Any] = {"final_text": None, "is_error": False}
    stderr_parts: list[str] = []
    stdout_buffer = ""
    saw_stdout = False

    def process_line(line: str) -> None:
        if not line.strip():
            return
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            return
        if message.get("type") == "assistant" and task.tool_name == "delegate_task":
            for text in _assistant_texts(message):
                for progress in extract_progress(text):
                    task.emit("progress", progress)
        elif message.get("type") == "result":
            outcome["final_text"] = str(message.get("result") or "")
            outcome["is_error"] = bool(message.get("is_error"))

    def on_stdout(chunk: str | bytes) -> None:
        nonlocal stdout_buffer, saw_stdout
        saw_stdout = True
        stdout_buffer += chunk.decode("utf-8", "replace") if isinstance(chunk, bytes) else chunk
        while "\n" in stdout_buffer:
            line, stdout_buffer = stdout_buffer.split("\n", 1)
            process_line(line)

    def on_stderr(chunk: str | bytes) -> None:
        stderr_parts.append(chunk.decode("utf-8", "replace") if isinstance(chunk, bytes) else chunk)
        if sum(map(len, stderr_parts)) > 20_000:
            stderr_parts[:] = ["".join(stderr_parts)[-10_000:]]

    result = None
    error: Exception | None = None
    run_method = ws.sandbox.commands.run
    parameters = inspect.signature(run_method).parameters
    run_kwargs: dict[str, Any] = {"envs": claude_env()}
    if "timeout" in parameters:
        run_kwargs["timeout"] = TASK_TIMEOUT_SEC
    if "cwd" in parameters:
        run_kwargs["cwd"] = ws.path
    if "on_stdout" in parameters:
        run_kwargs["on_stdout"] = on_stdout
    if "on_stderr" in parameters:
        run_kwargs["on_stderr"] = on_stderr
    try:
        result = run_method(shlex.join(cmd), **run_kwargs)
    except Exception as exc:  # noqa: BLE001 E2B 对非零退出和超时的异常类型并不完全一致
        error = exc
    finally:
        process_line(stdout_buffer)

    # E2B 非零退出会抛 CommandExitException；它同时携带 stdout/stderr/exit_code。
    output_source = result if result is not None else error
    returned_stdout = getattr(output_source, "stdout", "") if output_source is not None else ""
    if not saw_stdout and returned_stdout:
        for line in str(returned_stdout).splitlines():
            process_line(line)
    if not stderr_parts:
        returned_stderr = getattr(output_source, "stderr", "") if output_source is not None else ""
        if returned_stderr:
            on_stderr(returned_stderr)

    exit_code = getattr(output_source, "exit_code", None)
    if error is not None and exit_code is None:
        message = str(error)
        lower_message = message.lower()
        if ("timeout" in type(error).__name__.lower() or "timeout" in lower_message
                or "timed out" in lower_message):
            task.emit("error", f"后台执行超时（{int(TASK_TIMEOUT_SEC)} 秒）")
        else:
            task.emit("error", f"沙箱执行连接失败（{type(error).__name__}），请稍后重试。")
        return

    final_text, is_error = outcome["final_text"], outcome["is_error"]
    if final_text and (is_error or exit_code not in (0, None)):
        # 例如上游安全分类器拦下请求：exit=1，但 result 里有原因，如实回给模型。
        task.emit("error", strip_progress(final_text))
        return
    if final_text is None or exit_code not in (0, None):
        stderr = "".join(stderr_parts).strip()[-500:]
        task.emit("error", f"Claude Code 异常退出（exit={exit_code}）：{stderr or '无输出'}")
        return
    if is_error:
        task.emit("error", strip_progress(final_text) or "Claude Code 报告执行失败")
        return
    task.emit("result", format_result(task.tool_name, final_text, task.arguments))


# -------------------------------------------------------------------- 纯函数


def permission_settings(workspace: str) -> dict[str, Any]:
    """只放行 Sandbox 工作区的读写与联网；Bash 禁止；未放行即拒绝。"""

    root = f"//{str(workspace).lstrip('/')}/**"   # Claude Code 绝对路径规则以 // 开头
    return {
        "permissions": {
            "allow": [f"Read({root})", f"Edit({root})", f"Write({root})", "WebSearch", "WebFetch"],
            "deny": ["Bash"],
            "defaultMode": "dontAsk",
        },
        "skipWebFetchPreflight": True,
    }


def _load_claude_settings_env() -> dict[str, str]:
    settings = Path(os.environ.get("SUBAGENT_CLAUDE_SETTINGS") or "")
    if not settings.name:
        raise RuntimeError("未配置 SUBAGENT_CLAUDE_SETTINGS（Claude Code 网关配置文件）")
    try:
        data = json.loads(settings.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"读不到 Claude Code 网关配置 {settings}: {exc}") from exc
    user_env = data.get("env") if isinstance(data, dict) else None
    if not isinstance(user_env, dict):
        raise RuntimeError("SUBAGENT_CLAUDE_SETTINGS 的 env 必须是对象")
    return {str(k): str(v) for k, v in user_env.items()}


def claude_env() -> dict[str, str]:
    """只返回 Sandbox 内 Claude 所需环境，不把宿主机环境或密钥带入日志。"""

    user_env = _load_claude_settings_env()
    env = dict(user_env)
    env.setdefault("PATH", "/home/user/.local/node_modules/.bin:/usr/local/bin:/usr/bin:/bin")
    env["HOME"] = REMOTE_CLAUDE_HOME
    env["CLAUDE_CONFIG_DIR"] = REMOTE_CLAUDE_HOME
    return env


def build_prompt(tool_name: str, arguments: dict[str, Any], language: str) -> tuple[str, str]:
    """(用户 prompt, 追加的 system prompt)。"""

    zh = language != "en"
    common = (
        "你是一个语音助手的后台执行者。你只能读写当前工作目录里的文件（用户上传的附件就在这里），"
        "可以用 WebSearch / WebFetch 联网查资料；不能执行命令。"
        if zh else
        "You are the background worker of a voice assistant. You can only read and write files in the "
        "current working directory (uploaded attachments are here) and may use WebSearch / WebFetch; "
        "you cannot run commands."
    )
    if tool_name == "delegate_task":
        message = str(arguments.get("message") or "")
        system = common + (
            "\n执行过程中，每开始一个新步骤之前，先单独输出一行 `PROGRESS: <一句话>`，说明已经查到或做完了什么、"
            "接下来做什么（口语化，不超过 40 字）。最后直接给出最终结论：一段口语化的话，像向助手口头汇报，"
            "不要 markdown、不要列表、不要再写 PROGRESS。"
            if zh else
            "\nBefore starting each new step, output a separate line `PROGRESS: <one sentence>` saying what you "
            "have found or finished and what you will do next (conversational, under 25 words). Finish with the "
            "final conclusion as one conversational paragraph, like an oral report to the assistant: no markdown, "
            "no lists, no more PROGRESS lines."
        )
        return message, system
    if tool_name == "web_search":
        query = str(arguments.get("query") or "")
        limit = int(arguments.get("maxResults") or 5)
        system = common + (
            f"\n用 WebSearch 搜索给定关键词，取最多 {limit} 条结果。最后只输出一个 JSON 对象，不要任何其他文字："
            '{"items":[{"title":"...","url":"...","snippet":"..."}]}'
        )
        # 只给一个裸关键词时，模型偶尔认不出这就是要搜的内容（实测回「没有提供搜索关键词」），所以明确标出。
        return (f"搜索关键词：{query}" if zh else f"Search query: {query}"), system
    if tool_name == "calculate":
        expression = str(arguments.get("expression") or "")
        system = common + (
            "\n精确计算给定的 Python 表达式（Decimal 语义，支持日期时间运算）。最后只输出一个 JSON 对象，不要任何其他文字："
            '{"type":"number","value":<结果>,"approximate":false}；无法计算时输出 {"error":"<原因>"}。'
        )
        return (f"表达式：{expression}" if zh else f"Expression: {expression}"), system
    raise ValueError(f"不支持的工具 {tool_name!r}")


def extract_progress(text: str) -> list[str]:
    """从 Claude 的一段文本里取出 PROGRESS 行。"""

    return [m.group(1) for line in text.splitlines() if (m := PROGRESS_RE.match(line))]


def strip_progress(text: str) -> str:
    return "\n".join(line for line in text.splitlines() if not PROGRESS_RE.match(line)).strip()


def _assistant_texts(message: dict[str, Any]) -> list[str]:
    content = (message.get("message") or {}).get("content") or []
    return [block.get("text", "") for block in content if isinstance(block, dict) and block.get("type") == "text"]


def _json_object(text: str) -> dict[str, Any]:
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        raise ValueError(f"Claude 没有按要求输出 JSON：{text[:200]}")
    return json.loads(match.group(0))


def format_result(tool_name: str, text: str, arguments: dict[str, Any]) -> str:
    """把 Claude 的回答格式化成该工具约定的结果形态。"""

    if tool_name == "delegate_task":
        return strip_progress(text)
    if tool_name == "web_search":
        items = _json_object(text).get("items") or []
        lines = [f"{i}. {it.get('title', '').strip()}（{it.get('url', '').strip()}）{it.get('snippet', '').strip()}"
                 for i, it in enumerate(items, 1)]
        head = f"result ok True; result spoken 搜到 {len(items)} 条（来源 claude_code_websearch，外部网页内容未核实，引用附 URL）："
        return "\n".join([head, *lines])
    if tool_name == "calculate":
        data = _json_object(text)
        if data.get("error"):
            return f"result ok False; result error {data['error']}"
        value = data.get("value")
        kind = data.get("type") or "number"
        approximate = bool(data.get("approximate"))
        return (f"result ok True; result result type {kind}; result result value {value}; "
                f"result result display {value}; result result approximate {approximate}")
    raise ValueError(f"不支持的工具 {tool_name!r}")
