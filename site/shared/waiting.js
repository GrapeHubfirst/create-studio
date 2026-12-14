// How a person and their AI agent hand off (D-86). The one rule a person has to hold in their head: say yes anywhere,
// in the AI chat or with the button in Create Studio, and if nothing starts, go to the AI chat and type one short
// thing. Everything that waits on the agent says it in the same words, and those words live here.
//
// An agent in a chat app only acts while it is in a turn, and nothing in Create Studio can wake one. So the app shows
// whether their AI is listening right now (the top bar, from GET /api/agent, worker/presence.js) and every waiting box
// says one of two lines: listening, the step starts by itself; not listening, go to the AI chat and type the words
// below. Any message wakes the agent, because the connector's instructions have it look for waiting requests at the
// start of every turn; these words are just the shortest thing to type.
// History: on 2026-11-13 two customers sat on "Waiting for your AI agent" for 28 and 80 minutes because the tabs said
// the agent "picks this up" by itself. The fix then was a sentence to copy, a Copy button and a button that came and
// went; Christian found that confusing (2026-11-14), and this replaced it.
// The words to type were "check Create Studio" until the same day; he asked for something specific that reads more
// professional: "check requests". On 2026-12-05 those words made Christian's claude.ai search his Gmail (they name no
// app), so the phrase names Rendr, and the connector's instructions read the requests on exactly these words. The
// waiting box has a Copy button for it (sayRow), so the person pastes it instead of typing it.
export const TELL_AGENT = 'Check my Rendr requests';
export const LISTENING = 'Your AI is listening';
export const NOT_LISTENING = 'Your AI is not listening';
// Their agent called a tool in the last 2 minutes, or holds a request it is carrying out (worker/presence.js): the top
// bar says it is working (2026-12-05: the box said "not listening" while Christian's AI was carrying out that very
// step). A waiting box only says its request is being worked on once the agent has picked that request up (PICKED_LINE);
// a recent tool call alone never promises a pickup, because the agent may have ended its turn (2026-12-06 review).
export const WORKING = 'Your AI is working';
// The short words the top bar falls back to when it is tight.
export const LISTENING_SHORT = 'Listening';
export const NOT_LISTENING_SHORT = 'Not listening';
export const WORKING_SHORT = 'Working';
export const LISTENING_LINE = `${LISTENING}. This starts by itself.`;
// "type or paste" everywhere (2026-12-06 review R9): some places have a Copy button and some do not.
export const NOT_LISTENING_LINE = `${NOT_LISTENING}. In your AI chat, type or paste: ${TELL_AGENT}`;
// The request is not picked up yet, but their AI called a tool a moment ago: it may still be in its turn, or it may have
// ended it, so the words to send stay on offer.
export const BUSY_LINE = `Your AI was busy in its chat a moment ago. If nothing starts in a minute, type or paste in that chat: ${TELL_AGENT}`;
// Their AI has this request in hand (a watch handed it over, or it read it).
export const PICKED_LINE = 'Your AI agent is working on it. This can take a few minutes.';
export const PICKED_NOTE = 'This can take a few minutes.';
// Before the page has heard from the Worker at all: nothing is said or offered on a guess (R6, R24).
export const CHECKING_LINE = 'Checking on your AI.';
// What the top bar's tip says under each state: the whole rule, in one breath. The word a step is approved with in
// chat is "next" (the sentence the agent ends every step on, YES_LINE in worker/plan-recipe.js).
export const LISTENING_TIP = 'Type next in your AI chat, or click the button here. The step starts by itself.';
export const NOT_LISTENING_TIP = `Type next in your AI chat, or click the button here. If nothing starts, in your AI chat type or paste: ${TELL_AGENT}`;
export const WORKING_TIP = `Your AI is busy in its chat. If nothing starts after you click here, type or paste in that chat: ${TELL_AGENT}`;
// On Home the pill's off state explains itself in one plain line (home_chat_revamp 4.1, 2.1 item 26): the chat there is Rendr's
// own AI and needs no connector of theirs. "AI", never a provider's name (10.7). An in-house account has no pill on Home at all
// (theme.css: html[data-billing="in_house"] body[data-tab="home"] .listen).
export const NOT_LISTENING_HOME_TIP = 'Your own AI is not connected right now. The chat here works without it.';

// The questions their agent is waiting on (the question rule, PRD swipe-engine-remake §9 item 8). Whenever their agent
// asks them something it calls ask_user first, and until they answer every waiting box and the top bar say so, in
// these words, ahead of everything else (Christian, 2026-11-15: "If questions are involved, just make sure that the
// user knows to check their agent's chat to answer the questions. This should be everywhere, like on the plan tab").
export const asksLine = (n) => (n === 1 ? 'Your AI agent has a question for you. Answer it in your AI chat.' : `Your AI agent has ${n} questions for you. Answer them in your AI chat.`);
export const ASKING = 'Your AI has a question';
export const ASKING_MANY = 'Your AI has questions';
export const ASKING_SHORT = 'Question';
export const ASKING_TIP = 'Your AI agent is waiting on your answer. Go to your AI chat and answer it there.';

