// CLI worker backend: one native CLI process per turn.
// Output goes straight to files, so a turn's evidence survives the server.
import { spawn, execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SECRET_ENV = /^(?:WORK_PARTNERS_TUNNEL_KEY|OPENAI_API_KEY|.*_(?:API|OPENAI)_KEY|BW_SESSION|ANTHROPIC_API_KEY)$/i;
export function workerEnvironment(extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !SECRET_ENV.test(key)));
  return {...env, ...extra};
}

const readText = path => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };

// After a restart a recorded pid may have been reused, so it counts as the
// worker only while it is still that agent's program.
export function pidAlive(pid, agent) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); } catch (error) { if (error.code !== 'EPERM') return false; }
  if (process.platform !== 'win32') return true;
  try {
    const row = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {encoding:'utf8', windowsHide:true, timeout:10000});
    const image = /^"([^"]+)"/.exec(row.trim())?.[1]?.toLowerCase();
    return image === `${agent}.exe`;
  } catch { return true; }
}

const QUOTA = /usage limit|rate[ -]?limit|quota|too many requests|\b429\b|out of credits|limit reached/i;
const SIGNIN = /not (?:logged|signed) in|log ?in again|sign ?in again|unauthori[sz]ed|\b401\b|authentication (?:failed|required|error)|invalid api key|expired (?:token|session|credentials)/i;
const WRITER = /active writer/i;

export function classifyFailure(text) {
  if (WRITER.test(text)) return 'writer_conflict';
  if (QUOTA.test(text)) return 'quota';
  if (SIGNIN.test(text)) return 'signin';
  return 'error';
}

const lastLines = (text, count = 6) => text.trim().split(/\r?\n/).slice(-count).join('\n').slice(-1500);

// Codex `exec --json` prints one JSON event per line. How the turn ended decides the outcome: a top-level
// "error" event can be a passing notice, such as "Reconnecting... 2/5" before Codex falls back from
// WebSockets to HTTPS and completes the turn. It decides nothing here; a Codex process that exits without
// completing the turn is reported as failed by inspect() from its last output lines.
export function parseCodexOutput(stdout, stderr = '') {
  let nativeId = null, text = null, completed = false, failure = null, lastError = null;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim().startsWith('{')) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === 'thread.started' && typeof event.thread_id === 'string') nativeId = event.thread_id;
    else if (event.type === 'item.completed' && event.item?.type === 'agent_message' && typeof event.item.text === 'string') text = event.item.text;
    else if (event.type === 'turn.completed') completed = true;
    else if (event.type === 'turn.failed') failure = event.error?.message ?? 'turn failed';
    else if (event.type === 'error' && typeof event.message === 'string') lastError = event.message;
  }
  if (completed && text?.trim() && !failure) return {complete:true, ok:true, nativeId, text};
  if (failure || (completed && !text?.trim())) {
    const detail = failure ?? 'Codex finished without a reply.';
    return {complete:true, ok:false, nativeId, kind:classifyFailure(`${detail}\n${stderr}`), detail};
  }
  // Still running, or exited without completing: inspect() decides which, and uses lastError as the cause.
  return {complete:false, nativeId, ...(lastError ? {lastError} : {})};
}

// Claude `-p --output-format json` prints one result object at the end.
export function parseClaudeOutput(stdout, stderr = '') {
  const start = stdout.indexOf('{');
  if (start < 0) return {complete:false};
  let result;
  try { result = JSON.parse(stdout.slice(start)); } catch { return {complete:false}; }
  const nativeId = typeof result.session_id === 'string' ? result.session_id : null;
  if (result.type === 'result' && !result.is_error && typeof result.result === 'string' && result.result.trim())
    return {complete:true, ok:true, nativeId, text:result.result};
  const detail = typeof result.result === 'string' && result.result.trim() ? result.result : (result.subtype ?? 'Claude Code finished without a reply.');
  return {complete:true, ok:false, nativeId, kind:classifyFailure(`${detail}\n${stderr}`), detail};
}

export class CliWorkers {
  constructor({codex, claude, turnsDir, spawnProcess = spawn, alive = pidAlive}) {
    this.profiles = {codex, claude};
    this.turnsDir = turnsDir;
    this.spawnProcess = spawnProcess;
    this.alive = alive;
    this.children = new Map();
  }

