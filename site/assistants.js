// How a person adds a connector in their own AI app: one tab per app, with the exact steps and commands. Create
// Studio's own connector follows agent-setup.md Step 1 (an agent can't add a connector to its own running chat, so the
// person does it) and is used by the first-run setup (step 4) and by Settings. Higgsfield's connector sits beside it in
// Settings, for people who want to spend their Higgsfield plan's credits.
// claude.ai's Add custom connector box, filled in with a name and an address.
export const claudeConnectorLink = (name, url) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(name)}&connectorUrl=${encodeURIComponent(url)}`;
// The connector's name: "Rendr" on the live site, "Rendr Staging" anywhere else (Christian, 2026-12-05: he has the live
// "Rendr" connector too, and two connectors with the same name and the same tool names collide in claude.ai). Read
// from the connector's own address, so a staging page always names its own connector.
const LIVE_HOST = /(^|\.)(trycreatestudio\.app|tryrendr\.com)$/i;
export function connectorName(mcp) {
  let host = '';
  try { host = new URL(mcp).hostname; } catch { return 'Rendr'; }
  return LIVE_HOST.test(host) ? 'Rendr' : 'Rendr Staging';
}
export const claudeAddLink = (mcp) => claudeConnectorLink(connectorName(mcp), mcp);
// A step that tells the member what to name the connector says the staging name on staging. The live words are kept
// as they are, so their translations still match; staging is for the team, in English.
const named = (text, mcp) => (connectorName(mcp) === 'Rendr' ? text : text.replace(/\b([Nn]ame it) Rendr\b/, (_, say) => say + ' ' + connectorName(mcp)));
// Whether the member's AI app is connected, for Settings' badge and setup's Connect step. A grant alone can't say it:
// claude.ai never tells Rendr when a member removes the connector, so the grant outlives the removal by up to 30 days
// (_practices/mcp-servers.md; Christian, 2026-12-05: "if it's disconnected, it should be red"). So 'on' is a grant and a
// tool call in the last week (agent_seen_at, kept 7 days by worker/presence.js); 'quiet' a grant with no call this week
// (just added and not used yet, or removed in the AI app); 'off' no grant; null when this copy has no connector.
export const AGENT_FRESH_MS = 7 * 86400 * 1000;
export function aiConnection(a, now = Date.now()) {
  if (a?.claude_connected == null) return null;
  if (!a.claude_connected) return 'off';
  const seen = Date.parse(a.agent_seen_at || '');
  return Number.isFinite(seen) && now - seen < AGENT_FRESH_MS ? 'on' : 'quiet';
}
// Meta's own connector (D-50, D-164: Rendr never calls Meta and keeps no Meta token): setup's in-house Meta step adds it
// to the member's Claude, which then reads their ad accounts for the Ad Uploader (_practices/meta-ads.md).
export const META_MCP = 'https://mcp.facebook.com/ads';
export const metaAddLink = () => claudeConnectorLink('Meta Ads', META_MCP);

// Claude first (most people use claude.ai or the Claude app), then Claude Code (in a terminal or VS Code, the same app),
// ChatGPT and Codex (Christian, 2026-12-03). ChatGPT has no link that fills its form in, so its button opens the page.
const APPS = [
  // claude.ai opens its Add custom connector box already filled in from this link (claude.com/docs/connectors/building/
  // directory-vs-custom, "Custom connector install link"); the person still checks it and clicks Add. Claude Desktop
  // uses the same account's connectors.
  // The way in by hand, for when the button does not open claude.ai, is a small note under step 1, out of the numbered
  // path (2026-12-07 review: as step 3 it sat between logging in and pasting).
  { id: 'claude-ai', label: 'Claude', steps: (mcp) => [
    ['Click this button. It opens claude.ai with Rendr already filled in.', null, { href: claudeAddLink(mcp), label: 'Add to Claude' },
      { say: 'If the button does not open it: in claude.ai open Settings, then Connectors, click Add custom connector, name it Rendr and paste this address:', copy: mcp }],
    ['Check the name and address, click Add, then Connect, and log in.'],
    // claude.ai asks before each tool that is not read-only, in the chat, where a member working in Rendr's tabs cannot
    // see it (2026-12-06 review R3; claude.com/docs/connectors/getting-started, "Set tool permissions").
    ['So your AI does not stop to ask before each Rendr tool: open your connectors, click Rendr, and under Tool permissions set every group to Always allow except the delete tools, so it still asks before it deletes anything.', null, { href: 'https://claude.ai/customize/connectors/yours', label: 'Open your connectors' }],
  ],
  // The last step names the new chat itself, since no step before it opens one, and Claude Desktop picks it up too.
  paste: 'Start a new chat in Claude or Claude Desktop and paste this. Your AI checks the rest.',
  // claude.ai/new?q= opens a new chat with the words already typed in (it never sends by itself; web/shared/waiting.js
  // uses the same link). The Add custom connector link has no such parameter, so the prefilled chat is its own button.
  chat: (text) => ({ href: `https://claude.ai/new?q=${encodeURIComponent(text)}`, label: 'Open a new chat with it typed in' }) },
  { id: 'claude-code', label: 'Claude Code', steps: (mcp) => [
    ['Paste this into Claude Code and send it (in VS Code or a terminal), and Claude runs it for you. Or run it in a terminal yourself.', `claude mcp add --transport http --scope user create-studio ${mcp}`],
    ['Open a new Claude Code chat. In VS Code, click the + at the top of the Claude panel. In a terminal, type /exit, then run claude again. The chat you sent it from can\'t see the connector, because Claude Code loads connectors only when a chat starts.'],
    ['In the new chat, type /mcp, choose create-studio and log in.'],
    ['Open one more new chat the same way, so Claude Code picks up the connection.'],
  ] },
  { id: 'chatgpt', label: 'ChatGPT', steps: (mcp) => [
    ["Click this button. It copies your Rendr address and opens ChatGPT's plugins page.", null, { href: 'https://chatgpt.com/plugins', label: 'Add to ChatGPT', copy: mcp }],
    ['Click the plus button, then Add custom MCP server. Name it Rendr and, under Connection, paste the address. It is already copied, and here it is too:', mcp],
    ['Choose OAuth for authentication, read the warning, click I understand and want to continue, then Create as a plugin.'],
    ['Install the plugin and log in when asked.'],
    ['Start a new chat, type @ and choose Rendr. On a work or school account, an admin may have to allow custom MCP servers first.'],
  ] },
  { id: 'codex', label: 'Codex', steps: (mcp) => [
    ['In a terminal, run this:', `codex mcp add create-studio --url ${mcp}`],
    ['Then log in:', 'codex mcp login create-studio'],
    ['Start a new Codex session. In the Codex app click Restart, and in the IDE extension click Restart extension.'],
    ['Type /mcp to check create-studio is there.'],
  ] },
];

