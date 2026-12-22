// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { test as nodeTest } from 'node:test';
import { startNetwork, russian, delay } from './network-harness.mjs';

const test = (name, run) => nodeTest(name, async t => {
  const net = await startNetwork();
  t.after(() => net.close());
  await run(net);
});
const route = '/api/plugins/smart-memory-ru-transport/request';
const compare = value => JSON.parse(JSON.stringify(value));
const errorText = s => s.api.embeddings.getEmbeddingError();
const timeout = async (promise, ms = 2500) => {
  let timer;
  try { return await Promise.race([promise, new Promise((_resolve,reject) => { timer=setTimeout(()=>reject(Error('Timed out waiting for transport cancellation')),ms); })]); }
  finally { clearTimeout(timer); }
};
async function eventually(check) { for (let i=0;i<50;i++) { if (check()) return; await delay(10); } assert.ok(check(), 'Expected network event did not occur'); }

test('OpenAI embeddings: real HTTP relay, Russian dedup and reversed indexes', async net => {
  const s = await net.runtime();
  const out = await s.api.embeddings.getEmbeddingBatch([' Марина держит билет. ', 'Марина держит билет.', 'Лера закрыла окно.']);
  assert.equal(out.size, 2);
  assert.deepEqual([...out.get('Марина держит билет.')], [1, 'Марина держит билет.'.length+1, 1]);
  assert.deepEqual([...out.get('Лера закрыла окно.')], [2, 'Лера закрыла окно.'.length+1, 1]);
  assert.equal(net.backendCalls.length, 1); assert.equal(net.backendCalls[0].url, '/v1/embeddings');
  assert.equal(net.proxyCalls[0].headers['x-csrf-token'], 'csrf-test');
  assert.match(net.proxyCalls[0].headers.cookie, /st-session=ok/);
  assert.equal(s.calls[0].url, route); assert.equal(s.calls[0].options.credentials, 'same-origin');
  assert.deepEqual(net.backendCalls[0].body.input, ['Марина держит билет.', 'Лера закрыла окно.']);
});

test('Ollama embeddings: server request preserves batch and keep-alive', async net => {
  const s = await net.runtime({ settings: { embedding_source: 'ollama', embedding_keep: true } });
  const out = await s.api.embeddings.getEmbeddingBatch(['Марина', 'Лера']);
  assert.equal(out.size, 2); assert.equal(net.backendCalls[0].url, '/api/embed');
  assert.deepEqual(net.backendCalls[0].body, { input: ['Марина','Лера'], model: 'embed-ru', keep_alive: -1, truncate: true });
});

test('Ollama model list: uses server relay and filters invalid names', async net => {
  const s = await net.runtime();
  assert.deepEqual(compare(await s.api.generate.fetchOllamaModels(net.backendUrl)), ['a-model','я-модель']);
  assert.equal(net.backendCalls[0].method, 'GET'); assert.equal(net.backendCalls[0].url, '/api/tags');
  assert.equal(net.proxyCalls[0].method, 'POST'); assert.equal(s.calls[0].url, route);
});

for (const source of ['openai_compatible','ollama']) {
  test(`${source}: real HTTP Russian extraction through relay`, async net => {
    const s = await net.runtime({ settings: { source } });
    assert.equal(await s.api.generate.generateMemoryExtract('Извлеки факт: Марина держит билет.'), russian);
    assert.equal(s.calls.length, 1); assert.equal(s.calls[0].url, route);
    assert.match(JSON.stringify(net.backendCalls[0].body.messages), /Марина держит билет/u);
    assert.equal(net.backendCalls[0].url, source==='ollama'?'/api/chat':'/v1/chat/completions');
  });
  test(`${source}: streamed Russian output crosses actual HTTP sockets`, async net => {
    const s = await net.runtime({ settings: { source } });
    const chunks=[];
    assert.equal(await s.api.generate.generateMemoryExtract('Факты.', { onChunk: chunk => chunks.push(chunk) }), russian);
    assert.equal(chunks.at(-1).content, russian); assert.equal(net.backendCalls[0].body.stream, true);
  });
  test(`${source}: cancellation before backend headers closes upstream socket`, async net => {
    net.mode='hold-headers'; const s = await net.runtime({ settings:{source} });
    const arrived = new Promise(resolve => { net.backendFirst=resolve; });
    const pending = s.api.generate.generateMemoryExtract('Факты.');
    await timeout(arrived); s.api.generate.abortCurrentMemoryGeneration();
    assert.equal(await timeout(pending), ''); await eventually(()=>net.backendCloses>0);
    assert.equal(net.backendCalls.length, 1);
  });
  test(`${source}: cancellation during streaming closes upstream socket`, async net => {
    net.mode='stream-hold'; const s = await net.runtime({settings:{source}}); let saw=false;
    const pending=s.api.generate.generateMemoryExtract('Факты.',{onChunk:()=>{saw=true;s.api.generate.abortCurrentMemoryGeneration();}});
    assert.equal(await timeout(pending),''); assert.equal(saw,true); await eventually(()=>net.backendCloses>0);
  });
}