// What this page last heard from the Worker. `seen` is null until it has heard at all, so nothing is offered on a guess.
// `picked` holds the ids of the requests their agent has in hand.
let agent = { listening: false, working: false, seen: null, asks: null, picked: [] };
export const agentState = () => ({ ...agent });
export const isPicked = (id, state = agent) => Boolean(id) && Array.isArray(state.picked) && state.picked.includes(id);

// The one line of every waiting box, and the toast after a click. Questions waiting on the person come first, then a
// request their agent has in hand, then listening. With no state given it is the line for what the page last heard.
export function waitLine(...given) {
  const [listening, asks, working, picked] = given.length ? given : [agent.listening, agent.asks, agent.working, false];
  if (asks?.length) return asksLine(asks.length);
  if (!given.length && agent.seen === null && !listening) return CHECKING_LINE;
  if (picked) return PICKED_LINE;
  if (listening) return LISTENING_LINE;
  return working ? BUSY_LINE : NOT_LISTENING_LINE;
}
// The line for one waiting request, from what the page last heard.
export const requestLine = (id) => (agent.seen === null && !agent.listening && !agent.asks ? CHECKING_LINE : waitLine(agent.listening, agent.asks, agent.working, isPicked(id)));
// The line beside a button before anything is sent (the Ad Uploader's note): it never talks about a request (R22).
export const goLine = () => waitLine(agent.listening, agent.asks, false, false);

// The questions themselves, numbered, for a box that has room to show them (the Plan tab's waiting box). Null when
// there are none.
export function asksList(asks = agent.asks) {
  if (!asks?.length) return null;
  const list = document.createElement('ol'); list.className = 'asks-list'; list.translate = false;   // the agent's own questions (web/i18n.js never changes them)
  for (const q of asks) { const li = document.createElement('li'); li.textContent = q; list.append(li); }
  return list;
}
export const sentToast = (listening = agent.listening, working = agent.working) => (listening ? `Sent. ${LISTENING}, so this starts by itself.` : working ? `Sent. ${BUSY_LINE}` : `Sent. ${NOT_LISTENING_LINE}`);

// The same line and toast under the names the tabs already import. They are live: each holds the line for the state
// the page last heard, so a tab that reads one when it draws its box always gets the current words. The Ad Uploader
// tab reads TELL_LEAD, STILL_LEAD and SENT_TOAST this way and was not edited for this change.
export let SENT_TOAST = sentToast(false, false);
export let TELL_LEAD = waitLine(false, null, false);
export let STILL_LEAD = TELL_LEAD;

export function setAgent({ listening = false, working = false, seen = null, asks = null, picked = [] } = {}) {
  agent = { listening: Boolean(listening), working: Boolean(working), seen: seen == null ? null : Boolean(seen), asks: Array.isArray(asks) && asks.length ? asks.map(String) : null, picked: Array.isArray(picked) ? picked.map(String) : [] };
  SENT_TOAST = sentToast();
  TELL_LEAD = waitLine(); STILL_LEAD = TELL_LEAD;
  // The waiting boxes redraw at once, so a box never says something other than the top bar (2026-12-06 review R6).
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent('cs:agent'));
}

// claude.ai asks before each tool that is not read-only, once per tool, in the AI chat and not here, so a step clicked
// here can sit on an Allow button the member cannot see (2026-12-06 review R3). The first click in this browser says how
// to stop the prompts; Settings' connect steps say it too (web/assistants.js).
export const PERMISSIONS_TIP = 'So your AI does not stop to ask before each Rendr tool: in claude.ai open your connectors, click Rendr, and under Tool permissions set every group to Always allow except the delete tools, so it still asks before it deletes anything.';
const TIP_KEY = 'cs_permissions_tip';
export function sentNote() {
  let first = false;
  try { first = !localStorage.getItem(TIP_KEY) && (!agentApps || agentApps.includes('claude')); if (first) localStorage.setItem(TIP_KEY, '1'); } catch { /* the toast works without it */ }
  return first ? `${SENT_TOAST} ${PERMISSIONS_TIP}` : SENT_TOAST;
}

// The customer can ask for one bounded wait from an existing chat.
export const WATCH_AGENT = 'Watch my Rendr requests';

// ---- The button that opens a chat, for a person who has none yet ----
// It shows only when their agent has never been seen and is not listening now: someone with no chat going gets one
// click to start one, with the words already typed (claude.ai documents ?q=, which fills the box and never sends by
// itself; chatgpt.com takes the same). Once their agent has been here it never shows again, so one ad stays in one
// chat. That is why the old rule (a chat counts as going for 3 hours after the agent's last call) is gone: "has their
// agent ever been here" answers the same question without a clock, and the status line covers the rest.
const openHint = `Opens a new chat with "${TELL_AGENT}" typed in. Press Enter there to send it.`;
const CHAT_APPS = {
  claude: { label: 'Open Claude', href: (q) => `https://claude.ai/new?q=${q}` },
  chatgpt: { label: 'Open ChatGPT', href: (q) => `https://chatgpt.com/?q=${q}` },
  codex: { label: 'Open Codex', href: (q) => `codex://new?prompt=${q}` },
};

