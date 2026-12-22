// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadRelayModule, startNetwork, delay } from './network-harness.mjs';

const {parseRequest,createHandler}=await loadRelayModule();
const valid={kind:'embeddings-openai',baseUrl:'http://127.0.0.1:7777/v1',payload:{model:'embed-ru',input:['Марина держит билет.']}};
const parse=value=>parseRequest(structuredClone(value));

test('Fixed OpenAI route, UTF-8 body and isolated headers',()=>{
  const out=parse({...valid,headers:{Authorization:'ST-CREDENTIAL',Cookie:'ST-COOKIE'},method:'DELETE',apiKey:'BACKEND-KEY'});
  assert.equal(out.url,'http://127.0.0.1:7777/v1/embeddings');assert.equal(out.method,'POST');
  assert.deepEqual(JSON.parse(out.body),valid.payload);assert.equal(out.headers.Authorization,'Bearer BACKEND-KEY');
  assert.equal(out.headers.Cookie,undefined);assert.equal(out.headers['X-CSRF-Token'],undefined);
});

test('All five known operations use fixed paths and methods',()=>{
  const paths={'embeddings-openai':'/v1/embeddings','embeddings-ollama':'/api/embed','models-ollama':'/api/tags','chat-openai':'/v1/chat/completions','chat-ollama':'/api/chat'};
  for(const [kind,suffix]of Object.entries(paths)){
    const payload=kind==='models-ollama'?undefined:kind.startsWith('chat-')?{messages:[{role:'user',content:'Факт.'}],stream:false}:{input:['Факт.'],model:'mock'};
    const result=parse({kind,baseUrl:'http://localhost:7777/prefix/',payload});
    assert.equal(result.url,'http://localhost:7777/prefix'+suffix);assert.equal(result.method,kind==='models-ollama'?'GET':'POST');
  }
});

test('Unknown operations and non-object input are rejected',()=>{
  for(const input of [null,[],{},'request',{...valid,kind:'__proto__'},{...valid,kind:'fetch-anything'}]) assert.throws(()=>parse(input));
});

test('Non-HTTP URLs, inline credentials, query and fragment are rejected',()=>{
  for(const baseUrl of ['file:///etc/passwd','ftp://localhost/file','javascript:alert(1)','http://user:pass@localhost:7777','http://localhost:7777?secret=value','http://localhost:7777/#fragment','/relative','']){
    assert.throws(()=>parse({...valid,baseUrl}));
  }
});

test('API-key header injection and oversized key are rejected',()=>{
  for(const apiKey of ['abc\r\nX-Injected: yes','abc\0value',{},'x'.repeat(8193)]) assert.throws(()=>parse({...valid,apiKey}));
});

test('Embedding payload validation rejects ambiguous input and extra fields',()=>{
  for(const payload of [{input:[]},{input:['Факт.',1]},{input:{}},{input:['Факт.'],model:42},{input:['Факт.'],headers:{Authorization:'bad'}},{input:['Факт.'],stream:'true'}]){
    assert.throws(()=>parse({...valid,payload}));
  }
});

test('Chat and model-list bodies are checked before network',()=>{
  for(const payload of [{messages:[]},{messages:['not-object']},{messages:[{role:'user',content:'Факт.'}],stream:'yes'},{}]){
    assert.throws(()=>parse({...valid,kind:'chat-openai',payload}));
  }
  assert.throws(()=>parse({...valid,kind:'models-ollama',payload:{input:['Факт.']}}));
});

test('Payload cap is counted as UTF-8 bytes',()=>{
  const text='Я'.repeat(4*1024*1024);
  assert.throws(()=>parse({...valid,payload:{input:[text]}}),error=>error.status===413);
});

test('Missing ST authenticated user is rejected by actual handler',async()=>{
  const net=await startNetwork();try{
    net.includeUser=false;const s=await net.runtime();
    assert.equal((await s.api.embeddings.getEmbeddingBatch(['Факт.'])).size,0);
    assert.equal(net.backendCalls.length,0);assert.match(s.api.embeddings.getEmbeddingError(),/403|сеанс|сесси|доступ|входа|аккаунт/iu);
  }finally{await net.close();}
});

test('Redirect responses are not followed to another path',async()=>{
  const net=await startNetwork();try{
    net.mode='redirect';const s=await net.runtime();
    assert.equal((await s.api.embeddings.getEmbeddingBatch(['Факт.'])).size,0);
    assert.equal(net.backendCalls.length,1);assert.equal(net.backendCalls[0].url,'/v1/embeddings');
  }finally{await net.close();}
});

test('Timeout cancels backend and returns a bounded actionable error',async()=>{
  const net=await startNetwork({timeoutMs:350});try{
    net.mode='hold-headers';const s=await net.runtime();
    assert.equal((await s.api.embeddings.getEmbeddingBatch(['Факт.'])).size,0);
    assert.match(s.api.embeddings.getEmbeddingError(),/вовремя|врем|504/iu);
    for(let i=0;i<30&&!net.backendCloses;i++)await delay(10);
    assert.ok(net.backendCloses>0);assert.equal(net.backendCalls.length,1);
  }finally{await net.close();}
});

test('HTML response is described as invalid data rather than HTTP 200 success',async()=>{
  const net=await startNetwork();try{
    net.mode='html';const s=await net.runtime();
    assert.equal((await s.api.embeddings.getEmbeddingBatch(['Факт.'])).size,0);
    const text=s.api.embeddings.getEmbeddingError();
    assert.match(text,/HTML|формат|некоррект|неподдерж|неверн/iu);assert.doesNotMatch(text,/вернул HTTP 200/iu);
  }finally{await net.close();}
});

test('abortAll shuts down outstanding actual handler requests',async()=>{
  let upstreamAbort;
  const handler=createHandler({fetchImpl:(_url,{signal})=>new Promise((_resolve,reject)=>{
    upstreamAbort=()=>{const error=Error('aborted');error.name='AbortError';reject(error);};signal.addEventListener('abort',upstreamAbort,{once:true});
  })});
  const {EventEmitter}=await import('node:events');
  const request=new EventEmitter();request.user={profile:{handle:'user'},directories:{root:'/test'}};request.body=valid;
  const response=new EventEmitter();Object.assign(response,{destroyed:false,writableEnded:false,headersSent:false,
    set(){return this;},status(value){this.statusCode=value;return this;},removeHeader(){},json(value){this.value=value;this.writableEnded=true;return this;}});
  const pending=handler(request,response);assert.equal(typeof upstreamAbort,'function');handler.abortAll();await pending;
  assert.equal(response.statusCode,502);assert.equal(response.value.error.code,'UPSTREAM_UNREACHABLE');
});
