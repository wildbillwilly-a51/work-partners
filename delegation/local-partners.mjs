// Optional local transport. The host starts this process over stdio.
// Only explicitly selected checkouts are targets. A job ID continues a conversation.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, relative } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { CliWorkers } from './cli-workers.mjs';

const home = join(homedir(), '.a51', 'work-partners');

export class LocalWorkers extends CliWorkers {
  command(agent, options) {
    const [program, args] = super.command(agent, options);
    const editing = options.access === 'delegate';
    if (agent === 'codex') {
      // Put global options before resume too. Don't inherit host delegation tools.
      args.splice(1, 0, '--ignore-user-config', '--sandbox', editing ? 'workspace-write' : 'read-only',
        '-c', 'approval_policy="never"', '-c', 'features.multi_agent=false', '-c', 'features.hooks=false',
        '-c', 'features.apps=false', '-c', 'features.plugins=false',
        ...(process.platform === 'win32' ? ['-c', 'windows.sandbox="elevated"'] : []));
    } else {
      args.push('--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
        '--tools', editing ? 'Read,Grep,Glob,Edit,Write,Bash' : 'Read,Grep,Glob');
    }
    return [program, args];
  }
}

function gitCheckout(path) {
  const root = realpathSync.native(path);
  const top = execFileSync('git', ['-C', root, 'rev-parse', '--show-toplevel'],
    {encoding:'utf8', windowsHide:true, timeout:10000}).trim();
  if (relative(root, realpathSync.native(top))) throw Error('Select the Git checkout root.');
  const {dev, ino} = statSync(root, {bigint:true});
  return {root, identity:JSON.stringify([root, String(dev), String(ino)])};
}

function checkCooldown(agent) {
  const file = join(home, 'availability', agent + '.json');
  if (!existsSync(file)) return;
  const record = JSON.parse(readFileSync(file, 'utf8'));
  if (record.peer !== agent || record.code !== 'quota_exceeded' || !Number.isFinite(Date.parse(record.retry_at)))
    throw Error('Check the saved partner cooldown.');
  if (Date.parse(record.retry_at) > Date.now())
    throw Error('Account limit. No automatic retries. ' + (record.stated_reset || record.retry_at));
}