// Higgsfield's own connector (2026-11-13). A Higgsfield plan's credits only spend through it, never through an API
// key (_practices/higgsfield.md), so there is no key to paste: the person adds it to the same app, beside ours.
export const HIGGSFIELD_MCP = 'https://mcp.higgsfield.ai/mcp';
const HIGGSFIELD_APPS = [
  { id: 'claude-code', label: 'Claude Code', steps: (mcp) => [
    ['In a terminal, run this:', `claude mcp add --transport http --scope user higgsfield ${mcp}`],
    ['Start a new Claude Code chat, type /mcp, choose higgsfield and log in with your Higgsfield account.'],
  ] },
  { id: 'claude-ai', label: 'claude.ai or Claude Desktop', steps: (mcp) => [
    ['Open Settings, then Connectors. If Higgsfield is in the list, click Connect. If it isn\'t, click Add custom connector, name it Higgsfield and paste this address:', mcp],
    ['Log in with your Higgsfield account, then start a new chat.'],
  ] },
  { id: 'chatgpt', label: 'ChatGPT', steps: (mcp) => [
    ['Go to chatgpt.com/plugins, click the plus button, then Add custom MCP server.'],
    ['Name it Higgsfield. Under Connection, paste this as the server URL:', mcp],
    ['Choose OAuth for authentication, create the plugin, install it and log in with your Higgsfield account.'],
    ['Start a new chat.'],
  ] },
  { id: 'codex', label: 'Codex', steps: (mcp) => [
    ['In a terminal, run this:', `codex mcp add higgsfield --url ${mcp}`],
    ['Then log in with your Higgsfield account:', 'codex mcp login higgsfield'],
    ['Start a new Codex session.'],
  ] },
];

export function copyRow(text, { big = false, main = big } = {}) {
  const row = document.createElement('div');
  row.className = big ? 'copy-row copy-big' : 'copy-row';
  const t = document.createElement('span');
  t.textContent = text;
  const b = document.createElement('button');
  b.type = 'button'; b.className = main ? 'pill-btn primary' : 'pill-btn ghost'; b.textContent = 'Copy';
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1400); } catch { b.textContent = 'Select and copy'; }
  });
  row.append(t, b);
  return row;
}

