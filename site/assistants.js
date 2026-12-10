// How a person adds a connector in their own AI app: one tab per app, with the exact steps and commands. Create
// Studio's own connector follows agent-setup.md Step 1 (an agent can't add a connector to its own running chat, so the
// person does it) and is used by the first-run setup (step 4) and by Settings. Higgsfield's connector sits beside it in
// Settings, for people who want to spend their Higgsfield plan's credits.
const APPS = [
  { id: 'claude-code', label: 'Claude Code or VS Code', steps: (mcp) => [
    ['Paste this into Claude Code and send it (in VS Code or a terminal), and Claude runs it for you. Or run it in a terminal yourself.', `claude mcp add --transport http --scope user create-studio ${mcp}`],
    ['Open a new Claude Code chat. In VS Code, click the + at the top of the Claude panel. In a terminal, type /exit, then run claude again. The chat you sent it from can\'t see the connector, because Claude Code loads connectors only when a chat starts.'],
    ['In the new chat, type /mcp, choose create-studio and log in.'],
    ['Open one more new chat the same way, so Claude Code picks up the connection. Paste the sentence below into that chat.'],
  ] },
  { id: 'claude-ai', label: 'claude.ai or Claude Desktop', steps: (mcp) => [
    ['Open Settings, then Connectors, and click Add custom connector.'],
    ['Name it Create Studio and paste this address:', mcp],
    ['Click Add, then Connect, and log in.'],
    ['Start a new chat.'],
  ] },
  { id: 'chatgpt', label: 'ChatGPT', steps: (mcp) => [
    ['Go to chatgpt.com/plugins, click the plus button, then Add custom MCP server.'],
    ['Name it Create Studio. Under Connection, paste this as the server URL:', mcp],
    ['Choose OAuth for authentication, read the warning, click I understand and want to continue, then Create as a plugin.'],
    ['Install the plugin and log in when asked.'],
    ['Start a new chat, type @ and choose Create Studio. On a work or school account, an admin may have to allow custom MCP servers first.'],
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

function copyRow(text) {
  const row = document.createElement('div');
  row.className = 'copy-row';
  const t = document.createElement('span');
  t.textContent = text;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'pill-btn ghost'; b.textContent = 'Copy';
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1400); } catch { b.textContent = 'Select and copy'; }
  });
  row.append(t, b);
  return row;
}

// The app tabs and the chosen app's steps. The chosen app is remembered for the visit, and shared by every set of
// steps on the page, so a person picks their app once. `after` is the line under the steps and the sentence to paste.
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
    ol.className = 'steps';
    for (const [say, copy] of app.steps(mcp)) {
      const li = document.createElement('li');
      li.append(say);
      if (copy) { li.append(copyRow(copy)); li.lastChild.style.marginTop = '8px'; }
      ol.append(li);
    }
    const p = document.createElement('p');
    p.textContent = after.say;
    body.replaceChildren(ol, p, copyRow(after.paste));
  };
  for (const a of apps) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.id = a.id; b.textContent = a.label; b.setAttribute('role', 'tab');
    b.addEventListener('click', () => { current = a.id; try { sessionStorage.setItem('cs_asst', current); } catch {} show(); });
    tabs.append(b);
  }
  show();
}

export function renderAssistants(root, origin = location.origin) {
  draw(root, APPS, `${origin}/mcp`, {
    say: 'Logging in opens a Create Studio page in your browser. Click Allow, then Log in with Whop, using the same Whop account you paid with. Then paste this into the new chat and your assistant checks the rest:',
    paste: `Set up Create Studio for me: read ${origin}/agent-setup.md and follow it.`,
  });
}

export function renderHiggsfield(root) {
  draw(root, HIGGSFIELD_APPS, HIGGSFIELD_MCP, {
    say: 'Then tell your AI agent to use it. What it makes there spends your Higgsfield credits and lands on your Dashboard like any other clip:',
    paste: 'Make these with Higgsfield and add them to my Create Studio project.',
  });
}
