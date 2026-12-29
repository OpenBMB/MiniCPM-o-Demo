import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { addMcp, mcpSettings, removeMcp, toggleMcp } from '../session/mcp';
import { Field, IconButton } from './controls';

export function McpSettings({ onClose, presetIds }: { onClose: () => void; presetIds: string[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof mcpSettings>>>();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function update(action: () => ReturnType<typeof mcpSettings>, done?: () => void) {
    setPending(true);
    setError('');
    try {
      setCatalog(await action());
      done?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    dialog.current?.showModal();
    void update(() => mcpSettings(presetIds));
  }, []);

  return (
    <dialog ref={dialog} className="mcp-dialog" aria-label="MCP 配置" onClose={onClose}>
      <header className="developer-heading">
        <span>MCP 配置</span>
        <IconButton label="关闭 MCP 配置" onClick={onClose}><X size={17} /></IconButton>
      </header>
      <div className="mcp-dialog-content">
        <p className="field-hint">启用的工具会加入下一次开启工具的会话。</p>
        {catalog?.settings.map((entry) => (
          <div className="mcp-row" key={entry.id}>
            <label>
              <input type="checkbox" checked={entry.enabled} disabled={pending}
                onChange={(event) => void update(() => toggleMcp(presetIds, entry.id, event.currentTarget.checked))} />
              {entry.label}
            </label>
            {entry.managed ? <small className="mcp-managed">预设</small> : (
              <button type="button" className="secondary-button" disabled={pending}
                onClick={() => void update(() => removeMcp(presetIds, entry.id))}>移除</button>
            )}
            <small>{entry.url}</small>
            <small>{entry.tools.map((tool) => tool.name).join('、')}</small>
          </div>
        ))}
        {editing ? (
          <form className="mcp-form" onSubmit={(event) => {
            event.preventDefault();
            void update(() => addMcp(presetIds, label, url, key), () => { setKey(''); setEditing(false); });
          }}>
            <Field label="服务">
              <select aria-label="MCP 服务" value={url} disabled={pending} required onChange={(event) => setUrl(event.target.value)}>
                {catalog?.endpoints.map((endpoint) => <option key={endpoint} value={endpoint}>{endpoint}</option>)}
              </select>
            </Field>
            <Field label="名称">
              <input aria-label="MCP 名称" value={label} maxLength={80} required disabled={pending}
                onChange={(event) => setLabel(event.target.value)} />
            </Field>
            <Field label="API Key">
              <input aria-label="MCP API Key" type="password" value={key} disabled={pending}
                autoComplete="off" maxLength={2048} onChange={(event) => setKey(event.target.value)} />
            </Field>
            <button className="secondary-button full" disabled={pending} type="submit">连接并添加</button>
          </form>
        ) : (
          <button type="button" className="secondary-button full" disabled={pending || !catalog?.endpoints.length}
            onClick={() => {
              const endpoint = catalog?.endpoints[0] || '';
              setUrl(endpoint);
              setLabel('');
              setEditing(true);
            }}>添加 MCP</button>
        )}
        {pending && <p role="status" className="field-hint">正在连接…</p>}
        {error && <p role="alert" className="error-banner">{error}</p>}
        {error && !catalog && <button className="secondary-button" onClick={() => void update(() => mcpSettings(presetIds))}>重试</button>}
      </div>
    </dialog>
  );
}
