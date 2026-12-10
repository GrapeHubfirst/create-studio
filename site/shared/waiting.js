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
// professional: "check requests". Any message still wakes the agent. This is only the phrase the person is given.
export const TELL_AGENT = 'check requests';
export const LISTENING = 'Your AI is listening';
export const NOT_LISTENING = 'Your AI is not listening';
// The short words the top bar falls back to when it is tight.
export const LISTENING_SHORT = 'Listening';
export const NOT_LISTENING_SHORT = 'Not listening';
export const LISTENING_LINE = `${LISTENING}. This starts by itself.`;
export const NOT_LISTENING_LINE = `${NOT_LISTENING}. In your AI chat, type: ${TELL_AGENT}`;
// What the top bar's tip says under each state: the whole rule, in one breath. The word a step is approved with in
// chat is "next" (the sentence the agent ends every step on, YES_LINE in worker/plan-recipe.js).
export const LISTENING_TIP = 'Type next in your AI chat, or click the button here. The step starts by itself.';
export const NOT_LISTENING_TIP = `Type next in your AI chat, or click the button here. If nothing starts, in your AI chat type: ${TELL_AGENT}`;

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
let agent = { listening: false, seen: null, asks: null };
export const agentState = () => ({ ...agent });

// The one line of every waiting box, and the toast after a click. Questions waiting on the person come first.
export const waitLine = (listening = agent.listening, asks = agent.asks) => (asks?.length ? asksLine(asks.length) : listening ? LISTENING_LINE : NOT_LISTENING_LINE);

// The questions themselves, numbered, for a box that has room to show them (the Plan tab's waiting box). Null when
// there are none.
export function asksList(asks = agent.asks) {
  if (!asks?.length) return null;
  const list = document.createElement('ol'); list.className = 'asks-list';
  for (const q of asks) { const li = document.createElement('li'); li.textContent = q; list.append(li); }
  return list;
}
export const sentToast = (listening = agent.listening) => (listening ? `Sent. ${LISTENING}, so this starts by itself.` : `Sent. ${NOT_LISTENING_LINE}`);

// The same line and toast under the names the tabs already import. They are live: each holds the line for the state
// the page last heard, so a tab that reads one when it draws its box always gets the current words. The Ad Uploader
// tab reads TELL_LEAD, STILL_LEAD and SENT_TOAST this way and was not edited for this change.
export let SENT_TOAST = sentToast(false);
export let TELL_LEAD = waitLine(false);
export let STILL_LEAD = TELL_LEAD;

export function setAgent({ listening = false, seen = null, asks = null } = {}) {
  agent = { listening: Boolean(listening), seen: seen == null ? null : Boolean(seen), asks: Array.isArray(asks) && asks.length ? asks.map(String) : null };
  SENT_TOAST = sentToast();
  TELL_LEAD = waitLine(); STILL_LEAD = TELL_LEAD;
}

// Claude Code and Codex live in a terminal no link can open. Sent once, this keeps such an agent checking by itself
// (the connector's instructions say what it means).
export const WATCH_AGENT = 'Watch my Create Studio requests';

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
};

// Which kind of app a connected client is, from the name it registered under. The names on the live copy on
// 2026-11-13 were "Claude" (claude.ai and Claude Desktop), "Claude Code (create-studio)", "ChatGPT" and "Codex". A
// terminal app has no chat page a link can open. The Worker calls this for /api/me (worker/connector.js).
export function appOf(name) {
  const n = String(name || '').toLowerCase();
  if (/claude[ -]code|codex/.test(n)) return 'terminal';
  if (n.includes('claude')) return 'claude';
  if (/chatgpt|openai/.test(n)) return 'chatgpt';
  return null;
}

// The chat apps to offer, from the apps this person connected (/api/me agent_apps: 'claude', 'chatgpt', 'terminal').
// When nothing is known both are offered; a person with only terminal apps gets none.
export function chatLinks(apps) {
  const known = Array.isArray(apps) ? apps : [];
  const chat = known.filter((a) => CHAT_APPS[a]);
  const ids = chat.length ? chat : known.includes('terminal') ? [] : Object.keys(CHAT_APPS);
  return ids.map((id) => ({ id, label: CHAT_APPS[id].label, href: CHAT_APPS[id].href(encodeURIComponent(TELL_AGENT)) }));
}
let agentApps = null;
export function setAgentApps(apps) { agentApps = Array.isArray(apps) ? apps : null; }

// The button is gone the moment it is clicked and stays gone in this browser for 3 hours, so it does not sit there
// between the click and their agent's first call.
const OPENED_KEY = 'cs_chat_opened_at';
const OPENED_MS = 3 * 60 * 60 * 1000;
const openedAt = () => { try { return localStorage.getItem(OPENED_KEY); } catch { return null; } };
const markOpened = () => { try { localStorage.setItem(OPENED_KEY, new Date().toISOString()); } catch { /* the page works without it */ } };
export const openedLately = (at, now = Date.now()) => Boolean(at) && now - Date.parse(at) < OPENED_MS;
// Whether to offer the button: their agent is not listening, has never been seen, and no chat was just opened here.
export const offersChat = (state = agent, opened = openedAt(), now = Date.now()) => state.listening === false && state.seen === false && !openedLately(opened, now);

// The row under the line: the button that opens a chat when one is offered, then anything that sits at the far end
// (Cancel request). No sentence to copy and no Copy button: the line above already says what to type.
export function sayRow(_toast, ...end) {
  const row = document.createElement('div'); row.className = 'say-row';
  const tail = document.createElement('span'); tail.className = 'say-end'; tail.append(...end);
  function fill() {
    row.replaceChildren();
    if (offersChat()) {
      for (const l of chatLinks(agentApps)) {
        const a = document.createElement('a'); a.className = 'pill-btn primary say-open'; a.dataset.app = l.id;
        a.href = l.href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = l.label; a.title = openHint;
        // The click opens the chat in a new tab; this box then stops offering another one.
        a.addEventListener('click', () => { markOpened(); setTimeout(fill, 0); });
        row.append(a);
      }
    }
    if (end.length) row.append(tail);
  }
  fill();
  return row;
}
