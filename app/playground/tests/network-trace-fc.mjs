import assert from 'node:assert/strict';
import { FcRealtimeClient } from '../../shared/core/realtime-client.js';
import { NetworkTrace } from '../../shared/core/network-trace.js';
globalThis.location = { href: 'https://example.test/?page_session_id=fc_page' };
class Socket {
  static OPEN = 1;
  constructor(url) { this.url=url; this.readyState=1; this.frames=[]; queueMicrotask(()=>this.onopen?.()); }
  send(value) { this.frames.push(value); }
  close() { this.readyState=3; this.onclose?.(); }
}
globalThis.WebSocket=Socket;
const trace=new NetworkTrace({traceId:'fc_trace'});const callbacks=[];
const client=new FcRealtimeClient({trace,onEvent:(event,meta)=>callbacks.push({event,meta})});
await client.connect('wss://example.test/v1/realtime?model=real&mode=audio');
assert.equal(new URL(client.ws.url).searchParams.get('trace_id'),null);
client._handleMessage({data:JSON.stringify({type:'session.queue_done'})});
const payload={fc_duplex:true,generate_audio:true,system:{segments:[{kind:'text',text:'private-prompt'}]}};
client.initSession(payload);
assert.deepEqual(JSON.parse(client.ws.frames[0]),{type:'session.init',payload},'trace does not alter business init');
client._handleMessage({data:JSON.stringify({type:'session.created',session_id:'sess_fc'})});
client.appendAudio({audioBase64:'private-input',inputId:'input_1'});
client.sendToolResult({toolCallId:'tool_1',content:'private-result'});
assert.deepEqual(JSON.parse(client.ws.frames.at(-1)),{type:'input.tool_result',tool_call_id:'tool_1',content:'private-result'});
const spoken={type:'response.spoken.delta',unit_index:3,audio:'private-audio',steps:[]};
client._handleMessage({data:JSON.stringify(spoken)});
assert.deepEqual(callbacks.at(-1).event,spoken,'business callback has no diagnostic keys');
assert.equal(callbacks.at(-1).meta.localFrameSeq,3);
assert.equal(callbacks.at(-1).meta.relatedFrameId,'down:3');
client._handleMessage({data:JSON.stringify({type:'response.unit.started',unit_index:4,tool_events:[{type:'tool_result',tool_call_id:'tool_1',content:'private-result'}]})});
assert.ok(trace.events.some(e=>e.event==='tool_result_consumed'&&e.unit_index===4&&e.tool_call_id==='tool_1'));
assert.ok(trace.events.some(e=>e.frame_type==='response.spoken.delta'&&e.frame_kind==='audio'&&e.api_session_id==='sess_fc'));
const exported=JSON.stringify(trace.export());
for(const forbidden of ['private-prompt','private-input','private-result','private-audio'])assert.ok(!exported.includes(forbidden));
const prior=trace.localFrameSeq.down;
assert.throws(()=>client._handleMessage({data:'{invalid-json'}),SyntaxError);
assert.equal(trace.events.at(-1).frame_type,'unparsed');
assert.equal(trace.events.at(-1).local_frame_seq,prior+1);
client._handleMessage({data:JSON.stringify({type:'session.closed'})});
assert.equal(trace.events.filter(e=>e.event==='ws_message_received').at(-1).local_frame_seq,prior+2);
client.disconnect();trace.finalize();
console.log('FC metadata trace preserves business frames, callback, frame association, tool consumption and payload exclusion');