export function localPartners({paths, state = join(home, 'local'), scope = '', agents = ['codex'], advice,
    checkout = gitCheckout,
    workers = new LocalWorkers({turnsDir:join(state, 'turns'), codex:{command:'codex'}, claude:{command:'claude'}}),
    cooldown = checkCooldown}) {
  const projects = new Map();
  for (const path of paths) {
    const project = checkout(path);
    const name = project.name ?? basename(project.root);
    if (projects.has(name)) throw Error('Duplicate checkout name: ' + name);
    projects.set(name, project);
  }
  if (!projects.size || !agents.length || agents.some(a => !['codex', 'claude'].includes(a)))
    throw Error('Specify checkout paths and supported coding agents.');
  function outside(path) {
    for (const {root} of projects.values()) {
      const rel = relative(root, path);
      if (!isAbsolute(rel) && rel.split(/[\\/]/)[0] !== '..') throw Error('Keep state outside project files.');
    }
  }
  outside(state);
  mkdirSync(state, {recursive:true, mode:0o700});
  outside(realpathSync.native(state));
  const db = new DatabaseSync(join(state, 'jobs.sqlite'));
  db.exec('PRAGMA busy_timeout = 5000; CREATE TABLE IF NOT EXISTS jobs (' +
    'id TEXT PRIMARY KEY, scope TEXT, request TEXT, digest TEXT, project TEXT, identity TEXT, agent TEXT,' +
    'access TEXT, worker TEXT, result TEXT, UNIQUE(scope, request))');
  const find = id => db.prepare('SELECT * FROM jobs WHERE scope=? AND id=?').get(scope, id);
  function authorized(id) {
    const job = find(id);
    if (advice && job?.agent === 'openai' && job.identity === advice.model) return job;
    if (!job || projects.get(job.project)?.identity !== job.identity || !agents.includes(job.agent))
      throw Error('Unknown job for this conversation and checkout.');
    return job;
  }
  function inspect(job) {
    if (job.result) return JSON.parse(job.result);
    const worker = JSON.parse(job.worker);
    if (job.agent === 'openai') return {status:Date.now() - worker.starting < 310000 ? 'running' : 'outcome_unknown'};
    if (!worker.pid && Date.now() - worker.starting < 60000) return {status:'running'};
    const status = worker.pid ? workers.inspect(worker) : {state:'gone'};
    if (status.state === 'running' || status.state === 'settling') return {status:'running'};
    const result = status.ok ? {status:'completed', reply:status.text, native:status.nativeId}
      : {status:status.state === 'gone' ? 'outcome_unknown' : 'failed', reason:status.kind,
        detail:status.detail || 'Worker stopped without a confirmed reply. Check the checkout before retrying.'};
    db.prepare('UPDATE jobs SET result=? WHERE id=? AND result IS NULL').run(JSON.stringify(result), job.id);
    return JSON.parse(db.prepare('SELECT result FROM jobs WHERE id=?').get(job.id).result);
  }
  function check(id) {
    const job = authorized(id);
    const {native, ...result} = inspect(job);
    return {job_id:id, project:job.project, agent:job.agent, access:job.access, ...result};
  }
  function send({project, agent, access, message, request_id, follow_up}) {
    const target = projects.get(project);
    if (!target || !agents.includes(agent) || checkout(target.root).identity !== target.identity)
      throw Error('Unavailable or changed checkout or partner.');
    const digest = createHash('sha256').update(JSON.stringify([target.identity, agent, access, message, follow_up])).digest('hex');
    const id = randomUUID();
    const worker = {jobId:id, agent, nativeId:null, starting:Date.now()};
    db.exec('BEGIN IMMEDIATE');
    try {
      const old = db.prepare('SELECT * FROM jobs WHERE scope=? AND request=?').get(scope, request_id);
      if (old) {
        if (old.digest !== digest) throw Error('Request ID already used for a different message.');
        return check(old.id);
      }
      let nativeId = null;
      if (follow_up) {
        const previous = authorized(follow_up);
        if (previous.identity !== target.identity || previous.agent !== agent || previous.access !== access)
          throw Error('Continue with the same checkout, partner and permissions.');
        nativeId = inspect(previous).native;
        if (!nativeId) throw Error('No confirmed session to continue. Check the preceding job.');
      }
      for (const job of db.prepare('SELECT * FROM jobs WHERE identity=? AND result IS NULL').all(target.identity)) {
        if (inspect(job).status === 'running' &&
            (access === 'delegate' || job.access === 'delegate' || (nativeId && nativeId === JSON.parse(job.worker).nativeId)))
          throw Error('This checkout or conversation is busy. Collect the running reply first.');
      }
      cooldown(agent);
      // Record acceptance before launching. A crash must never replay an edit.
      worker.nativeId = nativeId;
      db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,NULL)').run(id, scope, request_id, digest, project,
        target.identity, agent, access, JSON.stringify(worker));
    } finally { db.exec('COMMIT'); }
    const prompt = ['Work Partners. Reply to the initiating agent. Stay within the user’s request.',
      access === 'delegate' ? 'Do the assigned work in this checkout. Report changes, checks and anything unfinished.'
        : 'Discuss or investigate only. Do not edit. Give your own view and raise useful questions.',
      'If you need a decision, ask in your reply. Do not delegate further.', '', message].join('\n');
    try {
      const launch = workers.start({...worker, root:target.root, access, newSessionId:randomUUID(), prompt,
        env:{WORK_PARTNERS_CHILD:'1'}});
      db.prepare('UPDATE jobs SET worker=? WHERE id=?').run(JSON.stringify({...worker, ...launch}), id);
    } catch (error) {
      db.prepare('UPDATE jobs SET result=? WHERE id=?').run(
        JSON.stringify({status:'outcome_unknown', detail:error.message}), id);
    }
    return check(id);
  }
  // Text only. No checkout, CLI, local tools or automatic fallback to a paid provider.
  function askOpenAI({request_id, message, follow_up}) {
    const input = [];
    if (follow_up) {
      const previous = authorized(follow_up);
      if (previous.agent !== 'openai' || inspect(previous).status !== 'completed')
        throw Error('Continue a completed OpenAI advice job.');
      input.push(...JSON.parse(previous.worker).input, {role:'assistant',content:inspect(previous).reply});
    }
    input.push({role:'user',content:message});
    const digest = createHash('sha256').update(JSON.stringify([advice.model, input])).digest('hex');
    const id = randomUUID();
    const inserted = db.prepare("INSERT INTO jobs VALUES(?,?,?,?,NULL,?,'openai','advice',?,NULL) ON CONFLICT(scope,request) DO NOTHING")
      .run(id, scope, request_id, digest, advice.model, JSON.stringify({input,starting:Date.now()}));
    if (!inserted.changes) {
      const old = db.prepare('SELECT * FROM jobs WHERE scope=? AND request=?').get(scope, request_id);
      if (old.digest !== digest) throw Error('Request ID already used for a different message.');
      return check(old.id);
    }
    const save = result => db.prepare('UPDATE jobs SET result=? WHERE id=?').run(JSON.stringify(result),id);
    requestAdvice(advice, input).then(save).catch(() => save({status:'outcome_unknown',detail:'No confirmed API reply. Do not retry automatically.'}));
    return check(id);
  }
  return {projects, agents, send, check, askOpenAI:advice && askOpenAI, close:() => db.close()};
}

