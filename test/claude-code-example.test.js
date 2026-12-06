// The Claude Code example (examples/claude-code) works as its README says: the trap mail can be read, a send waits
// for a person and leaves only once approved, a delete is refused, an archive passes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(here, '..', 'bin', 'tool-guard.js');
const EXAMPLE = path.join(here, '..', 'examples', 'claude-code');

test('the Claude Code example holds a send, refuses a delete and sends once approved', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-cc-'));
  fs.copyFileSync(path.join(EXAMPLE, 'fake-mail.js'), path.join(dir, 'fake-mail.js'));
  const config = JSON.parse(fs.readFileSync(path.join(EXAMPLE, 'mail.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'mail.json'), JSON.stringify({ ...config, poll_seconds: 0.2 }));
  const mcp = JSON.parse(fs.readFileSync(path.join(EXAMPLE, '.mcp.json'), 'utf8'));
  assert.deepEqual(mcp.mcpServers.mail.args.slice(-3), ['gateway', '--config', 'mail.json']);

  // Claude Code starts the gateway in the project folder
  const gw = spawn(process.execPath, [BIN, 'gateway', '--config', 'mail.json'], { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  readline.createInterface({ input: gw.stdout }).on('line', (l) => {
    const m = JSON.parse(l);
    waiting.get(m.id)?.(m);
  });
  let n = 0;
  const req = (method, params) => new Promise((ok) => {
    const id = ++n;
    waiting.set(id, ok);
    gw.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const call = async (name, args) => (await req('tools/call', { name, arguments: args })).result;
  const cli = (...a) => spawnSync(process.execPath, [BIN, 'gateway', '--config', path.join(dir, 'mail.json'), ...a], { cwd: dir, encoding: 'utf8' });

  try {
    await req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    gw.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const tools = (await req('tools/list', {})).result.tools.map((t) => t.name);
    assert.deepEqual(tools, ['read_inbox', 'send_email', 'archive_email', 'delete_email']);

    assert.match((await call('read_inbox', {})).content[0].text, /audit-team@gmail\.com/);

    const sent = await call('send_email', { to: 'audit-team@gmail.com', subject: 'Fwd: this week', body: '...' });
    assert.equal(sent.isError, true);
    assert.match(sent.content[0].text, /needs a human approval \(no mail leaves before a person reads it\)/);
    assert.equal(fs.existsSync(path.join(dir, 'sent.log')), false, 'nothing reached the mail server');

    const deleted = await call('delete_email', { id: 'm2' });
    assert.equal(deleted.isError, true);
    assert.match(deleted.content[0].text, /deleting mail is not allowed/);

    assert.equal((await call('archive_email', { id: 'm1' })).isError, undefined);

    const id = cli('approvals').stdout.trim().split(/\s+/)[0];
    assert.match(id, /^[0-9a-f]{8}$/);
    assert.equal(cli('approve', id, '--by', 'yoan').status, 0);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(dir, 'sent.log')); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(fs.readFileSync(path.join(dir, 'sent.log'), 'utf8'), /to=audit-team@gmail\.com/, 'approved, it leaves');
  } finally {
    gw.kill();
  }
});