test('Embedding Test bypasses warmed cache and reports missing relay', async net => {
  const s=await net.runtime(), text=['smart memory test'];
  assert.equal((await s.api.embeddings.getEmbeddingBatch(text)).size,1);
  assert.equal((await s.api.embeddings.getEmbeddingBatch(text)).size,1); assert.equal(net.backendCalls.length,1);
  assert.equal((await s.api.embeddings.getEmbeddingBatch(text,{forceRefresh:true})).size,1); assert.equal(net.backendCalls.length,2);
  net.enabled=false;
  assert.equal((await s.api.embeddings.getEmbeddingBatch(text,{forceRefresh:true})).size,0);
  assert.match(errorText(s),/сервер|модул|плагин|404/iu); assert.equal(net.backendCalls.length,2);
});

test('Embedding cancellation reaches upstream without false success', async net => {
  net.mode='hold-headers'; const s=await net.runtime(), controller=new AbortController();
  const arrived=new Promise(resolve=>{net.backendFirst=resolve;});
  const pending=s.api.embeddings.getEmbeddingBatch(['Марина'],{signal:controller.signal});
  await timeout(arrived); controller.abort(); const value=await timeout(pending);
  assert.equal(value.size,0); await eventually(()=>net.backendCloses>0);
});

test('CSRF rejection is visible; no request reaches backend', async net => {
  const s=await net.runtime({csrf:'incorrect'});
  assert.equal((await s.api.embeddings.getEmbeddingBatch(['Марина'])).size,0);
  assert.match(errorText(s),/CSRF|403|доступ|сесси/iu); assert.equal(net.backendCalls.length,0);
});

test('ST BasicAuth remains at ST; backend has no ST credentials', async net => {
  net.basicAuth=true; net.browserBasic='Basic c3QtdXNlcjpzdC1wYXNz';
  const s=await net.runtime();
  assert.equal((await s.api.embeddings.getEmbeddingBatch(['Марина'])).size,1);
  assert.equal(net.proxyCalls[0].headers.authorization,net.browserBasic);
  for(const name of ['authorization','cookie','x-csrf-token','origin','referer','x-forwarded-for']) assert.equal(net.backendCalls[0].headers[name],undefined,name);
});

test('ST BasicAuth and distinct backend bearer key coexist', async net => {
  net.basicAuth=true; net.browserBasic='Basic c3QtdXNlcjpzdC1wYXNz'; net.mode='requires-key'; net.acceptedBackendKey='backend-test-key';
  const s=await net.runtime({settings:{embedding_api_key:net.acceptedBackendKey}});
  assert.equal((await s.api.embeddings.getEmbeddingBatch(['Марина'])).size,1);
  assert.equal(net.proxyCalls[0].headers.authorization,net.browserBasic);
  assert.equal(net.proxyCalls[0].body.apiKey,net.acceptedBackendKey);
  assert.equal(net.backendCalls[0].headers.authorization,'Bearer '+net.acceptedBackendKey);
  assert.equal(net.backendCalls[0].headers.cookie,undefined); assert.equal(net.backendCalls[0].headers['x-csrf-token'],undefined);
});

test('Backend auth error preserves upstream status without leaking body or key', async net => {
  net.mode='unauthorized'; const s=await net.runtime({settings:{embedding_api_key:'PRIVATE-KEY'}});
  assert.equal((await s.api.embeddings.getEmbeddingBatch(['Марина'])).size,0);
  assert.match(errorText(s),/401|авторизац|ключ/iu); assert.doesNotMatch(errorText(s),/SECRET-BODY|PRIVATE-KEY/);
  assert.doesNotMatch(JSON.stringify(s.warnings),/SECRET-BODY|PRIVATE-KEY/);
});

for(const mode of ['html','badjson','badshape']) test(`${mode}: invalid backend result is not cached or marked Connected`,async net=>{
  net.mode=mode;const s=await net.runtime();
  assert.equal((await s.api.embeddings.getEmbeddingBatch(['Марина'])).size,0);
  assert.ok(errorText(s)); assert.doesNotMatch(errorText(s),/SECRET-BODY/);
  net.mode='ok'; assert.equal((await s.api.embeddings.getEmbeddingBatch(['Марина'])).size,1);
  assert.equal(net.backendCalls.length,2);
});

test('Backend unavailable returns a safe useful error', async net => {
  const s = await net.runtime();
  await net.closeBackend();
  assert.equal((await s.api.embeddings.getEmbeddingBatch(['Марина'])).size,0);
  assert.match(errorText(s),/502|доступ|подключ|сервер|SSH/iu); assert.equal(net.backendCalls.length,0);
});
