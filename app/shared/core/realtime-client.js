import { NetworkTrace, tracePageSessionId } from './network-trace.js';

export class FcRealtimeClient {
  constructor({ onEvent, onStatus, onSend, trace, binaryMedia = null, createTransport } = {}) {
    this.binaryMedia = null;
    this.trace = trace || new NetworkTrace({ pageSessionId: tracePageSessionId() });
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.onSend = onSend;
    this.createTransport = createTransport;
    this.ws = null;
    this.ready = false;
    this._inputSeq = 0;
  }

  /**
   * @param {string} url  所选 API 端点的 realtime 地址（wss://host:port/e/<端点>/v1/realtime?mode=audio）。
   *   Demo 与 API 是两个服务，不再假设 API 与页面同源。
   */
  async connect(url, protocols = []) {
    if (!url) throw new Error('No API endpoint selected');
    const endpoint = new URL(url);
    this.trace.record(this.createTransport ? 'rtc_connect_start' : 'ws_connect_start');
    this.ws = this.createTransport
      ? this.createTransport(endpoint.toString())
      : new WebSocket(endpoint.toString(), protocols);
    this.ws.onmessage = (message) => this._handleMessage(message);
    this.ws.onclose = () => {
      this.ready = false;
      this.trace.record(this.createTransport ? 'rtc_closed' : 'ws_closed');
      this.onStatus?.('WebSocket closed');
    };
    await new Promise((resolve, reject) => {
      if (this.createTransport) this.ws.addEventListener('close', () => reject(new Error('WebRTC connection closed')), { once: true });
      this.ws.onopen = () => { this.trace.record(this.createTransport ? 'rtc_open' : 'ws_open'); resolve(); };
      this.ws.onerror = (error) => reject(
        this.createTransport && error instanceof Error
          ? error
          : new Error('WebSocket connection failed; check the API address and Key'),
      );
    });
  }

  initSession(payload) {
    this._send({ type: 'session.init', payload });
  }

  /**
   * 发一个 Unit 的用户输入。omni 会话必须带恰好一帧（videoFrame，JPEG 或 PNG base64），audio 会话不能带；
   * 服务端不兜底,不符会以 input_mode_error 结束会话。
   */
  appendAudio({ audioBase64, inputId = null, videoFrame = null }) {
    if (!this.ready) {
      throw new Error('Session is not ready for audio input');
    }
    const resolvedInputId = inputId || `input_${String(this._inputSeq).padStart(6, '0')}`;
    this._inputSeq += 1;
    const input = {
      input_id: resolvedInputId,
      audio_base64: audioBase64,
    };
    if (videoFrame) {
      input.video_frames = [videoFrame];
    }
    this._send({ type: 'input.append', input });
  }

  sendToolResult({ toolCallId, content }) {
    this._send({
      type: 'input.tool_result',
      tool_call_id: toolCallId,
      content,
    });
  }

  // 不关联 tool_call 的外部事件（如 subagent 的进度汇报），渲染成 <standalone_event>。
  // 与工具结果共用一个队列，进入下一个被处理的 Unit；eventId 可选，回执在
  // response.unit.started.standalone_events 里。content 必须是非空字符串。
  sendStandaloneEvent({ content, eventId = null }) {
    if (typeof content !== 'string' || !content) {
      throw new Error('standalone event content must be a non-empty string');
    }
    const frame = { type: 'input.standalone_event', content };
    if (eventId !== null && eventId !== undefined) frame.event_id = eventId;
    this._send(frame);
  }

  close(reason = 'client_closed') {
    if (!this.ws) return;
    if (this.ws.readyState === WebSocket.OPEN) {
      this._send({ type: 'session.close' });
    } else {
      this.ws.close();
    }
  }

  disconnect(reason = 'network_reconnect') {
    if (!this.ws) return;
    this.ws.close(1000, reason);
  }

  _send(message) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket is not open');
    }
    this.onSend?.(message);
    const serialized = JSON.stringify(message);
    const fields = { direction: 'up', local_frame_seq: this.trace.nextFrame('up'),
      frame_type: message.type, bytes: new TextEncoder().encode(serialized).byteLength,
      input_id: message.input?.input_id, tool_call_id: message.tool_call_id };
    this.trace.record(this.createTransport ? 'rtc_control_send_start' : 'ws_send_start', fields);
    this.ws.send(serialized);
    this.trace.record(this.createTransport ? 'rtc_control_send_call_return' : 'ws_send_call_return', fields);
  }

  _handleMessage(message) {
    const receivedMonoNs = Math.round(performance.now() * 1e6);
    const localFrameSeq = this.trace.nextFrame('down');
    let event;
    try { event = JSON.parse(message.data); }
    catch (error) {
      this.trace.record(this.createTransport ? 'rtc_control_received' : 'ws_message_received', { direction: 'down', local_frame_seq: localFrameSeq,
        frame_type: 'unparsed', bytes: new TextEncoder().encode(message.data).byteLength }, receivedMonoNs);
      throw error;
    }
    if (this.createTransport && event.resume) {
      event.resume = { status: 'unavailable', reason: 'webrtc_transport' };
    }
    if (event.session_id) this.trace.setApiSessionId(event.session_id);
    const frame = { direction: 'down', local_frame_seq: localFrameSeq,
      frame_type: event.type, bytes: new TextEncoder().encode(message.data).byteLength,
      input_id: event.input_id, tool_call_id: event.tool_call_id, unit_index: event.unit_index,
      frame_kind: event.type === 'response.spoken.delta' && (event.audio || event.audio_via_rtp) ? 'audio' : undefined };
    this.trace.record(this.createTransport ? 'rtc_control_received' : 'ws_message_received', frame, receivedMonoNs);
    if (event.type === 'response.unit.started') for (const tool of event.tool_events || []) {
      if (tool.type === 'tool_result') this.trace.record('tool_result_consumed', {
        ...frame, tool_call_id: tool.tool_call_id });
    }
    if (event.type === 'session.created') {
      this.ready = true;
    }
    this.onEvent?.(event, {
      localFrameSeq: frame.local_frame_seq,
      relatedFrameId: `down:${frame.local_frame_seq}`,
      frameType: event.type,
      unitIndex: event.unit_index,
    });
  }
}
