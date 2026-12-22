// node Source/crash-relay/check.mjs : runs the relay against a stand-in GitHub.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('./worker.js', import.meta.url), 'utf8');
const { default: relay } = await import('data:text/javascript,' + encodeURIComponent(source));

const env = { GITHUB_TOKEN: 'test', REPO: 'me/crashes' };
const good = 'Swiftlane: 1.2.3\nWindows: build 1.2 (x86_64)\nTime: now\nDuring: peer_send\nWhere: src\\a.rs:1:2\nError: bad\nline 2\n';
let open, calls, status;
globalThis.fetch = async (url, init) => {
  calls.push({ url, ...init, body: init.body && JSON.parse(init.body) });
  return init.method === 'GET' ? new Response(JSON.stringify(open), { status }) : new Response('{}', { status: status === 200 ? 201 : status });
};
async function send(report, { issues = [], github = 200, method = 'POST', size } = {}) {
  [open, calls, status] = [issues, [], github];
  const headers = { 'Content-Length': size ?? String(Buffer.byteLength(report)), 'CF-Connecting-IP': '203.0.113.9' };
  const answer = await relay.fetch(new Request('https://relay.test/', { method, headers, body: method === 'POST' ? report : undefined }), env);
  return answer.status;
}
const title = 'src\\a.rs:1:2 (peer_send)';

assert.equal(await send(good), 204);
assert.deepEqual(calls.map(c => c.url), ['https://api.github.com/repos/me/crashes/issues?state=open&per_page=100', 'https://api.github.com/repos/me/crashes/issues']);
assert.equal(calls[1].headers.Authorization, 'Bearer test');
assert.deepEqual(calls[1].body, { title, body: '```text\n' + good + '```' });
assert(!JSON.stringify(calls).includes('203.0.113.9'));

assert.equal(await send(good, { issues: [{ number: 7, title, comments: 19 }] }), 204);
assert.equal(calls[1].url, 'https://api.github.com/repos/me/crashes/issues/7/comments');
assert.equal(await send(good, { issues: [{ number: 7, title, comments: 20 }] }), 204);
assert.equal(calls.length, 1);
assert.equal(await send(good, { issues: Array(100).fill({ title: 'other', comments: 0 }) }), 429);
assert.equal(calls.length, 1);

await send(good.replace('bad', '```\n@someone ![x](https://evil.test/x.png)'));
assert.equal(calls[1].body.body.split('```').length, 3);

for (const bad of ['hello', good.replace('1.2.3', 'x'), good.replace('Where', 'There'), good.trimEnd()]) {
  assert.equal(await send(bad), 400);
  assert.equal(calls.length, 0);
}
assert.equal(await send(good, { method: 'GET' }), 405);
assert.equal(await send(good, { size: '' }), 411);
assert.equal(await send(good, { size: '9000' }), 413);
assert.equal(calls.length, 0);
assert.equal(await send(good, { github: 401 }), 502);
console.log('relay ok');
