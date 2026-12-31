import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, realpathSync, rmSync, renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {localPartners, LocalWorkers, partnerServer} from '../local-partners.mjs';
import {workerEnvironment} from '../cli-workers.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), 'partners-'));
  const locals = [];
  t.after(() => {
    for (const local of locals) local.close();
    rmSync(dir, {recursive:true, force:true});
  });
  const paths = ['demo','other'].map(name => join(dir, name));
  for (const path of paths) execFileSync('git', ['init','-q',path]);
  const launches = [];
  const workers = {
    start(job) { launches.push(job); return {pid:17}; },
    inspect() { return {state:'running'}; },
  };
  const open = (scope = 'first', extra = {}) => {
    const local = localPartners({paths, state:join(dir,'private'), workers, scope, cooldown:()=>{}, ...extra});
    locals.push(local);
    return local;
  };
  return {open, workers, paths, launches};
}

const request = {project:'demo',agent:'codex',access:'delegate',message:'Fix the typo',request_id:'once'};

test('the lead gets the reply, resumes the native session and never replays a delivery', async t => {
  const {open, workers, paths, launches} = fixture(t);
  const first = open();
  const job = first.send(request);
  assert.equal(launches[0].root, paths[0]);
  assert.equal(open().send(request).job_id, job.job_id);
  assert.equal(launches.length, 1);
  assert.throws(()=>first.send({...request,message:'Different'}), /already used/);
  assert.throws(()=>open('second').check(job.job_id), /Unknown job/);
  assert.throws(()=>open('second').send(request), /busy/);
  workers.inspect = () => ({state:'done',ok:true,nativeId:'native',text:'Which spelling?'});
  const next = open();
  assert.equal(next.check(job.job_id).reply, 'Which spelling?');
  const follow = {...request, message:'Use color', request_id:'two', follow_up:job.job_id};
  assert.throws(()=>next.send({...follow,project:'other'}), /same checkout/);
  assert.throws(()=>next.send({...follow,access:'advice'}), /same checkout/);
  next.send(follow);
  assert.equal(launches[1].nativeId, 'native');
  assert.match(launches[1].prompt,/Use color/);
});

test('MCP defaults to advice, exposes configured projects and collects results', async t => {
  const {open, workers, launches} = fixture(t);
  const [a,b] = InMemoryTransport.createLinkedPair();
  const server = partnerServer(open());
  const client = new Client({name:'test',version:'1'});
  await server.connect(a);
  await client.connect(b);
  t.after(async () => {await client.close(); await server.close();});
  const call = (name,args) => client.callTool({name,arguments:args});
  const tools = (await client.listTools()).tools;
  assert.deepEqual(tools.map(t=>t.name), ['work_partner','check_partner']);
  assert.match(tools[0].description, /another opinion/);
  assert.match(tools[0].description, /Never substitute a paid API/);
  assert.deepEqual(tools[0].inputSchema.properties.project.enum, ['demo','other']);
  for (const change of [{project:'..'}, {agent:'claude'}, {access:'other'}])
    assert.ok((await call('work_partner',{...request,...change})).isError);
  const sent = await call('work_partner',{...request,access:undefined});
  const {job_id} = JSON.parse(sent.content[0].text);
  assert.equal(launches.length,1);
  assert.equal(launches[0].access,'advice');
  workers.inspect = () => ({state:'done', ok:true, nativeId:'private', text:'My view'});
  const reply = JSON.parse((await call('check_partner',{job_id,wait_seconds:0})).content[0].text);
  assert.equal(reply.reply,'My view');
  assert.ok(!('native' in reply));
});

test('a host can label a checkout and supply its own guidance without changing the tools', async t => {
  const {open,paths,launches} = fixture(t);
  const local = open('session', {paths:[paths[0]], checkout:root => ({root,identity:root,name:'chosen'})});
  const [a,b] = InMemoryTransport.createLinkedPair();
  const server = partnerServer(local,'Use this folder.');
  const client = new Client({name:'test',version:'1'});
  await server.connect(a);
  await client.connect(b);
  t.after(async () => {await client.close(); await server.close();});
  const {tools} = await client.listTools();
  assert.match(tools[0].description, /^Use this folder/);
  assert.deepEqual(tools[0].inputSchema.properties.project.enum, ['chosen']);
  local.send({...request,project:'chosen'});
  assert.equal(launches[0].root,paths[0]);
});

