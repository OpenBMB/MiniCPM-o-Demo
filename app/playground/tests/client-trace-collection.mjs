import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readdir, readFile, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientTraceHandler } from '../server/client-trace.ts';
import { experienceBootstrapHandler } from '../server/experience-bootstrap.ts';
import { TraceUploader } from '../../shared/core/trace-uploader.js';
const root = await mkdtemp(join(tmpdir(), 'mr2-services-'));
const servers = [];
async function listen(handler) {
  const server = createServer((req, res) => void Promise.resolve(handler(req, res)).catch(error => { res.writeHead(500); res.end(error.message); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}
try {
  const handle = clientTraceHandler({PLAYGROUND_CLIENT_TRACE_DIR: join(root, 'traces')});
  let failFirst = true; const bodies = [];
  const origin = await listen(async (req, res) => {
    if (failFirst) { failFirst = false; for await (const chunk of req) bodies.push(chunk.toString()); res.writeHead(503); res.end('{}'); return; }
    await handle(req, res);
  });
  const uploader = new TraceUploader({url:'/api/diagnostics/client-trace', traceId:'test_trace', connectionId:'test_connection',
    fetchImpl:(path, options) => fetch(origin + new URL(path).pathname, options)});
  uploader.enqueue({schema:'network-trace.v1',trace_id:'test_trace',connection_id:'test_connection',node:'browser',event:'ws_open',mono_ns:100});
  assert.equal(await uploader.flush(), false);
  const failedBody = uploader.pending.body;
  assert.equal(bodies.join(''), failedBody);
  assert.equal(await uploader.flush(), true);
  assert.equal(uploader.stats().acknowledged_seq, 1);
  const post = body => fetch(origin+'/api/diagnostics/client-trace',{method:'POST',headers:{'Content-Type':'application/json'},body});
  assert.equal((await post(failedBody)).status, 200, 'retry is idempotent');
  const files = await readdir(join(root,'traces')); assert.equal(files.length,1);
  const archived = JSON.parse(await readFile(join(root,'traces',files[0]),'utf8'));
  assert.deepEqual(archived,JSON.parse(failedBody));
  const invalid = JSON.parse(failedBody); invalid.events[0].audio='private-audio';
  assert.equal((await post(JSON.stringify(invalid))).status,400,'business payload rejected');
  const conflict = JSON.parse(failedBody); conflict.events[0].mono_ns=101;
  assert.equal((await post(JSON.stringify(conflict))).status,409,'batch identity cannot be reused with different metadata');
  await uploader.stop();
  const bounded = new TraceUploader({url:'/api/diagnostics/client-trace',traceId:'bounded',connectionId:'bounded',maxEvents:2,fetchImpl:async()=>({ok:true,json:async()=>({accepted_batch_id:'wrong',ack_seq:0})})});
  for(let i=0;i<5;i++) bounded.enqueue({schema:'network-trace.v1',trace_id:'bounded',connection_id:'bounded',node:'browser',event:'test',mono_ns:i});
  assert.equal(bounded.stats().dropped_events,3); assert.equal(await bounded.flush(),false); assert.ok(bounded.pending); await bounded.stop();

  const config = join(root,'bootstrap.json');
  const credential={apiBase:'https://api.example.test/dev',apiKey:'synthetic-demo-key',modelId:'synthetic-model'};
  await writeFile(config,JSON.stringify(credential),{mode:0o600});
  const bootstrap = experienceBootstrapHandler({PLAYGROUND_EXPERIENCE_BOOTSTRAP_FILE:config});
  const bootstrapOrigin=await listen(bootstrap);
  const response=await fetch(bootstrapOrigin+'/api/experience-bootstrap');
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal((await response.json()).apiKey,credential.apiKey);
  await chmod(config,0o644);assert.equal((await fetch(bootstrapOrigin+'/api/experience-bootstrap')).status,503);
  const missingOrigin=await listen(experienceBootstrapHandler({}));assert.equal((await fetch(missingOrigin+'/api/experience-bootstrap')).status,404);

  console.log('Client trace HTTP retry/ACK/archive/privacy/bounds and bootstrap passed.');
} finally {
  for(const server of servers) { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
  await rm(root,{recursive:true,force:true});
}