  command(agent, {nativeId, newSessionId, root}) {
    const profile = this.profiles[agent];
    if (!profile?.command) throw Error(`${agent}_worker_not_configured`);
    if (agent === 'codex') {
      const extra = [...(profile.model ? ['-m', profile.model] : []),
        ...(profile.effort ? ['-c', `model_reasoning_effort="${profile.effort}"`] : [])];
      const args = nativeId
        ? ['exec', 'resume', '--json', '--skip-git-repo-check', ...extra, nativeId, '-']
        : ['exec', '--json', '--skip-git-repo-check', '-C', root, ...extra, '-'];
      return [profile.command, args];
    }
    const args = ['-p', '--output-format', 'json', '--permission-mode', profile.permissionMode ?? 'default',
      ...(profile.model ? ['--model', profile.model] : []), ...(profile.effort ? ['--effort', profile.effort] : []),
      ...(nativeId ? ['--resume', nativeId] : ['--session-id', newSessionId])];
    return [profile.command, args];
  }

  // Starts one turn. The prompt goes through stdin; nothing secret is on argv.
  start({jobId, agent, root, nativeId, newSessionId, prompt, env, access}) {
    // Each attempt gets its own files, so an earlier attempt's failure is kept
    // as evidence but never read as the outcome of a later one.
    let attempt = 1;
    while (existsSync(join(this.turnsDir, jobId, `attempt-${attempt}`))) attempt++;
    const dir = join(this.turnsDir, jobId, `attempt-${attempt}`);
    mkdirSync(dir, {recursive:true});
    const stdoutPath = join(dir, 'stdout.txt'), stderrPath = join(dir, 'stderr.txt');
    const out = openSync(stdoutPath, 'wx'), err = openSync(stderrPath, 'wx');
    try {
      const [program, args] = this.command(agent, {nativeId, newSessionId, root, access});
      const child = this.spawnProcess(program, args, {cwd:root, env:workerEnvironment(env), windowsHide:true,
        stdio:['pipe', out, err]});
      // Spawn failures (such as ENOENT) arrive as an asynchronous 'error' event;
      // without a listener they would crash the whole server.
      child.on('error', () => {});
      child.stdin?.on('error', () => {});
      if (!child.pid) throw Error('worker_spawn_failed');
      child.stdin?.end(prompt);
      const record = {exited:false, code:null};
      child.on('exit', code => { record.exited = true; record.code = code; });
      this.children.set(jobId, {child, record});
      return {pid:child.pid, stdoutPath, stderrPath};
    } finally { closeSync(out); closeSync(err); }
  }

  // Reads a turn's state from its files and process.
  inspect({jobId, agent, pid, stdoutPath, stderrPath}) {
    const tracked = this.children.get(jobId);
    const running = tracked ? !tracked.record.exited : this.alive(pid, agent);
    const stdout = readText(stdoutPath), stderr = readText(stderrPath);
    const parsed = agent === 'codex' ? parseCodexOutput(stdout, stderr) : parseClaudeOutput(stdout, stderr);
    if (parsed.complete) {
      // Give a tracked Claude worker one more poll to exit for pickup. A
      // complete reply survives a lingering process or a reused PID.
      if (agent === 'claude' && parsed.ok && tracked && running && !tracked.waitedForExit) {
        tracked.waitedForExit = true;
        return {state:'settling', nativeId:parsed.nativeId};
      }
      if (!running) this.children.delete(jobId);
      return {state:'done', ...parsed, ...(agent === 'claude' ? {processExited:!running} : {})};
    }
    if (running) return {state:'running', nativeId:parsed.nativeId ?? null};
    this.children.delete(jobId);
    // Exited without a completion record. A tracked exit is a known failure;
    // an untracked one (after a restart) is an unknown outcome.
    // Codex's own last error message (for example a usage limit) is the cause when it exited without
    // completing; its stderr can hold only connection noise.
    if (tracked || parsed.lastError) {
      const detail = parsed.lastError ?? (lastLines(stderr) || lastLines(stdout) || `exit code ${tracked.record.code}`);
      return {state:'done', complete:true, ok:false, nativeId:parsed.nativeId ?? null, kind:classifyFailure(`${detail}\n${stderr}`), detail};
    }
    return {state:'gone', nativeId:parsed.nativeId ?? null};
  }

  stop({jobId, pid}) {
    try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {stdio:'ignore', windowsHide:true, timeout:20000}); } catch {}
    this.children.delete(jobId);
  }

  exists(path) { return existsSync(path); }
}