test('no rerun after launch interruption, missing worker or quota failure', t => {
  const {open,workers,launches} = fixture(t);
  const local = open();
  workers.inspect = () => ({state:'gone'});
  assert.equal(local.send(request).status,'outcome_unknown');
  assert.equal(open().send(request).status,'outcome_unknown');
  workers.inspect = () => ({state:'done',ok:false,kind:'quota'});
  assert.equal(local.send({...request,request_id:'2'}).reason,'quota');
  assert.equal(open().send({...request,request_id:'2'}).status,'failed');
  assert.equal(launches.length,2);
  workers.start = () => {throw Error('interrupted');};
  const lost = local.send({...request,request_id:'3'});
  workers.start = () => assert.fail('must not retry');
  assert.deepEqual(open().send({...request,request_id:'3'}),lost);
  assert.throws(()=>open('fresh',{cooldown:()=>{throw Error('cooldown');}}).send(request),/cooldown/);
});

test('rejects ambiguous, missing, replaced and redirected targets and in-project receipts',t => {
  const {open,paths,launches} = fixture(t);
  assert.throws(()=>open('a',{paths:[paths[0],paths[0]]}),/Duplicate/);
  assert.throws(()=>open('a',{state:join(paths[0],'private')}),/outside/);
  const local = open();
  assert.throws(()=>local.send({...request,project:'unknown'}),/Unavailable/);
  renameSync(paths[0], paths[0]+'-old');
  execFileSync('git',['init','-q',paths[0]]);
  assert.throws(()=>local.send(request),/changed checkout/);
  assert.equal(launches.length,0);
});

test('explicit assignment is the only path to editing, including resumed turns', () => {
  const workers = new LocalWorkers({codex:{command:'codex'},claude:{command:'claude'}});
  for (const nativeId of [null,'previous']) {
    for (const access of ['advice','delegate']) {
      const [,args] = workers.command('codex',{access,nativeId,root:'project'});
      assert.equal(args[args.indexOf('--sandbox')+1], access==='delegate'?'workspace-write':'read-only');
      assert.equal(args.includes('resume'),!!nativeId);
      assert.ok(args.includes('--ignore-user-config'));
      const [,other] = workers.command('claude',{access,nativeId,newSessionId:'new'});
      assert.equal(other[other.indexOf('--tools')+1].includes('Edit'),access==='delegate');
    }
  }
});

test('optional API advice sends only the discussion, resumes locally and never retries a charge', async t => {
  const {open,launches} = fixture(t);
  const bodies = [];
  const advice = {model:'fixture',key:'synthetic',async send(url,options) {
    assert.equal(url,'https://api.openai.com/v1/responses');
    bodies.push(JSON.parse(options.body));
    if (bodies.length === 2) return new Response('',{status:429});
    return Response.json({status:'completed',output:[{type:'message',content:[{text:'Oak'}]}]});
  }};
  const local = open('discussion',{advice});
  const first = local.askOpenAI({request_id:'one',message:'Name a tree.'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(local.check(first.job_id).reply,'Oak');
  assert.deepEqual(bodies[0].input,[{role:'user',content:'Name a tree.'}]);
  assert.equal(bodies[0].store,false);
  assert.equal(bodies[0].tools,undefined);
  assert.throws(()=>open('different',{advice}).check(first.job_id),/Unknown/);
  const follow = {request_id:'two',message:'Why?',follow_up:first.job_id};
  const next = local.askOpenAI(follow);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(local.check(next.job_id).status,'failed');
  assert.equal(local.askOpenAI(follow).job_id,next.job_id);
  assert.deepEqual(bodies[1].input.slice(1),[{role:'assistant',content:'Oak'},{role:'user',content:'Why?'}]);
  assert.equal(bodies.length,2);
  assert.equal(launches.length,0);
  assert.equal(open().askOpenAI,undefined);
  const before = process.env.WORK_PARTNERS_OPENAI_KEY;
  try {
    process.env.WORK_PARTNERS_OPENAI_KEY = 'synthetic';
    assert.ok(!('WORK_PARTNERS_OPENAI_KEY' in workerEnvironment()));
  } finally {
    if (before === undefined) delete process.env.WORK_PARTNERS_OPENAI_KEY;
    else process.env.WORK_PARTNERS_OPENAI_KEY = before;
  }
});
