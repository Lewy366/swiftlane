// Cloudflare Worker: takes Swiftlane's crash reports and files them as issues in a private GitHub repo.
// It exists so the GitHub key never ships inside the app.
// Settings (Variables and Secrets): GITHUB_TOKEN = secret, fine-grained, Issues read/write on that one repo;
// REPO = "owner/name". It stores and logs nothing, and never passes on the sender's address.
// shortcut: no limit per sender, only the caps below; add Cloudflare rate limiting if someone floods it.

const MAX_BYTES = 8192;
const MAX_OPEN = 100; // open issues; above this, new kinds of crashes wait on the sender's PC
const MAX_REPEATS = 20; // comments per issue

const REPORT = /^Swiftlane: \d+\.\d+\.\d+\nWindows: [^\n]{1,80}\nTime: [^\n]{1,40}\nDuring: ([^\n]{1,80})\nWhere: ([^\n]{0,300})\nError: [^]*\n$/;

const reply = status => new Response(null, { status });

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return reply(405);
    const size = Number(request.headers.get('Content-Length'));
    if (!size) return reply(411);
    if (size > MAX_BYTES) return reply(413);
    const report = await request.text();
    const parts = REPORT.exec(report);
    if (!parts) return reply(400);

    const github = (path, body) => fetch(`https://api.github.com/repos/${env.REPO}/issues${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'swiftlane-crash-relay',
      },
      body: body && JSON.stringify(body),
    });

    // Anyone can send text here, so it goes into a code block it cannot close: no links, mentions or images.
    const body = '```text\n' + report.replaceAll('`', "'") + '```';
    const title = `${parts[2]} (${parts[1]})`.slice(0, 250);

    const list = await github(`?state=open&per_page=${MAX_OPEN}`);
    if (!list.ok) return reply(502);
    const open = await list.json();
    const same = open.find(issue => issue.title === title);
    if (same && same.comments >= MAX_REPEATS) return reply(204);
    if (!same && open.length >= MAX_OPEN) return reply(429);
    const made = await (same ? github(`/${same.number}/comments`, { body }) : github('', { title, body }));
    return reply(made.status === 201 ? 204 : 502);
  },
};