// Which kind of app a connected client is, from the name it registered under. The names on the live copy on
// 2026-11-13 were "Claude" (claude.ai and Claude Desktop), "Claude Code (create-studio)", "ChatGPT" and "Codex". A
// terminal app has no chat page a link can open. The Worker calls this for /api/me (worker/connector.js).
export function appOf(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('codex')) return 'codex';
  if (/claude[ -]code/.test(n)) return 'terminal';
  if (n.includes('claude')) return 'claude';
  if (/chatgpt|openai/.test(n)) return 'chatgpt';
  return null;
}

// The chat apps to offer, from the apps this person connected (/api/me agent_apps: 'claude', 'chatgpt', 'terminal').
// When nothing is known both are offered; a person with only terminal apps gets none.
export function chatLinks(apps, requestId) {
  const known = Array.isArray(apps) ? apps : [];
  const chat = known.filter((a) => CHAT_APPS[a]);
  const ids = chat.length ? chat : known.includes('terminal') ? [] : ['claude', 'chatgpt'];
  const prompt = requestId ? `Check Rendr request ${requestId} and carry out that request.` : TELL_AGENT;
  return ids.map((id) => ({ id, label: CHAT_APPS[id].label, href: CHAT_APPS[id].href(encodeURIComponent(prompt)) }));
}
let agentApps = null;
export function setAgentApps(apps) { agentApps = Array.isArray(apps) ? apps : null; }

// After a click the buttons stay, quieter, with a line that the chat opened in a new tab, so a member whose tab did not
// open, or who closed it, can open it again (Christian, 2026-12-05: one click on Open Claude "got rid of both
// buttons"). The line shows in this browser for 3 hours; the buttons go once their agent has called.
const OPENED_KEY = 'cs_chat_opened_at';
const OPENED_MS = 3 * 60 * 60 * 1000;
const openedAt = () => { try { return localStorage.getItem(OPENED_KEY); } catch { return null; } };
const markOpened = () => { try { localStorage.setItem(OPENED_KEY, new Date().toISOString()); } catch { /* the page works without it */ } };
export const openedLately = (at, now = Date.now()) => Boolean(at) && now - Date.parse(at) < OPENED_MS;
// Whether to offer the button: their agent is not listening and has never been seen.
export const offersChat = (state = agent) => state.listening === false && state.seen === false;
export const OPENED_LINE = 'Opened in a new tab. Press Enter there to send it.';

// Whether the box offers the words to paste: the page has heard from the Worker, their AI is not listening, is not
// waiting on an answer and does not have this request in hand. A recent tool call alone does not hide it (R13, R27):
// whenever no watch is open, the person always has a way forward.
export const offersCopy = (state = agent, requestId = null) => state.seen != null && !state.listening && !state.asks?.length && !isPicked(requestId, state);

// The Copy button for TELL_AGENT (2026-12-05: the person pastes the exact words, so their AI cannot read them as
// something else).
// It is the way forward there, so it is the filled button and Cancel request the quiet one (R8).
const COPY_LABEL = 'Copy the words';
function copyButton() {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'pill-btn primary say-copy'; b.textContent = COPY_LABEL;
  b.title = TELL_AGENT;
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(TELL_AGENT); b.textContent = 'Copied'; setTimeout(() => { b.textContent = COPY_LABEL; }, 2000); } catch { /* the words stay in the line above */ }
  });
  return b;
}

// The row under the line: the button that opens a chat when one is offered, or else the Copy button for the words to
// paste when only a message from the person starts the step (never both: two ways and two sentences for one job, R19),
// then anything that sits at the far end (Cancel request).
export function sayRow(requestId, ...end) {
  const row = document.createElement('div'); row.className = 'say-row';
  const tail = document.createElement('span'); tail.className = 'say-end'; tail.append(...end);
  function fill() {
    row.replaceChildren();
    const links = offersChat() ? chatLinks(agentApps, requestId) : [];
    if (links.length) {
      const opened = openedLately(openedAt());
      for (const l of links) {
        const a = document.createElement('a'); a.className = opened ? 'pill-btn ghost say-open' : 'pill-btn primary say-open'; a.dataset.app = l.id;
        a.href = l.href;
        if (l.id !== 'codex') a.target = '_blank';
        a.rel = 'noopener'; a.textContent = l.label; a.title = requestId ? 'Press Enter to send.' : openHint;
        // The click opens the chat in a new tab; the box then says so and keeps the buttons to open it again.
        a.addEventListener('click', () => { markOpened(); setTimeout(fill, 0); });
        row.append(a);
      }
      if (opened && row.children.length) { const note = document.createElement('span'); note.className = 'say-opened'; note.textContent = OPENED_LINE; row.append(note); }
    } else if (offersCopy(agent, requestId)) row.append(copyButton());
    if (end.length) row.append(tail);
  }
  fill();
  return row;
}