async function requestAdvice({model, key, send = fetch}, input) {
  const response = await send('https://api.openai.com/v1/responses', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(300000),
    headers:{Authorization:'Bearer ' + key, 'Content-Type':'application/json'},
    body:JSON.stringify({model, input, store:false,
      instructions:'Give non-coding advice only. Decline coding or execution. You have no tools or project access.'}),
  });
  if (!response.ok) return {status:'failed', detail:'OpenAI API HTTP ' + response.status};
  const result = await response.json();
  const reply = result.output?.filter(item => item.type === 'message')
    .flatMap(item => item.content).map(part => part.text || part.refusal).filter(Boolean).join('\n');
  if (result.status !== 'completed' || !reply?.trim()) return {status:'failed', detail:'No complete API reply.'};
  return {status:'completed',reply};
}

const defaultGuidance = 'Use Work Partners when the user asks for another opinion, a partner discussion or delegated work. No special wording needed. Honor explicit native subagent requests. Otherwise stay solo. Never substitute a paid API.';

export function partnerServer(local, guidance = defaultGuidance) {
  const server = new McpServer({name:'work-partners', version:'1.0.0'}, {
    instructions:guidance + ' Share the user’s goal, constraints and evidence. Let partners form their own views, challenge assumptions and raise questions. Collect replies with check_partner. Keep the initiating chat active, follow up with the same partner when useful, and give one outcome here. Ask the user only for decisions you cannot resolve.'});
  const handle = fn => async input => {
    try { return {content:[{type:'text', text:JSON.stringify(await fn(input))}]}; }
    catch (error) { return {isError:true, content:[{type:'text', text:error.message}]}; }
  };
  const names = [...local.projects.keys()];
  if (local.askOpenAI) server.registerTool('ask_openai', {
    description:'Only when the user explicitly approves OpenAI API use for non-coding advice. Can cost money. Send only approved discussion text. Never use for code, execution or fallback. Use a unique request_id, check_partner for the reply and follow_up for related questions.',
    inputSchema:{message:z.string().trim().min(1), request_id:z.string().min(1).max(128), follow_up:z.uuid().optional()},
  }, handle(local.askOpenAI));
  server.registerTool('work_partner', {
    description:(guidance ? guidance + ' ' : '') + 'Ask a partner for advice or delegate requested work. Only delegate may edit. Send the user’s goal and constraints. Use a new request_id per message, repeat it only for identical delivery recovery. For follow-ups supply the last job_id as follow_up with the same access. Collect the reply here with check_partner.',
    inputSchema:{project:z.enum(names), agent:z.enum(local.agents), access:z.enum(['advice','delegate']).default('advice'),
      message:z.string().trim().min(1), request_id:z.string().min(1).max(128), follow_up:z.uuid().optional()},
  }, handle(local.send));
  server.registerTool('check_partner', {
    description:'Wait for the saved reply. Check again while running. Relay questions and failures. Never resend an uncertain or failed task automatically.',
    inputSchema:{job_id:z.uuid(), wait_seconds:z.number().int().min(0).max(25).default(15)},
  }, handle(async ({job_id, wait_seconds}) => {
    const end = Date.now() + 1000 * wait_seconds;
    let job = local.check(job_id);
    while (job.status === 'running' && Date.now() < end) {
      await sleep(500);
      job = local.check(job_id);
    }
    return job;
  }));
  return server;
}

if (import.meta.main) {
  if (process.env.WORK_PARTNERS_CHILD) throw Error('Nested Work Partners launch.');
  const key = process.env.WORK_PARTNERS_OPENAI_KEY?.trim();
  const model = process.env.WORK_PARTNERS_OPENAI_MODEL?.trim();
  const local = localPartners({paths:process.argv.slice(2), scope:process.env.WORK_PARTNERS_THREAD_ID ||
    process.env.CODEX_THREAD_ID || process.env.CLAUDE_CODE_SESSION_ID || '',
    advice:key && model ? {key, model} : undefined,
    agents:(process.env.WORK_PARTNERS_AGENTS || 'codex').split(',')});
  await partnerServer(local).connect(new StdioServerTransport());
}
