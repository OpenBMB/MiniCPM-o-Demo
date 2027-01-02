import { createRoot, type Root } from 'react-dom/client';
import { useSyncExternalStore } from 'react';
import { Check, File, LoaderCircle, Upload, Workflow } from 'lucide-react';
import {
  buildSubagentQuickSettings,
  presetTools,
  presetLanguage,
  PRESET_OPTIONS,
  PRESET_ZH_NOTHINK,
  unavailablePresets,
} from '../../subagent/web/quick-settings.js';
import type { SceneContext, SceneFactory } from '../shared/session/types';
import { base64 } from '../shared/media/files';
import { t } from '../shared/i18n';
import { clientIdentity } from '../shared/session/urls';
import { galleryGuideHtml } from '../../shared/core/gallery-guide.js';

type Entry = {
  id: string;
  name: string;
  args: string;
  status: 'running' | 'done' | 'error' | 'unhandled';
  unit?: number;
  callUnit?: number;
  result: string;
};
type State = {
  entries: Entry[];
  files: { name: string; size?: number }[];
  ready: boolean;
  notice: string;
  path: string;
  receipts: { id: string; text: string; unit: number | null }[];
};
class TaskScene {
  state: State = { entries: [], files: [], ready: false, notice: '', path: '', receipts: [] };
  listeners = new Set<() => void>();
  root: Root | null = null;
  abort = new AbortController();
  defaults: any = {};
  preset = PRESET_ZH_NOTHINK;
  workspace = '';
  clientId = clientIdentity(new URL(location.href)).clientId;
  generation = 0;
  handled = new Set<string>();
  pendingFiles: string[] = [];
  pendingResults: { id: string; content: string; generation: number }[] = [];
  onReady = () => {
    const client = this.context.getClient();
    if (!client?.ready) return;
    for (const name of this.pendingFiles.splice(0)) this.sendEvent(`[FILE_UPLOADED] ${name}`);
    for (const item of this.pendingResults.splice(0)) {
      if (item.generation === this.generation)
        client.sendToolResult({ toolCallId: item.id, content: item.content });
    }
  };
  constructor(private context: SceneContext) {}
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.state;
  update(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    if (patch.notice !== undefined) this.context.shell.setNotice?.(patch.notice);
    this.listeners.forEach((fn) => fn());
  }
  async request(path: string, init: RequestInit = {}) {
    const response = await fetch(this.context.api.url(path), {
      ...init,
      credentials: 'same-origin',
      headers: { ...Object.fromEntries(new Headers(init.headers).entries()), 'X-Client-ID': this.clientId },
      signal: this.abort.signal,
    });
    const body = await response.json();
    if (!response.ok)
      throw new Error(body.detail || t('工具服务返回 {status}', { status: response.status }));
    return body;
  }
  render = () => {
    if (!this.root) {
      this.root = createRoot(this.context.stageEl);
      this.root.render(<TaskStage store={this} />);
      if (!this.context.readOnly) this.reset();
    }
  };
  presetOptions = PRESET_OPTIONS;
  fallbackQuickSetting = PRESET_ZH_NOTHINK;
  buildQuickSettings = (defaults: any) => {
    this.defaults = defaults;
    this.update({
      notice: unavailablePresets(defaults)
        .map((p: any) => `${p.id}：${p.error}`)
        .join(t('；')),
    });
    return buildSubagentQuickSettings(defaults);
  };
  tools = (defaults: any, preset?: string) => {
    this.preset = preset || PRESET_ZH_NOTHINK;
    return presetTools(defaults, this.preset);
  };
  pause = () => {
    this.generation++;
    this.pendingResults = [];
    this.abort.abort();
    this.update({
      ready: false,
      entries: this.state.entries.map((entry) =>
        entry.status === 'running'
          ? { ...entry, status: 'error', result: t('会话已结束；已提交的后台任务可能仍在执行。') }
          : entry,
      ),
    });
  };
  dispose = () => {
    this.pause();
    const root = this.root;
    this.root = null;
    queueMicrotask(() => root?.unmount());
    this.listeners.clear();
  };
  reset = () => {
    void this.openWorkspace();
  };
  get readOnly() {
    return Boolean(this.context.readOnly);
  }
  archive = () => structuredClone(this.state);
  restore = (snapshot: State) => this.update({ ...structuredClone(snapshot), ready: false });
  private openWorkspace = async () => {
    this.pause();
    this.abort = new AbortController();
    this.workspace = '';
    this.handled.clear();
    this.update({ entries: [], files: [], ready: false, notice: '' });
    const generation = this.generation;
    await this.request('identity', { method: 'POST' })
      .then(async (body) => {
        if (generation !== this.generation) return;
        await this.request(`workspaces/${body.workspace_id}`, { method: 'POST' });
        const listing = await this.request(`workspaces/${body.workspace_id}/files`);
        if (generation === this.generation) {
          this.workspace = body.workspace_id;
          this.update({ ready: true, notice: '', path: body.path || '', files: listing.files || [] });
        }
      })
      .catch((error) => {
        if (generation === this.generation) {
          this.update({ notice: error.message });
          // Workspace failures remain visible without blocking voice interaction.
        }
      });
  };
  async upload(file: globalThis.File) {
    if (!this.state.ready) {
      this.update({ notice: t('会话和工作区准备好后，即可上传文件。') });
      return;
    }
    const generation = this.generation;
    try {
      const data = base64(await file.arrayBuffer());
      if (generation !== this.generation) return;
      await this.request(`workspaces/${this.workspace}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: file.name, content_base64: data }),
      });
      if (generation !== this.generation) return;
      const response = await this.request(`workspaces/${this.workspace}/files`);
      if (generation !== this.generation) return;
      this.update({ files: response.files || [], notice: '' });
      if (this.context.getClient()?.ready) this.sendEvent(`[FILE_UPLOADED] ${file.name}`);
      else this.pendingFiles.push(file.name);
    } catch (error) {
      if (generation === this.generation)
        this.update({ notice: error instanceof Error ? error.message : t('上传失败') });
    }
  }
  sendEvent(text: string) {
    const client = this.context.getClient();
    if (!client?.ready) return;
    const id = `pg_${crypto.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`}`;
    client.sendStandaloneEvent({ content: text, eventId: id });
    this.update({ receipts: [...this.state.receipts, { id, text, unit: null }] });
  }
  onUnitStarted = (event: any) => {
    const ids = new Set((event.standalone_events || []).map((e: any) => e.event_id));
    const tools = new Set(
      (event.tool_events || [])
        .filter((e: any) => e.type === 'tool_result')
        .map((e: any) => e.tool_call_id),
    );
    this.update({
      receipts: this.state.receipts.map((r) =>
        ids.has(r.id) ? { ...r, unit: event.unit_index } : r,
      ),
      entries: this.state.entries.map((r) =>
        tools.has(r.id) ? { ...r, unit: event.unit_index } : r,
      ),
    });
  };
  onToolCallDone = async (event: any) => {
    const client = this.context.getClient();
    const call = event.call || {};
    const id = event.tool_call_id;
    if (!client?.ready || !id || this.handled.has(id) || event.error || !call.name) return;
    this.handled.add(id);
    const generation = this.generation;
    const update = (patch: Partial<Entry>) => {
      if (generation === this.generation)
        this.update({
          entries: this.state.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        });
    };
    const send = (text: string) => {
      if (generation !== this.generation) return;
      const current = this.context.getClient();
      if (current?.ready) current.sendToolResult({ toolCallId: id, content: text });
      else this.pendingResults.push({ id, content: text, generation });
    };
    this.update({
      entries: [
        ...this.state.entries,
        {
          id,
          name: call.name || t('工具调用'),
          args:
            typeof call.arguments === 'string'
              ? call.arguments
              : JSON.stringify(call.arguments || {}),
          status: 'running',
          callUnit: event.unit_index,
          result: '',
        },
      ],
    });
    try {
      if (call.name === 'show_card') {
        update({ status: 'done', result: JSON.stringify(call.arguments, null, 2) });
        send('result ok True');
        return;
      }
      const allowed = this.defaults.subagent_handled_tools || [
        'delegate_task',
        'web_search',
        'calculate',
      ];
      if (!allowed.includes(call.name)) {
        update({ status: 'unhandled', result: t('未处理') });
        return;
      }
      if (!this.state.ready) throw new Error(t('工作区尚未就绪，请稍后重试。'));
      let args = call.arguments || {};
      if (typeof args === 'string') {
        try {
          args = JSON.parse(args);
        } catch {
          args = {};
        }
      }
      const task = await this.request('tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: this.workspace,
          tool_call_id: id,
          name: call.name,
          arguments: args,
          language: presetLanguage(this.defaults, this.preset),
        }),
      });
      let after = 0;
      while (generation === this.generation && !this.abort.signal.aborted) {
        const result = await this.request(`tasks/${task.task_id}/events?after=${after}`);
        if (generation !== this.generation) return;
        for (const item of result.events || []) {
          after = item.seq + 1;
          if (item.kind === 'progress') {
            update({ result: item.text });
            this.sendEvent(item.text);
          } else {
            update({ status: item.kind === 'result' ? 'done' : 'error', result: item.text });
            send(item.text);
          }
        }
        if (result.done) {
          const files = await this.request(`workspaces/${this.workspace}/files`).catch(() => null);
          if (generation === this.generation && files) this.update({ files: files.files || [] });
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    } catch (error) {
      if (generation === this.generation) {
        const text = t('后台不可用：{error}', {
          error: error instanceof Error ? error.message : t('工具执行失败'),
        });
        update({ status: 'error', result: text });
        send(text);
      }
    }
  };
}
function TaskStage({ store }: { store: TaskScene }) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  return (
    <div className="task-stage">
      <header>
        <span>
          <Workflow size={16} />
          {t('任务工作区')}
        </span>
        {!store.readOnly && (
          <label className={`task-upload ${!state.ready ? 'disabled' : ''}`}>
            <Upload size={14} />
            {t('添加文件')}
            <input
              type="file"
              hidden
              disabled={!state.ready}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void store.upload(file);
              }}
            />
          </label>
        )}
      </header>
      {state.path && <code className="workspace-path">{state.path}</code>}
      <div className="task-files">
        {state.files.map((file) => (
          <span key={file.name}>
            <File size={13} />
            {file.name} <small>{file.size ?? 0} bytes</small>
          </span>
        ))}
      </div>
      {state.receipts.length > 0 && (
        <details>
          <summary>{t('进度与文件通知')}</summary>
          {state.receipts.map((r) => (
            <p key={r.id}>
              {r.text}
              <small>
                {r.unit === null ? t(' · 等待模型接收') : t(' · Unit {n} 已接收', { n: r.unit })}
              </small>
            </p>
          ))}
        </details>
      )}
      {state.entries.length ? (
        <ol className="task-entries">
          {state.entries.map((entry) => (
            <li key={entry.id}>
              <div className="task-entry-head">
                {entry.status === 'running' ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Check size={15} />
                )}
                <strong>{entry.name}</strong>
                <span>
                  {entry.status === 'running'
                    ? t('执行中')
                    : entry.status === 'done'
                      ? t('已完成')
                      : t('未完成')}
                </span>
              </div>
              <small>{t('调用 Unit {n}', { n: entry.callUnit ?? '—' })}</small>
              <pre>{entry.args}</pre>
              {entry.result && <p>{entry.result}</p>}
              {entry.unit !== undefined && (
                <small>{t('工具结果已在 Unit {n} 接收', { n: entry.unit })}</small>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <div
          className="task-empty"
          dangerouslySetInnerHTML={{ __html: galleryGuideHtml('subagent') }}
        />
      )}
    </div>
  );
}
export const factory: SceneFactory = { create: (context) => new TaskScene(context), css: '' };