const goLink = (link) => {
  const a = document.createElement('a');
  a.className = 'pill-btn primary asst-go'; a.href = link.href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = link.label;
  return a;
};

// The app tabs and the chosen app's steps. The chosen app is remembered for the visit, and shared by every set of
// steps on the page, so a person picks their app once. `after` is the line under the steps and the sentence to paste.
// With `after.step`, the sentence is the last numbered step, "In the new chat, paste this", with a big Copy button
// (Christian, 2026-12-05: "how would anyone know to paste it?"), and an app that can open a chat with it typed in
// (`app.chat`) gets that button too.
function draw(root, apps, mcp, after) {
  const saved = (() => { try { return sessionStorage.getItem('cs_asst'); } catch { return null; } })();
  let current = apps.some((a) => a.id === saved) ? saved : apps[0].id;
  root.replaceChildren();
  const tabs = document.createElement('div');
  tabs.className = 'asst-tabs';
  tabs.setAttribute('role', 'tablist');
  const body = document.createElement('div');
  body.className = 'asst-body';
  root.append(tabs, body);

  const show = () => {
    for (const b of tabs.children) { const on = b.dataset.id === current; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    const app = apps.find((a) => a.id === current) || apps[0];
    const ol = document.createElement('ol');
    ol.className = 'steps asst-steps';
    const steps = app.steps(mcp);
    // With the steps numbered, the login line sits in the step that says "log in", not under the paste step.
    const loginAt = after.step ? steps.findIndex(([say]) => /\blog in\b/i.test(say)) : -1;
    steps.forEach(([say, copy, link, aside], i) => {
      const li = document.createElement('li');
      li.append(after.rename ? named(say, mcp) : say);
      if (copy) li.append(copyRow(copy));
      if (link) {
        const a = goLink(link);
        // ChatGPT has no link that fills its form in, so its button copies the address on the way (Christian, 2026-12-03).
        if (link.copy) a.addEventListener('click', () => { navigator.clipboard?.writeText(link.copy).then(() => { a.textContent = 'Address copied'; setTimeout(() => { a.textContent = link.label; }, 2400); }).catch(() => {}); });
        li.append(a);
      }
      if (aside) {
        const note = document.createElement('div');
        note.className = 'asst-aside';
        note.append(after.rename ? named(aside.say, mcp) : aside.say, copyRow(aside.copy));
        li.append(note);
      }
      if (i === loginAt) { const n = document.createElement('span'); n.className = 'asst-login'; n.textContent = after.say; li.append(n); }
      ol.append(li);
    });
    const p = document.createElement('p');
    p.className = 'asst-after';
    p.textContent = after.say;
    if (!after.step) { body.replaceChildren(ol, p, copyRow(after.paste)); return; }
    const last = document.createElement('li');
    last.className = 'asst-paste';
    // An app that can open the chat with the sentence typed in makes that the step's one main button, first, and the
    // sentence's Copy quiet; the others get the big main Copy.
    if (app.chat) last.append(app.paste, goLink(app.chat(after.paste)), copyRow(after.paste, { big: true, main: false }));
    else last.append(app.paste || 'In the new chat, paste this. Your AI checks the rest.', copyRow(after.paste, { big: true }));
    ol.append(last);
    body.replaceChildren(...(loginAt < 0 ? [ol, p] : [ol]));
  };
  for (const a of apps) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.id = a.id; b.textContent = a.label; b.setAttribute('role', 'tab');
    b.addEventListener('click', () => { current = a.id; try { sessionStorage.setItem('cs_asst', current); } catch {} show(); });
    tabs.append(b);
  }
  show();
}

// `member`: a team member (PRD create-studio-team-seats §9.8) has no Whop account here; on the connector's page they
// choose Team member? Log in with email (worker/connector.js) and use their team email and password.
export function renderAssistants(root, origin = location.origin, { member = false } = {}) {
  draw(root, APPS, `${origin}/mcp`, {
    say: member
      ? 'Logging in opens a Rendr page in your browser. Choose Team member? Log in with email, then use your team email and password.'
      : 'Logging in opens a Rendr page in your browser. Click Allow, then Log in with Whop, using the same Whop account you paid with.',
    paste: `Set up Rendr for me: read ${origin}/agent-setup.md and follow it.`,
    rename: true,
    step: true,
  });
}

export function renderHiggsfield(root) {
  draw(root, HIGGSFIELD_APPS, HIGGSFIELD_MCP, {
    say: 'Then tell your AI agent to use it. What it makes there spends your Higgsfield credits and lands on your Dashboard like any other clip:',
    paste: 'Make these with Higgsfield and add them to my Rendr project.',
  });
}
