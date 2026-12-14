// The Home tab: a chat with Rendr's AI. The member types what they want, the AI answers in words and in cards (a question
// with answers to click, a set of options to pick from, and the card that makes things), and what it makes shows up in the
// thread as tiles that fill in as they finish. The server is worker/home-chat/routes.js: a turn streams lines of JSON, and
// the clicks that spend or delete are Make (and Yes, do it) on a maker, spend or confirm card, and Try again on one that did
// not go through. A turn that is running can be stopped (the round button turns into Stop), and a message sent while one
// runs stops it first. renderMessage and renderCard are pure (markup in, markup out), so tests/unit/home-tab.test.js can
// check what a member would see without a browser.
import { api } from './api.js';
import { MODELS, IMAGE_MODEL_KEYS, VIDEO_MODEL_KEYS, AUDIO_MODEL_KEYS, makerModels, makerRatios, routeModel } from './shared/models.js';
import { STYLES } from './shared/styles.js';
import { billingMode } from './billing-mode.js';
import { modelLabel, oneMoney } from './shared/rendr-words.js';
import { scriptHtml } from './shared/script-sections.js';
import { chatTitle } from './shared/chat-title.js';
import { waitBar } from './wait-bar.js';
import { typicalSeconds, clock, barShare } from './shared/typical-seconds.js';
import { LIMITS } from './shared/edit-spec.js';
import { EDIT_STYLES } from './shared/edit-spec.js';
import { styleIdOf } from './shared/questions.js';
import { enhanceStyleGrid } from './style-cards.js';
import { linkIn } from './shared/link-kinds.js';
import { Workspace } from './workspace.js';

// The most pieces one Make takes, items times copies (worker/home-chat/runners.js MAKE_MAX; home_chat_revamp 4.4). The stepper
// stops here and says so; the card's price and the member's own room are the only other limits.
const MAKE_MAX = 200;
// How many models the Quality chip shows before More (4.4).
const QUALITY_SHOWN = 3;
// The one line under the first priced card of an in-house chat (4.4), so R$ is never a mystery.
const RD_LINE = 'R$ are Rendr Dollars. R$1 is $1.';
const POLL_MS = 5000;
// How often a turn the server runs is read while it works (home_chat_revamp 7.1), and how often the chat list is read while
// any chat is working (4.7). A chat whose turn wrote nothing for WORKING_MS is no longer working, whatever its token says.
const FOLLOW_MS = 2000;
const LIST_MS = 5000;
const WORKING_MS = 90 * 1000;
const WORKING = 'Working on it';
const DONE = ['success', 'failed'];
const FAILED = 'Something went wrong. Try again';
// The question card (home_chat_revamp 4.3): its typed row, its eyebrow, the tag on the row Rendr picked, and its two buttons.
const TYPING = 'Your own answer';
const PASTE_LINK = 'Or paste a link';
// The intake row on a card that takes a file or a link (home_chat_revamp 6.1): its label and the help line under the row.
// The server's refusal of a page link says the same help (worker/home-chat/copy.js INTAKE).
const INTAKE_LABEL = 'Add a file, or paste its link';
const INTAKE_HELP = 'Drop files here too. In the Ads Library open the ad, press its 3 dots, copy the link.';
const EYEBROW_FIRST = 'Before I start';
const EYEBROW_MORE = 'One more thing';
const PICK_TAG = "Rendr's pick";
const CONTINUE = 'Continue';
const DECIDE = 'You decide for me';
const CHANGE = 'Change anything';
// Round 5 C1: one question at a time. The heading over the finished set, which is the brief the plan runs on.
const BRIEF_HEAD = 'Here is your brief';
// Round 5 C2, redone in round 8 (B1, brief M1): the pinned block's top sits one column gap under the thread's visible top edge
// (the fade at the top, which is the column's top padding, plus the column's gap; HomeTab.pinGap reads both from the page).
// SCROLL_PAD is the gap where the page's style cannot be read (the tests' DOM lays nothing out).
const SCROLL_PAD = 12;
// After a send (Christian, 2026-12-11: "I only want to see what I'm currently working on"): the member's new message sits this far
// under the thread's top edge, and nothing older shows above it. It is smaller than the fade, so the row before it, which ends
// one column gap above the message, lies in the transparent top of the fade (at most a few faint pixels). The room under the
// message (fitRoom) is the visible height minus this gap minus the new turn's height, and shrinks as the reply fills it.
export const SEND_GAP = 18;
// Round 5 C4: the words the working row cycles through while the page waits, one fading into the next every WORD_MS. Made up
// on purpose (his "discombobulating"), one word each so the translator leaves them, and never the same word twice in a row.
export const LOADING_WORDS = ['Noodling', 'Rummaging', 'Discombobulating', 'Bamboozling', 'Kerfuffling', 'Flibbertigibbeting', 'Whirlygigging', 'Snazzifying', 'Zhuzhing', 'Razzledazzling',
  'Hobnobbing', 'Skedaddling', 'Fiddlefaddling', 'Hullaballooing', 'Wibblewobbling', 'Zigzagging', 'Doodlebugging', 'Fandangling', 'Brouhahaing', 'Gobbledygooking',
  'Shenaniganing', 'Whatchamacalling', 'Thingamajigging', 'Jibberjabbering', 'Hodgepodging', 'Lollygagging', 'Dillydallying', 'Higgledypiggling', 'Topsyturvying', 'Wishywashing',
  'Flummoxing', 'Befuddling', 'Bedazzling', 'Gallivanting', 'Canoodling', 'Pizzazzing', 'Hoodwinkling', 'Jiggerypoking', 'Rigmaroling', 'Nincompooping'];
const WORD_MS = 2500;
export const nextWord = (prev) => { const left = LOADING_WORDS.filter((w) => w !== prev); return left[Math.floor(Math.random() * left.length)]; };
// Round 5 C5: the paperclip in the bar, and the key the bar's own files are kept under (an upload card keeps its own).
const ATTACH = 'Add a file';
const BAR = 'bar';
// The bar's placeholder while a question card is open (4.1), and otherwise.
const ASK_ANYTHING = 'Ask for anything. An image, a video, a whole ad.';
const ANSWER_HERE = 'Or type your answer here';
// The plan window's words and the buttons under the plan (home_chat_revamp 4.5): the first spend card after the plan says
// Make the ad (one button, one price: the whole ad is one yes), or Looks good, make it for one step; Change something puts the
// cursor in the bar.
const MAKE_AD = 'Make the ad';
const LOOKS_GOOD = 'Looks good, make it';
const CHANGE_PLAN = 'Change something';
const WHAT_TO_CHANGE = 'Tell me what to change';
const BILLING_TERMS = 'Billing terms';
// The agreement card (home_chat_revamp 8.4): the first priced Make of an account that has not agreed to how billing works.
// Its words come from the server (web/shared/consent-text.js, the chat form); these are the page's own labels around them.
const AGREE_EYEBROW = 'Before your first charge';
const AGREED = 'Agreed';
const REFUND_POLICY = 'Refund Policy';
const SEE_DETAIL = 'See every detail';
const AGREE_MAKE = 'I agree, make it';
const WHOLE_PRICE = 'The whole ad';
const NEXT_PRICE = 'The next step';
// Round 8 (B3, brief M7, M9, M10): the plan card's blocks, the voice card's words, the take chips and the one-yes labels.
const OPEN_IN_PLAN = 'Open in Plan';
const PLAN_BLOCKS = { script: 'Script', hooks: 'Hooks', scenes: 'Scenes', characters: 'Characters', voice: 'Voice', music: 'Music', style: 'Style' };
const VOICE_EYEBROW = 'Pick the voice';
const VOICE_FOR = 'For';
const VOICE_MORE = 'More voices';
const PLAY_SAMPLE = 'Play a sample';
const PICK_TAKE = 'Pick this take';
const PICKED = 'Picked';
const TRY_AGAIN = 'Try again';
const VOICE_KINDS = { voiceover: 'A voiceover reads over the pictures', song: 'A song carries the ad', in_clip: 'The people speak in their own clips' };
// The cards whose click runs a tool: the maker, the spend card and the confirm card.
const RUN_TYPES = ['show_maker', 'show_spend', 'show_confirm'];
// The cards that wait on an answer from the member.
const QUESTION_TYPES = ['ask', 'ask_many', 'show_options', 'pick_voice'];
// A photo goes in as a reference (worker/refs.js caps one at 30 MB); any other file up to the one upload cap (LIMITS), in
// parts when it is over one request's size.
const PHOTO_MAX = 30 * 1024 * 1024;
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const FILE_TYPES = [...PHOTO_TYPES, 'video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/x-m4a', 'application/pdf', 'text/plain', 'text/markdown', 'image/gif'];
// The status lines the server names for a tool (worker/home-chat/loop.js STATUS). They are listed here so the page's translator
// knows them: the server sends them in English and the page translates what it draws.
export const STATUS_LINES = ['Pulling up your brand info', 'Checking the models', 'Reading the steps', 'Looking at your clip', 'Opening your plan', 'Getting the video from its link', 'Working on it'];
// The four starters under the empty chat's bar. A click sends the line as the member's first message, in the words the
// page shows it in (so a member reading the page in Spanish sends it in Spanish).
export const STARTERS = [['image', 'Make a product photo'], ['video', 'Make a video ad'], ['copy', "Copy a competitor's ad"], ['upscale', 'Upscale a picture']];
// Guest mode (home_chat_revamp 4.12): the front page's visitor in this same chat, before they sign up. The browser keeps one guest
// token (the server answers one message per token), and the message they typed, so the Home tab sends it again as their first
// message once they are in. The sign up card is drawn under the one answer; its button and any click outside the bar open the plans.
export const GUEST_TOKEN_KEY = 'cs_guest';
export const GUEST_MSG_KEY = 'cs_guest_msg';
// The one free answer and the words typed but not sent (round 8, B4): kept in this browser so a reload draws the guest's chat
// again without asking the server twice, and so the chat picks up where they were once the trial starts (carryGuest).
export const GUEST_REPLY_KEY = 'cs_guest_reply';
export const GUEST_DRAFT_KEY = 'cs_guest_draft';
const GUEST_EYEBROW = 'Keep going';
const GUEST_TITLE = 'Start free and I will make it.';
const GUEST_TEXT = 'Pick a plan and your first 3 days are free. Your message comes with you.';
const GUEST_CTA = 'Start free';
// The free first ads offered in Home's first card (round 9 R6, c) to an in-house member who skipped the brand in setup.
export const FREE_ADS_EYEBROW = 'Free';
export const FREE_ADS_TITLE = 'Your first 10 ads are free.';
export const FREE_ADS_TEXT = 'Paste your store link and Rendr writes 10 image ads for your product, each from a different angle, with your product photos.';
export const FREE_ADS_CTA = 'Get my free ads';
// A step the chat is carrying out is read again for this long after the click.
const STEP_WATCH_MS = 30 * 60 * 1000;
// What the server writes right after a run's last line (the whole ad's yes card, priced after "Your plan is done."; the next
// step's first line) lands a moment later, so the chat is read for this long more after a done or failed line and that card
// is never missed (round 8, B6: the plan finished and the thread went quiet until the chat was reopened).
const AFTER_STEP_MS = 90 * 1000;
// How long Stop waits for the server's stop route before it cuts the stream here anyway.
const STOP_WAIT_MS = 5000;
// Below this width the rail is a drawer opened from the button at the top left (home.css says the same).
const NARROW = '(max-width:1299px)';
// A made card's task is shown with the tile it became on the Dashboard; a tile still being made has no state in DONE.
// A tile the server sent with no state at all is one whose task is gone (deleted), which will never finish: it is not waited for.
const unfinished = (t) => t?.state !== undefined && !DONE.includes(t.state);
// A piece whose state has not moved for this long (counted from when its task was made) is asked about (round 5, A18): the
// server says where it stands before the tile says anything. One still going reads Still working after, with its step and
// Check again; one the server says failed reads Did not finish with the job's own reason and Try again; the chat says
// either once. The same 10 minutes the server gives a making card (worker/home-chat/routes.js STALE_MS).
const TILE_STALE_MS = 10 * 60 * 1000;
const NOT_FINISHED = 'That one did not finish.';
const TRY_LATER = 'Try again when you are ready.';
const STILL_WORKING = 'That one is still working after 10 minutes.';
const STILL_BUSY = 'I am still on the last one. Click Regenerate again when it is done.';
const CHECK_LINE = 'It keeps going on its own. Check again on it to see where it is.';
// A failed piece's own reason in plain words: no links, no double spaces, a capital first letter, one line.
const plainWhy = (msg) => { const s = String(msg || '').replace(/https?:\/\/\S+/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([.,;:])/g, '$1').trim(); return s ? (s[0].toUpperCase() + s.slice(1)).slice(0, 160) : ''; };
// What a piece with no step is being made as, for a tile that is still working (a step's tiles read the step's own word).
const KIND_WORDS = { image: 'Making the picture', video: 'Making the clip', audio: 'Making the audio' };
// How long the bars take to ease near full (web/wait-bar.js): the status row's, for a turn's tool calls, and a step card's, for
// a step the chat carries out over minutes. Start values.
const LIVE_BAR_MS = 40 * 1000;
const STEP_BAR_MS = 5 * 60 * 1000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// What the AI or the member wrote is never translated; the page's own words are.
const words = (cls, text) => `<div class="${cls}" translate="no">${esc(text)}</div>`;
// A link the server gave for a file: only our own paths and https, never anything that could run.
const safeUrl = (u) => (typeof u === 'string' && (/^https:\/\//i.test(u) || /^\/(?!\/)/.test(u)) ? u : '');

// ---- Icons (stroke follows currentColor) ----
const svg = (size, body, extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${body}</svg>`;
const CHECK = svg(14, '<path d="M5 12.5 10 17l9-10"/>', ' stroke-width="2.4"');
const CHEV = svg(14, '<path d="m7 10 5 5 5-5"/>', ' class="hm-chev"');
const PLUS = svg(16, '<path d="M12 5v14M5 12h14"/>');
const MINUS = svg(16, '<path d="M5 12h14"/>');
const PLAY_BTN = svg(14, '<path d="M7 5v14l11-7z" fill="currentColor" stroke="none"/>');
const CROSS = svg(14, '<path d="M6 6l12 12M18 6 6 18"/>');
// The paperclip in the bar (round 5, C5).
const CLIP = svg(18, '<path d="m20.5 11.5-8.3 8.3a5 5 0 0 1-7.1-7.1l9.2-9.2a3.2 3.2 0 0 1 4.5 4.5l-9.2 9.2a1.4 1.4 0 0 1-2-2l8.3-8.3"/>');
const PEN = svg(15, '<path d="M4 20h4L18.5 9.5a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16z"/><path d="m13.5 6.5 4 4"/>');
const ARROW = svg(18, '<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>', ' stroke-width="2.2"');
const STOP = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="1" width="12" height="12" rx="2.5" fill="currentColor"/></svg>';
const PANEL = svg(18, '<rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M9.5 4.5v15"/>');
const COMPOSE = svg(18, '<path d="M12 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h10a2.5 2.5 0 0 0 2.5-2.5v-5"/><path d="M17.5 3.8a1.8 1.8 0 0 1 2.6 2.6L13 13.5l-3.3.8.8-3.3z"/>');
const PERSON = svg(15, '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>');
const STORE = svg(15, '<path d="M4.5 10.5v9h15v-9"/><path d="M3 10l1.8-5.5h14.4L21 10"/><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>');
const REDO = svg(14, '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7"/>');
const WAND = svg(14, '<path d="m4 20 10-10M14 4v3M14 13v3M10 8.5h-3M21 8.5h-3M17 5l-1.5 1.5M17 12l-1.5-1.5"/>');
const DOWN = svg(15, '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"/>');
// An icon with its words: the words go in their own span, so the page's translator reads them as one plain line.
const labeled = (ic, label) => `${ic}<span>${label}</span>`;
// The dock's icons, Rendr's own (10.9): one line drawing per tab in the same stroke as every other icon here, never another
// app's set. A tab with no drawing of its own gets the plain dot.
export const DECK_ICONS = {
  home: svg(20, '<path d="M4 11.5 12 4.5l8 7"/><path d="M6.5 10v9.5h11V10"/><path d="M10 19.5v-5h4v5"/>'),
  image: svg(20, '<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4.5 3.5 3 3-2.5L20 17"/>'),
  video: svg(20, '<rect x="3.5" y="6" width="12.5" height="12" rx="3"/><path d="m16 10 4.5-2.5v9L16 14"/>'),
  audio: svg(20, '<path d="M9 18.5V6l10-2v12.5"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>'),
  clean: svg(20, '<path d="m14 5 5 5-9.5 9.5H5v-4.5z"/><path d="m11 8 5 5"/><path d="M3 20h18"/>'),
  upscale: svg(20, '<path d="M4 10V4h6M20 14v6h-6M4 4l6 6M20 20l-6-6"/>'),
  plan: svg(20, '<rect x="4" y="3.5" width="16" height="17" rx="3"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/>'),
  ugc: svg(20, '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>'),
  organic: svg(20, '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="m5 19 8-8"/>'),
  swipe: svg(20, '<rect x="3.5" y="6.5" width="12" height="14" rx="2.5"/><path d="M8 6.5V5a1.5 1.5 0 0 1 1.5-1.5H19A1.5 1.5 0 0 1 20.5 5v11.5A1.5 1.5 0 0 1 19 18h-1"/>'),
  edit: svg(20, '<circle cx="6.5" cy="6.5" r="2.5"/><circle cx="6.5" cy="17.5" r="2.5"/><path d="M8.5 8 20 19M8.5 16 20 5"/>'),
  uploader: svg(20, '<path d="M12 16V5M7.5 9.5 12 5l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'),
  stats: svg(20, '<path d="M4 20h16"/><path d="M7 16v-5M12 16V7M17 16v-3"/>'),
  library: svg(20, '<path d="M4 5.5h5v14H4zM11 5.5h5v14h-5z"/><path d="m17.5 6 3 1-3.5 12.5-3-1z"/>'),
  brands: svg(20, '<path d="M4.5 10.5v9h15v-9"/><path d="M3 10l1.8-5.5h14.4L21 10"/><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>'),
  dashboard: svg(20, '<rect x="3.5" y="4" width="7" height="7" rx="2"/><rect x="13.5" y="4" width="7" height="7" rx="2"/><rect x="3.5" y="13" width="7" height="7" rx="2"/><rect x="13.5" y="13" width="7" height="7" rx="2"/>'),
  settings: svg(20, '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6"/>'),
  other: svg(20, '<circle cx="12" cy="12" r="3.5"/>'),
};
// THE DOCK'S ITEMS, one data array (round 7, W10; Christian 12-10 7:20 pm: "make sure that there's still a spot for Chase to
// add his editor"). The dock draws these in this order, grouped by `group` (a hairline between groups: home, create, ads,
// library, settings), each with its `icon`. An item is drawn only when the top bar has its tab for this account
// (`.tab[data-tab="<tool>"]` in nav.tabs, not hidden; Settings has its own tab since it became a page, round 7 W11), and the tab's own
// words are its label, so a tab hidden for an account stays out of the dock and the translator's words carry over as before.
//
// Editor is the annotation workspace. Video Editing (edit) keeps its existing project timeline.
export const DECK_ITEMS = [
  { tool: 'home', group: 'home', icon: DECK_ICONS.home },
  { tool: 'image', group: 'create', icon: DECK_ICONS.image },
  { tool: 'video', group: 'create', icon: DECK_ICONS.video },
  { tool: 'audio', group: 'create', icon: DECK_ICONS.audio },
  { tool: 'clean', group: 'create', icon: DECK_ICONS.clean },
  { tool: 'upscale', group: 'create', icon: DECK_ICONS.upscale },
  { tool: 'plan', group: 'ads', icon: DECK_ICONS.plan },
  { tool: 'ugc', group: 'ads', icon: DECK_ICONS.ugc },
  { tool: 'organic', group: 'ads', icon: DECK_ICONS.organic },
  { tool: 'swipe', group: 'ads', icon: DECK_ICONS.swipe },
  { tool: 'edit', group: 'ads', icon: DECK_ICONS.edit },
  { tool: 'editor', group: 'ads', icon: svg(20, '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/><path d="m9 12 7-7 3 3-7 7-4 1z"/>') },
  { tool: 'uploader', group: 'ads', icon: DECK_ICONS.uploader },
  { tool: 'stats', group: 'ads', icon: DECK_ICONS.stats },
  { tool: 'library', group: 'library', icon: DECK_ICONS.library },
  { tool: 'brands', group: 'library', icon: DECK_ICONS.brands },
  { tool: 'dashboard', group: 'library', icon: DECK_ICONS.dashboard },
  { tool: 'settings', group: 'settings', icon: DECK_ICONS.settings },
];
const KNOW = 'What Rendr knows about you';
// The working window (home_chat_revamp 4.5): the plain title a run's window reads, by the run key its lines carry
// (worker/home-chat/step-run.js STEP_NAMES and edit-run.js write it on every line). Lines that name no run read the plain one.
const WIN_TITLES = { plan: 'Your plan', voice: 'Your voice', cast: 'Your character', frames: 'Your frames', clips: 'Your clips', broll: 'Your B-roll', edit: 'Your ads', swipe: 'Your saved ad' };
const WIN_PLAIN = 'Your ad';
const WIN_FAILED = 'Did not finish';
// The one line a done window's rows fold into (round 5, C3): seconds under a minute, else whole minutes.
const doneIn = (ms) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `Done in ${s} s` : `Done in ${Math.round(s / 60)} min`; };
// The dock (4.8): which of Rendr's tabs a chat's flow (its playbook) and a run the chat carries out belong to, so the dock can
// say which tool is working or needs an answer. Every step of a plan is the Plan tab's; an edit run is Video Editing's.
const FLOW_TOOL = { image: 'image', video: 'video', audio: 'audio', ad: 'plan', swipe: 'swipe', 'ugc-real': 'ugc', edit: 'edit', uploader: 'uploader' };
const RUN_TOOL = { plan: 'plan', voice: 'plan', cast: 'plan', frames: 'plan', clips: 'plan', broll: 'plan', edit: 'edit' };
// The round button's two faces, each with its name for a screen reader (and for the page's translator).
const SEND_FACE = '<span class="hm-sr">Send</span>' + ARROW;
const STOP_FACE = '<span class="hm-sr">Stop</span>' + STOP;
const NO_BRAND = 'Pick a brand';
// The character menu beside it (round 8, brief M8): No character is a row and the default; the pick rides with the message.
const NO_CHARACTER = 'No character';
const PICK_CHARACTER = 'Pick a character';
// What a chat turn costs, said where the member starts (round 8, brief M4), in in-house mode only: the measured cost times
// the markup (web/shared/pricing.js) after the chat every plan includes a month (web/shared/plan-table.js; round 9 part 4).
// Never a price a message (Christian, 2026-12-11): the plan includes the chat, and Usage shows how much is used.
const CHAT_COST_LINE = "Rendr's AI chat is included in your plan. Usage shows how much you've used this month.";
const PLAY = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4a.6.6 0 0 0 .9.5l6.7-4.2a.6.6 0 0 0 0-1L3.9 1.3a.6.6 0 0 0-.9.5z" fill="currentColor"/></svg>';
// The audio player's two faces (round 5, A7): play, and pause while it plays (home.css shows one at a time).
const PLAY_BIG = '<svg class="hm-ap" width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4a.6.6 0 0 0 .9.5l6.7-4.2a.6.6 0 0 0 0-1L3.9 1.3a.6.6 0 0 0-.9.5z" fill="currentColor"/></svg>';
const PAUSE = '<svg class="hm-apa" width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5h2.6v9H2.5zM6.9 1.5h2.6v9H6.9z" fill="currentColor"/></svg>';
const START_ICONS = {
  image: svg(18, '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="m4 16 4.5-4.5 4 4 2.5-2.5 4.5 4.5"/><circle cx="15.5" cy="9.5" r="1.5"/>'),
  video: svg(18, '<rect x="3.5" y="6" width="12" height="12" rx="2.5"/><path d="m15.5 10.5 5-3v9l-5-3"/>'),
  copy: svg(18, '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>'),
  upscale: svg(18, '<path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5l-6 6M4.5 19.5l6-6"/>'),
};
// The kind glyph on a bar chip that has no thumbnail (round 8, B1, brief M11): a clip, a sound, or any other file.
const CHIP_ICONS = {
  image: START_ICONS.image,
  video: START_ICONS.video,
  audio: svg(18, '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  file: svg(18, '<path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3.5V8h4.5"/>'),
};
// A photo's own thumbnail for its chip: the file as the browser holds it, let go when the chip goes (dropThumb).
const thumbOf = (file) => { try { return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : ''; } catch { return ''; } };
const dropThumb = (u) => { if (u?.thumb) { try { URL.revokeObjectURL?.(u.thumb); } catch { /* already gone */ } u.thumb = ''; } };

// What the AI wrote, with light formatting the member can read at a glance: paragraphs, **bold**, headings drawn bold, and
// bullet or numbered lists. Everything is escaped first, so nothing the AI writes can become markup of its own.
export function formatReply(text) {
  const inline = (s) => esc(s).replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  const out = [];
  for (const block of String(text ?? '').replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/)) {
    let para = []; let list = null;
    const endPara = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
    const endList = () => {
      if (list) out.push(`<${list.tag}${list.start > 1 ? ` start="${list.start}"` : ''}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
      list = null;
    };
    for (const line of block.split('\n')) {
      const bullet = /^\s*[-*•]\s+(.+)$/.exec(line);
      const num = /^\s*(\d{1,3})[.)]\s+(.+)$/.exec(line);
      const head = /^\s*#{1,6}\s+(.+)$/.exec(line);
      if (bullet || num) {
        endPara();
        const tag = bullet ? 'ul' : 'ol';
        if (list && list.tag !== tag) endList();
        if (!list) list = { tag, items: [], start: num ? Number(num[1]) : 1 };
        list.items.push(bullet ? bullet[1] : num[2]);
      } else if (list && /^\s{2,}\S/.test(line)) list.items[list.items.length - 1] += ` ${line.trim()}`;
      else if (head) { endPara(); endList(); out.push(`<p><strong>${esc(head[1].replace(/\*\*/g, ''))}</strong></p>`); }
      else { endList(); para.push(line); }
    }
    endPara(); endList();
  }
  return out.join('');
}
// A reply of the AI as the page draws it: formatted, and never translated.
const reply = (text, attrs = '') => `<div class="hm-ai"${attrs} translate="no">${formatReply(text)}</div>`;

// ---- Pure markup ----

// What a card is drawn with: the account's makers and whether it has an OpenAI key (the composer's own two answers), and
// the billing mode that picks the model names. A plain call (the tests) draws the team's menus.
const plain = () => ({ makers: { kie: true }, hasOpenAI: true, mode: billingMode(), picked: [] });
const withDefaults = (ctx) => ({ ...plain(), ...(ctx || {}) });

// One dropdown chip in the look of the Video and Image composer (its menuControl): the setting's name, the value picked and
// a chevron; a click opens the list under it. `keep` marks the values as never translated (model names).
function menuHtml(pick, label, opts, current, keep = false) {
  const on = opts.find((o) => String(o.value) === String(current ?? '')) || opts[0];
  const tn = keep ? ' translate="no"' : '';
  const items = opts.map((o) => {
    const sel = o === on;
    return `<button type="button" role="option" class="hm-mopt${sel ? ' on' : ''}" data-act="pick" data-value="${esc(o.value)}" aria-selected="${sel}"${tn}><span>${esc(o.label)}</span>${sel ? CHECK : ''}</button>`;
  }).join('');
  return `<div class="hm-menu" data-pick="${pick}"><button type="button" class="hm-mbtn" data-act="menu" data-id="${pick}" aria-haspopup="listbox" aria-expanded="false"><span class="hm-ml">${label}</span><span class="hm-mv"${tn}>${esc(on?.label ?? '')}</span>${CHEV}</button>`
    + `<div class="hm-mlist" role="listbox" aria-label="${label}" hidden>${items}</div></div>`;
}

// The Quality chip (home_chat_revamp 4.4): every model of the kind this member can run, each row a plain line about it, its
// price for this whole Make and its real name small, Rendr's pick tagged on the kind's default. The pick comes first, then the
// one on the card, then the rest; QUALITY_SHOWN rows show and More opens the rest. The server prices and describes the rows
// (card.models); a card without them (an older card) lists names only.
function qualityHtml(card, ctx, keys) {
  const known = new Map((Array.isArray(card.models) ? card.models : []).map((m) => [m.key, m]));
  const nameOf = (k) => known.get(k)?.name || modelLabel(routeModel(k, ctx.hasOpenAI), ctx.mode);
  const pick = [...known.values()].find((m) => m.pick)?.key;
  // The server's list is the account's own (its makers, this Make's prices); the page's list of keys stands in for a card without one.
  const all = known.size ? [...known.keys()] : keys;
  const order = [...new Set([pick, card.model_key, ...all].filter(Boolean))].filter((k) => k === card.model_key || all.includes(k));
  const rows = order.map((k, i) => {
    const m = known.get(k);
    const sel = k === card.model_key;
    const line = m?.blurb ? `<span class="hm-qo-b">${esc(m.blurb)}</span>` : `<span class="hm-qo-b" translate="no">${esc(nameOf(k))}</span>`;
    return `<button type="button" role="option" class="hm-mopt hm-qopt${sel ? ' on' : ''}" data-act="pick" data-value="${esc(k)}" aria-selected="${sel}"${i >= QUALITY_SHOWN ? ' hidden data-more' : ''}>`
      + `<span class="hm-qo"><span class="hm-qo-h">${line}${m?.pick ? `<span class="hm-tag">${PICK_TAG}</span>` : ''}</span>`
      + `<span class="hm-qo-f"><span class="hm-qo-n" translate="no">${esc(nameOf(k))}</span>${m?.price ? `<span class="hm-qo-p" translate="no">${esc(m.price)}</span>` : ''}</span></span>${sel ? CHECK : ''}</button>`;
  });
  const more = order.length > QUALITY_SHOWN ? `<button type="button" class="hm-mopt hm-more" data-act="more-models">More</button>` : '';
  return `<div class="hm-menu hm-quality" data-pick="model_key"><button type="button" class="hm-mbtn" data-act="menu" data-id="model_key" aria-haspopup="listbox" aria-expanded="false"><span class="hm-ml">Quality</span><span class="hm-mv" translate="no">${esc(nameOf(card.model_key))}</span>${CHEV}</button>`
    + `<div class="hm-mlist hm-qlist" role="listbox" aria-label="Quality" hidden>${rows.join('')}${more}</div></div>`;
}

// How many (4.4): a stepper with a number the member can type, from 1 to the Make's ceiling. A pick past the ceiling is
// fitted to it and the card says so (HomeTab.setCount).
function countHtml(card) {
  const n = Math.max(1, Number(card.count) || 1);
  return `<div class="hm-count" data-pick="count" role="group" aria-label="How many"><span class="hm-ml">How many</span>`
    + `<button type="button" class="hm-stp" data-act="count-down" aria-label="Fewer"${n <= 1 ? ' disabled' : ''}>${MINUS}</button>`
    + `<input class="hm-num" type="number" inputmode="numeric" min="1" max="${MAKE_MAX}" step="1" value="${n}" data-count aria-label="How many">`
    + `<button type="button" class="hm-stp" data-act="count-up" aria-label="More"${n >= MAKE_MAX ? ' disabled' : ''}>${PLUS}</button></div>`;
}

function makerControls(card, ctx) {
  const image = card.kind === 'image';
  // A song or a voiceover has no size or length to pick here (its settings are set when it is asked for): the model, within
  // the same sort (songs with songs, voices with voices, so its settings still fit), and how many.
  if (card.kind === 'audio') {
    const family = MODELS[card.model_key]?.family;
    const same = makerModels(AUDIO_MODEL_KEYS.filter((k) => MODELS[k].family === family), ctx.makers, ctx.hasOpenAI);
    return `<div class="hm-ctl">${qualityHtml(card, ctx, same)}${countHtml(card)}</div>`;
  }
  const keys = image ? IMAGE_MODEL_KEYS : VIDEO_MODEL_KEYS;
  const models = makerModels(keys, ctx.makers, ctx.hasOpenAI);
  const run = routeModel(card.model_key, ctx.hasOpenAI);
  const s = card.settings || {};
  let ratios = makerRatios(run, s.resolution, ctx.makers);
  if (s.aspect_ratio && !ratios.includes(s.aspect_ratio)) ratios = [s.aspect_ratio, ...ratios];
  const out = [
    qualityHtml(card, ctx, models),
    menuHtml('aspect_ratio', 'Size', ratios.map((r) => ({ value: r, label: r === 'auto' ? 'Auto' : r })), s.aspect_ratio),
  ];
  if (image) {
    out.push(menuHtml('style_id', 'Style', [{ value: '', label: 'None' }, ...STYLES.map((st) => ({ value: st.id, label: st.label }))], card.style_id || ''));
  } else {
    const lengths = [...(MODELS[run]?.durations || [])];
    if (s.duration != null && !lengths.includes(String(s.duration))) lengths.unshift(String(s.duration));
    out.push(menuHtml('duration', 'Length', lengths.map((d) => ({ value: d, label: `${d} seconds` })), String(s.duration)));
  }
  out.push(countHtml(card));
  // The room line (4.4): the Make was lowered to what the member can spend today or this month, and the card says why.
  const limit = card.limit?.text ? `<p class="hm-note hm-limit">${esc(card.limit.text)}</p>` : '';
  return `<div class="hm-ctl">${out.join('')}</div>${limit}`;
}

// A tile's shape: 9:16 gives a tall one. Anything that is not two plain numbers gives a square.
function ratioOf(tile, fallback) {
  const m = /^(\d{1,3}):(\d{1,3})$/.exec(String(tile.aspect_ratio || fallback || ''));
  return m && Number(m[1]) && Number(m[2]) ? [Number(m[1]), Number(m[2])] : [1, 1];
}

// One tile. A piece still being made is the Create tab's pending tile: the Dot wave (web/liquid.js, on .hm-tile.pending), the
// word Making with its elapsed time, a thin bar, and past its kind's typical time one more line; the tab's clock fills the time
// and the bar from data-at and data-typical, so the tile is never drawn again for them (HomeTab.clockTick). A piece that failed reads
// Did not finish with the job's own reason and a live Try again chip; one still going past the stale window (ctx.timedOut, set
// by the tab once the server has said it is still going) reads Still working after with its clock, its step and Check again.
function tileHtml(t, card, ctx = {}) {
  const kind = t.kind || card.kind;
  const done = t.state === 'success';
  const bad = t.state === 'failed';
  const stale = !done && !bad && Boolean(ctx.timedOut?.has?.(t.id));
  const id = esc(t.id);
  const at = !done && !bad ? Date.parse(t.created_at || card.making_at || '') || 0 : 0;
  let media = '';
  if (done && kind === 'audio' && t.full_url) {
    // A song or a voiceover plays in its own player (round 5, A7): a play button, a track that fills as it plays and the time,
    // over an audio element the tab drives (HomeTab.wireAudio). The native controls drew nothing inside the tile's grid.
    media = `<div class="hm-wait hm-audio"><button type="button" class="hm-aplay" data-act="aplay" data-task="${id}" aria-label="Play">${PLAY_BIG}${PAUSE}</button>`
      + `<span class="hm-atrack" data-act="aseek" data-task="${id}"><i class="hm-afill"></i></span><span class="hm-atime" translate="no">0:00</span>`
      + `<audio src="${esc(t.full_url)}" preload="metadata"></audio></div>`;
  } else if (done && kind === 'video' && t.full_url) {
    // A clip plays without sound while the pointer is on it, and a click opens it large with its sound.
    const poster = t.thumb_url || t.preview_url;
    media = `<button type="button" class="hm-open" data-act="open" data-task="${id}" aria-label="${esc(t.label || '')}"><video class="hm-clip" src="${esc(t.full_url)}"${poster ? ` poster="${esc(poster)}"` : ''} muted loop playsinline preload="metadata"></video><span class="hm-play" aria-hidden="true">${PLAY}</span></button>`;
  } else if (done && (t.preview_url || t.full_url)) {
    media = `<button type="button" class="hm-open" data-act="open" data-task="${id}" aria-label="${esc(t.label || '')}"><img src="${esc(t.preview_url || t.full_url)}" alt="" loading="lazy"></button>`;
  } else if (bad) {
    const why = plainWhy(t.fail_msg);
    // Built in pieces, so the translator's harvest reads the page's own words on their own (scripts/i18n-harvest.mjs).
    media = '<div class="hm-wait"><span>Did not finish</span>' + (why ? `<span class="hm-tile-why" translate="no">${esc(why)}</span>` : '') + '</div>';
  } else if (stale) {
    // The step the piece belongs to (a step line's tiles carry `step`; a step card its run), else what it is being made as.
    const step = card.step || card.run?.args?.step || null;
    const secs = at ? Math.max(0, Math.round((Date.now() - at) / 1000)) : 0;
    media = '<div class="hm-wait"><span class="hm-wait-w"><span>Still working after</span>' + (at ? `<span class="hm-elapsed" translate="no">${clock(secs)}</span>` : '')
      + `</span><span class="hm-tile-why">${esc(step ? stepWord(step) : KIND_WORDS[kind] || stepWord(null))}</span></div>`;
  } else {
    // Built in pieces, so the translator's harvest reads each line on its own (scripts/i18n-harvest.mjs).
    media = '<div class="hm-wait"><span class="hm-wait-w"><span>Making</span>' + (at ? '<span class="hm-elapsed" translate="no">0:00</span>' : '')
      + '</span><span class="hm-longer" hidden>Taking longer than usual</span>' + (at ? '<span class="hm-prog" aria-hidden="true"><i></i></span>' : '') + '</div>';
  }
  const [w, h] = ratioOf(t, card.settings?.aspect_ratio);
  const cls = `hm-tile${done ? '' : bad ? ' failed' : stale ? ' stale' : ' pending'}${kind === 'audio' ? ' is-audio' : ''}`;
  const dl = done ? safeUrl(t.download_url) : '';
  // A finished take of a plan's voice or song can be the one the plan uses for its label (use_clip_in_plan): Use this one, and
  // Picked on the take the plan has (ctx.reuse, the plan's own picks).
  // Once the voice step is done the plan refuses a new pick (usePlanClip, step_done), so only the Picked mark stays.
  // Round 8 (B3, brief M9): a label with one take has nothing to pick, so no chip; with several takes each shows Pick this take,
  // the plan's own reads Picked, and Picked clicked again unpicks while the step is open. Once the step is done only the mark stays.
  const pickable = done && kind === 'audio' && ctx.planId && t.label && ctx.many === true;
  const picked = pickable && ctx.reuse?.[t.label] === t.id;
  const use = pickable && (picked || !ctx.voiceDone) ? `<button type="button" class="hm-chip hm-use${picked ? ' on' : ''}" data-act="use-take" data-task="${id}" data-key="${esc(t.label)}" aria-pressed="${picked ? 'true' : 'false'}"${picked && ctx.voiceDone ? ' disabled' : ''}>${labeled(CHECK, picked ? PICKED : PICK_TAKE)}</button>` : '';
  const timing = at ? ` data-at="${at}"` + ` data-typical="${typicalSeconds({ kind, model_key: t.model_key || card.model_key })}"` : '';
  // A piece still working offers Check again (the server is read again now), never Try again: it may yet finish.
  const first = stale ? `<button type="button" class="hm-chip" data-act="check" data-task="${id}">${labeled(REDO, 'Check again')}</button>`
    : `<button type="button" class="hm-chip" data-act="regenerate" data-task="${id}"${done || bad ? '' : ' disabled'}>${labeled(REDO, bad ? 'Try again' : 'Regenerate')}</button>`;
  return `<figure class="${cls}" data-task="${id}"${timing} style="--ar: ${w} / ${h}; --arw: ${w}; --arh: ${h}">${media}`
    + `<figcaption class="hm-cap" translate="no">${esc(t.label || '')}</figcaption>`
    + `<div class="hm-tile-act">${first}`
    + `<button type="button" class="hm-chip" data-act="fix" data-task="${id}"${done ? '' : ' disabled'}>${labeled(WAND, 'Fix')}</button>${use}`
    + `${dl ? `<a class="hm-chip hm-dl" href="${esc(dl)}" download aria-label="Download" title="Download">${DOWN}</a>` : ''}</div></figure>`;
}

// The grid the pieces of one step sit in (round 8, B1, brief M5): by their shape, tall pieces 4 to a row, square 3, wide 2
// (home.css .hm-tiles; a phone takes 2, 2 and 1), a lone wide piece may take its row, and songs and voiceovers 2 to a row.
// Mixed shapes go by the most common one, the first on a tie.
export function gridClass(tasks, card = {}) {
  const list = tasks || [];
  if (list.length && list.every((t) => (t.kind || card.kind) === 'audio')) return 'is-audio';
  const votes = { tall: 0, square: 0, wide: 0 };
  for (const t of list) { const [w, h] = ratioOf(t, card.settings?.aspect_ratio); votes[h > w ? 'tall' : w > h ? 'wide' : 'square'] += 1; }
  const shape = ['tall', 'square', 'wide'].reduce((best, k) => (votes[k] > votes[best] ? k : best), 'tall');
  return `is-${shape}${list.length === 1 ? ' is-one' : ''}`;
}

// The tiles a card, or a step line, made: every piece of the step in one grid (the label sits on each tile), by shape.
const groupsHtml = (created, card = {}, ctx = {}) => {
  const groups = (created || []).filter((c) => (c.tasks || []).length);
  if (!groups.length) return '';
  const tiles = groups.map((c) => {
    // `many`: the label has more than one finished take, so a pick means something (a song's two takes; a redo beside the first).
    const many = c.tasks.filter((t) => t.state === 'success' && (t.kind || card.kind) === 'audio').length > 1;
    return c.tasks.map((t) => tileHtml(t, card, { ...ctx, many })).join('');
  }).join('');
  return `<div class="hm-tiles ${gridClass(groups.flatMap((c) => c.tasks), card)}">${tiles}</div>`;
};

// The finished ads an edit run's done note names (home_chat_revamp 4.4): one row each with Play (the ad plays right here),
// Download, Change something (the bar asks what to change about this ad) and, last, the button that opens the Video Editing
// project they are in. The links come signed from the chat's read (routes.js chatView), so an older row with none shows the
// two buttons that need no link.
const outputsHtml = (outs) => {
  const list = (Array.isArray(outs) ? outs : []).filter((o) => o?.edit_id);
  if (!list.length) return '';
  return `<ul class="hm-outs">${list.map((o) => {
    const id = esc(o.id);
    const play = safeUrl(o.preview_url);
    const poster = safeUrl(o.poster_url);
    const dl = safeUrl(o.download_url);
    const name = `${o.name}${o.version > 1 ? ` v${o.version}` : ''}`;
    return `<li class="hm-out" data-out="${id}"><div class="hm-out-row"><span class="hm-out-n" translate="no">${esc(name)}</span><div class="hm-out-act">`
      + (play ? `<button type="button" class="hm-btn" data-act="play-out" data-out="${id}">${labeled(PLAY_BTN, 'Play')}</button>` : '')
      + (dl ? `<a class="hm-btn" href="${esc(dl)}" download>${labeled(DOWN, 'Download')}</a>` : '')
      + `<button type="button" class="hm-btn" data-act="change-out" data-name="${esc(name)}">Change something</button>`
      + `<button type="button" class="hm-btn" data-act="open-edit" data-edit="${esc(o.edit_id)}">Open in Video Editing</button></div></div>`
      + (play ? `<div class="hm-out-v" hidden><video src="${esc(play)}"${poster ? ` poster="${esc(poster)}"` : ''} controls playsinline preload="none"></video></div>` : '')
      + '</li>';
  }).join('')}</ul>`;
};

// The price next to the Make button, bold, as the composer shows its cost beside MAKE.
const costHtml = (card) => (card.price?.text ? `<span class="hm-cost" translate="no">${esc(card.price.text)}</span>` : '');
// A button at work: its ring is drawn by home.css, so the button holds only its words.
const busyBtn = (label) => `<button type="button" class="hm-btn primary" disabled aria-busy="true">${label}</button>`;
const doneLine = (label) => `<p class="hm-note hm-done-line">${labeled(CHECK, label)}</p>`;
// A slot for a wait bar (web/wait-bar.js): a pure renderer cannot hold a live element, so the tab fills every empty slot after it
// draws (HomeTab.fillBars), from the slot's own start, and a card drawn again carries on where its last bar was.
const barSlot = (at, ms, word = '') => `<span class="hm-wbar" data-at="${at || ''}" data-ms="${ms}"${word ? ` data-word="${esc(word)}"` : ''}></span>`;
// What a step's bar says it is doing (round 5, A17), by the step the card or the window runs; anything else reads Working on it.
const STEP_WORDS = { plan: 'Writing the plan', voice: 'Making the voice', cast: 'Making the people', frames: 'Making the frames', clips: 'Making the clips', broll: 'Making the extra footage', edit: 'Cutting the ads', swipe: 'Getting the ad' };
const stepWord = (step) => STEP_WORDS[step] || 'Working on it';

// What a made card ends on (home_chat_revamp 4.5). A click that started a step the chat carries out (request_plan_step) reads
// Started, over a bar, until the step's last line lands: Done when that line says done (ctx.stepEnded, set by the tab), nothing
// when it says failed (the line under it says why), and nothing for a step that began long ago with no last line. Every other
// made card's run is over when it is made, so it reads Done.
function endLine(card, ctx) {
  if (card.run?.tool !== 'request_plan_step') return doneLine('Done');
  const ended = ctx.stepEnded?.get?.(card.card_id);
  if (ended) return ended === 'done' ? doneLine('Done') : '';
  const at = Date.parse(card.making_at || '');
  if (at && Date.now() - at > STEP_WATCH_MS) return '';
  return `<div class="hm-started">${barSlot(at, STEP_BAR_MS, stepWord(card.run?.args?.step))}</div>`;
}

function makerHtml(card, ctx) {
  const open = card.state === 'open';
  const head = `<p class="hm-why" translate="no">${esc(card.why)}</p>`;
  if (card.state === 'made') {
    const short = card.failed?.length ? '<p class="hm-note">Some pieces could not start. Ask me in the chat to try them again.</p>' : '';
    return `${head}${groupsHtml(card.created, card, ctx)}${short}`;
  }
  const items = (card.items || []).length ? `<ul class="hm-items">${card.items.map((it) => `<li><span class="hm-item-n" translate="no">${esc(it.label)}</span><details><summary>See the prompt</summary><p translate="no">${esc(it.prompt)}</p></details></li>`).join('')}</ul>` : '';
  const url = typeof card.billing?.url === 'string' && /^https:\/\//i.test(card.billing.url) ? card.billing.url : '';
  const fixit = url ? `<a class="hm-btn hm-fixit" href="${esc(url)}" target="_blank" rel="noopener">Fix it</a>` : '';
  // The reason is what the run itself said about why nothing was made, in the member's words, as the card's grey line.
  if (card.state === 'failed') return `${head}${items}${errorHtml(card.error, card.reason)}${retryHtml()}`;
  const error = errorHtml(card.error);
  if (card.state === 'making') return `${head}${items}<div class="hm-act hm-foot">${busyBtn('Making it')}</div>`;
  // A card whose price moved is never pressed again: the AI shows it again at the new price.
  const go = card.superseded ? '' : `${costHtml(card)}<button type="button" class="hm-btn primary" data-act="make">Make it</button>`;
  return `${head}${items}${open ? makerControls(card, ctx) : ''}<div class="hm-act hm-foot">${fixit}${go}</div>${rdLine(card, ctx)}${error}`;
}

// The one line that says what R$ is (4.4): under the first priced card of an in-house chat (ctx.firstPriced, set by the tab),
// and nowhere else.
const rdLine = (card, ctx) => (ctx?.firstPriced && card.price?.text ? `<p class="hm-note hm-rd">${RD_LINE}</p>` : '');

// Try again: the server first looks for what the earlier attempt made, and runs it again only if it made nothing.
const retryHtml = () => '<div class="hm-act hm-foot"><button type="button" class="hm-btn primary" data-act="retry">Try again</button></div>';

// The error card (home_chat_revamp 4.6): an ink "!" on a faint grey panel, the first sentence bold (what did not happen),
// the rest grey (what to do), and the run's reason, when there is one, as that grey part. Never red, never the accent.
// Empty when there is nothing to say.
export function errorHtml(error, reason = '', cls = '') {
  const text = String(error || '').trim();
  if (!text && !reason) return '';
  const m = text.match(/^(.*?[.!?])(?:\s+|$)([\s\S]*)$/);
  const head = m ? m[1] : text;
  const rest = [m ? m[2] : '', String(reason || '').trim()].filter(Boolean).join(' ');
  // The "!" is drawn by home.css (::before), so the card's text is only its words.
  return `<div class="hm-err${cls ? ` ${cls}` : ''}" role="alert"><p class="hm-err-t">${head ? `<strong>${esc(head)}</strong>` : ''}${rest ? `${head ? ' ' : ''}<span class="hm-err-2">${esc(rest)}</span>` : ''}</p></div>`;
}

// What the delete-like confirm buttons say. Anything else a confirm card asks for reads "Yes, do it".
const DELETES = /^(delete|remove|clear)_/;
// Only a delete is drawn in red (the red button, the red ring); every other confirm is the plain black pill (round 5, A9;
// mega prompt 10.4: the primary action stays the black pill, danger stays red).
const isDelete = (card) => card.type === 'show_confirm' && DELETES.test(card.run?.tool || card.tool || '');

// A spend card (a price and a button) or a confirm card (no price; red only for a delete). Its tiles, when it made some, are
// the same tiles the maker card shows. The summary carries no dollar figure (round 5, A12): the card's one number is its R$.
function runHtml(card, ctx = {}) {
  const confirm = card.type === 'show_confirm';
  const danger = isDelete(card);
  const head = `<p class="hm-why" translate="no">${esc(oneMoney(card.summary))}</p>`;
  const error = errorHtml(card.error);
  const url = typeof card.billing?.url === 'string' && /^https:\/\//i.test(card.billing.url) ? card.billing.url : '';
  const fixit = url ? `<a class="hm-btn hm-fixit" href="${esc(url)}" target="_blank" rel="noopener">Fix it</a>` : '';
  if (card.state === 'made') {
    const short = card.failed?.length ? '<p class="hm-note">Some pieces could not start. Ask me in the chat to try them again.</p>' : '';
    return `${head}${groupsHtml(card.created, card, ctx)}${short}${error}${endLine(card, ctx)}`;
  }
  if (card.state === 'failed') return `${head}${errorHtml(card.error, card.reason)}${retryHtml()}`;
  if (card.state === 'making') return `${head}<div class="hm-act hm-foot">${busyBtn(confirm ? 'Working on it' : 'Making it')}</div>`;
  // The whole ad is one yes (round 8, B3, brief M10): the price is in the button's own words, so there is one action to read.
  // The Try again card under a failed step carries its price the same way (round 8 skeptic): a retry that re-runs the rest of
  // the ad charges it as one run, so the button names what the click costs and no cost tag stands beside it.
  const wholeLabel = card.price?.text ? `Make the ad for ${esc(card.price.text)}` : MAKE_AD;
  const retryLabel = card.price?.text ? `Try again for ${esc(card.price.text)}` : TRY_AGAIN;
  const label = confirm ? (danger ? 'Yes, delete' : 'Yes, do it') : card.retry ? retryLabel : card.whole ? wholeLabel : card.after_plan ? LOOKS_GOOD : 'Make it';
  // The whole ad's card (4.5): the billing terms first when carried, then Make the ad (no per-step button); the card right
  // after the plan adds Change something. A Try again card has no Change something: the plan is not in question, the step is.
  const terms = typeof card.terms === 'string' && /^https:\/\//i.test(card.terms) ? `<a class="hm-terms" href="${esc(card.terms)}" target="_blank" rel="noopener">${BILLING_TERMS}</a>` : '';
  const change = card.after_plan && !card.retry ? `<button type="button" class="hm-btn hm-change" data-act="change-plan">${CHANGE_PLAN}</button>` : '';
  const go = card.superseded ? '' : `${confirm || card.whole || card.retry ? '' : costHtml(card)}<button type="button" class="hm-btn ${danger ? 'danger' : 'primary'}" data-act="make">${label}</button>`;
  return `${head}${terms}<div class="hm-act hm-foot">${fixit}${change}${go}</div>${confirm ? '' : rdLine(card, ctx)}${error}`;
}

// The plan as the window shows it when save_plan lands (4.5), drawn the way the Plan tab shows it (round 8, B3, brief M7):
// the script, the hooks, the scenes with their shots, the characters (name, look, voice), the voice, the music and the style,
// each a short block folded under its title with its first line showing, then the price of what comes next and Open in Plan.
// Only the plan's own words are kept from the translator (translate="no" on each span that carries them); the app's labels
// (the block titles, "The whole ad", the "3s" suffix) stay outside it so the 16 languages reach them.
const own = (cls, text) => `<span class="${cls}" translate="no">${esc(text)}</span>`;
function planBlock(id, title, first, body, open = false, key = '') {
  if (!body) return '';
  return `<details class="hm-pb" data-block="${id}"${key ? ` data-bkey="${esc(key)}"` : ''}${open ? ' open' : ''}><summary class="hm-pb-h"><span class="hm-pb-t">${title}</span>${first ? `<span class="hm-pb-first" translate="no">${esc(first)}</span>` : ''}${CHEV}</summary><div class="hm-pb-b">${body}</div></details>`;
}
const firstLine = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120);
function planHtml(plan, ctx = {}, rowId = '') {
  if (!plan || typeof plan !== 'object') return '';
  const list = (a) => (Array.isArray(a) ? a : []);
  const script = plan.script ? `<div class="hm-plan-script" translate="no">${scriptHtml(plan.script)}</div>` : '';
  const hooks = list(plan.hooks).map((h) => `<li class="hm-hook">${own('hm-hook-k', h.key)}<p class="hm-hook-s" translate="no">${esc(h.script)}</p></li>`).join('');
  const shotHtml = (x) => `<li class="hm-shot">${own('hm-scene-k', x.key)}${x.line ? own('hm-shot-l', x.line) : ''}${own('hm-scene-s', x.see)}${x.seconds ? `<span class="hm-scene-t">${esc(x.seconds)}s</span>` : ''}</li>`;
  const scenes = list(plan.scenes).map((sc) => `<li class="hm-scene">${own('hm-scene-k', sc.key)}${own('hm-scene-s', sc.see)}${sc.seconds ? `<span class="hm-scene-t">${esc(sc.seconds)}s</span>` : ''}${list(sc.shots).length ? `<ol class="hm-shots">${sc.shots.map(shotHtml).join('')}</ol>` : ''}</li>`).join('');
  const chars = list(plan.characters).map((c) => `<li class="hm-char">${own('hm-char-n', c.name || c.key)}${c.look ? own('hm-char-l', c.look) : ''}${c.voice ? own('hm-char-v', c.voice) : ''}</li>`).join('');
  const v = plan.voice && typeof plan.voice === 'object' ? plan.voice : null;
  const voice = v ? `<p class="hm-plan-v">${VOICE_KINDS[v.kind] ? `<span>${VOICE_KINDS[v.kind]}</span>` : ''}${v.name ? own('hm-plan-vn', v.name) : ''}${v.style ? own('hm-plan-vs', v.style) : ''}</p>` : '';
  const music = plan.music ? `<p class="hm-plan-m" translate="no">${esc(plan.music)}</p>` : '';
  const style = plan.style ? `<p class="hm-plan-st" translate="no">${esc(plan.style)}</p>` : '';
  const price = plan.price?.text ? `<p class="hm-plan-p"><span>${plan.price.whole ? WHOLE_PRICE : NEXT_PRICE}</span><span class="hm-cost" translate="no">${esc(plan.price.text)}</span></p>` : '';
  const open = plan.plan_id ? `<a class="hm-btn hm-open-plan" href="#plan/${esc(plan.plan_id)}">${OPEN_IN_PLAN}</a>` : '';
  const blocks = planBlock('script', PLAN_BLOCKS.script, firstLine(plan.script), script, Boolean(rowId && ctx.openBlocks?.has(`${rowId}:script`)), rowId ? `${rowId}:script` : '')
    + planBlock('hooks', PLAN_BLOCKS.hooks, firstLine(list(plan.hooks)[0]?.script), hooks ? `<ol class="hm-hooks">${hooks}</ol>` : '')
    + planBlock('scenes', PLAN_BLOCKS.scenes, firstLine(list(plan.scenes)[0]?.see), scenes ? `<ol class="hm-scenes">${scenes}</ol>` : '')
    + planBlock('characters', PLAN_BLOCKS.characters, list(plan.characters).map((c) => c.name || c.key).join(', '), chars ? `<ul class="hm-chars">${chars}</ul>` : '')
    + planBlock('voice', PLAN_BLOCKS.voice, v ? [v.name, v.style].filter(Boolean).join(': ') || VOICE_KINDS[v.kind] || '' : '', voice)
    + planBlock('music', PLAN_BLOCKS.music, firstLine(plan.music), music)
    + planBlock('style', PLAN_BLOCKS.style, plan.style || '', style);
  return `<div class="hm-plan">${plan.name ? `<p class="hm-plan-n" translate="no">${esc(plan.name)}</p>` : ''}${blocks}${price}${open ? `<div class="hm-act hm-plan-act">${open}</div>` : ''}</div>`;
}

// The voice card (round 8, B3, brief M9): one row per voice, a sample to play where the voice has one, Rendr's pick tagged, one
// pick per speaker (one group for one speaker; a group a speaker when the plan has several). Rendr's pick is chosen first with its
// reason, then three described voices, then More; Continue sends the picks. Answered, it folds to one line a speaker.
function voiceHtml(card, ctx = {}) {
  const speakers = Array.isArray(card.speakers) && card.speakers.length ? card.speakers : [{ key: 'narrator', name: 'The voice' }];
  const byId = new Map((card.voices || []).map((v) => [v.id, v]));
  if (card.state !== 'open') {
    const lines = speakers.map((sp) => `<p class="hm-sum-l"><span class="hm-sum-q" translate="no">${esc(speakers.length > 1 ? sp.name : card.question)}</span><span class="hm-me hm-sum-a" translate="no">${esc(byId.get(card.picks?.[sp.key])?.name || card.picks?.[sp.key] || '')}</span></p>`).join('');
    return `<div class="hm-sum">${lines}</div>`;
  }
  const one = speakers.length === 1;
  const have = ctx.answers?.[''] && typeof ctx.answers[''] === 'object' ? ctx.answers[''] : {};
  // Row 14: Rendr's pick is already chosen, first, with its reason; then three described voices; the rest wait behind More.
  const featured = Array.isArray(card.featured) ? card.featured : null;
  const groups = speakers.map((sp) => {
    const rec = card.recommended?.[sp.key] ?? null;
    const on = have[sp.key] ?? rec;
    const rowOf = (v) => {
      const is = v.id === on;
      const about = [v.gender, v.accent, v.about].filter(Boolean).join(', ');
      return `<div class="hm-row hm-vrow${is ? ' on' : ''}" data-voice="${esc(v.id)}">`
        + `${v.sample ? `<button type="button" class="hm-aplay hm-vplay" data-act="vplay" data-voice="${esc(v.id)}" aria-label="${PLAY_SAMPLE}">${PLAY_BIG}${PAUSE}<audio src="/api/voices/${esc(v.id)}/preview" preload="none"></audio></button>` : ''}`
        + `<button type="button" class="hm-vpick" data-act="voice-row" data-item="${esc(sp.key)}" data-value="${esc(v.id)}" aria-pressed="${is}"><span class="hm-row-t" translate="no">${esc(v.name)}${about ? `<small class="hm-vabout">${esc(about)}</small>` : ''}</span>`
        + `${v.id === rec ? `<span class="hm-tag">${PICK_TAG}</span>` : ''}<span class="hm-check" aria-hidden="true">${CHECK}</span></button></div>`;
    };
    const all = card.voices || [];
    let rows;
    if (featured && rec) {
      const first = all.filter((v) => v.id === rec);
      const mid = featured.map((id) => all.find((v) => v.id === id)).filter((v) => v && v.id !== rec);
      const shown = new Set([...first, ...mid].map((v) => v.id));
      const rest = all.filter((v) => !shown.has(v.id));
      const why = card.why ? `<p class="hm-vwhy" translate="no">${esc(card.why)}</p>` : '';
      const more = rest.length ? `<details class="hm-vmore"${rest.some((v) => v.id === on) ? ' open' : ''}><summary>${VOICE_MORE}</summary>${rest.map(rowOf).join('')}</details>` : '';
      rows = first.map(rowOf).join('') + why + mid.map(rowOf).join('') + more;
    } else rows = all.map(rowOf).join('');
    const head = one ? '' : `<p class="hm-vfor"><span>${VOICE_FOR}</span>${own('hm-vwho', sp.name)}</p>`;
    return `<section class="hm-qs hm-vgroup" data-speaker="${esc(sp.key)}">${head}<div class="hm-rows hm-vrows" role="group">${rows}</div></section>`;
  }).join('');
  const ready = speakers.every((sp) => have[sp.key] ?? card.recommended?.[sp.key]);
  const go = `<div class="hm-act"><button type="button" class="hm-btn primary" data-act="voice-go"${ready ? '' : ' disabled'}>${CONTINUE}</button></div>`;
  return `<p class="hm-eyebrow">${VOICE_EYEBROW}</p><p class="hm-qt" id="q-${esc(card.card_id)}" translate="no">${esc(card.question)}</p>${groups}${go}`;
}

// The ad a swipe link gave (round 5, A13; worker/home-chat/loop.js swipeShown): its clip or picture, its name and its first
// words, under the line that says it is saved. Only an https link is drawn; the words are the ad's own, never translated.
function swipeHtml(ad) {
  if (!ad || typeof ad !== 'object') return '';
  const url = typeof ad.media_url === 'string' && /^https:\/\//i.test(ad.media_url) ? esc(ad.media_url) : '';
  const media = !url ? '' : ad.kind === 'video' ? `<video class="hm-swipe-m" src="${url}" muted playsinline preload="metadata"></video>` : `<img class="hm-swipe-m" src="${url}" alt="" loading="lazy">`;
  const name = ad.name ? `<p class="hm-swipe-n">${esc(ad.name)}</p>` : '';
  const line = ad.line ? `<p class="hm-swipe-l">${esc(ad.line)}</p>` : '';
  return `<div class="hm-swipe" translate="no">${media}<div class="hm-swipe-t">${name}${line}</div></div>`;
}

// The ids in an upload answer are for the AI; the member reads only the names of what they sent.
const nameOnly = (answer) => String(answer ?? '').replace(/ \((?:ref_id|file_id) [0-9a-f-]+\)/g, '');

// A file over one request's size goes up in parts through the chat's own routes (worker/home-chat/routes.js, the inbox's
// scheme): start, each part (up to 4 at a time, 3 tries each), finish. Answers the finished upload ({file_id, ...}).
// `onProgress(bytes)` is told as each part lands, so the row's bar moves a part at a time (6.3). Cancel aborts the open
// requests through `signal`, and the parts R2 holds so far are dropped through the abort route.
const stopped = (e, signal) => e?.error === 'aborted' || Boolean(signal?.aborted);
async function sendParts(file, { onProgress = () => {}, signal } = {}) {
  const type = file.type || 'application/octet-stream';
  const { token, part_bytes: size, parts } = await api('POST', '/api/home-chat/uploads', { name: file.name, type, size: file.size }, { signal });
  const etags = new Array(parts);
  const sent = new Array(parts).fill(0);
  const one = async (n) => {
    const piece = file.slice((n - 1) * size, Math.min(n * size, file.size));
    for (let t = 1; ; t += 1) {
      try {
        etags[n - 1] = (await api('PUT', `/api/home-chat/uploads/parts/${n}`, piece, { contentType: type, headers: { 'X-Upload-Token': token }, signal })).etag;
        sent[n - 1] = piece.size;
        onProgress(sent.reduce((a, b) => a + b, 0));
        return;
      } catch (e) { if (stopped(e, signal) || t >= 3) throw e; }
    }
  };
  let next = 0;
  try {
    await Promise.all(Array.from({ length: Math.min(4, parts) }, async () => { while (next < parts) { next += 1; await one(next); } }));
    return await api('POST', '/api/home-chat/uploads/finish', { token, parts: etags.map((etag, i) => ({ part: i + 1, etag })) }, { signal });
  } catch (e) {
    if (stopped(e, signal)) api('POST', '/api/home-chat/uploads/abort', { token }).catch(() => {});
    throw e;
  }
}
const MB = 1024 * 1024;
const mb = (n) => Math.round(n / MB);
// One file's row: its name and Ready, the error line, or while it goes up a bar with Cancel. A file in parts shows how much
// is up ({sent} of {total} MB and the percent, a part at a time); one request shows a moving bar until it lands (6.3).
function uploadRow(u, i) {
  if (u.state === 'done') return `<li class="hm-up-row"><span translate="no">${esc(u.name)}</span><span class="hm-up-s">Ready</span></li>`;
  if (u.state === 'failed') return `<li class="hm-up-row failed"><span translate="no">${esc(u.name)}</span><span class="hm-up-s">${esc(u.error || 'Did not upload')}</span></li>`;
  const known = u.total > 0;
  const at = known ? Math.min(1, (u.sent || 0) / u.total) : 0;
  const pct = Math.round(at * 100);
  const bar = `<span class="hm-prog hm-up-bar${known ? '' : ' is-pulse'}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="transform:scaleX(${known ? Math.max(0.02, at).toFixed(3) : 1})"></i></span>`;
  const words = known ? `<span class="hm-up-s">${mb(u.sent || 0)} of ${mb(u.total)} MB</span><span class="hm-up-pct">${pct}%</span>` : '<span class="hm-up-s">Uploading</span>';
  return `<li class="hm-up-row uploading" data-upi="${i}"><span translate="no">${esc(u.name)}</span><span class="hm-up-p">${bar}${words}</span><button type="button" class="hm-up-x" data-act="cancel-up" data-upi="${i}" aria-label="Cancel" title="Cancel">${CROSS}</button></li>`;
}

// The intake row (6.1), the same on every card that takes a file or a link: one plain label, one row with the file button
// and the link field (a drop or a paste lands in the same row), the help line, then the files so far with their state. The
// card's one Continue (askActions) sends the files when any are ready, else the typed link.
function uploadHtml(card, ctx, qid) {
  const list = ctx.uploads || [];
  const rows = list.map(uploadRow).join('');
  return `<div class="hm-intake" data-intake><p class="hm-intake-l" id="${esc(qid)}-l">${INTAKE_LABEL}</p>`
    + `<div class="hm-rows hm-intake-row" role="group" aria-labelledby="${esc(qid)}-l"><label class="hm-up-pick"><input type="file" class="hm-sr" multiple accept="${FILE_TYPES.join(',')}" data-up>${labeled(PLUS, 'Choose files')}</label>`
    + `<label class="hm-row hm-row-type">${PEN}<input type="text" class="hm-field" maxlength="2000" aria-label="${PASTE_LINK}" placeholder="${PASTE_LINK}" autocomplete="off"></label></div>`
    + `<p class="hm-intake-h">${INTAKE_HELP}</p>${rows ? `<ul class="hm-ups">${rows}</ul>` : ''}</div>`;
}
// The files of an intake card that can be sent now: at least one is ready and none is still going up.
const uploadsReady = (list) => list.some((u) => u.state === 'done' && u.id) && !list.some((u) => u.state === 'uploading');

// ---- The question card (home_chat_revamp 4.3) ----
// An eyebrow that marks it as a question, the question as the biggest words on the card, every likely answer as a
// full-width row, the row Rendr picked already on with a ring and a small tag, a typed row that is always there and looks
// like an input, then one Continue and one You decide for me. A single question with no pick keeps one-click answering:
// its rows answer at once. A card with a pick, or several questions (ask_many), picks on a click and sends on Continue.
// Answered, the card collapses to one line a question with Change anything, which opens the rows again.

// The row Rendr picked on a question: the recommended one, else the first (the same rule as the server's defaultOf).
const pickOf = (q) => (q?.recommended != null ? q.choices?.[q.recommended] : null) ?? q?.choices?.[0] ?? null;
const eyebrow = (ctx) => `<p class="hm-eyebrow">${ctx.nth > 0 ? EYEBROW_MORE : EYEBROW_FIRST}</p>`;
const title = (q, id) => `<h3 class="hm-qt" id="${esc(id)}" translate="no">${esc(q.question)}</h3>`;

// ---- The style posters (round 7, W4; Christian, 12-10 5:05 pm: "incorporate how the Plan tab thing is with the viewable
// styles") ----
// When the chat asks the ad style, the card shows the Plan tab's poster grid, not text rows: one `.style-card[data-style]`
// radio per ad style in EDIT_STYLES' order, which web/style-cards.js dresses once the card is on the page (the example clip on
// hover, Watch to see it big, Use this style). A question is the style question when its key is `style` and its rows name the
// ad styles (the ad flow's row words, the ids, or the edit recipes' names), or when its rows name 6 or more of them under any
// key (an image's "What kind of picture?" has the key too and names none, so it keeps its rows). Each poster answers with the
// row's own words, so the model reads the answer back exactly as it would a row click; a style the rows left out answers with
// its title, which the typed row would take too. Rows that name no style stay text rows under the grid, so nothing the model
// offered is lost.
const STYLE_MIN_KEYED = 2;
const STYLE_MIN_ANY = 6;
const adStyleOf = (words) => { const id = styleIdOf(words); return id && EDIT_STYLES.some((s) => s.id === id) ? id : null; };
function stylePosters(q) {
  const rows = q?.choices || [];
  const byId = new Map();
  const rest = [];
  for (const c of rows) { const id = adStyleOf(c); if (id && !byId.has(id)) byId.set(id, c); else rest.push(c); }
  if (byId.size < (q.key === 'style' ? STYLE_MIN_KEYED : STYLE_MIN_ANY)) return null;
  const rec = q.recommended != null ? rows[q.recommended] : null;
  return { cards: EDIT_STYLES.map((s) => ({ id: s.id, title: s.title, line: s.line, value: byId.get(s.id) ?? s.title, rec: byId.has(s.id) && byId.get(s.id) === rec })), rest };
}
// The same for a show_options card: its options by the style each names. Only the styles it offers are drawn, because the
// server takes a pick from the options shown and no other (cards.js applyPicks).
function styleOptions(card) {
  const byId = new Map();
  const rest = [];
  for (const o of card?.options || []) { const id = adStyleOf(o.id) || adStyleOf(o.title); if (id && !byId.has(id)) byId.set(id, o); else rest.push(o); }
  if (byId.size < (card.key === 'style' ? STYLE_MIN_KEYED : STYLE_MIN_ANY)) return null;
  return { cards: EDIT_STYLES.filter((s) => byId.has(s.id)).map((s) => ({ id: s.id, title: s.title, line: s.line, option: byId.get(s.id) })), rest };
}
// The grid as the Plan tab draws it (web/plan.js typeGrid): a radio per style with its title and line, the picked one checked,
// Rendr's pick tagged. The click attributes are the card's own (`act`, `data-value` or `data-id`), so a poster is a row.
function postersHtml(cards, { act, item = null, on, attrs, qid }) {
  const at = item != null ? ` data-item="${esc(item)}"` : '';
  const tiles = cards.map((s) => {
    const is = on(s);
    return `<button type="button" role="radio" class="style-card${is ? ' on' : ''}" data-style="${esc(s.id)}" data-act="${act}"${attrs(s)}${at} aria-checked="${is}" aria-pressed="${is}">`
      + `<strong>${esc(s.title)}</strong><span>${esc(s.line)}</span>${s.rec ? `<span class="hm-tag">${PICK_TAG}</span>` : ''}</button>`;
  }).join('');
  return `<div class="style-grid hm-styles" role="radiogroup" aria-labelledby="${esc(qid)}">${tiles}</div>`;
}

// One question's rows and its typed row. `act` is what a row click does: answer at once, or pick and wait for Continue.
function rowsHtml(q, { act, item = null, picked = null, qid, link = false }) {
  const rec = q.recommended != null ? q.choices[q.recommended] : null;
  const at = item != null ? ` data-item="${esc(item)}"` : '';
  // The style question draws the posters first; only the rows that name no style stay text rows.
  const posters = stylePosters(q);
  const grid = posters ? postersHtml(posters.cards, { act, item, qid, on: (s) => s.value === picked, attrs: (s) => ` data-value="${esc(s.value)}"` }) : '';
  const rows = (posters ? posters.rest : q.choices || []).map((c) => {
    const on = c === picked;
    return `<button type="button" class="hm-row${on ? ' on' : ''}" data-act="${act}" data-value="${esc(c)}"${at} aria-pressed="${on}"><span class="hm-row-t" translate="no">${esc(c)}</span>`
      + `${c === rec ? `<span class="hm-tag">${PICK_TAG}</span>` : ''}<span class="hm-check" aria-hidden="true">${CHECK}</span></button>`;
  }).join('');
  const typed = `<label class="hm-row hm-row-type">${PEN}<input type="text" class="hm-field" maxlength="2000" aria-label="${link ? PASTE_LINK : TYPING}" placeholder="${link ? PASTE_LINK : TYPING}" autocomplete="off"${at}></label>`;
  return `<div class="hm-rows${posters ? ' has-styles' : ''}" role="group" aria-labelledby="${esc(qid)}"${at}>${grid}${rows}${typed}</div>`;
}

// The two buttons under a question card. Continue is off until something is picked or typed; You decide for me only when
// there are rows to pick from, and never on a card opened again with Change anything.
const askActions = (ready, canDecide, reopen = false) => `<div class="hm-act"><button type="button" class="hm-btn primary" data-act="continue"${ready ? '' : ' disabled'}>${CONTINUE}</button>`
  + `${canDecide && !reopen ? `<button type="button" class="hm-btn" data-act="decide">${DECIDE}</button>` : ''}</div>`;

// The answered card, folded to one line a question, with Change anything.
function doneHtml(card) {
  const pairs = card.type === 'ask_many' ? card.questions.map((q) => [q.question, card.answers?.[q.key]]) : [[card.question, card.upload ? nameOnly(card.answer) : card.answer]];
  const lines = pairs.map(([q, a]) => `<p class="hm-sum-l"><span class="hm-sum-q" translate="no">${esc(q)}</span><span class="hm-me hm-sum-a" translate="no">${esc(a ?? '')}</span></p>`).join('');
  // A finished set of questions is the brief (round 5, C1): shown once under its heading, and the plan runs on it.
  const head = card.type === 'ask_many' ? `<p class="hm-eyebrow hm-brief">${BRIEF_HEAD}</p>` : '';
  return `${head}<div class="hm-sum">${lines}</div><div class="hm-act"><button type="button" class="hm-btn hm-change" data-act="change">${CHANGE}</button></div>`;
}

function askHtml(card, ctx = {}) {
  const reopen = card.state === 'answered' && ctx.reopened;
  if (card.state === 'answered' && !reopen) return doneHtml(card);
  const qid = `q-${card.card_id}`;
  const given = ctx.answers?.[''];
  // An upload card: the intake row (6.1), and Continue on when files are ready or a link is typed.
  if (card.upload && !reopen) return `${eyebrow(ctx)}${title(card, qid)}${uploadHtml(card, ctx, qid)}${askActions(uploadsReady(ctx.uploads || []) || Boolean(given), false)}`;
  // One click on a row answers (round 5, C1: no Continue after a pick); Rendr's pick keeps its tag. Continue is for a typed
  // answer. A card opened again with Change anything keeps the pick-then-Continue form, since its change goes as a line.
  const picked = given ?? (reopen ? card.answer : null);
  return `${eyebrow(ctx)}${title(card, qid)}${rowsHtml(card, { act: reopen ? 'pick-row' : 'answer', picked, qid })}${askActions(picked != null, card.choices.length > 0, reopen)}`;
}

// Several questions, one at a time (round 5, C1: "like a form"). The card shows the questions answered so far as one compact
// row each (a click on one goes back to it), then the one open question with its rows, the count "3 of 10" over it, and the
// buttons: Continue for a typed answer (a row click advances by itself) and You decide for me, which leaves the rest to
// Rendr. `ctx.at` is the open question's index and `ctx.answers` what was picked so far (HomeTab keeps both). A card
// opened again with Change anything shows every question with its answer, as before, so one Continue sends the changes.
function manyHtml(card, ctx = {}) {
  const reopen = card.state === 'answered' && ctx.reopened;
  if (card.state === 'answered' && !reopen) return doneHtml(card);
  if (reopen) {
    const groups = card.questions.map((q) => {
      const qid = `q-${card.card_id}-${q.key}`;
      return `<section class="hm-qs">${title(q, qid)}${rowsHtml(q, { act: 'pick-row', item: q.key, picked: ctx.answers?.[q.key] ?? card.answers?.[q.key], qid })}</section>`;
    }).join('');
    return `${eyebrow(ctx)}${groups}${askActions(true, false, true)}`;
  }
  const n = card.questions.length;
  const at = Math.min(Math.max(0, Number(ctx.at) || 0), n - 1);
  const have = ctx.answers || {};
  const prev = card.questions.slice(0, at).map((q) => `<button type="button" class="hm-prev" data-act="back-to" data-item="${esc(q.key)}" title="${CHANGE}"><span class="hm-prev-q" translate="no">${esc(q.question)}</span><span class="hm-prev-a" translate="no">${esc(have[q.key] ?? '')}</span>${PEN}</button>`).join('');
  const q = card.questions[at];
  const qid = `q-${card.card_id}-${q.key}`;
  const count = `<span class="hm-qn" translate="no">${at + 1} of ${n}</span>`;
  const picked = q.choices.includes(have[q.key]) ? have[q.key] : null;
  return `<p class="hm-eyebrow">${ctx.nth > 0 ? EYEBROW_MORE : EYEBROW_FIRST}${count}</p>${prev ? `<div class="hm-prevs">${prev}</div>` : ''}`
    + `<section class="hm-qs" data-at="${at}">${title(q, qid)}${rowsHtml(q, { act: 'step-row', item: q.key, picked, qid })}</section>`
    + askActions(false, card.questions.slice(at).some((x) => x.choices.length));
}

function optionsHtml(card, ctx) {
  if (card.state === 'answered') {
    const titles = (card.picked || []).map((id) => card.options.find((o) => o.id === id)?.title ?? id);
    return `${reply(card.question)}${words('hm-me', titles.join(', '))}`;
  }
  // Rendr's pick is on until the member picks something themselves.
  const picked = new Set(ctx.picked?.length ? ctx.picked : card.recommended ? [card.recommended] : []);
  const qid = `q-${card.card_id}`;
  const many = card.max > 1;
  // The ad styles as options draw as the posters (round 7, W4), the same toggle as a tile; any other option stays a tile under them.
  const styles = styleOptions(card);
  const grid = styles ? postersHtml(styles.cards.map((s) => ({ ...s, rec: s.option.id === card.recommended })), { act: 'toggle', qid, on: (s) => picked.has(s.option.id), attrs: (s) => ` data-id="${esc(s.option.id)}"` }) : '';
  const tiles = (styles ? styles.rest : card.options || []).map((o) => {
    const on = picked.has(o.id);
    return `<button type="button" class="hm-opt${on ? ' on' : ''}${many ? ' many' : ''}" data-act="toggle" data-id="${esc(o.id)}" aria-pressed="${on}"><span class="hm-check" aria-hidden="true">${CHECK}</span>`
      + `<span class="hm-opt-t${String(o.title ?? '').length <= 3 ? ' tiny' : ''}" translate="no">${esc(o.title)}</span>${o.body ? `<span class="hm-opt-b" translate="no">${esc(o.body)}</span>` : ''}${o.id === card.recommended ? `<span class="hm-tag">${PICK_TAG}</span>` : ''}</button>`;
  }).join('');
  const ready = picked.size >= card.min && picked.size <= card.max;
  const hint = card.min === card.max ? (card.min === 1 ? '<span>Pick one</span>' : `<span>Pick ${card.min}</span>`) : `<span>Pick ${card.min} to ${card.max}</span>`;
  const go = card.max === 1 ? 'Use my pick' : 'Use my picks';
  // Short options with no words under them sit side by side; options with words read best one under the other.
  const short = (card.options || []).every((o) => !o.body);
  return `${eyebrow(ctx)}${title(card, qid)}${grid}${tiles ? `<div class="hm-opts${short ? ' is-short' : ''}" role="group" aria-labelledby="${esc(qid)}">${tiles}</div>` : ''}`
    + `<div class="hm-act"><button type="button" class="hm-btn primary" data-act="send-picks"${ready ? '' : ' disabled'}>${go}</button><span class="hm-hint">${hint}</span></div>`;
}

// The "Save this as a rule?" card (4.11, his "little popup"): the eyebrow, the question, the rule in a typed row the member
// can reword (up to 300 characters, the same cap as a saved rule) and two buttons. It never blocks the bar: the turn goes on
// under it. Saved shows the rule's final words with Saved; Not now closes the card, so it is drawn as nothing at all.
const REMEMBER = 'Remember this?';
const RULE_Q = 'Save this as a rule?';
const RULE_MAX = 300;
function offerHtml(card) {
  if (card.state === 'dismissed') return '';
  if (card.state === 'saved') return `<p class="hm-rule-s" translate="no">${esc(card.text)}</p>${doneLine('Saved')}`;
  return `<p class="hm-eyebrow">${REMEMBER}</p><p class="hm-why hm-offer-h">${RULE_Q}</p>`
    + `<label class="hm-row hm-row-type hm-rule-row">${PEN}<textarea class="hm-field hm-rule-f" data-rule-text rows="2" maxlength="${RULE_MAX}" aria-label="${RULE_Q}" translate="no">${esc(card.text)}</textarea></label>`
    + `<div class="hm-act"><button type="button" class="hm-btn primary" data-act="rule-save">Save</button><button type="button" class="hm-btn" data-act="rule-no">Not now</button></div>`;
}

// The consent card of a Realistic UGC ad (home_chat_revamp 5.8): the one consent sentence beside a box that is never drawn
// ticked, and a Confirm that wakes only once the member ticks it. Confirmed, the card collapses to one line.
const CONSENT_HEAD = 'Do you have consent to use this video?';
const CONSENT_WHY = 'Only use a video you own, or one whose creator and the person in it gave you permission. Their face is swapped, but their body, voice and room stay in your ad.';
const CONSENT_DONE = 'Consent confirmed';
function consentHtml(card) {
  if (card.state === 'confirmed') return `<p class="hm-why hm-offer-h">${CONSENT_HEAD}</p>${doneLine(CONSENT_DONE)}`;
  return `<p class="hm-why hm-offer-h">${CONSENT_HEAD}</p><p class="hm-rule-s">${CONSENT_WHY}</p>`
    + `<label class="hm-consent-l"><input type="checkbox" class="hm-consent-box" data-consent><span translate="no">${esc(card.text)}</span></label>`
    + `<div class="hm-act"><button type="button" class="hm-btn primary" data-act="consent" disabled>Confirm</button></div>`;
}

// The agreement card (8.4): the short billing lines, every detail folded under them, the small print, the two policy links
// and one button that agrees and makes. A seat member sees the words and whom to ask instead of the button. Agreed, it
// collapses to its heading and one line. The words are the server's; only the labels around them are the page's.
function agreementHtml(card) {
  // The words changed under this card and a fresh one took its place (the server superseded it): it is not drawn.
  if (card.state === 'superseded') return '';
  const head = `<p class="hm-why hm-offer-h">${esc(card.heading)}</p>`;
  if (card.state === 'agreed') return `${head}${doneLine(AGREED)}`;
  const lines = `<ul class="hm-agree-l">${(card.shortLines || []).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
  const full = [card.intro, ...(card.bullets || []), card.limitRule, card.tabMeaning, card.outro].filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('');
  const more = `<details class="hm-agree-more" data-agree-details><summary>${esc(card.details || SEE_DETAIL)}</summary>${full}</details>`;
  const links = `<p class="hm-note hm-agree-links"><a class="hm-terms" href="${esc(card.terms_url || '/terms.html#billing')}" target="_blank" rel="noopener">${BILLING_TERMS}</a><a class="hm-terms" href="${esc(card.refunds_url || '/refunds.html#rendr-dollars')}" target="_blank" rel="noopener">${REFUND_POLICY}</a></p>`;
  if (card.owner) return `<p class="hm-eyebrow">${AGREE_EYEBROW}</p>${head}${lines}${more}${links}<p class="hm-note hm-agree-owner">${esc(`Ask ${card.owner} to agree`)}</p>`;
  return `<p class="hm-eyebrow">${AGREE_EYEBROW}</p>${head}${lines}${more}<p class="hm-note hm-agree-small">${esc(card.small)}</p>${links}`
    + `<div class="hm-act"><button type="button" class="hm-btn primary" data-act="agree">${esc(card.button || AGREE_MAKE)}</button></div>`;
}

// One card as markup. `ctx` is {makers, hasOpenAI, mode, picked}; any part left out is filled in with the team's.
export function renderCard(card, ctx) {
  const c = withDefaults(ctx);
  const body = card.type === 'ask' ? askHtml(card, c) : card.type === 'ask_many' ? manyHtml(card, c) : card.type === 'show_options' ? optionsHtml(card, c) : card.type === 'show_maker' ? makerHtml(card, c) : card.type === 'offer_rule' ? offerHtml(card) : card.type === 'ugc_consent' ? consentHtml(card) : card.type === 'agreement' ? agreementHtml(card) : card.type === 'pick_voice' ? voiceHtml(card, c) : RUN_TYPES.includes(card.type) ? runHtml(card, c) : '';
  if (!body) return '';
  const boxed = card.type === 'show_maker' || card.type === 'show_spend' ? 'hm-card hm-maker' : card.type === 'show_confirm' ? 'hm-card hm-maker' + (isDelete(card) ? ' hm-confirm' : '') : card.type === 'offer_rule' ? 'hm-card hm-q hm-offer' : card.type === 'ugc_consent' ? 'hm-card hm-q hm-offer hm-consent' : card.type === 'agreement' ? 'hm-card hm-q hm-offer hm-agree' : 'hm-card hm-q';
  // A card that made its tiles drops its box: the pictures and clips are the answer, shown large.
  const made = RUN_TYPES.includes(card.type) && card.state === 'made' ? ' is-made' : '';
  // Options carry their rule (the fewest and the most to pick) so a click can keep to it without the card's data.
  const range = card.type === 'show_options' ? ` data-range="${Number(card.min) || 1},${Number(card.max) || 1}"` : '';
  return `<article class="${boxed}${made}${card.state === 'answered' ? ' hm-done' : ''}" data-card="${esc(card.card_id)}" data-type="${esc(card.type)}"${range}>${body}</article>`;
}

// The words of an AI row: the raw message keeps them in `content` (a string, or a list of parts). Its tool calls are never shown.
function aiWords(content) {
  const c = content?.content;
  if (typeof c === 'string') return c.trim();
  if (Array.isArray(c)) return c.filter((p) => p?.type === 'text').map((p) => p.text).join('\n').trim();
  return '';
}

// A saved row as markup. A note row (what the app tells the AI), a tool row and an answer a card already shows are never
// drawn.
export function renderMessage(msg, ctx) {
  const { role, content } = msg || {};
  if (role === 'user') {
    // A note the app tells the AI is never shown, except a line about a step the chat is carrying out: those are for the member.
    if (content?.note && content?.step && content?.text) {
      const tiles = planHtml(content.plan, ctx || {}, msg.id) + groupsHtml(content.created, { step: content.run || null }, ctx || {}) + outputsHtml(content.outputs) + swipeHtml(content.swipe);
      const line = `<div class="hm-step${content.failed ? ' failed' : ''}" translate="no">${esc(content.text)}</div>`;
      return tiles ? `<div class="hm-stepwrap" data-step="${esc(msg.id)}">${line}${tiles}</div>` : line;
    }
    // A line a turn left for the member when it could not answer (worker/home-chat/turn-run.js), drawn as the error it was.
    if (content?.note && content?.error && content?.text) return errorHtml(content.text, '', 'hm-line');
    if (content?.note || !content?.text) return '';
    if (/^Answer to "/.test(content.text)) return '';
    return words('hm-me', content.text);
  }
  if (role === 'assistant') {
    // Words that came with tool calls ("Let me pull up your brand info") were the AI thinking aloud: the member saw a status
    // line then, and a saved chat does not show them either.
    if (content?.tool_calls?.length) return '';
    const text = aiWords(content);
    return text ? reply(text) : '';
  }
  if (role === 'card') return renderCard(content, ctx);
  return '';
}

// One saved rule in the "What Rendr knows about you" box: its words with Edit and Delete, or, while it is being edited, a field
// with Save and Cancel. What the member wrote is never translated; the buttons' names are.
const PENCIL = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 3.5l2 2L5.5 12.5l-2.5.5.5-2.5z"/></svg>';
const BIN = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v3.5M9 7v3.5"/></svg>';
export function ruleRowHtml(rule, editing, asking = false) {
  const id = esc(rule.id);
  if (asking) return `<div class="hm-rule asking" role="group" aria-label="Delete this rule?" data-rule="${id}"><span class="hm-ask">Delete this rule?</span><button type="button" class="hm-yes" data-rule-act="yes">Delete</button><button type="button" class="hm-keep" data-rule-act="keep">Keep</button></div>`;
  if (editing) {
    return `<form class="hm-rule editing" data-rule="${id}"><input type="text" class="hm-field hm-rule-in" maxlength="300" value="${esc(rule.text)}" aria-label="Edit this rule" autocomplete="off">`
      + `<button type="submit" class="hm-btn primary">Save</button><button type="button" class="hm-btn" data-rule-act="cancel">Cancel</button></form>`;
  }
  // A rule just saved from a card, not yet read back from the server: its words alone, until the list lands.
  if (rule.pending) return `<div class="hm-rule pending" data-rule="${id}"><span class="hm-rule-t" translate="no">${esc(rule.text)}</span></div>`;
  return `<div class="hm-rule" data-rule="${id}"><span class="hm-rule-t" translate="no">${esc(rule.text)}</span>`
    + `<button type="button" class="hm-ico" data-rule-act="edit" aria-label="Edit this rule">${PENCIL}</button>`
    + `<button type="button" class="hm-ico hm-ico-del" data-rule-act="del" aria-label="Delete this rule">${BIN}</button></div>`;
}

// ---- The tab ----

// The rail's groups (4.7, E5): a chat sits under Today, Yesterday or Earlier by the calendar day of its last message
// (`updated_at`, which the server moves on every row; `created_at` when a chat has no row yet), in the member's own clock.
// Pure: the same list and the same moment always give the same groups, in this order, with empty groups left out.
export const RAIL_GROUPS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['earlier', 'Earlier']];
export function groupChats(chats, now = Date.now()) {
  const day = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const today = day(now);
  const keyOf = (c) => {
    const at = Date.parse(c.updated_at || c.created_at || '');
    if (!Number.isFinite(at)) return 'earlier';
    const gap = Math.round((today - day(at)) / 86400000);
    return gap <= 0 ? 'today' : gap === 1 ? 'yesterday' : 'earlier';
  };
  return RAIL_GROUPS.map(([key, label]) => ({ key, label, chats: (chats || []).filter((c) => keyOf(c) === key) })).filter((g) => g.chats.length);
}
const groupHead = (g) => `<span class="hm-gh">${g.label}</span>`;
// The mark beside a chat in the rail, by where it stands (store.js chatState).
const MARKS = { working: ['Working', ''], done_unseen: ['New answer', CHECK], needs_answer: ['Needs you', ''] };
const markHtml = (state) => (MARKS[state] ? `<span class="hm-mark ${state}" role="img" aria-label="${MARKS[state][0]}">${MARKS[state][1]}</span>` : '');
// The rail has one rule (round 8, W12, brief L7): closed by default on every load, open only from its toggle, and closed again by
// anything that opens (a feature, a split, a pane, a tool from the dock: workspace.js closeRail and deckClick). Nothing is stored.
// How long a finger holds a dock item before its tooltip shows (brief L4).
const TIP_PRESS = 450;
// How a feature opens in the workspace (round 7, W7): 'dock' (the dock item blooms into the panel, macOS-style), 'sheet' (a glass
// sheet rises from the dock on the spring), 'flip' (the dock icon flies into the header mark, the rows step in) or 'bar' (round
// 6's bar grow). One word here picks another; workspace.js holds the four. Recordings of each: Downloads/home-chat-revamp-screens/round7/open-animation/.
export const OPEN_STYLE = 'dock';
// The split screen's controls (round 7, W9): the grip at the top of a feature's panel (drag it to an edge to split the screen)
// and the x on a pane while split. Their words are written by workspace.js (WORDS), so this markup carries none.
const WS_GRIP = '<svg width="14" height="8" viewBox="0 0 14 8" fill="currentColor" aria-hidden="true"><circle cx="2" cy="2" r="1.3"/><circle cx="7" cy="2" r="1.3"/><circle cx="12" cy="2" r="1.3"/><circle cx="2" cy="6" r="1.3"/><circle cx="7" cy="6" r="1.3"/><circle cx="12" cy="6" r="1.3"/></svg>';
const WS_X = '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7"/></svg>';
const KNOW_KEY = 'cs-hm-know';
// Whether a chat's turn is still working: it holds the chat and wrote something lately (the server says the same, store.js chatState).
const working = (chat) => Boolean(chat?.turn_id) && Date.now() - Date.parse(chat.updated_at || 0) < WORKING_MS;
const stored = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window: it is only remembered for now */ } };
const forget = (k) => { try { localStorage.removeItem(k); } catch { /* it stays, and is read again next time */ } };
// A guest's token: one per browser, made here and kept, so the server can answer their one free message once.
const guestToken = () => { let t = stored(GUEST_TOKEN_KEY); if (!t || !/^[0-9a-f-]{36}$/i.test(t)) { t = crypto.randomUUID(); store(GUEST_TOKEN_KEY, t); } return t; };

export class HomeTab {
  // `account` answers {makers, hasOpenAI}, read each time a card is drawn so a change of account shows. `guest` is the front
  // page's visitor (4.12): no rail, brand chip, rules or tools, the bar posts to /api/landing-chat, and `plans` is called to open
  // the plans pop-up (the page owns it).
  // `setupOpen` says whether setup is open over the page (app.js): the landing message waits in this browser until it closes
  // (round 9 R6, b). `freeAds` says whether the first card offers the free first ads (setup-spec offerFreeAdsOnHome, R6 c).
  constructor(root, { account = () => ({}), guest = false, plans = null, setupOpen = () => false, freeAds = () => false } = {}) {
    Object.assign(this, { root, account, guest: Boolean(guest), plans, setupOpen, freeAds, guestSent: false, chatId: null, chats: [], busy: false, running: null, seq: 0, followMs: FOLLOW_MS, tiles: new Map(), cards: new Map(), data: new Map(), picks: new Map(), answers: new Map(), reopened: new Set(), pulsed: null, uploads: new Map(), stepIds: new Set(), steps: new Map(), stepRows: new Map(), stepEnded: new Map(), stepWatch: null, afterStep: null, tileSeen: new Map(), timedOut: new Set(), staleAsk: new Set(), clock: null, liveAt: null, stepAt: new Map(), barFiles: [], funTimer: null, funWord: '', opening: false, pinned: null, pinNext: false, pinCard: null, pinTop: 0, openBlocks: new Set(), submitting: new Set(), brands: [], brandId: null, characters: [], characterId: null, asking: null, renaming: null, railHtml: new Map(), rules: [], editingRule: null, askingRule: null, poll: null, listPoll: null, shown: false, blocked: false, win: null, winN: 0, flow: null, deckHtml: '', planId: null, reuse: {}, voiceDone: false });
    this.draw();
    // A click anywhere outside an open menu closes it, as the composer's menus do.
    document.addEventListener('click', (e) => { if (!e.target.closest?.('.hm-menu')) this.closeMenus(); });
    // A guest looks at everything (round 8, B4): no click opens the plans on its own; the first make, save or upload does (web/api.js setGuest).
    // Back to the tab after a while away: whatever the open chat's turn wrote meanwhile is drawn, and a turn still working is followed again.
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !this.guest) this.resume(); });
  }

  // What every card is drawn with: the account, the billing mode, the pieces that did not finish in time and the steps whose
  // last line landed (so a tile and a step card can show their end without the server saying so).
  get ctx() { return { ...this.account(), mode: billingMode(), timedOut: this.timedOut, stepEnded: this.stepEnded, planId: this.planId, reuse: this.reuse, voiceDone: this.voiceDone, openBlocks: this.openBlocks }; }

  // The chat's plan and its picks (which take stands for each voice or song label), read with the chat (round 5, A7).
  notePlan(chat) {
    if (!chat) return;
    this.planId = chat.plan_id || null;
    if (chat.reuse && typeof chat.reuse === 'object') this.reuse = chat.reuse;
    else if (!this.planId) this.reuse = {};
    this.voiceDone = Boolean(this.planId && chat.voice_done);
  }

  draw() {
    const starters = STARTERS.map(([k, t]) => `<button type="button" class="hm-start" data-start>${START_ICONS[k]}<span>${t}</span></button>`).join('');
    this.root.innerHTML = `<div class="hm rail-off" data-ws-open="${OPEN_STYLE}">
      <div class="hm-scrim" id="hm-scrim"></div>
      <svg class="hm-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs><linearGradient id="hm-accent-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--hm-accent-lite)"/><stop offset="0.55" stop-color="var(--hm-accent)"/><stop offset="1" stop-color="var(--hm-accent-deep)"/></linearGradient></defs></svg>
      <aside class="hm-rail" id="hm-rail">
        <div class="hm-rail-top"><button type="button" class="hm-new" id="hm-new">${labeled(PLUS, 'New chat')}</button><button type="button" class="hm-ico hm-panel" id="hm-rail-x" aria-label="Hide the chats" title="Hide the chats">${PANEL}</button></div>
        <nav class="hm-chats" id="hm-chats" aria-label="Your chats"></nav>
        <div class="hm-know" id="hm-know" hidden><h2><button type="button" class="hm-know-h" id="hm-know-h" aria-expanded="false" aria-controls="hm-know-body"><span class="hm-dot" aria-hidden="true"></span><span class="hm-know-t">${KNOW}</span><span class="hm-know-n" id="hm-know-n" translate="no"></span>${CHEV}</button></h2><div class="hm-know-fold"><div id="hm-know-body" hidden></div></div></div>
      </aside>
      <section class="hm-main">
        <div class="hm-top"><button type="button" class="hm-ico hm-panel" id="hm-rail-open" aria-label="Show the chats" title="Show the chats">${PANEL}</button><button type="button" class="hm-ico hm-panel" id="hm-top-new" aria-label="New chat" title="New chat">${COMPOSE}</button></div>
        <div class="hm-chatbox" id="hm-chatbox">
        <div class="ws-chat-h" id="ws-chat-h" hidden><span class="ws-ph-l"></span><button type="button" class="ws-x" hidden>${WS_X}</button></div>
        <div class="hm-thread" id="hm-thread"><div class="hm-col" id="hm-col" role="log" aria-live="polite" aria-relevant="additions"></div></div>
        <div class="hm-dock">
          <form class="hm-bar" id="hm-form">
            <label for="hm-input" class="hm-sr">Message Rendr</label>
            <ul class="hm-chips" id="hm-chips" hidden></ul>
            <textarea id="hm-input" class="hm-input" rows="1" maxlength="4000" placeholder="Ask for anything. An image, a video, a whole ad."></textarea>
            <div class="hm-bar-row"><label class="hm-attach" title="${ATTACH}"><input type="file" class="hm-sr" multiple accept="${FILE_TYPES.join(',')}" data-bar-up>${CLIP}<span class="hm-sr">${ATTACH}</span></label><div class="hm-menu hm-brand" id="hm-brandbox" hidden><button type="button" class="hm-mbtn hm-brand-btn" id="hm-brand-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Brand">${STORE}<span class="hm-mv" id="hm-brand-v">${NO_BRAND}</span>${CHEV}</button><div class="hm-mlist up" id="hm-brand" role="listbox" aria-label="Brand" hidden></div></div><div class="hm-menu hm-brand hm-char" id="hm-charbox" hidden><button type="button" class="hm-mbtn hm-brand-btn" id="hm-char-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Character">${PERSON}<span class="hm-mv" id="hm-char-v">${PICK_CHARACTER}</span>${CHEV}</button><div class="hm-mlist up" id="hm-char" role="listbox" aria-label="Character" hidden></div></div><button type="submit" class="hm-send idle" id="hm-send" aria-label="Send">${SEND_FACE}</button></div>
          </form>
          <p class="hm-note hm-chat-cost" id="hm-chat-cost" hidden>${CHAT_COST_LINE}</p>
          <div class="hm-starters" id="hm-starters">${starters}</div>
        </div>
        </div>
        <div class="hm-work" id="hm-work" hidden><div class="ws-ph"><button type="button" class="ws-grip">${WS_GRIP}</button><span class="ws-ph-l"></span><button type="button" class="ws-x" hidden>${WS_X}</button></div><div class="hm-work-b" id="hm-work-b"></div></div>
        <div class="hm-work hm-work-2" id="hm-work-2" hidden><div class="ws-ph"><button type="button" class="ws-grip">${WS_GRIP}</button><span class="ws-ph-l"></span><button type="button" class="ws-x" hidden>${WS_X}</button></div><div class="hm-work-b" id="hm-work-b2"></div></div>
        <div class="ws-div" id="ws-div" role="separator" hidden></div>
        <div class="ws-drop" id="ws-drop" aria-hidden="true"></div>
        <div class="hm-deckwrap" id="hm-deckwrap"><nav class="hm-deck" id="hm-deck" aria-label="Your tools" hidden></nav><div class="hm-deck-tip" id="hm-deck-tip" role="tooltip" aria-hidden="true"></div></div>
      </section>
      <div class="hm-corner" id="hm-corner"></div>
    </div>`;
    const $ = (id) => this.root.querySelector(`#${id}`);
    Object.assign(this, { hm: this.root.querySelector('.hm'), col: $('hm-col'), thread: $('hm-thread'), list: $('hm-chats'), input: $('hm-input'), sendBtn: $('hm-send'), brandBox: $('hm-brandbox'), brandSel: $('hm-brand'), brandBtn: $('hm-brand-btn'), charBox: $('hm-charbox'), charSel: $('hm-char'), charBtn: $('hm-char-btn'), costLine: $('hm-chat-cost'), deck: $('hm-deck'), deckWrap: $('hm-deckwrap'), tip: $('hm-deck-tip'), chips: $('hm-chips') });
    if (this.guest) this.hm.classList.add('guest', 'rail-off');
    // The one workspace (round 6, W2): the panel the other tabs open in, inside this same column (web/workspace.js). A guest has it
    // too (round 8, B4): every feature is viewable before the trial.
    // The split screen (round 7, W9) adds the second panel, the divider, the drop zone and the chat pane's strip (web/split-layout.js).
    this.work = new Workspace({ hm: this.hm, main: this.root.querySelector('.hm-main'), panel: $('hm-work'), body: $('hm-work-b'), bar: $('hm-form'), panel2: $('hm-work-2'), divider: $('ws-div'), drop: $('ws-drop'), chatHead: $('ws-chat-h'), onLayout: () => { this.syncDeck(); this.fitDeck(); } });
    // The bar's own files (round 5, C5): the paperclip, a drop on the bar, and a click on a chip's cross.
    const form = $('hm-form');
    form.addEventListener('change', (e) => { if (e.target.matches('input[data-bar-up]')) { const files = [...e.target.files]; e.target.value = ''; this.addBarFiles(files); } });
    form.addEventListener('dragover', (e) => { e.preventDefault(); if (this.guest) return; form.classList.add('over'); });
    form.addEventListener('dragleave', (e) => { if (!form.contains(e.relatedTarget)) form.classList.remove('over'); });
    form.addEventListener('drop', (e) => { if (this.guest) { e.preventDefault(); this.openPlans(); return; } e.preventDefault(); form.classList.remove('over'); const files = [...(e.dataTransfer?.files || [])]; if (files.length) this.addBarFiles(files); });
    // A plan's Script block starts closed and keeps what the member did with it while the chat draws the row again.
    this.col.addEventListener('toggle', (e) => { const k = e.target?.dataset?.bkey; if (k) this.openBlocks[e.target.open ? 'add' : 'delete'](k); }, true);
    this.chips.addEventListener('click', (e) => { const b = e.target.closest('[data-act="chip-x"]'); if (b) this.removeBarFile(Number(b.dataset.upi)); });
    this.deck.addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) this.deckClick(b.dataset.tool); });
    // The dock's tooltip while the strip is icons only (round 8, W12, brief L4): hover and focus show it at once, a finger shows it
    // after a hold (TIP_PRESS); it goes when the pointer, the focus or the finger leaves.
    const itemOf = (e) => e.target?.closest?.('[data-tool]');
    this.deck.addEventListener('pointerover', (e) => { const b = itemOf(e); if (b && e.pointerType !== 'touch') this.tipShow(b); });
    this.deck.addEventListener('pointerout', (e) => { const b = itemOf(e); if (b && !b.contains(e.relatedTarget)) this.tipHide(); });
    this.deck.addEventListener('focusin', (e) => { const b = itemOf(e); if (b) this.tipShow(b); });
    this.deck.addEventListener('focusout', () => this.tipHide());
    this.deck.addEventListener('pointerdown', (e) => { const b = itemOf(e); if (!b || e.pointerType !== 'touch') return; clearTimeout(this.tipTimer); this.tipTimer = setTimeout(() => this.tipShow(b), TIP_PRESS); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) this.deck.addEventListener(ev, (e) => { if (e.pointerType !== 'touch') return; clearTimeout(this.tipTimer); this.tipHide(); });
    this.brandBtn.addEventListener('click', (e) => { e.stopPropagation(); this.toggleMenu(this.brandBtn); });
    this.brandSel.addEventListener('click', (e) => { const o = e.target.closest('[data-brand]'); if (!o) return; this.closeMenus(); this.brandBtn.focus(); this.pickBrand(o.dataset.brand); this.drawBrands(); });
    this.charBtn.addEventListener('click', (e) => { e.stopPropagation(); this.toggleMenu(this.charBtn); });
    this.charSel.addEventListener('click', (e) => { const o = e.target.closest('[data-char]'); if (!o) return; this.closeMenus(); this.charBtn.focus(); this.pickCharacter(o.dataset.char); });
    // The cost line is for an in-house member only; the mode lands with /api/me, which may answer after the tab is drawn.
    window.addEventListener('billing-mode', () => this.drawCostLine());
    $('hm-new').addEventListener('click', () => this.newChat());
    $('hm-top-new').addEventListener('click', () => this.newChat());
    $('hm-rail-x').addEventListener('click', () => this.railShown(false));
    $('hm-rail-open').addEventListener('click', () => this.railShown(true));
    $('hm-scrim').addEventListener('click', () => this.railShown(false));
    $('hm-know-h').addEventListener('click', () => this.knowOpen($('hm-know-body').hidden));
    $('hm-starters').addEventListener('click', (e) => { const b = e.target.closest('[data-start]'); if (!b || this.busy) return; this.input.value = b.textContent.trim(); this.sendText(); });
    $('hm-form').addEventListener('submit', (e) => { e.preventDefault(); this.sendText(); });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.sendText({ key: true }); } });
    this.input.addEventListener('input', () => { this.grow(); this.drawSend(); });
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    this.list.addEventListener('click', (e) => this.onRail(e));
    this.list.addEventListener('dblclick', (e) => { const c = e.target.closest('[data-chat]'); if (c) this.startRename(c.dataset.chat); });
    this.list.addEventListener('submit', (e) => { e.preventDefault(); this.finishRename(e.target.closest('[data-rename]'), true); });
    this.list.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.matches('.hm-ren-in')) { e.preventDefault(); e.stopPropagation(); this.finishRename(e.target.closest('[data-rename]'), false); } });
    this.list.addEventListener('focusout', (e) => { if (e.target.matches('.hm-ren-in')) this.finishRename(e.target.closest('[data-rename]'), true); });
    this.know = $('hm-know-body');
    this.know.addEventListener('click', (e) => this.onRule(e));
    this.know.addEventListener('submit', (e) => { e.preventDefault(); this.saveRule(e.target.closest('[data-rule]')); });
    this.know.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.matches('.hm-rule-in')) { e.preventDefault(); e.stopPropagation(); this.editingRule = null; this.drawRules(); } });
    this.col.addEventListener('click', (e) => this.onClick(e));
    this.col.addEventListener('change', (e) => this.onChange(e));
    // Enter in a typed row sends the card as Continue would; typing in one turns Continue on. The rule row of a "Save this as
    // a rule?" card is its own: Enter saves, and an emptied row turns Save off until words are back.
    this.col.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (e.target.matches('[data-rule-text]')) { if (e.shiftKey || e.isComposing) return; e.preventDefault(); e.target.closest('[data-card]')?.querySelector('[data-act="rule-save"]')?.click(); return; }
      if (e.target.matches('.hm-field')) { e.preventDefault(); this.continueCard(e.target.closest('[data-card]')); }
    });
    this.col.addEventListener('input', (e) => {
      if (e.target.matches('[data-rule-text]')) { const save = e.target.closest('[data-card]')?.querySelector('[data-act="rule-save"]'); if (save) save.disabled = !e.target.value.trim(); return; }
      if (e.target.matches('.hm-field')) this.drawContinue(e.target.closest('[data-card]'));
    });
    // Files dropped on an intake card, or pasted on it or in the bar while one waits, go up as Choose files would (6.1).
    this.col.addEventListener('dragover', (e) => { const z = e.target.closest?.('[data-intake]'); if (!z) return; e.preventDefault(); z.classList.add('over'); });
    this.col.addEventListener('dragleave', (e) => { const z = e.target.closest?.('[data-intake]'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('over'); });
    this.col.addEventListener('drop', (e) => this.onDrop(e));
    this.col.addEventListener('paste', (e) => this.onPaste(e));
    this.input.addEventListener('paste', (e) => this.onPaste(e));
    // The bar's one pulse on first focus (4.1); the pulse after a question card is in syncBar.
    this.input.addEventListener('focus', () => { if (this.pulsed === null) { this.pulsed = 'focus'; this.pulse(); } });
    // A finished clip plays, muted, while the pointer or the keyboard is on it.
    const clip = (e, on) => {
      const t = e.target.closest?.('.hm-tile');
      if (!t || (!on && t.contains(e.relatedTarget))) return;
      const v = t.querySelector('video.hm-clip');
      if (!v) return;
      if (on) v.play?.()?.catch?.(() => {}); else v.pause?.();
    };
    this.col.addEventListener('mouseover', (e) => clip(e, true));
    this.col.addEventListener('mouseout', (e) => clip(e, false));
    this.col.addEventListener('focusin', (e) => clip(e, true));
    this.col.addEventListener('focusout', (e) => clip(e, false));
    this.empty();
    this.drawBrands();
  }

  // The tab opens: the saved chats are read each time, so a chat made in another window shows. A refusal of the whole
  // chat (an account on its own keys) is said where the chat would be.
  async show() {
    this.shown = true;
    this.work?.close();       // a feature was open in the workspace: the chat comes back (round 6, W2)
    // A guest has no chats, brands or rules to read (4.12, round 8 B4): the dock, their one answer and the sign up card are the page.
    if (this.guest) { this.frame(); this.syncDeck(); this.carryGuest(); return; }
    this.railRead = true;     // the chats are read here; showTool reads them only when Home was never shown
    this.loadBrands();
    this.loadCharacters();
    this.drawCostLine();
    this.loadRules();
    this.frame();
    this.syncDeck();
    try { this.chats = (await api('GET', '/api/home-chat')).chats || []; this.renderRail(); this.watchList(); } catch (e) {
      if (e.data?.error === 'home_chat_own_keys' || e.code === 'home_chat_own_keys') this.block(e.data?.message || e.message);
      else if (!this.chats.length) this.say(e.message || FAILED);
    }
    this.carryGuest();
  }

  // The message a visitor typed on the front page before they signed up (4.12, round 9 R6 b): once they are a member and setup
  // has closed, it is put back in the Home box (the newest words first: the draft they typed after the free answer, else the
  // message itself), never sent on its own, then forgotten. While setup is open over the page it stays in this browser, so
  // setup's last step opens Home with it in the box. For the guest themself (the landing box sends them here with the message
  // stored) it is sent as their one free message; back on the page later (a reload, the tab opened again) the answer is drawn
  // from this browser, never asked for twice.
  carryGuest() {
    const text = stored(GUEST_MSG_KEY);
    const draft = stored(GUEST_DRAFT_KEY);
    if (this.guest) {
      if (!text || this.guestSent || this.busy || !this.input) return;
      const saved = stored(GUEST_REPLY_KEY);
      if (saved) {
        this.guestSent = true;
        this.append(words('hm-me', text));
        this.append(reply(saved));
        this.signupCard();
        if (draft) { this.input.value = draft; this.grow(); }
        return;
      }
      this.input.value = text;
      this.sendText();
      return;
    }
    if (!text && !draft) return;
    if (this.setupOpen()) return;
    forget(GUEST_MSG_KEY); forget(GUEST_REPLY_KEY); forget(GUEST_DRAFT_KEY);
    if (this.chatId || this.busy || this.blocked || !this.input) return;
    this.input.value = draft || text;
    this.grow();
  }

  // While any chat is working (a turn runs on the server), the list is read every few seconds, so the rail's marks follow the
  // turns wherever they run; it stops when none is.
  watchList() {
    const working = this.chats.some((c) => c.state === 'working');
    if (!working) { if (this.listPoll) { clearInterval(this.listPoll); this.listPoll = null; } return; }
    if (!this.listPoll) this.listPoll = setInterval(() => this.refreshList(), LIST_MS);
  }

  async refreshList() {
    if (this.root.hidden || document.hidden || this.blocked) return;
    let chats;
    try { chats = (await api('GET', '/api/home-chat')).chats || []; } catch { return; }
    // The chat open on this page is being read here: its answer is never unseen, and while this page follows its turn it is working.
    this.chats = chats.map((c) => (c.id !== this.chatId ? c : { ...c, state: this.running?.chatId === c.id || c.state === 'working' ? 'working' : 'idle' }));
    this.renderRail();
    this.watchList();
  }

  // ---- The rail: beside the chat on a wide screen (it can be hidden), a drawer on a narrower one ----

  narrow() { return !!window.matchMedia?.(NARROW).matches; }

  // The toggle (and the one way the rail opens, brief L7): the two top-left buttons and the rail's own x. It opens on plain Home
  // alone, never in a split (the toggle is hidden there and a request is refused). Nothing is remembered between loads. `focus`
  // moves the keyboard focus to the matching button; a close that is a side effect (a tool clicked in the dock) leaves focus alone.
  railShown(on, { focus = true } = {}) {
    if (!this.hm) return;
    if (on && this.hm.classList.contains('is-split')) return;
    if (this.narrow()) {
      this.hm.classList.toggle('drawer', on);
      if (!focus) return;
      if (on) this.root.querySelector('#hm-new')?.focus();
      else this.root.querySelector('#hm-rail-open')?.focus();
      return;
    }
    this.hm.classList.toggle('rail-off', !on);
    if (focus) this.root.querySelector(on ? '#hm-rail-x' : '#hm-rail-open')?.focus();
    this.fitDeck();
  }

  // Escape closes an open menu first, then the drawer.
  onKey(e) {
    const opt = e.target.closest?.('.hm-mopt');
    if (opt && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      const all = [...opt.parentElement.querySelectorAll('.hm-mopt')];
      const i = all.indexOf(opt);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : Math.min(all.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
      all[next]?.focus();
      return;
    }
    if (e.key === 'ArrowDown' && e.target.matches?.('.hm-mbtn') && e.target.getAttribute('aria-expanded') !== 'true') { e.preventDefault(); this.toggleMenu(e.target); return; }
    if (e.key !== 'Escape') return;
    const open = this.root.querySelector('.hm-mlist:not([hidden])');
    if (open) { e.preventDefault(); const btn = open.parentElement.querySelector('.hm-mbtn'); this.closeMenus(); btn?.focus(); return; }
    if (this.hm?.classList.contains('drawer')) { e.preventDefault(); this.railShown(false); }
  }

  // ---- Menus: the maker card's chips and the brand chip ----

  toggleMenu(btn) {
    const list = btn.parentElement.querySelector('.hm-mlist');
    if (!list) return;
    const opening = list.hidden;
    this.closeMenus();
    if (!opening) return;
    list.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    // A card's menu opens downward unless the thread has no room under it, then upward.
    if (!list.classList.contains('up') || list.classList.contains('flip')) {
      list.classList.remove('flip');
      const box = this.thread?.getBoundingClientRect?.();
      const r = list.getBoundingClientRect?.();
      if (box && r && r.height && r.bottom > box.bottom - 8 && r.top - r.height - btn.offsetHeight > box.top) list.classList.add('up', 'flip');
    }
    (list.querySelector('.hm-mopt.on') || list.querySelector('.hm-mopt'))?.focus();
  }

  closeMenus() {
    if (!this.root) return;
    for (const l of this.root.querySelectorAll('.hm-mlist:not([hidden])')) {
      l.hidden = true;
      if (l.classList.contains('flip')) l.classList.remove('up', 'flip');
      l.parentElement.querySelector('.hm-mbtn')?.setAttribute('aria-expanded', 'false');
    }
  }

  // ---- The brand the chat works on ----

  // The member's brands, read each time the tab opens. With one brand it is picked for them; with none the picker is hidden.
  async loadBrands() {
    try { this.brands = ((await api('GET', '/api/brands')).items || []).map((b) => ({ id: b.id, name: b.name })); } catch { return; }
    if (!this.brandId && this.brands.length === 1) { this.brandId = this.brands[0].id; if (this.chatId) this.saveBrand(); }
    this.drawBrands();
  }

  drawBrands() {
    if (!this.brandBox) return;
    this.brandBox.hidden = !this.brands.length;
    const on = this.brands.find((b) => b.id === this.brandId);
    const v = this.root.querySelector('#hm-brand-v');
    v.textContent = on ? on.name : NO_BRAND;
    if (on) v.setAttribute('translate', 'no'); else v.removeAttribute('translate');
    this.brandBtn.classList.toggle('set', !!on);
    const opt = (id, label, sel, keep) => `<button type="button" role="option" class="hm-mopt${sel ? ' on' : ''}" data-brand="${esc(id)}" aria-selected="${sel}"${keep ? ' translate="no"' : ''}><span>${esc(label)}</span>${sel ? CHECK : ''}</button>`;
    this.brandSel.innerHTML = this.brands.map((b) => opt(b.id, b.name, b.id === this.brandId, true)).join('') + (this.brands.length > 1 ? opt('', 'No brand', !on, false) : '');
  }

  async saveBrand() {
    if (!this.chatId) return;
    try { await api('PATCH', `/api/home-chat/${this.chatId}`, { brand_id: this.brandId }); } catch { /* the next message carries on without it */ }
  }

  async pickBrand(id) {
    const was = this.brandId;
    this.brandId = id || null;
    this.drawBrands();
    if (!this.chatId) return;
    try { await api('PATCH', `/api/home-chat/${this.chatId}`, { brand_id: this.brandId }); } catch (e) {
      this.brandId = was;
      this.drawBrands();
      this.say(e.message || FAILED);
    }
  }

  // ---- The character the message goes with (round 8, M8) ----

  // The member's saved people, read each time the tab opens. With none the menu is hidden. Nothing is picked by default.
  async loadCharacters() {
    try { this.characters = ((await api('GET', '/api/characters')).items || []).map((c) => ({ id: c.id, name: c.name, pic: c.preview_url || null })); } catch { return; }
    this.drawCharacters();
  }

  drawCharacters() {
    if (!this.charBox) return;
    this.charBox.hidden = !this.characters.length;
    // A pick the list no longer holds (the person was deleted in the Dashboard) is dropped, so the next message does not
    // carry a person the server would refuse (round 8, B2 skeptic).
    if (this.characterId && !this.characters.some((c) => c.id === this.characterId)) this.characterId = null;
    const on = this.characters.find((c) => c.id === this.characterId);
    const v = this.root.querySelector('#hm-char-v');
    // The picture of the pick sits where the person icon sits; with no pick the icon stays (Christian, round 13: a little pfp, not just the name).
    this.charBtn.firstElementChild.outerHTML = on ? this.charPic(on) : PERSON;
    this.charPics();
    v.textContent = on ? on.name : PICK_CHARACTER;
    if (on) v.setAttribute('translate', 'no'); else v.removeAttribute('translate');
    this.charBtn.classList.toggle('set', !!on);
    const opt = (id, label, sel, keep, pic) => `<button type="button" role="option" class="hm-mopt${sel ? ' on' : ''}" data-char="${esc(id)}" aria-selected="${sel}"${keep ? ' translate="no"' : ''}><span class="hm-ol">${pic || ''}<span class="hm-on">${esc(label)}</span></span>${sel ? CHECK : ''}</button>`;
    this.charSel.innerHTML = opt('', NO_CHARACTER, !on, false) + this.characters.map((c) => opt(c.id, c.name, c.id === this.characterId, true, this.charPic(c))).join('');
    this.charPics();
  }

  // A character's small round picture: its saved picture, or a neutral circle with the first letter of the name (drawn by CSS from data-i, so the name text stays alone).
  charPic(c) {
    const i = esc(Array.from(String(c.name || '').trim())[0] || '').toUpperCase();
    return `<span class="hm-av" data-i="${i}" aria-hidden="true" translate="no">${c.pic ? `<img src="${esc(c.pic)}" alt="" loading="lazy" decoding="async">` : ''}</span>`;
  }

  // A picture that fails to load (an old link) is dropped, and the letter shows.
  charPics() {
    this.charBox.querySelectorAll('.hm-av img').forEach((im) => im.addEventListener('error', () => im.remove(), { once: true }));
  }

  // The pick is not saved on the chat: it rides with the next message (character_id) and the turn keeps it from there.
  pickCharacter(id) {
    this.characterId = id || null;
    this.drawCharacters();
  }

  // The newest message of an opened chat that carried a character pick (null when the member picked No character).
  characterIn(messages) {
    const row = [...(messages || [])].reverse().find((m) => m.role === 'user' && m.content && Object.hasOwn(m.content, 'character'));
    return row ? row.content.character?.id || null : null;
  }

  // The cost line under the box (round 8, M4): drawn for an in-house member, never for one on their own keys.
  drawCostLine() {
    if (this.costLine) this.costLine.hidden = billingMode() !== 'in_house';
  }

  block(message) {
    this.blocked = true;
    this.root.innerHTML = '<div class="hm hm-blocked"><p class="hm-blocked-msg" role="status" translate="no"></p></div>';
    this.root.querySelector('.hm-blocked-msg').textContent = message;
  }

  // The empty chat: a greeting, the chat bar and four starters, together in the middle of the page (the .is-empty class).
  empty() {
    this.col.innerHTML = '<h1 class="hm-hello" id="hm-hello">What do you want to make today?</h1>';
    // The free first ads in the first card (round 9 R6, c): the button reopens setup on Brand (app.js cs:setup).
    if (!this.guest && this.freeAds()) this.col.insertAdjacentHTML('beforeend', `<div class="hm-card hm-guest-card hm-free-ads"><p class="hm-eyebrow">${FREE_ADS_EYEBROW}</p><h2 class="hm-guest-h">${FREE_ADS_TITLE}</h2><p class="hm-note">${FREE_ADS_TEXT}</p><div><button type="button" class="hm-btn primary" data-act="free-ads">${FREE_ADS_CTA}</button></div></div>`);
    this.hm?.classList.add('is-empty');
  }

  // The rail is drawn as a keyed diff by chat id: a row whose markup did not change is left as it is (its focus, its hover, a
  // rename field being typed in), one that changed is drawn again in place, and rows are added, moved or removed around
  // them. The list is read again every few seconds while a chat works, so a rebuild would pull the page from under the member.
  // The "What Rendr knows about you" box sits outside the list and is never touched here.
  renderRail() {
    const want = [];
    for (const g of groupChats(this.chats)) {
      want.push([`g:${g.key}`, groupHead(g)]);
      for (const c of g.chats) want.push([c.id, this.railRow(c)]);
    }
    const have = new Map([...this.list.children].map((el) => [el.dataset.key, el]));
    let at = null;
    for (const [key, html] of want) {
      let el = have.get(key);
      if (!el || this.railHtml.get(key) !== html) {
        const t = document.createElement('template');
        t.innerHTML = html;
        const fresh = t.content.firstElementChild;
        fresh.dataset.key = key;
        if (el) el.replaceWith(fresh); else this.list.insertBefore(fresh, at ? at.nextSibling : this.list.firstChild);
        el = fresh;
        this.railHtml.set(key, html);
      }
      if (el.previousSibling !== at) this.list.insertBefore(el, at ? at.nextSibling : this.list.firstChild);
      have.delete(key);
      at = el;
    }
    for (const [key, el] of have) { el.remove(); this.railHtml.delete(key); }
  }

  // One chat in the rail: its title, a mark for where it stands (a breathing dot while its turn works, a check when an answer
  // waits unread, a still dot when it waits on the member, nothing when idle), and a pencil and a bin that show on hover; the
  // bin asks before it deletes.
  // The row is `.hm-crow` (E5): until 12-09 it shared `.hm-row` with the question cards' option rows, so the cards' 50px white
  // boxes dressed every chat in the rail (the "text boxes too big and close together" he saw). The open chat is the one row
  // with `on`, and its title carries aria-current.
  railRow(c) {
    const on = c.id === this.chatId;
    if (c.id === this.asking) return `<div class="hm-crow hm-asking" role="group" aria-label="Delete this chat?"><span class="hm-ask">Delete this chat?</span><button type="button" class="hm-yes" data-yes="${esc(c.id)}">Delete</button><button type="button" class="hm-keep" data-keep>Keep</button></div>`;
    if (c.id === this.renaming) return `<form class="hm-crow hm-renaming" data-rename="${esc(c.id)}"><input type="text" class="hm-field hm-ren-in" maxlength="80" value="${esc(c.title || '')}" aria-label="Rename this chat" autocomplete="off" translate="no"></form>`;
    return `<div class="hm-crow${on ? ' on' : ''}"><button type="button" class="hm-chat${on ? ' on' : ''}" data-chat="${esc(c.id)}"${on ? ' aria-current="true"' : ''} translate="no"><span class="hm-chat-t">${esc(c.title || '')}</span></button>${markHtml(c.state)}`
      + `<button type="button" class="hm-ren" data-ren="${esc(c.id)}" aria-label="Rename this chat">${PENCIL}</button>`
      + `<button type="button" class="hm-del" data-del="${esc(c.id)}" aria-label="Delete this chat">${BIN}</button></div>`;
  }

  onRail(e) {
    const chat = e.target.closest('[data-chat]');
    if (chat) { this.openChat(chat.dataset.chat); return; }
    const ren = e.target.closest('[data-ren]');
    if (ren) { this.startRename(ren.dataset.ren); return; }
    const del = e.target.closest('[data-del]');
    if (del) { this.asking = del.dataset.del; this.renderRail(); this.list.querySelector('[data-keep]')?.focus(); return; }
    if (e.target.closest('[data-keep]')) { this.asking = null; this.renderRail(); return; }
    const yes = e.target.closest('[data-yes]');
    if (yes) this.deleteChat(yes.dataset.yes);
  }

  // Renaming a chat in the rail: the title becomes a field. Enter or leaving the field saves, Escape leaves the title as it was.
  startRename(id) {
    if (this.asking || !this.chats.some((c) => c.id === id)) return;
    this.renaming = id;
    this.renderRail();
    const f = this.list.querySelector('.hm-ren-in');
    f?.focus();
    f?.select();
  }

  async finishRename(form, save) {
    const id = form?.dataset.rename;
    if (!id || this.renaming !== id) return;
    this.renaming = null;
    const chat = this.chats.find((c) => c.id === id);
    const title = form.querySelector('.hm-ren-in').value.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!save || !chat || !title || title === chat.title) { this.renderRail(); return; }
    const was = chat.title;
    chat.title = title;
    this.renderRail();
    try { await api('PATCH', `/api/home-chat/${id}`, { title }); } catch (e) {
      chat.title = was;
      this.renderRail();
      this.say(e.message || FAILED);
    }
  }

  // ---- What Rendr knows about you: the rules the member said yes to saving ----

  // Read each time the tab opens and after a rule is saved from a card. The box shows only when there is a rule, folded
  // to its one line until the member opens it (the rail stays about the chats).
  async loadRules() {
    try { this.rules = (await api('GET', '/api/home-chat/rules')).rules || []; } catch { return; }
    this.drawRules();
  }

  // The box folds by default (4.7); only the member's own click on its line is remembered. A save from a card opens it for
  // them to see the rule land, and leaves their choice as it was.
  knowOpen(on, remember = true) {
    const body = this.root.querySelector('#hm-know-body');
    const head = this.root.querySelector('#hm-know-h');
    if (!body || !head) return;
    body.hidden = !on;
    head.setAttribute('aria-expanded', String(on));
    this.root.querySelector('#hm-know')?.classList.toggle('open', on);
    if (remember) store(KNOW_KEY, on ? 'open' : 'shut');
  }

  drawRules() {
    const box = this.root.querySelector('#hm-know');
    if (!box || !this.know) return;
    box.hidden = !this.rules.length;
    if (!box.dataset.ready) { box.dataset.ready = '1'; this.knowOpen(stored(KNOW_KEY) === 'open', false); }
    const n = this.root.querySelector('#hm-know-n');
    if (n) n.textContent = this.rules.length ? String(this.rules.length) : '';
    this.know.innerHTML = this.rules.map((r) => ruleRowHtml(r, r.id === this.editingRule, r.id === this.askingRule)).join('');
    this.know.querySelector('.hm-rule-in')?.focus();
  }

  onRule(e) {
    const b = e.target.closest('[data-rule-act]');
    const row = e.target.closest('[data-rule]');
    if (!b || !row) return;
    const act = b.dataset.ruleAct;
    if (act === 'edit') { this.editingRule = row.dataset.rule; this.drawRules(); } else if (act === 'cancel') { this.editingRule = null; this.drawRules(); } else if (act === 'del') { this.askingRule = row.dataset.rule; this.drawRules(); this.know.querySelector('[data-rule-act="keep"]')?.focus(); } else if (act === 'keep') { this.askingRule = null; this.drawRules(); } else if (act === 'yes') this.deleteRule(row.dataset.rule);
  }

  async saveRule(form) {
    const id = form?.dataset.rule;
    const text = form?.querySelector('.hm-rule-in').value.replace(/\s+/g, ' ').trim();
    const rule = this.rules.find((r) => r.id === id);
    if (!rule || !text) return;
    if (text !== rule.text) {
      try { rule.text = (await api('PATCH', `/api/home-chat/rules/${id}`, { text })).rule?.text || text; } catch (e) { this.say(e.message || FAILED); return; }
    }
    this.editingRule = null;
    this.drawRules();
  }

  async deleteRule(id) {
    this.askingRule = null;
    try { await api('DELETE', `/api/home-chat/rules/${id}`); } catch (e) { this.say(e.message || FAILED); this.drawRules(); return; }
    this.rules = this.rules.filter((r) => r.id !== id);
    this.editingRule = null;
    this.drawRules();
  }

  // Save or Not now on a "Save this as a rule?" card. No chat turn: the server closes the card, and a saved rule joins the box
  // at once (its words from the card, until the server's list lands), which opens so the member sees it there.
  // The member's Confirm on a consent card (5.8): the consent goes to the Realistic UGC ad through the chat's own route, as
  // the tab's Confirm would, and the card closes as confirmed. The box itself is never ticked by the page.
  async consentClick(card, button) {
    if (!this.chatId || !card) return;
    if (!card.querySelector('input[data-consent]')?.checked) return;
    button.disabled = true;
    try {
      const out = (await api('POST', `/api/home-chat/${this.chatId}/cards/${encodeURIComponent(card.dataset.card)}/consent`, { confirmed: true })).card;
      if (out) this.putCard(out);
    } catch (e) {
      button.disabled = false;
      this.say(e.message || FAILED);
    }
  }

  // Save sends the rule as the member left it in the row (their own words win over the offered ones); Not now sends nothing.
  async ruleClick(card, action, button) {
    if (!this.chatId || !card) return;
    const text = action === 'save' ? (card.querySelector('[data-rule-text]')?.value ?? '').replace(/\s+/g, ' ').trim() : '';
    if (action === 'save' && !text) return;
    button.disabled = true;
    try {
      const out = (await api('POST', `/api/home-chat/${this.chatId}/cards/${encodeURIComponent(card.dataset.card)}/rule`, { action, ...(text ? { text } : {}) })).card;
      if (out) this.putCard(out);
      if (out?.state === 'saved') {
        if (out.text && !this.rules.some((r) => r.text === out.text)) { this.rules = [...this.rules, { id: `new:${out.card_id}`, text: out.text, pending: true }]; this.drawRules(); }
        this.knowOpen(true, false);
        this.loadRules();
      }
    } catch (e) {
      button.disabled = false;
      this.say(e.message || FAILED);
    }
  }

  // Deletes a saved chat once the member has said yes. The chat that is open goes back to the empty greeting.
  async deleteChat(id) {
    if (this.busy && id === this.chatId) return;
    try { await api('DELETE', `/api/home-chat/${id}`); } catch (e) {
      this.asking = null;
      this.renderRail();
      this.say(e.message || FAILED);
      return;
    }
    this.asking = null;
    this.chats = this.chats.filter((c) => c.id !== id);
    if (id === this.chatId) this.reset();
    else this.renderRail();
  }

  // A new chat, or another saved one, while a turn is running: the turn goes on where it is (it runs on the server and its
  // rows wait in the chat; the rail says when it is done), and this page stops following it. Only Stop stops a turn. A Make
  // click on its way still blocks.
  async leave() {
    if (this.running) this.detach();
    return !this.busy;
  }

  // Stops following the running turn without stopping it.
  detach() {
    const run = this.running;
    if (!run) return;
    run.detached = true;
    run.wake?.();
    this.running = null;
    this.setBusy(false);
    // The chat left behind is still working: the list is read while it is, so the rail says when its answer lands.
    this.watchList();
  }

  async newChat() {
    if (!(await this.leave())) return;
    this.goHome();
    this.reset();
    this.hm?.classList.remove('drawer');
    this.input.focus();
  }

  // Back to an empty chat with nothing picked or being waited on.
  reset() {
    this.stopPoll();
    this.chatId = null;
    this.seq = 0;
    this.tiles.clear(); this.cards.clear(); this.data.clear(); this.picks.clear(); this.answers.clear(); this.reopened.clear(); this.uploads.clear(); this.stepIds.clear(); this.steps.clear(); this.stepRows.clear(); this.stepEnded.clear(); this.tileSeen.clear(); this.timedOut.clear(); this.stepWatch = null; this.afterStep = null; this.liveAt = null; this.win = null; this.flow = null; this.planId = null; this.reuse = {}; this.voiceDone = false; this.stopClock(); this.syncBar();
    this.stepAt.clear(); this.clearBarFiles(); this.col.style.paddingBottom = ''; this.pinned = null; this.pinNext = false; this.pinCard = null;
    this.brandId = this.brands.length === 1 ? this.brands[0].id : null;
    this.drawBrands();
    this.characterId = null;
    this.drawCharacters();
    this.empty();
    this.renderRail();
  }

  async openChat(id) {
    if (id === this.chatId || !(await this.leave())) return;
    this.goHome();
    let view;
    try { view = await api('GET', `/api/home-chat/${id}`); } catch (e) { this.say(e.message || FAILED); return; }
    this.stopPoll();
    this.chatId = id;
    this.seq = 0;
    this.hm?.classList.remove('drawer');
    this.tiles.clear(); this.cards.clear(); this.data.clear(); this.picks.clear(); this.answers.clear(); this.reopened.clear(); this.uploads.clear(); this.stepIds.clear(); this.steps.clear(); this.stepRows.clear(); this.stepEnded.clear(); this.tileSeen.clear(); this.timedOut.clear(); this.stepWatch = null; this.afterStep = null; this.liveAt = null; this.win = null; this.flow = view.chat?.playbook_id || null; this.stopClock(); this.syncBar();
    this.stepAt.clear(); this.clearBarFiles(); this.col.style.paddingBottom = ''; this.pinned = null; this.pinNext = false; this.pinCard = null;
    this.notePlan(view.chat);
    this.col.innerHTML = '';
    // An opened chat is read from its end (round 5, C2): its old cards are not pinned to the top one after another.
    this.opening = true;
    try { for (const m of view.messages || []) this.addRow(m); } finally { this.opening = false; }
    if (!this.col.children.length) this.empty();
    this.stepWatch = this.stepStart(view.messages || []);
    this.brandId = view.chat?.brand_id || (this.brands.length === 1 ? this.brands[0].id : null);
    if (!view.chat?.brand_id && this.brandId) this.saveBrand();
    this.drawBrands();
    this.characterId = this.characterIn(view.messages);
    this.drawCharacters();
    // Opened, so read: its answer is no longer unseen here, whatever the list said.
    const row = this.chats.find((c) => c.id === id);
    if (row && row.state !== 'working') row.state = 'idle';
    this.renderRail();
    this.toEnd();
    this.watch();
    // A turn still working on this chat is followed from here: its rows land as they are written.
    if (working(view.chat)) await this.ride({ chatId: id, turnId: view.chat.turn_id, progress: view.chat.run?.progress });
  }

  // The tab comes back into view: the open chat's new rows are drawn, and a turn still working on it is followed again.
  async resume() {
    if (!this.chatId || this.running || this.busy || this.blocked) return;
    const id = this.chatId;
    let view;
    try { view = await api('GET', `/api/home-chat/${id}?after=${this.seq}`); } catch { return; }
    if (id !== this.chatId || this.running) return;
    if (this.drawRows(view.messages)) this.toEnd();
    this.refreshList();
    if (working(view.chat)) await this.ride({ chatId: id, turnId: view.chat.turn_id, progress: view.chat.run?.progress });
  }

  // ---- Drawing the thread ----

  // Draws one saved row at the end. Returns whether anything was drawn (a note or tool row draws nothing).
  addRow(m) {
    if (Number.isInteger(m.seq) && m.seq > this.seq) this.seq = m.seq;
    if (m.role === 'card') this.noteCard(m.content);
    if (m.role === 'user' && m.content?.note && m.content?.step && m.id != null) { this.stepIds.add(m.id); this.noteCard(m.content); }
    const html = renderMessage(m, this.cardCtx(m.content?.card_id));
    if (!html) return false;
    if (m.role === 'user' && m.content?.created) { this.steps.set(m.id, html); this.stepRows.set(m.id, m); }
    let el = null;
    if (m.role === 'user' && m.content?.note && m.content?.step) this.appendStep(html, m); else el = this.append(html);
    if (m.role === 'card') { this.cards.set(m.content.card_id, html); this.syncBar(); }
    // A step's last line (done or failed) ends the Started of the click that began it.
    // A swipe's saved ad (swipe-fetch.js) ends its own window only, never the Started of a plan step's card.
    if (m.role === 'user' && m.content?.note && m.content?.step && (m.content.done || m.content.failed) && m.content.run !== 'swipe') this.endStep(m.content.done ? 'done' : 'failed');
    return true;
  }

  // The last made step card with no end yet is the one this line ends: it is drawn again with Done, or with nothing when the
  // step failed (home_chat_revamp 4.5).
  endStep(how) {
    const card = [...this.data.values()].filter((c) => c?.run?.tool === 'request_plan_step' && c.state === 'made' && !this.stepEnded.has(c.card_id)).at(-1);
    if (!card) return;
    this.stepEnded.set(card.card_id, how);
    this.putCard(card);
  }

  // ---- The working window (home_chat_revamp 4.5) ----

  // A run's lines go in one window: a plain title for the run, the Working badge at the right of its header while it runs,
  // and its lines, tiles and wait bar filling in below. The run's last line ends the window: the badge goes when the run is
  // done, and reads Did not finish when it failed (4.6). A run quiet for half an hour with no last line ends with nothing,
  // like the Started of its card. A new window opens only for the first line, a line that starts a run (`start`, written by
  // queueStepRun and queueEditRun) or a line of another run; a line of the same run after its last line ("The next step is
  // ready" for a seat member, a stalled run's late lines) joins the ended window and never reopens the Working badge.
  appendStep(html, m) {
    const c = m.content || {};
    const at = Date.parse(m.created_at || '') || Date.now();
    const run = c.run || null;
    if (!this.win || c.start || run !== this.win.run) this.openWin(run, at);
    const t = document.createElement('template');
    t.innerHTML = html;
    const el = t.content.firstElementChild;
    if (el) this.win.body.append(el);
    if (c.done || c.failed) this.endWin(c.done ? 'done' : 'failed', at);
    else if (Date.now() - at > STEP_WATCH_MS) this.endWin('old');
    if (c.done) this.foldWin(at); // a chat opened later: its windows ended as old on their first line, and still fold at the done line
    this.afterDraw();
  }

  openWin(run, at) {
    this.winN += 1;
    const el = this.append(`<section class="hm-win working" data-win="w${this.winN}" aria-busy="true"><header class="hm-win-h"><h3 class="hm-win-t">${esc(WIN_TITLES[run] || WIN_PLAIN)}</h3>`
      + `<span class="hm-win-badge" role="status"><i aria-hidden="true"></i><span>Working</span></span></header><div class="hm-win-b"></div><div class="hm-win-f">${barSlot(at, STEP_BAR_MS, stepWord(run))}</div></section>`);
    this.win = { el, body: el.querySelector('.hm-win-b'), run: run || null, ended: false, at: at || Date.now() };
    if (!this.opening) this.pin(el); // the step's window follows a click (C2, round 8 B1): it takes the top, its lines fill in under it
    this.syncDot();
    this.syncDeck();
  }

  // The run's last line ends the window. Done, its status rows fold into one line, "Done in 48 s", that opens on a click
  // (round 5, C3: "those can go away, they only need to show while they're loading"); a failed run keeps its rows in view.
  endWin(how, endedAt = Date.now()) {
    const w = this.win;
    if (!w || w.ended) return;
    w.ended = true;
    w.el.classList.remove('working');
    w.el.classList.add(how === 'failed' ? 'failed' : 'done');
    w.el.setAttribute('aria-busy', 'false');
    w.el.querySelector('.hm-win-f')?.remove();
    const badge = w.el.querySelector('.hm-win-badge');
    if (how === 'failed' && badge) badge.replaceWith(Object.assign(document.createElement('span'), { className: 'hm-win-fail', textContent: WIN_FAILED }));
    else badge?.remove();
    if (how === 'done') this.foldWin(endedAt);
    this.syncDot();
    this.syncDeck();
  }

  // The done window's rows, folded into one line that opens on a click (round 5, C3). One row alone stays as it is; a window
  // already folded is left alone. `endedAt` is the last line's own time, so a chat opened later reads the run's real length.
  foldWin(endedAt = Date.now()) {
    const w = this.win;
    if (!w?.body || w.el.classList.contains('failed') || [...w.body.children].some((c) => c.classList.contains('hm-win-fold'))) return;
    if (w.body.children.length < 2) return;
    // The plan never folds (round 8, B3, brief M7: it was folded away with the status rows, so the member saw "Done in 39 s"
    // and nothing of the plan), and neither do the finished ads (round 8, B6: a chat opened later read "Done in 2 min" and
    // nothing of the ad, its Play and Open in Video Editing with it): the rows that hold them stay in view under the fold line.
    // The finished clips stay too (round 8, row 18): the row whose grid holds a finished clip, so "Look at all four" has them under it.
    const keep = [...w.body.children].filter((c) => c.querySelector?.('.hm-plan, .hm-outs, .hm-tiles .hm-clip'));
    const rows = [...w.body.children].filter((c) => !keep.includes(c));
    if (!rows.length) return;
    const fold = document.createElement('details');
    fold.className = 'hm-win-fold';
    const sum = document.createElement('summary');
    sum.textContent = doneIn(endedAt - w.at);
    fold.append(sum, ...rows);
    w.body.prepend(fold);
    w.el.classList.remove('old');
    w.el.classList.add('done');
  }

  // ---- The dock (home_chat_revamp 4.8): Rendr's own tools under the chat bar, on Home alone ----

  // The dock's items this account sees (DECK_ITEMS, in its order and groups), each with the top bar's button for it: a tab the
  // bar hides for this account is not in the dock either, and its label is the bar's own words.
  deckGroups() {
    const nav = document.querySelector('nav.tabs');
    if (!nav) return [];
    const groups = [];
    for (const item of DECK_ITEMS) {
      const el = nav.querySelector(`.tab[data-tab="${CSS.escape(item.tool)}"]`);
      if (!el || el.hidden || el.classList.contains('tab-admin-hidden')) continue;
      let g = groups.find((x) => x.key === item.group);
      if (!g) { g = { key: item.group, tabs: [] }; groups.push(g); }
      g.tabs.push({ item, el });
    }
    return groups;
  }

  drawDeck() {
    if (!this.deck) return;
    const groups = this.deckGroups();
    const item = ({ item: it, el: t }) => {
      const tool = it.tool;
      // Every item but Settings is a drag source for the split screen (round 7, W9): dropped on an edge of the workspace it opens there.
      return `<button type="button" class="hm-deck-i" data-tool="${esc(tool)}" draggable="${tool === 'settings' ? 'false' : 'true'}">${it.icon || DECK_ICONS.other}<span class="hm-deck-l">${esc(t.querySelector('span')?.textContent.trim() || t.textContent.trim())}</span><i class="hm-deck-s" aria-hidden="true"></i><span class="hm-sr"></span></button>`;
    };
    const html = groups.map((g) => `<div class="hm-deck-g" data-group="${esc(g.key)}">${g.tabs.map(item).join('')}</div>`).join('');
    if (html !== this.deckHtml) { this.deck.innerHTML = html; this.deckHtml = html; }
    this.deck.hidden = !groups.length;
    this.syncDeck();
    this.fitDeck();
  }

  // The whole strip shows at every width (E6, "I prefer the entire bar there"): when the labelled items are wider than the
  // band the strip sits in (the space between the rail and its mirror track), the strip goes to icons only (the sheet keeps
  // each label for the screen reader and the dock's own tooltip carries it, data-tip; round 8, W12 replaced the browser's slow
  // title); the labels come back as soon as they fit. Measured again on every resize and whenever the band changes (the rail
  // shown or hidden, the size step, a split).
  fitDeck() {
    const d = this.deck;
    // The rail ends above the dock (home.css --hm-deck-h): the dock's wrapper height, written on the frame.
    if (this.hm && this.deckWrap) this.hm.style.setProperty('--hm-deck-h', `${Math.ceil(d && !d.hidden ? this.deckWrap.getBoundingClientRect().height : 0)}px`);
    if (!d || d.hidden) return;
    d.classList.remove('is-icons');
    const icons = d.scrollWidth > d.clientWidth + 1;
    d.classList.toggle('is-icons', icons);
    for (const b of d.querySelectorAll('.hm-deck-i')) { const label = b.querySelector('.hm-deck-l')?.textContent || ''; if (icons) b.dataset.tip = label; else delete b.dataset.tip; }
    if (!icons) this.tipHide();
  }

  // The tooltip (brief L4): the item's label in the dark pill above the dock's wrapper, centred on the item, icons mode only.
  tipShow(b) {
    const tip = this.tip;
    if (!tip || !this.deck?.classList.contains('is-icons')) return;
    const label = b.dataset.tip || b.querySelector('.hm-deck-l')?.textContent || '';
    if (!label) return;
    tip.textContent = label;
    const r = b.getBoundingClientRect(); const w = this.deckWrap.getBoundingClientRect();
    tip.style.left = `${Math.round(r.left + r.width / 2 - w.left)}px`;
    tip.classList.add('on');
  }
  tipHide() { this.tip?.classList.remove('on'); }

  // Which tool the dock marks: the one whose run the chat carries out (a plan step, an edit), or the flow's tool while a turn
  // runs, reads Working; the flow's tool reads Needs you while a card waits for an answer.
  syncDeck() {
    if (!this.deck) return;
    const flow = FLOW_TOOL[this.flow] || null;
    const working = (this.win && !this.win.ended ? RUN_TOOL[this.win.run] : null) || (this.running ? flow : null) || null;
    const needs = this.openQuestion() ? flow : null;
    const open = document.body.dataset.tab || 'home';
    const shown = this.work?.panes?.() || [open]; // both panes while the screen is split (round 7, W9)
    for (const b of this.deck.querySelectorAll('[data-tool]')) {
      const w = b.dataset.tool === working;
      const n = !w && b.dataset.tool === needs;
      b.classList.toggle('working', w);
      b.classList.toggle('needs', n);
      // The open tab is marked (C7), so the dock reads as the one navigation on every tab; a split marks both panes.
      b.classList.toggle('on', shown.includes(b.dataset.tool));
      if (b.dataset.tool === open) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      const say = b.querySelector('.hm-sr');
      if (say) say.textContent = w ? MARKS.working[0] : n ? MARKS.needs_answer[0] : '';
    }
  }

  // A click on a tool opens its tab through the bar's own button, or brings its working window into view when a run for
  // that tool is going on. Settings is a page like the rest (round 7, W11).
  deckClick(tool) {
    this.tipHide();
    const w = this.win;
    if (w && !w.ended && RUN_TOOL[w.run] === tool) { w.el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); return; }
    this.railShown(false, { focus: false }); // whatever opens from the dock closes the rail (brief L7), the chat included
    document.querySelector(`.tab[data-tab="${CSS.escape(tool)}"]`)?.click();
  }

  // The bar's tabs show as the account is read; the dock follows them.
  watchNav() {
    const nav = document.querySelector('nav.tabs');
    if (!nav || this.navWatch || typeof MutationObserver === 'undefined') return;
    this.navWatch = new MutationObserver(() => this.drawDeck());
    this.navWatch.observe(nav, { attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true });
  }

  // The frame runs to the bottom of the screen (E5): its height is the viewport less its own distance from the top of the
  // document (the top bar, and any banner app.js shows above it), written as --hm-top for home.css. Read again on resize
  // and whenever the page's height changes (a banner shown or closed), through one observer on the body.
  fitFrame() {
    if (!this.hm || !this.root.isConnected || this.root.hidden) return;
    const top = Math.max(0, Math.round(this.hm.getBoundingClientRect().top + (window.scrollY || 0)));
    const want = `${top}px`;
    if (this.hm.style.getPropertyValue('--hm-top') !== want) this.hm.style.setProperty('--hm-top', want);
  }
  watchFrame() {
    if (this.frameWatch) return;
    this.frameWatch = true;
    window.addEventListener('resize', () => { this.fitFrame(); this.fitDeck(); });
    document.fonts?.ready?.then(() => this.fitDeck()); // the labels are measured again once the real font is in, not the fallback's widths
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.fitFrame()).observe(document.body);
      const wrap = this.root.querySelector('#hm-deckwrap');
      if (wrap) new ResizeObserver(() => this.fitDeck()).observe(wrap); // the band narrows or widens: the rail, the size step
    }
  }

  // The round Help and Language buttons (web/support.js, web/i18n.js) sat in the page's bottom-left corner, where on Home
  // they covered the rail's last rows (E3). They move into one small pill fixed in the bottom right corner of the screen (E6:
  // on its own, never part of the dock's centred group), menus and listeners with them. Since the one workspace (round 6, W2)
  // the frame is on every tab, so they stay there. The pill is the last thing in the frame, so the keyboard reaches it after
  // the dock, and it is outside every scroll box, so the menus open unclipped.
  dockChrome() {
    const end = this.root.querySelector('#hm-corner');
    if (!end || !this.root.isConnected) return; // a tab whose page is gone must not pull the buttons into a detached tree
    for (const id of ['help', 'lang']) { const el = document.getElementById(id); if (el && el.parentElement !== end) end.append(el); }
  }

  // The frame on any tab (round 6, W2: one workspace; Christian 12-10 1:00 am, "the features kind of fluidly expand into this
  // one workspace area, not multiple different tabs"): the dock is drawn from the bar and sits under the column, the rail is
  // beside it with the chats read once, and Help and Language are in the corner pill, whether or not Home itself was shown.
  frame() {
    this.drawDeck();
    this.watchNav();
    this.dockChrome();
    this.fitFrame();
    this.watchFrame();
  }

  // Another tab is open: app.js (setTab) hands its section here, and the workspace shows it in the panel where the chat was. The
  // dock marks it (syncDeck reads the open tab off the body). The chats are read for the rail if Home has not read them yet.
  showTool(tab, section) {
    this.frame();
    this.work?.open(tab, section, document.getElementById('phead'));
    // Measured again now that the section is in the panel: app.js unhides a section (#page-library, #page-clean, #page-upscale,
    // #page-dashboard sit before #page-home in main) before handing it over, so the first fitFrame in frame() read the frame
    // pushed down by it, and nothing re-measured until a resize (round 6, W2 skeptic: the dock floated 60 to 240 px above the foot).
    this.fitFrame();
    this.syncDeck();
    if (!this.railRead && !this.shown && !this.guest) { this.railRead = true; api('GET', '/api/home-chat').then((r) => { if (!this.chats.length) { this.chats = r.chats || []; this.renderRail(); } }).catch(() => {}); }
  }

  // A chat picked in the rail, or a new one, while a feature is open: Home comes back first, through its own tab button.
  goHome() {
    const open = document.body?.dataset.tab;
    if (open && open !== 'home') document.querySelector('.tab[data-tab="home"]')?.click();
  }

  // Rows a turn wrote since the last look, in order. The member's own message was drawn when they sent it; a card already on
  // the page is drawn again in place. Returns whether anything new is on the page.
  drawRows(rows, run = null) {
    let drew = false;
    for (const m of rows || []) {
      if (Number.isInteger(m.seq) && m.seq > this.seq) this.seq = m.seq;
      if (run?.mine != null && m.role === 'user' && !m.content?.note && m.content?.text === run.mine) { run.mine = null; continue; }
      if (m.role === 'card' && m.content?.card_id && this.data.has(m.content.card_id)) { this.putCard(m.content); continue; }
      if (this.addRow(m)) drew = true;
    }
    return drew;
  }

  // What a card is drawn with beyond the account: the options picked so far and the files uploaded so far.
  cardCtx(id) {
    // `nth` is how many question cards came before this one, so the eyebrow reads "Before I start" only on the first.
    let nth = 0;
    for (const c of this.data.values()) { if (c.card_id === id) break; if (QUESTION_TYPES.includes(c.type)) nth += 1; }
    return { ...this.ctx, picked: [...(this.picks.get(id) || [])], answers: this.answers.get(id) || {}, reopened: this.reopened.has(id), nth, uploads: this.uploads.get(id) || [], firstPriced: this.firstPriced() === id, at: this.stepAt.get(id) || 0 };
  }

  // The first card of an in-house chat that shows a price (4.4): the one card that carries the R$ line.
  firstPriced() {
    if (this.ctx.mode !== 'in_house') return null;
    for (const c of this.data.values()) if (c.card_id && c.price?.text) return c.card_id;
    return null;
  }

  // When a step the chat carries out began, if it may still be running: the last step line, or the click that opened it,
  // when no line of it says it is done or failed and it began lately.
  stepStart(rows) {
    const notes = rows.filter((m) => m.role === 'user' && m.content?.note && m.content?.step);
    const last = notes.at(-1);
    if (last?.content?.done || last?.content?.failed) return null;
    const click = rows.filter((m) => m.role === 'card' && m.content?.run?.tool === 'request_plan_step' && m.content.state === 'made').at(-1);
    const at = Date.parse(last?.created_at || click?.content?.making_at || '');
    return at && Date.now() - at < STEP_WATCH_MS ? at : null;
  }

  append(html) {
    this.root.querySelector('#hm-hello')?.remove();
    this.hm?.classList.remove('is-empty');
    const t = document.createElement('template');
    t.innerHTML = html;
    const el = t.content.firstElementChild;
    if (!el) return null;
    // The status row keeps the end of the column: what lands while it shows goes in above it, so taking it away later moves
    // nothing that was pinned (C2).
    const tail = this.tail();
    const live = tail?.classList.contains('hm-live') ? tail : null;
    const dot = [...this.col.children].find((c) => c.classList.contains('hm-wdot'));
    if (live && !el.classList.contains('hm-live')) live.before(el); else if (dot) dot.before(el); else this.col.append(el);
    // The one scroll rule (round 8, B1, brief M1 and M2): the block that lands after the member answered a card by a click
    // takes the pin (pinNext, so the answered rows go up and out of view), and a block that takes the status row's place (it
    // goes in right where the row stands, or where it stood) keeps the row's pin, so nothing moves while a turn works.
    const p = this.pinned;
    const fromLive = Boolean(p && p.classList.contains('hm-live') && (p === live || !p.isConnected));
    // The working row that lands after a card was answered by a click (Christian, 2026-12-11: "add spacing between the change
    // anything button and this loading so that it is fully visible but the change anything button is not") gets room above
    // it the height of the top fade (hm-pintop, see pin), and a block that takes its place keeps that room, so nothing moves.
    if (!this.opening && this.pinNext === 'card' && el.classList.contains('hm-live')) el.classList.add('hm-pintop');
    if (!this.opening && fromLive && p.classList.contains('hm-pintop')) el.classList.add('hm-pintop');
    if (!this.opening && (this.pinNext || fromLive)) this.pin(el);
    this.afterDraw();
    return el;
  }

  // After anything is drawn: every empty bar slot gets its wait bar, the clock runs while any tile is pending, and the room
  // under the pinned block is fitted to what landed.
  afterDraw() {
    this.fillBars();
    this.wireAudio();
    this.syncClock();
    this.dressStyles();
    this.fitRoom();
    this.syncDot();
  }

  // The style posters (round 7, W4): every style grid a card drew is dressed as the Plan tab's posters once it is on the page
  // (web/style-cards.js: the clip on hover, Watch, Use this style; reduced motion plays nothing by itself). A grid already
  // dressed is left alone.
  dressStyles() {
    for (const grid of this.col.querySelectorAll('.hm-styles:not(.posters)')) enhanceStyleGrid(grid, { onUse: (id) => this.useStyle(grid, id) });
  }

  // Use this style, from a poster's lightbox: the same as a click on that poster, so the question is answered the way its row
  // answers it (at once, or picked for Continue; on a show_options card it is picked and, when one pick is the whole answer, sent).
  useStyle(grid, id) {
    const b = grid.querySelector(`.style-card[data-style="${CSS.escape(id)}"]`);
    const card = b && this.cardOf(b);
    if (!b || !card || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'answer') this.picked(card.dataset.card, { answer: b.dataset.value });
    else if (act === 'step-row') this.stepAnswer(card, b.dataset.item, b.dataset.value);
    else if (act === 'pick-row') this.pickRow(card, b);
    else if (act === 'toggle') this.toggle(card, b, true);
  }

  // The audio player on a song or voiceover tile (round 5, A7): the time reads the length until it plays, then the position;
  // the track fills as it plays; one plays at a time. Wired once per element, so a tile drawn again starts clean.
  wireAudio() {
    for (const a of this.col.querySelectorAll('.hm-audio audio:not([data-wired])')) {
      a.dataset.wired = '1';
      const box = a.closest('.hm-audio');
      const time = box.querySelector('.hm-atime'); const fill = box.querySelector('.hm-afill'); const btn = box.querySelector('.hm-aplay');
      const show = () => {
        const d = Number.isFinite(a.duration) ? a.duration : 0;
        const atStart = a.paused && !a.currentTime;
        if (d) time.textContent = clock(Math.round(atStart ? d : a.currentTime));
        fill.style.transform = `scaleX(${d ? (a.currentTime / d).toFixed(3) : 0})`;
      };
      a.addEventListener('loadedmetadata', show);
      a.addEventListener('timeupdate', show);
      a.addEventListener('play', () => { box.classList.add('playing'); btn.setAttribute('aria-label', 'Pause'); });
      a.addEventListener('pause', () => { box.classList.remove('playing'); btn.setAttribute('aria-label', 'Play'); show(); });
      a.addEventListener('ended', () => { a.currentTime = 0; show(); });
      if (a.readyState >= 1) show();
    }
  }

  toggleAudio(b) {
    const a = b.closest('.hm-audio')?.querySelector('audio');
    if (!a) return;
    if (!a.paused) { a.pause(); return; }
    for (const o of this.col.querySelectorAll('.hm-audio audio')) if (o !== a && !o.paused) o.pause();
    a.play()?.catch?.(() => {});
  }

  // A voice's sample on the voice card (round 8, B3): the audio sits in its play button; one sample plays at a time.
  playSample(b) {
    const a = b.querySelector('audio');
    if (!a) return;
    if (!a.paused) { a.pause(); b.classList.remove('playing'); return; }
    for (const o of this.col.querySelectorAll('.hm-vplay audio, .hm-audio audio')) if (o !== a && !o.paused) { o.pause(); o.closest('.hm-vplay')?.classList.remove('playing'); }
    b.classList.add('playing');
    a.onended = () => b.classList.remove('playing');
    a.onpause = () => b.classList.remove('playing');
    a.play()?.catch?.(() => b.classList.remove('playing'));
  }

  seekAudio(b, e) {
    const a = b.closest('.hm-audio')?.querySelector('audio');
    if (!a || !Number.isFinite(a.duration) || !a.duration) return;
    const r = b.getBoundingClientRect();
    const x = r.width ? (e.clientX - r.left) / r.width : 0;
    const share = document.dir === 'rtl' ? 1 - x : x;
    a.currentTime = Math.max(0, Math.min(1, share)) * a.duration;
  }

  // Use this one on a take of a plan's voice or song (round 5, A7): the plan takes it for its label (use_clip_in_plan), so the
  // next step uses that take. The plan's picks come back and every tile is drawn again, so the one picked reads Picked.
  // Picked clicked again unpicks (round 8, B3, brief M9): the server takes the pick off the label (task_id null).
  async useTake(taskId, key, b) {
    if (!this.chatId || !taskId || !key) return;
    const unpick = b.classList.contains('on');
    b.disabled = true;
    try {
      const out = await api('POST', `/api/home-chat/${this.chatId}/use-clip`, { task_id: unpick ? null : taskId, key });
      if (out?.reuse && typeof out.reuse === 'object') this.reuse = out.reuse;
      else { this.reuse = { ...this.reuse }; if (unpick) delete this.reuse[key]; else this.reuse[key] = taskId; }
      this.redrawTiles();
    } catch (e) {
      b.disabled = false;
      this.say(e.message);
    }
  }

  // The voice card (round 8, B3): a row click picks that voice for its speaker (Rendr's pick is already chosen); Continue sends every pick. The answer closes the card and brings the spend card for what comes next, with no AI turn.
  voiceRow(card, b) {
    const id = card.dataset.card;
    const data = this.data.get(id);
    if (!data || data.type !== 'pick_voice' || data.state !== 'open') return;
    const map = { ...(this.answers.get(id)?.[''] || {}) };
    map[b.dataset.item] = b.dataset.value;
    this.answers.set(id, { '': map });
    this.putCard(data, true);
  }

  async voiceGo(card) {
    const id = card?.dataset.card;
    const data = this.data.get(id);
    if (!data || data.type !== 'pick_voice' || this.busy) return;
    const picks = { ...(data.recommended || {}), ...(this.answers.get(id)?.[''] || {}) };
    if (!(data.speakers || []).every((sp) => picks[sp.key])) return;
    this.setBusy(true);
    let out;
    try { out = await api('POST', `/api/home-chat/${this.chatId}/cards/${encodeURIComponent(id)}/voice`, { picks }); } catch (e) { this.setBusy(false); this.say(e.message || FAILED); return; }
    this.setBusy(false);
    this.answers.delete(id);
    if (out?.card) this.putCard(out.card);
    if (out?.next) { this.putCard(out.next); this.pin(this.cardEl(out.next.card_id)); }
    this.watch();
  }

  // A pure renderer leaves a slot where a wait bar goes (barSlot); each empty slot gets one here, drawn from the slot's own start,
  // so a card drawn again carries on where its last bar was. A bar whose slot leaves the page stops itself (web/wait-bar.js).
  // Each bar carries a percent, and the words of what it is doing when its slot names them (data-word; the status row's own
  // words stand above its bar instead) (round 5, A17).
  fillBars() {
    this.syncDot();
    for (const slot of this.col.querySelectorAll('.hm-wbar:empty')) {
      const word = slot.dataset.word || '';
      const label = word || slot.previousElementSibling?.textContent || '';
      const row = document.createElement('span'); row.className = 'hm-wbar-row';
      if (word) { const w = document.createElement('span'); w.className = 'hm-wbar-w'; w.textContent = word; row.append(w); }
      const n = document.createElement('span'); n.className = 'hm-wbar-n'; n.setAttribute('translate', 'no');
      row.append(n);
      const bar = waitBar({ ms: Number(slot.dataset.ms) || LIVE_BAR_MS, startedAt: Number(slot.dataset.at) || Date.now(), label, onTick: (pct) => { n.textContent = `${pct}%`; } });
      slot.append(row, bar.el);
    }
  }

  // The clock on every pending tile, once a second while there is one: its elapsed time and bar from its own start (data-at), and
  // past its kind's typical time (data-typical) the line that it is taking longer than usual. The tile is never drawn again for
  // this. The same beat looks for pieces that stopped moving (markStale).
  syncClock() {
    if (!this.col.querySelector('.hm-tile.pending[data-at]')) { this.stopClock(); return; }
    this.clockTick();
    if (!this.clock) this.clock = setInterval(() => this.clockTick(), 1000);
  }

  stopClock() { if (this.clock) { clearInterval(this.clock); this.clock = null; } }

  clockTick() {
    const now = Date.now();
    const els = this.col.querySelectorAll('.hm-tile.pending[data-at], .hm-tile.stale[data-at]');
    if (!els.length) { this.stopClock(); return; }
    for (const el of els) {
      const secs = Math.max(0, Math.round((now - Number(el.dataset.at)) / 1000));
      const typical = Number(el.dataset.typical) || 40;
      const e = el.querySelector('.hm-elapsed'); if (e) e.textContent = clock(secs);
      const bar = el.querySelector('.hm-prog i'); if (bar) bar.style.transform = `scaleX(${barShare(secs, typical).toFixed(3)})`;
      const longer = el.querySelector('.hm-longer'); if (longer) longer.hidden = secs <= typical;
    }
    this.markStale(now);
  }

  // A piece whose state has not moved for TILE_STALE_MS (from when its task was made, or from the last change the page saw) is
  // asked about before its tile says anything (round 5, A18): the server is read once for it (confirmStale). The poll keeps
  // watching a piece marked still working, so a late finish still replaces that look (noteCard clears the mark when it ends).
  markStale(now = Date.now()) {
    const due = [];
    for (const t of this.tiles.values()) {
      if (!unfinished(t) || this.timedOut.has(t.id) || this.staleAsk.has(t.id)) continue;
      const seen = this.tileSeen.get(t.id);
      if (!seen || now - seen.at < TILE_STALE_MS) continue;
      due.push(t.id);
    }
    if (due.length) this.confirmStale(due.slice(0, 30));
  }

  // The server's word on the pieces past the stale window, through the same read the poll makes (which also finishes a task
  // that ended): one that ended is drawn as it ended, with its reason when it failed, and the chat says so once; one still
  // going is marked still working (never failed), and the chat says that once. A read that fails is tried again next second.
  async confirmStale(ids) {
    for (const id of ids) this.staleAsk.add(id);
    let items;
    try { ({ items } = await api('GET', `/api/tasks/status?ids=${ids.join(',')}`)); } catch (e) { console.warn(e.message); for (const id of ids) this.staleAsk.delete(id); return; }
    let still = 0; let failed = 0;
    for (const id of ids) {
      this.staleAsk.delete(id);
      const fresh = (items || []).find((x) => x?.id === id);
      if (fresh) this.takeTile(fresh);
      if (fresh && DONE.includes(fresh.state)) { if (fresh.state === 'failed') failed += 1; continue; }
      this.timedOut.add(id);
      still += 1;
    }
    this.redrawTiles();
    if (failed) this.append(errorHtml(NOT_FINISHED, TRY_LATER, 'hm-line'));
    if (still) this.append(errorHtml(STILL_WORKING, CHECK_LINE, 'hm-line'));
    if (failed || still) this.toEnd();
  }

  // A piece as the server has it now, put into every card and step line that shows it, so the next draw shows its end
  // (its picture, or its reason) without waiting for the poll to read the chat again.
  takeTile(fresh) {
    const old = this.tiles.get(fresh.id);
    const next = { ...old, ...fresh, kind: fresh.kind || old?.kind };
    this.tiles.set(fresh.id, next);
    const seen = this.tileSeen.get(fresh.id);
    if (seen && seen.state !== next.state) this.tileSeen.set(fresh.id, { state: next.state, at: Date.now() });
    if (DONE.includes(next.state)) this.timedOut.delete(fresh.id);
    const swap = (c) => { for (const g of c?.created || []) { const i = (g.tasks || []).findIndex((t) => t?.id === fresh.id); if (i >= 0) g.tasks[i] = { ...g.tasks[i], ...fresh }; } };
    for (const card of this.data.values()) swap(card);
    for (const m of this.stepRows.values()) swap(m.content);
  }

  // Check again on a still-working tile: the server is read for that piece now, and the tile is drawn as it stands.
  async checkTile(id, button = null) {
    if (button) button.disabled = true;
    try { const { items } = await api('GET', `/api/tasks/status?ids=${id}`); const fresh = (items || []).find((x) => x?.id === id); if (fresh) this.takeTile(fresh); } catch (e) { this.say(e.message || FAILED); }
    this.redrawTiles();
    this.watch();
  }

  // Draws again every card and step line whose markup moved without the server saying so (a tile's end in time).
  redrawTiles() {
    for (const card of this.data.values()) if (card.created?.length) this.putCard(card);
    for (const m of this.stepRows.values()) this.putStep(m);
  }

  // A step line that shows tiles is drawn again in place when its markup changed (a clip finished, or stopped in time).
  putStep(m) {
    this.stepRows.set(m.id, m);
    const html = renderMessage(m, this.ctx);
    const old = [...this.col.querySelectorAll('[data-step]')].find((e) => e.dataset.step === String(m.id));
    if (old && html && this.steps.get(m.id) !== html) { old.outerHTML = html; this.steps.set(m.id, html); this.afterDraw(); }
  }

  // A card is drawn in place when it is already on screen, and added at the end when it is new. A card that draws the
  // same as before is left alone (a clip being played is not cut off); `force` draws it again anyway.
  putCard(card, force = false) {
    this.noteCard(card);
    const html = renderCard(card, this.cardCtx(card.card_id));
    const old = [...this.col.querySelectorAll('[data-card]')].find((e) => e.dataset.card === card.card_id);
    // A new card is the next step: it is scrolled to the top of the thread (round 5, C2), except while an old chat is opened.
    if (!old) { this.append(html); this.cards.set(card.card_id, html); this.toEnd(); this.syncBar(); return; }
    if (!force && this.cards.get(card.card_id) === html) return;
    const at = document.activeElement;
    const key = at && old.contains(at) && at.dataset.act ? `[data-act="${at.dataset.act}"]${at.dataset.id ? `[data-id="${CSS.escape(at.dataset.id)}"]` : ''}` : null;
    old.outerHTML = html;
    this.cards.set(card.card_id, html);
    this.afterDraw();
    if (key) [...this.col.querySelectorAll('[data-card]')].find((e) => e.dataset.card === card.card_id)?.querySelector(key)?.focus();
    this.syncBar();
  }

  // What a card holds is remembered: its tiles (so Regenerate and Fix have the whole tile and the poll knows what is
  // left), and the card itself (so a click can show it answered before the server has).
  noteCard(card) {
    if (!card) return;
    // A step line has tiles but no card id: its tiles are remembered too, so the poll sees a clip that is still being made.
    if (card.card_id) this.data.set(card.card_id, card);
    // A tile keeps the kind of the card that made it, so the viewer steps through the same kind of result.
    for (const c of card.created || []) {
      for (const t of c.tasks || []) {
        this.tiles.set(t.id, !t.kind && card.kind ? { ...t, kind: card.kind } : t);
        // When the piece last moved: a change of state the page saw, or, first seen, when its task was made (markStale).
        const seen = this.tileSeen.get(t.id);
        if (!seen) this.tileSeen.set(t.id, { state: t.state, at: Date.parse(t.created_at || '') || Date.now() });
        else if (seen.state !== t.state) this.tileSeen.set(t.id, { state: t.state, at: Date.now() });
        if (DONE.includes(t.state)) this.timedOut.delete(t.id);
      }
    }
  }

  say(text) {
    this.dropLive();
    this.append(errorHtml(text, '', 'hm-line'));
    this.toEnd();
  }

  // The one status row: what is being done (the turn's progress line) over a wait bar that fills with the clock, never a bare
  // spinner (home_chat_revamp 4.2), gone when the answer or the card arrives. The same words again, already at the end, leave
  // the row as it is; new words keep the bar where it was, since one turn has one start.
  // The plain "Working on it" spins and cycles made-up words (round 5, C4), one fading into the next every WORD_MS and never
  // the same twice in a row; a line that names what is being done ("Looking at your clip") is shown as it is. The spinner and
  // the fade are transform and opacity only (10.6). The screen reader hears the plain line once, never the word cycle.
  status(text) {
    // The step's own window carries its progress bar: a second row on top says the same thing twice.
    if (text && this.win && !this.win.ended && this.win.el.isConnected) text = '';
    const live = this.col.querySelector('.hm-live');
    if (text && live && live.dataset.text === text && live === this.tail()) return;
    this.dropLive();
    this.stopFun();
    if (!text) { this.liveAt = null; this.fitRoom(); return; }
    this.liveAt ||= Date.now();
    const fun = text === WORKING;
    if (fun) this.funWord = nextWord(this.funWord);
    const words = fun ? `<span class="hm-live-t hm-live-fun" aria-hidden="true">${esc(this.funWord)}</span><span class="hm-sr">${esc(text)}</span>` : `<span class="hm-live-t">${esc(text)}</span>`;
    this.append(`<div class="hm-live" role="status" data-text="${esc(text)}"><span class="hm-live-h"><i class="hm-spin" aria-hidden="true"></i>${words}</span>${barSlot(this.liveAt, LIVE_BAR_MS)}</div>`);
    if (fun) this.funTimer = setInterval(() => this.cycleFun(), WORD_MS);
    this.toEnd();
  }

  // The next made-up word: the old one fades out, the new one fades in.
  cycleFun() {
    const el = this.col.querySelector('.hm-live .hm-live-fun');
    if (!el) { this.stopFun(); return; }
    this.funWord = nextWord(this.funWord);
    const swap = () => { el.textContent = this.funWord; el.classList.remove('is-out'); };
    el.classList.add('is-out');
    if (typeof el.getAnimations !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) swap();
    else setTimeout(swap, 220);
  }

  stopFun() { if (this.funTimer) { clearInterval(this.funTimer); this.funTimer = null; } }

  stoppedLine() {
    this.append('<div class="hm-stopped" role="status">Stopped.</div>');
    this.toEnd();
  }

  // Scrolls so the newest content ends at the bottom of the view, as before; the room pin() left under the pinned element is
  // not counted, so the view never scrolls into empty space.
  toEnd() {
    const t = this.thread;
    if (this.pinLive()) return; // a pinned block holds the top; what lands fills the room under it
    const pad = parseFloat(this.col.style.paddingBottom) || 0;
    const want = t.scrollHeight - pad - t.clientHeight;
    if (want > t.scrollTop) t.scrollTop = want;
  }

  // Like Claude (round 5, C2): the member's message, or the next card, is scrolled to the top of the thread and everything above
  // it goes out of view. The column gets room under the element so the thread can scroll that far even when nothing is below it
  // yet; what lands next fills that room. Smooth, or an instant jump when the member prefers reduced motion.
  // The pinned block as it is on the page now: a card drawn again in place keeps its pin through its card id, and the open
  // question of a one-at-a-time card (pinned so the answered rows above it leave the view) through the card drawn again.
  // The status row leaves with its room already kept (round 8 close, seen on staging): the row sits at the end of the column,
  // where the pinned block's room ends exactly at the scroll's maximum, so taking the row away first shrinks the content by
  // the row and its gap and the browser clamps the scroll up by that much (71 px) before fitRoom can add the room back; the
  // next block then lands 71 px under its place. So the padding grows by the row's height and the column gap first, and
  // fitRoom (afterDraw, or the caller) sets the exact room once the row is gone.
  dropLive() {
    const live = this.col?.querySelector('.hm-live');
    if (!live) return;
    const cs = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(this.col) : null;
    const gap = parseFloat(cs?.rowGap || cs?.gap) || 0;
    const pad = parseFloat(this.col.style.paddingBottom) || 0;
    this.col.style.paddingBottom = `${pad + (live.offsetHeight || 0) + gap}px`;
    live.remove();
  }

  pinLive() {
    const p = this.pinned;
    if (!p) return null;
    let el = p.isConnected ? p : null;
    if (!el && this.pinCard) {
      const card = this.cardEl(this.pinCard);
      el = card && p.classList.contains('hm-qs') ? card.querySelector('.hm-qs') || card : card;
    }
    if (el && el !== p) this.pinned = el;
    return el;
  }

  // Where the block's top is in the thread's content. Measured from layout (offsetTop up to the thread, which is positioned
  // for this), never from rects: a block that has just landed is still sliding in (hmEnter), and a rect would carry that
  // transform into the scroll target.
  topOf(el) {
    let at = 0;
    for (let n = el; n && n !== this.thread; n = n.offsetParent) at += n.offsetTop;
    return at;
  }

  // How far under the thread's top edge the pinned block sits: the fade the thread's mask draws at its top (the column's top
  // padding has the same height) plus one column gap, so the block is fully visible with one gap over it. Read from the page's
  // own style, so the size step (--hm-step) and a pane's layout are followed; SCROLL_PAD where the style cannot be read.
  // The open question of a one-at-a-time card (.hm-qs, brief M2) sits at the fade's solid line itself, with no column gap
  // (it is inside its card, where there is none): the answered rows above it end at or above the thread's top edge, out of
  // view, because .hm-prevs keeps the fade's height under them (home.css, the same calc; a unit test holds the two together).
  pinGap(el) {
    const cs = typeof window.getComputedStyle === 'function' && this.col ? window.getComputedStyle(this.col) : null;
    const fade = parseFloat(cs?.paddingTop);
    const gap = parseFloat(cs?.rowGap || cs?.gap);
    if (el?.classList?.contains('hm-qs')) return Number.isFinite(fade) ? fade : SCROLL_PAD;
    // A block with room above it (hm-pintop: the member's sent message, the working row after a card answer) sits just under
    // the fade the thread's mask draws (home.css .hm-thread: 96px less 56px a size step, never below 0), so none of it is faded.
    // Its distance from the top is read back from its own margin (home.css .hm-pintop: the room above it less one column gap
    // plus 8px), which the browser hands back in px. A custom property like --hm-step comes back as unresolved text, so it
    // cannot be read: Christian saw the row stay cut off (2026-12-11). The row before it ends 8px above the top edge.
    if (el?.classList?.contains('hm-pintop')) {
      const mt = parseFloat(window.getComputedStyle?.(el)?.marginTop);
      if (Number.isFinite(mt) && Number.isFinite(gap)) return mt + gap - 8;
      return Number.isFinite(fade) ? fade + 2 : SCROLL_PAD;
    }
    return SEND_GAP; // a typed message, a card's first new row or a progress line: the newest exchange starts 18px under the top
  }

  // The room under the pinned block: only what the view needs to scroll the block to its place under the top edge, and no
  // more, so the thread never scrolls past it and a block that lands under it fills the room instead of adding to it. While
  // the status row holds the pin and has just gone, the room is kept from where it stood (the block that takes its place
  // lands there next), so nothing jumps.
  fitRoom() {
    if (!this.thread || !this.col) return;
    const el = this.pinLive();
    const top = el ? this.topOf(el) : this.pinned?.classList.contains('hm-live') ? this.pinTop : null;
    if (top == null) { this.col.style.paddingBottom = ''; return; }
    const last = this.tail();
    const end = last ? this.topOf(last) + last.offsetHeight : top;
    const below = Math.max(el ? el.offsetHeight : 0, end - top);
    const room = Math.max(0, this.thread.clientHeight - this.pinGap(el || this.pinned) - below);
    this.col.style.paddingBottom = room ? `${room}px` : '';
  }

  pin(el) {
    if (!el || !this.thread || !this.col) return;
    // Only the pinned block keeps the room above it (hm-pintop), so the history above is never spread out by old room.
    for (const old of this.col.querySelectorAll('.hm-pintop')) if (old !== el) old.classList.remove('hm-pintop');
    this.pinned = el;
    this.pinNext = false;
    this.pinCard = el.closest?.('[data-card]')?.dataset.card || null;
    const t = this.thread;
    this.pinTop = this.topOf(el);
    this.fitRoom();
    const top = Math.max(0, this.pinTop - this.pinGap(el));
    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (typeof t.scrollTo === 'function') t.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' }); else t.scrollTop = top;
  }

  grow() {
    this.input.style.height = 'auto';
    this.input.style.height = `${Math.min(this.input.scrollHeight, 220)}px`;
  }

  // The newest block of the chat, not counting the working dot.
  tail() { const l = this.col?.lastElementChild; return l?.classList.contains('hm-wdot') ? l.previousElementSibling : l; }

  // The pulsing black dot at the end of the newest exchange while the chat works: a turn running, a Make click in flight, or a
  // step's window still working. The same states that show Stop; it goes the moment they end.
  syncDot() {
    if (!this.col) return;
    // Only while nothing else shows the chat is working: a progress bar at the foot of the chat (the status row, a step card or
    // the step window) already does, so the dot gives way to it (Christian 12-11: "we already have a loading bar").
    const last = this.tail();
    const bar = Boolean(last?.classList?.contains('hm-wbar') || last?.querySelector?.('.hm-wbar'));
    const win = Boolean(this.win && !this.win.ended && this.win.el.isConnected);
    const on = Boolean((this.busy || this.running) && !bar && !win);
    let dot = [...this.col.children].find((c) => c.classList.contains('hm-wdot'));
    if (!on) { dot?.remove(); return; }
    if (!dot) { dot = document.createElement('div'); dot.className = 'hm-wdot'; dot.setAttribute('role', 'status'); dot.setAttribute('aria-label', 'Working'); dot.append(document.createElement('i')); }
    if (this.col.lastElementChild !== dot) this.col.append(dot);
  }

  setBusy(on) {
    this.busy = on;
    this.hm?.classList.toggle('busy', on);
    this.syncDot();
    this.drawSend();
    this.syncDeck();
  }

  // The round button: Send, or Stop while a turn runs and the bar is empty. With words typed during a turn it is Send again,
  // and sending takes the chat from the running turn. During a Make click (no turn to stop) it is off.
  drawSend() {
    const b = this.sendBtn;
    if (!b) return;
    const typed = !!this.input.value.trim() || this.barReady();
    const stop = !!this.running && !typed;
    if (b.classList.contains('is-stop') !== stop) b.innerHTML = stop ? STOP_FACE : SEND_FACE;
    b.classList.toggle('is-stop', stop);
    b.classList.toggle('idle', !stop && !typed);
    b.setAttribute('aria-label', stop ? 'Stop' : 'Send');
    b.disabled = this.busy && !this.running;
  }

  // ---- Talking to the server ----

  // Send (the button or Enter). While a turn runs, the button with an empty bar is Stop; words sent while one runs go as a new
  // message, which takes the chat from the running turn (the server saves nothing more of it). Enter on an empty bar does nothing.
  async sendText({ key = false } = {}) {
    // Files alone are a message too (C5): the Uploaded line carries them, with one plain word for the member's bubble.
    const text = this.input.value.trim() || (this.barReady() && !this.guest ? 'Here is my file' : '');
    if (!text) { if (this.running && !key) await this.stop(); return; }
    if (this.busy && !this.running) return;
    if (this.guest) return this.guestSend(text);
    this.input.value = '';
    this.grow();
    // While one question waits, what is typed in the bar is its answer (4.1: "Or type your answer here"). A card that waits
    // for a file or a link takes a link from the bar (6.1); words with no link go to the chat as they would. With a file in
    // the bar the message goes to the chat instead (C5): a pick carries no Uploaded line, so the file would be lost.
    const q = this.openQuestion();
    if (q && q.type === 'ask' && !this.running && !this.barFiles.length) {
      if (!q.upload) return this.picked(q.card_id, { answer: text });
      const link = linkIn(text);
      if (link) { this.warmUgc(q); return this.picked(q.card_id, { answer: link }); }
    }
    // On a one-at-a-time card the bar answers the open question (C1: "the answer is a reply, step by step").
    if (q && q.type === 'ask_many' && !this.running && !this.barFiles.length) {
      const key = q.questions[this.stepAt.get(q.card_id) || 0]?.key;
      if (key) return this.stepAnswer(this.cardEl(q.card_id), key, text);
    }
    return this.sendMessage(text, { files: true });
  }

  // The chat message itself, past the open question: what a tile's chip asks for goes this way (round 8 skeptic), so an open
  // ask card beside the tiles is not answered with the chip's words and the bar keeps what the member was typing. Only the
  // bar's own send brings the bar's files along.
  sendMessage(text, { files = false } = {}) {
    if (this.running) { this.status(''); this.detach(); }
    // Files attached in the bar ride along as one Uploaded line (C5), the same line an upload card answers with; the member
    // reads their names under the message, never the ids.
    const line = files ? this.uploadedLine() : '';
    const sent = line ? `${text}\n\n${line}` : text;
    const me = this.append(words('hm-me', text));
    if (line) this.append(`<p class="hm-me-files">${this.barFiles.filter((u) => u.state === 'done').map((u) => `<span translate="no">${esc(u.name)}</span>`).join('')}</p>`);
    if (files) this.clearBarFiles();
    // Room above the sent message (Christian, 2026-12-11: "its getting cut off its too high up"): it sits fully under the top
    // fade, and the row before it goes up past the top edge.
    me.classList.add('hm-pintop');
    this.pin(me);
    const body = this.chatId || !this.brandId ? { text: sent } : { text: sent, brand_id: this.brandId };
    // The character pick rides with every message once the member has saved people (null says No character), so a later pick
    // or an unpick reaches the turn (round 8, M8).
    if (this.characters.length) body.character_id = this.characters.some((c) => c.id === this.characterId) ? this.characterId : null;
    return this.turn(this.chatId ? `/api/home-chat/${this.chatId}/messages` : '/api/home-chat', body);
  }

  // ---- The bar's own files (round 5, C5) ----

  // Files from the paperclip, a drop on the bar or a paste in it: with an upload card open they answer that card (6.1); else
  // they go up now (the same two places an upload card uses) and sit as chips in the bar until the message is sent.
  addBarFiles(files) {
    if (!files?.length) return;
    if (this.guest) return this.openPlans(); // an upload is a first make (round 8, B4): the trial window instead

    const q = this.openQuestion();
    if (q?.upload) { const el = this.cardEl(q.card_id); if (el) return this.uploadFiles(el, files); }
    return this.uploadFiles(BAR, files);
  }

  barReady() { return uploadsReady(this.barFiles) && !this.barFiles.some((u) => u.state === 'uploading'); }

  // The Uploaded line the bar's ready files make, or '' with none (the same words sendUploads writes for a card).
  uploadedLine() {
    const done = this.barFiles.filter((u) => u.state === 'done' && u.id);
    if (!done.length) return '';
    const clean = (n) => n.replace(/["()]/g, "'").slice(0, 60);
    return `Uploaded: ${done.map((u) => `${u.photo ? 'photo' : 'file'} "${clean(u.name)}" (${u.photo ? 'ref_id' : 'file_id'} ${u.id})`).join('; ')}`.slice(0, 1200);
  }

  // The chips sit above the typing line, inside the box (round 8, B1, brief M11): a thumbnail (the photo itself; a clip, a
  // sound or a file shows its kind), the name, the state and an x. The box grows upward as they come.
  drawChips() {
    if (!this.chips) return;
    const list = this.barFiles;
    this.chips.hidden = !list.length;
    this.chips.innerHTML = list.map((u, i) => `<li class="hm-chip-f${u.state === 'failed' ? ' failed' : u.state === 'uploading' ? ' uploading' : ''}">`
      + `<span class="hm-chip-i" aria-hidden="true">${u.thumb ? `<img src="${esc(u.thumb)}" alt="">` : CHIP_ICONS[u.kind] || CHIP_ICONS.file}</span>`
      + `<span class="hm-chip-w"><span class="hm-chip-n" translate="no">${esc(u.name)}</span>`
      + `<span class="hm-chip-s">${u.state === 'done' ? 'Ready' : u.state === 'failed' ? esc(u.error || 'Did not upload') : 'Uploading'}</span></span>`
      + `<button type="button" class="hm-up-x" data-act="chip-x" data-upi="${i}" aria-label="Remove" title="Remove">${CROSS}</button></li>`).join('');
    this.drawSend();
  }

  removeBarFile(i) {
    const u = this.barFiles[i];
    if (!u) return;
    if (u.state === 'uploading') { u.state = 'cancelled'; u.ctl?.abort(); }
    this.barFiles.splice(i, 1);
    dropThumb(u);
    this.drawChips();
  }

  clearBarFiles() {
    for (const u of this.barFiles) { if (u.state === 'uploading') { u.state = 'cancelled'; u.ctl?.abort(); } dropThumb(u); }
    this.barFiles = [];
    this.drawChips();
  }

  // A guest's one message (4.12): posted to the landing route with the guest token and no login (never through api.js, which
  // needs a session), the answer drawn as plain words with the sign up card under it, and the words kept for the Home tab to send
  // again after sign up (carryGuest). A second message opens the plans instead of sending. A refusal that means "sign up" (the
  // token was answered already, or today's tries are used) draws the card too; any other failure leaves the message for another try.
  async guestSend(text) {
    if (this.guestSent) { this.openPlans(); return; }
    this.input.value = '';
    this.grow();
    this.append(words('hm-me', text));
    this.toEnd();
    this.setBusy(true);
    this.status(WORKING);
    let ok = false; let data = {};
    try {
      const r = await fetch('/api/landing-chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, token: guestToken() }) });
      ok = r.ok;
      data = (await r.json().catch(() => null)) || {};
    } catch { data = {}; }
    this.status('');
    this.setBusy(false);
    const wall = ['signup_needed', 'limit_reached', 'landing_busy'].includes(data.error);
    if (!ok && !wall) { this.say(data.message || FAILED); return; }
    this.guestSent = true;
    store(GUEST_MSG_KEY, text);
    if (ok) { store(GUEST_REPLY_KEY, data.reply || ''); this.append(reply(data.reply || '')); }
    else this.append(errorHtml(data.message || FAILED, '', 'hm-line'));
    this.signupCard();
    if (!ok) this.openPlans();
  }

  signupCard() {
    this.append(`<div class="hm-card hm-guest-card"><p class="hm-eyebrow">${GUEST_EYEBROW}</p><h2 class="hm-guest-h">${GUEST_TITLE}</h2><p class="hm-note">${GUEST_TEXT}</p><div><button type="button" class="hm-btn primary" data-act="plans">${GUEST_CTA}</button></div></div>`);
    this.toEnd();
  }

  // The plans open (the trial window): the words the guest typed but has not sent are kept first, so they come back after the
  // trial starts (round 8, B4). app.js calls saveGuestDraft too when a make path elsewhere opens the window.
  openPlans() { this.saveGuestDraft(); this.plans?.(); }
  saveGuestDraft() {
    if (!this.guest || !this.input) return;
    const d = this.input.value.trim();
    if (d) store(GUEST_DRAFT_KEY, d); else forget(GUEST_DRAFT_KEY);
  }

  // Stop: the server is told (POST .../stop), and this page stops following the turn. A server that does not answer in time
  // still ends the following here, so Stop always works. The turn ends with a muted "Stopped." line.
  async stop() {
    const run = this.running;
    if (!run) return;
    if (!run.stopped) {
      run.stopped = true;
      this.drawSend();
      if (run.chatId && run.turnId) await this.tellStop(run.chatId);
      run.wake?.();
    }
    await run.ended;
  }

  async tellStop(id) {
    try { await Promise.race([api('POST', `/api/home-chat/${id}/stop`), new Promise((r) => { setTimeout(r, STOP_WAIT_MS); })]); } catch { /* the turn ends at its next check; this page stops following it now */ }
  }

  // A turn: the message goes up, the server takes the chat for it and answers at once with the chat and the turn's token, and
  // the rows the turn writes are drawn as they land (follow). A change on a maker card comes back finished in the same
  // answer (events), with no turn to follow.
  async turn(path, body, { quiet = false } = {}) {
    const run = { stopped: false, said: false, detached: false, chatId: this.chatId, turnId: null, mine: typeof body?.text === 'string' ? body.text : null, progress: null };
    run.ended = new Promise((r) => { run.end = r; });
    this.running = run;
    this.setBusy(true);
    if (!quiet) this.status(WORKING);
    let res;
    try { res = await api('POST', path, body); } catch (e) {
      if (e.data?.error === 'home_chat_own_keys' || e.code === 'home_chat_own_keys') { this.block(e.data?.message || e.message); this.settle(run); return; }
      if (!run.stopped && !run.detached) this.say(e.message || FAILED);
      this.settle(run);
      return;
    }
    if (run.detached) { this.settle(run); return; }
    run.chatId = res.chat_id || run.chatId;
    run.turnId = res.turn_id || null;
    if (!this.chatId && res.chat_id) {
      // A chat that has just begun goes to the top of the rail with the first words of what was typed, as the server titles it.
      this.chatId = res.chat_id;
      this.chats = [{ id: res.chat_id, title: this.firstWords(), updated_at: new Date().toISOString(), state: 'working' }, ...this.chats.filter((c) => c.id !== res.chat_id)];
      this.renderRail();
    } else if (run.turnId) {
      const c = this.chats.find((x) => x.id === run.chatId);
      if (c) { c.state = 'working'; c.updated_at = new Date().toISOString(); this.chats = [c, ...this.chats.filter((x) => x !== c)]; this.renderRail(); }
    }
    // Stop pressed while the message was on its way: the server is told now that the turn is known.
    if (run.stopped) { if (run.turnId) await this.tellStop(run.chatId); this.settle(run); return; }
    for (const e of res.events || []) {
      if (e.type === 'card') { this.status(''); this.putCard(e.card); } else if (e.type === 'error') this.say(e.text || FAILED);
    }
    if (!run.turnId) { this.settle(run); return; }
    await this.ride(run, { quiet: true });
  }

  // Follows a turn the server is running on the chat, from its token: the page shows its progress line and draws its rows as
  // they land, until the turn ends, Stop is pressed, or the member leaves the chat (the turn goes on without the page).
  async ride(run, { quiet = false } = {}) {
    run.ended ||= new Promise((r) => { run.end = r; });
    this.running = run;
    this.setBusy(true);
    if (!quiet) this.status(run.progress || WORKING);
    try { await this.follow(run); } catch (e) { if (!run.stopped && !run.detached) this.say(e.message || FAILED); }
    finally { this.settle(run); }
  }

  async follow(run) {
    for (;;) {
      await new Promise((r) => { run.wake = r; setTimeout(r, this.followMs); });
      run.wake = null;
      if (run.stopped || run.detached) return;
      // Nothing is read while the tab is hidden; coming back reads it all at once (resume).
      if (document.hidden) continue;
      let view;
      try { view = await api('GET', `/api/home-chat/${run.chatId}?after=${this.seq}`); } catch { continue; }
      if (run.stopped || run.detached) return;
      if (this.drawRows(view.messages, run)) { this.status(''); this.toEnd(); }
      const chat = view.chat || {};
      if (chat.playbook_id) { this.flow = chat.playbook_id; this.syncDeck(); }
      this.noteBrand(chat);
      // The turn let the chat go, or a newer turn took it: this one is over. A turn that started a Video Editing run leaves
      // its progress lines to be read from now on.
      if (chat.turn_id !== run.turnId) { if (chat.run?.edit) this.stepWatch = Date.now(); if (chat.run?.stopped) run.stopped = true; return; }
      if (chat.run?.progress) this.status(chat.run.progress);
    }
  }

  // The brand the turn gave the chat (a brand card answer, or a brand named in the words: loop.js brandFacts) shows in the
  // composer as a pick there would (round 8, B6: it read "Pick a brand" while the chat already had its brand).
  noteBrand(chat) {
    if (!chat?.brand_id || chat.brand_id === this.brandId) return;
    this.brandId = chat.brand_id;
    this.drawBrands();
  }

  // The end of following a turn, however it ended.
  settle(run) {
    if (!run.detached && !this.blocked) {
      this.status('');
      if (run.stopped && !run.said) { run.said = true; this.stoppedLine(); }
      const c = this.chats.find((x) => x.id === run.chatId);
      if (c && c.state === 'working') { c.state = 'idle'; this.renderRail(); }
    }
    if (this.running === run) { this.running = null; this.setBusy(false); }
    if (!run.detached) { this.watch(); this.watchList(); }
    run.end?.();
  }

  // The title the rail shows for a chat that has just begun: the first words of what the member typed, as the server titles it.
  firstWords() { return chatTitle(this.col.querySelector('.hm-me')?.textContent || ''); }

  // ---- Clicks on a card ----

  cardOf(el) { return el.closest('[data-card]'); }

  onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    // The sign up card's button (4.12): opened here, and kept from the document's guest click rule so it opens once.
    if (act === 'plans') { e.stopPropagation(); return this.openPlans(); }
    if (act === 'free-ads') return document.dispatchEvent(new CustomEvent('cs:setup', { detail: { step: 'brand' } }));
    if (act === 'open') return this.openTile(b.dataset.task);
    if (act === 'open-edit') return document.dispatchEvent(new CustomEvent('cs:open-edit', { detail: { id: b.dataset.edit } }));
    if (act === 'play-out') return this.playOut(b);
    if (act === 'change-out') return this.askChange(`Change ${b.dataset.name || 'this ad'}: `);
    if (act === 'more-models') { e.stopPropagation(); return this.moreModels(b); }
    if (act === 'regenerate') return this.regenerate(b.dataset.task);
    if (act === 'check') return this.checkTile(b.dataset.task, b);
    if (act === 'fix') return this.fix(b.dataset.task);
    if (act === 'aplay') return this.toggleAudio(b);
    if (act === 'aseek') return this.seekAudio(b, e);
    if (act === 'use-take') return this.useTake(b.dataset.task, b.dataset.key, b);
    if (act === 'vplay') return this.playSample(b);
    if (act === 'rule-save' || act === 'rule-no') return this.ruleClick(this.cardOf(b), act === 'rule-save' ? 'save' : 'dismiss', b);
    if (act === 'consent') return this.consentClick(this.cardOf(b), b);
    if (act === 'cancel-up') return this.cancelUpload(this.cardOf(b), Number(b.dataset.upi));
    // Back to an answered question of a one-at-a-time card (round 5, C1): only redraws the card on this page.
    if (act === 'back-to') return this.backTo(this.cardOf(b), b.dataset.item);
    // Change anything only redraws the card on this page, so it works while a turn runs (round 5, A5: pressed right after
    // You decide for me, while the answer was on its way, it did nothing).
    if (act === 'change') { const c = this.cardOf(b); if (c && this.data.get(c.dataset.card)) { this.reopened.add(c.dataset.card); this.putCard(this.data.get(c.dataset.card), true); } return; }
    if (this.busy) return;
    const card = this.cardOf(b);
    if (!card) return;
    if (act === 'menu') { e.stopPropagation(); this.toggleMenu(b); }
    else if (act === 'pick') this.pickSetting(card, b);
    else if (act === 'count-down' || act === 'count-up') this.setCount(card, (Number(card.querySelector('[data-count]')?.value) || 1) + (act === 'count-up' ? 1 : -1));
    else if (act === 'answer') this.picked(card.dataset.card, { answer: b.dataset.value });
    else if (act === 'voice-row') this.voiceRow(card, b);
    else if (act === 'voice-go') this.voiceGo(card);
    else if (act === 'step-row') this.stepAnswer(card, b.dataset.item, b.dataset.value);
    else if (act === 'pick-row') this.pickRow(card, b);
    else if (act === 'continue') this.continueCard(card);
    else if (act === 'decide') this.decide(card);
    else if (act === 'toggle') this.toggle(card, b);
    else if (act === 'send-picks') this.picked(card.dataset.card, { ids: [...(this.picks.get(card.dataset.card) || [])] });
    else if (act === 'make') this.make(card.dataset.card, b);
    else if (act === 'agree') this.agree(card, b);
    else if (act === 'change-plan') this.askChange();
    else if (act === 'retry') this.make(card.dataset.card, b, 'retry');
  }

  onChange(e) {
    if (e.target.matches('input[data-up]')) { const files = [...e.target.files]; e.target.value = ''; this.uploadFiles(e.target.closest('[data-card]'), files); }
    // A typed count (4.4): fitted to 1 up to the Make's ceiling, then sent as a pick.
    if (e.target.matches('input[data-count]')) { if (!this.busy) this.setCount(this.cardOf(e.target), Number(e.target.value)); }
    // The consent box (5.8): only the member's tick wakes Confirm, and the tick warms the ad's render box as the tab does.
    if (e.target.matches('input[data-consent]')) {
      const card = this.cardOf(e.target);
      const go = card?.querySelector('[data-act="consent"]');
      if (go) go.disabled = !e.target.checked;
      if (e.target.checked) this.warmUgc(this.data.get(card?.dataset.card));
    }
  }

  // A drop on an intake card (6.1): the files go up as Choose files would.
  onDrop(e) {
    const z = e.target.closest?.('[data-intake]');
    if (!z) return;
    e.preventDefault();
    z.classList.remove('over');
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) this.uploadFiles(z.closest('[data-card]'), files);
  }

  // Files pasted on an intake card, or in the bar while one waits, go up the same way; pasted words are left to the field.
  onPaste(e) {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return;
    const q = this.openQuestion();
    const card = e.target.closest?.('[data-intake]')?.closest('[data-card]') || (q?.upload ? this.col.querySelector(`[data-card="${q.card_id}"]`) : null);
    // Pasted in the bar with no upload card open, a file becomes a chip in the bar (C5).
    if (!card) { if (e.target === this.input) { e.preventDefault(); this.addBarFiles(files); } return; }
    e.preventDefault();
    this.uploadFiles(card, files);
  }

  // A pick in a maker card's menu: the menu closes, its chip keeps the focus, and the change goes to the server, which answers
  // with the card at its new price (no AI turn). A pick of what is already picked sends nothing.
  pickSetting(card, opt) {
    const menu = opt.closest('[data-pick]');
    const k = menu?.dataset.pick;
    this.closeMenus();
    menu?.querySelector('.hm-mbtn')?.focus();
    if (!k || opt.getAttribute('aria-selected') === 'true') return;
    const v = opt.dataset.value;
    const values = k === 'aspect_ratio' ? { settings: { aspect_ratio: v } } : k === 'duration' ? { settings: { duration: v } } : k === 'style_id' ? { style_id: v || null } : k === 'count' ? { count: Number(v) } : { model_key: v };
    this.picked(card.dataset.card, values);
  }

  // How many (4.4): a count fitted to 1 up to the Make's ceiling goes to the server as a pick; past the ceiling the card says
  // the most it takes. The same count sends nothing.
  setCount(card, n) {
    if (!card) return;
    const box = card.querySelector('[data-pick="count"]');
    const input = box?.querySelector('[data-count]');
    const wanted = Math.round(Number(n));
    const fitted = Number.isFinite(wanted) ? Math.min(MAKE_MAX, Math.max(1, wanted)) : 1;
    if (input) input.value = String(fitted);
    let note = box?.parentElement?.querySelector('.hm-cap-note');
    if (wanted > MAKE_MAX) {
      if (!note && box) { note = document.createElement('p'); note.className = 'hm-note hm-cap-note'; box.parentElement.after(note); }
      if (note) note.textContent = `Make up to ${MAKE_MAX} at a time`;
    } else note?.remove();
    const current = Number(this.data.get(card.dataset.card)?.count) || 1;
    if (fitted === current) return;
    this.picked(card.dataset.card, { count: fitted });
  }

  // More on the Quality chip (4.4): the rows past the first few show, in the same open list.
  moreModels(btn) {
    const list = btn.closest('.hm-mlist');
    if (!list) return;
    for (const o of list.querySelectorAll('[data-more]')) o.hidden = false;
    btn.remove();
    list.querySelector('.hm-mopt.on')?.focus();
  }

  // Play on a finished ad's row (4.4): the ad plays right here, under its row.
  playOut(btn) {
    const row = btn.closest('.hm-out');
    const box = row?.querySelector('.hm-out-v');
    if (!box) return;
    box.hidden = false;
    btn.hidden = true;
    box.querySelector('video')?.play?.()?.catch?.(() => {});
  }

  // ---- The question card's rows and buttons (4.3) ----

  // A row clicked on a card that waits for Continue: it goes on, the other rows of its question go off, and Continue turns on.
  pickRow(card, b) {
    const id = card.dataset.card;
    const item = b.dataset.item ?? '';
    const map = this.answers.get(id) || {};
    map[item] = b.dataset.value;
    this.answers.set(id, map);
    const group = b.closest('.hm-rows');
    for (const r of group.querySelectorAll('[data-act="pick-row"]')) { const on = r === b; r.classList.toggle('on', on); r.setAttribute('aria-pressed', String(on)); if (r.dataset.style) r.setAttribute('aria-checked', String(on)); }
    const typed = group.querySelector('.hm-field');
    if (typed) typed.value = '';
    this.drawContinue(card);
  }

  // What each question of a card answers with now: the typed words when there are any, else the row that is on.
  readAnswers(card) {
    const out = {};
    for (const g of card.querySelectorAll('.hm-rows')) {
      const key = g.dataset.item ?? '';
      const typed = g.querySelector('.hm-field')?.value.trim();
      const on = g.querySelector('[data-act="pick-row"].on, [data-act="answer"].on')?.dataset.value;
      if (typed) out[key] = typed; else if (on) out[key] = on;
    }
    return out;
  }

  drawContinue(card) {
    const go = card?.querySelector('[data-act="continue"]');
    if (!go) return;
    const have = this.readAnswers(card);
    const data = this.data.get(card.dataset.card);
    // An intake card goes on with the files that are ready, or with a typed link (6.1).
    if (data?.upload && !this.reopened.has(data.card_id)) { go.disabled = !(uploadsReady(this.uploads.get(data.card_id) || []) || have['']); return; }
    const need = [...card.querySelectorAll('.hm-rows')].map((g) => g.dataset.item ?? '');
    go.disabled = !need.every((k) => k in have);
  }

  // Continue: a single question sends its answer; several send theirs by key. A card opened again with Change anything is
  // closed on the server, so its changes go as a line in the chat, and the model takes them from there.
  continueCard(card) {
    if (!card || this.busy) return;
    const id = card.dataset.card;
    const data = this.data.get(id);
    if (!data) return;
    // An intake card with files ready sends them (6.1); with none, the typed link is the answer, as on any card.
    if (data.upload && !this.reopened.has(id) && uploadsReady(this.uploads.get(id) || [])) return this.sendUploads(id);
    // A one-at-a-time card (C1): Continue takes the typed answer of the open question and moves on.
    if (data.type === 'ask_many' && !this.reopened.has(id)) {
      const q = data.questions[this.stepAt.get(id) || 0];
      const typed = card.querySelector('.hm-qs .hm-field')?.value.trim();
      if (!typed) { card.querySelector('.hm-qs .hm-field')?.focus(); return; }
      return this.stepAnswer(card, q.key, typed);
    }
    const have = this.readAnswers(card);
    if (data.upload && have[''] && linkIn(have[''])) this.warmUgc(data);
    const many = data.type === 'ask_many';
    const need = many ? data.questions.map((q) => q.key) : [''];
    if (!need.every((k) => k in have)) { this.drawContinue(card); card.querySelector('.hm-rows .hm-field')?.focus(); return; }
    if (this.reopened.has(id)) {
      const was = many ? data.answers || {} : { '': data.answer };
      const changed = need.filter((k) => have[k] !== was[k]).map((k) => `${many ? data.questions.find((q) => q.key === k)?.question : data.question}: ${have[k]}`);
      this.reopened.delete(id);
      this.answers.delete(id);
      this.putCard(data, true);
      if (changed.length) { this.input.value = `${changed.length === 1 ? 'I changed my answer' : 'I changed my answers'}. ${changed.join('. ')}`; this.sendText(); }
      return;
    }
    this.picked(id, many ? { answers: have } : { answer: have[''] });
  }

  // You decide for me: the server takes Rendr's pick for every question still open; the card shows those picks at once.
  decide(card) {
    if (!card || this.busy) return;
    const id = card.dataset.card;
    const data = this.data.get(id);
    if (!data) return;
    // A one-at-a-time card sends what was answered so far; the server fills the rest with Rendr's picks.
    if (data.type === 'ask_many') { this.stepAt.delete(id); this.picked(id, { answers: { ...(this.answers.get(id) || {}) }, decide: true }); }
    else this.picked(id, { answer: '', decide: true });
  }

  // One answer on a one-at-a-time card (round 5, C1): a row click or a typed Continue. The answer is kept, the next question
  // slides in and is scrolled to the top; the last answer sends the whole set to the server as the card's answers.
  stepAnswer(card, key, value) {
    const id = card?.dataset.card;
    const data = this.data.get(id);
    if (!data || data.type !== 'ask_many') return;
    const map = this.answers.get(id) || {};
    map[key] = value;
    this.answers.set(id, map);
    const i = data.questions.findIndex((q) => q.key === key);
    if (i < 0 || i + 1 >= data.questions.length) { this.stepAt.delete(id); return this.picked(id, { answers: { ...map } }); }
    this.stepAt.set(id, i + 1);
    this.putCard(data, true);
    const el = this.cardEl(id);
    // The open question takes the top (round 8, B1, brief M2): the answered rows above it go up and out of view.
    this.pin(el?.querySelector('.hm-qs') || el);
    el?.querySelector('.hm-qs .hm-row')?.focus?.();
  }

  // A click on an answered row above the open question goes back to it; what they picked is shown, and a new pick moves on.
  backTo(card, key) {
    const id = card?.dataset.card;
    const data = this.data.get(id);
    if (!data || data.type !== 'ask_many' || data.state !== 'open') return;
    const i = data.questions.findIndex((q) => q.key === key);
    if (i < 0) return;
    this.stepAt.set(id, i);
    this.putCard(data, true);
    const el = this.cardEl(id);
    this.pin(el?.querySelector('.hm-qs') || el);
  }

  cardEl(id) { return [...this.col.querySelectorAll('[data-card]')].find((e) => e.dataset.card === id) || null; }

  // The newest question card on the page, when it still waits for an answer (the bar answers it and says so, 4.1).
  openQuestion() {
    const last = [...this.col.querySelectorAll('.hm-q[data-card]')].at(-1);
    const c = last && this.data.get(last.dataset.card);
    return c && c.state === 'open' && QUESTION_TYPES.includes(c.type) ? c : null;
  }

  // The bar follows the open question: its placeholder, the room it gives the typed answer, and one pulse a card.
  syncBar() {
    if (!this.input) return;
    const q = this.openQuestion();
    this.input.placeholder = q ? ANSWER_HERE : ASK_ANYTHING;
    this.hm?.classList.toggle('has-q', Boolean(q));
    if (q && this.pulsed !== q.card_id) { this.pulsed = q.card_id; this.pulse(); }
    this.syncDeck();
  }

  // Change something under the plan (4.5), or on a finished ad's row (4.4, `start` names the ad): the cursor goes to the bar,
  // which asks what to change until the member sends.
  askChange(start = '') {
    if (!this.input) return;
    this.input.placeholder = WHAT_TO_CHANGE;
    if (start && !this.input.value.trim()) { this.input.value = start; this.input.dispatchEvent(new Event('input', { bubbles: true })); }
    this.input.focus();
    this.pulse();
  }

  // One small scale up and back on the bar (transform only; reduced motion leaves only the placeholder change).
  pulse() {
    const bar = this.root.querySelector('.hm-bar');
    if (!bar) return;
    bar.classList.remove('is-pulse');
    void bar.offsetWidth;
    bar.classList.add('is-pulse');
    bar.addEventListener('animationend', () => bar.classList.remove('is-pulse'), { once: true });
  }

  // A click that changes a card. A question answered or options picked shows answered at once and is read back from the
  // server when the turn ends (so a refusal puts the card back as it was); a maker card's change is the server's card
  // coming back, with no AI turn, and the card is drawn again from what it holds either way.
  async picked(cardId, values) {
    const was = this.data.get(cardId);
    const asked = was && was.type !== 'show_maker';
    if (asked) {
      // What the card will say once the server has it: a typed or clicked answer, Rendr's pick where it was left to Rendr.
      const fill = (q, v) => (v || (values.decide ? pickOf(q) : v)) ?? '';
      const done = was.type === 'ask' ? { ...was, state: 'answered', answer: fill(was, values.answer) }
        : was.type === 'ask_many' ? { ...was, state: 'answered', answers: Object.fromEntries(was.questions.map((q) => [q.key, fill(q, values.answers?.[q.key])])) }
          : { ...was, state: 'answered', picked: values.ids };
      this.answers.delete(cardId);
      this.putCard(done);
      // The next block the chat lands (the working line, the next question, the brief) takes the top (round 8, B1, brief M2).
      this.pinNext = 'card';
    }
    await this.turn(`/api/home-chat/${this.chatId}/messages`, { picks: { card_id: cardId, values } }, { quiet: !asked });
    if (asked) await this.syncCard(cardId);
    else if (this.data.get(cardId)) this.putCard(this.data.get(cardId), true);
  }

  async syncCard(cardId) {
    try {
      const row = ((await api('GET', `/api/home-chat/${this.chatId}`)).messages || []).find((m) => m.role === 'card' && m.content?.card_id === cardId);
      if (row) this.putCard(row.content, true);
    } catch { /* the card stays as it shows */ }
  }

  // Options are picked in the tile and sent together; the fewest and the most the card allows decide when Send is on.
  // `use` (a poster's Use this style) never turns the pick off, and when one pick is the whole answer it sends it.
  toggle(card, b, use = false) {
    const id = card.dataset.card;
    const [min, max] = (card.dataset.range || '1,1').split(',').map(Number);
    // Until the member picks, Rendr's pick is the one on (optionsHtml), so a first click starts from it.
    const rec = this.data.get(id)?.recommended;
    const set = new Set(this.picks.get(id) || (rec ? [rec] : []));
    if (set.has(b.dataset.id) && !use) set.delete(b.dataset.id);
    else if (max === 1) { set.clear(); set.add(b.dataset.id); }
    else if (set.size < max) set.add(b.dataset.id);
    this.picks.set(id, set);
    for (const t of card.querySelectorAll('[data-act="toggle"]')) {
      const on = set.has(t.dataset.id);
      t.setAttribute('aria-pressed', String(on));
      t.classList.toggle('on', on);
      if (t.dataset.style) t.setAttribute('aria-checked', String(on));
    }
    const go = card.querySelector('[data-act="send-picks"]');
    if (go) go.disabled = !(set.size >= min && set.size <= max);
    if (use && max === 1 && go && !go.disabled && !this.busy) this.picked(id, { ids: [...set] });
  }

  // The member's own files on an intake card: a photo goes in as a Library upload, anything else into their uploads (in parts
  // when it is over one request's size), the same two places the Upscale tab uses, and the card answers with the ids on Continue.
  async uploadFiles(card, files) {
    // `card` is the upload card's element, or BAR for the bar's own files (C5), which are drawn as chips instead.
    const bar = card === BAR;
    const id = bar ? BAR : card?.dataset.card;
    if (!id || !files.length) return;
    const list = bar ? this.barFiles : (this.uploads.get(id) || []);
    if (!bar) this.uploads.set(id, list);
    const todo = [];
    for (const file of files.slice(0, Math.max(0, 12 - list.length))) {
      const photo = PHOTO_TYPES.includes(file.type);
      // `total` is known for a file in parts, whose bar moves a part at a time; one request shows a moving bar instead.
      const u = { name: file.name, photo, state: 'uploading', id: null, sent: 0, total: !photo && file.size > LIMITS.singleUploadBytes ? file.size : 0, ctl: new AbortController() };
      if (bar) Object.assign(u, { kind: String(file.type || '').split('/')[0] || 'file', thumb: photo ? thumbOf(file) : '' });
      list.push(u);
      if (!FILE_TYPES.includes(file.type)) Object.assign(u, { state: 'failed', error: 'That file type does not work here' });
      else if (u.photo && file.size > PHOTO_MAX) Object.assign(u, { state: 'failed', error: 'Images can be up to 30 MB' });
      else if (file.size > LIMITS.uploadBytes) Object.assign(u, { state: 'failed', error: `Files can be up to ${LIMITS.uploadCapText}` });
      else todo.push([u, file]);
    }
    const draw = () => { if (bar) { this.drawChips(); return; } const c = this.data.get(id); if (c) this.putCard(c, true); };
    draw();
    // A Realistic UGC video: its render box is woken before the first byte goes up (5.8), so the video is prepared without
    // the wait once the member confirms consent.
    if (todo.length && !bar) this.warmUgc(this.data.get(id));
    for (const [u, file] of todo) {
      if (u.state !== 'uploading') continue;   // cancelled while it waited its turn
      try {
        const opts = { contentType: file.type, headers: { 'X-File-Name': encodeURIComponent(file.name) }, signal: u.ctl.signal };
        const tile = u.photo ? (await api('POST', '/api/references?source=library', file, opts)).tile
          : file.size > LIMITS.singleUploadBytes ? await sendParts(file, { signal: u.ctl.signal, onProgress: (sent) => { u.sent = sent; this.moveRow(id, u); } })
            : await api('PUT', '/api/inbox', file, opts);
        Object.assign(u, { state: 'done', id: tile.id || tile.file_id });
      } catch (e) { if (u.state === 'uploading') Object.assign(u, { state: 'failed', error: e.message || FAILED }); }
      draw();
    }
  }

  // Cancel on a row: the open request stops, the parts so far are dropped (sendParts), and the row goes.
  cancelUpload(card, i) {
    const id = card?.dataset.card;
    const list = this.uploads.get(id) || [];
    const u = list[i];
    if (!u || u.state !== 'uploading') return;
    u.state = 'cancelled';
    u.ctl?.abort();
    list.splice(i, 1);
    const c = this.data.get(id);
    if (c) this.putCard(c, true);
  }

  // The bar and the words of one row move in place as a part lands, without drawing the card again.
  moveRow(cardId, u) {
    const list = this.uploads.get(cardId) || [];
    const row = this.root.querySelector(`[data-card="${cardId}"] .hm-up-row[data-upi="${list.indexOf(u)}"]`);
    if (!row || !u.total) return;
    const at = Math.min(1, u.sent / u.total);
    const bar = row.querySelector('.hm-up-bar');
    if (bar) { bar.setAttribute('aria-valuenow', String(Math.round(at * 100))); bar.firstElementChild.style.transform = `scaleX(${Math.max(0.02, at).toFixed(3)})`; }
    const s = row.querySelector('.hm-up-s'); if (s) s.textContent = `${mb(u.sent)} of ${mb(u.total)} MB`;
    const pct = row.querySelector('.hm-up-pct'); if (pct) pct.textContent = `${Math.round(at * 100)}%`;
  }

  // A Realistic UGC ad's upload card carries its ugc_id: the box is warmed the moment the video or its link starts in (5.8).
  warmUgc(card) {
    if (!card?.ugc_id) return;
    api('POST', `/api/ugc/${encodeURIComponent(card.ugc_id)}/warm`).catch(() => {});
  }

  // Continue with files ready: the card answers with their names and ids (the member reads only the names).
  sendUploads(cardId) {
    const done = (this.uploads.get(cardId) || []).filter((u) => u.state === 'done' && u.id);
    if (!done.length) return;
    const clean = (n) => n.replace(/["()]/g, "'").slice(0, 60);
    const answer = `Uploaded: ${done.map((u) => `${u.photo ? 'photo' : 'file'} "${clean(u.name)}" (${u.photo ? 'ref_id' : 'file_id'} ${u.id})`).join('; ')}`.slice(0, 2000);
    this.picked(cardId, { answer });
  }

  // Make, Yes do it and Try again are the same click to the server (it claims the card once); 'retry' first looks for what
  // an earlier attempt made.
  async make(cardId, button, action = 'make') {
    if (!this.chatId) return;
    this.setBusy(true);
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    this.pinNext = true; // the first new block of this step takes the top, like a send
    let card; let agreement = null; let turn_id = null;
    try { ({ card, agreement = null, turn_id = null } = await api('POST', `/api/home-chat/${this.chatId}/cards/${encodeURIComponent(cardId)}/${action}`)); } catch (e) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      this.pinNext = false;
      this.say(e.message || FAILED);
      this.setBusy(false);
      return;
    }
    this.setBusy(false);
    if (card) this.putCard(card);
    // The agreement card (8.4) comes back with the card it is for, and goes under it. A fresh one (the words changed) takes
    // the place of any older open agreement drawn for the same card, so one open card is on the page.
    if (agreement) {
      for (const [id, c] of this.data) if (id !== agreement.card_id && c?.type === 'agreement' && c.state === 'open' && c.for_card === agreement.for_card) this.putCard({ ...c, state: 'superseded' });
      this.putCard(agreement);
    }
    if (card?.run?.tool === 'request_plan_step' && card.state === 'made') this.stepWatch = Date.now();
    // A confirm the chat goes on from by itself (round 5, A6: the script it wrote is shown next): the answer names the turn, and
    // this page follows it as it would a message, then watches as usual.
    if (turn_id) { await this.ride({ stopped: false, said: false, detached: false, chatId: this.chatId, turnId: turn_id, mine: null, progress: null }); return; }
    this.watch();
  }

  // I agree, make it (8.4): one click records the agreement (its version from the card, and whether every detail was opened)
  // and runs the card it was shown for. Both cards come back and are drawn again; a refusal is said in the chat.
  async agree(card, button) {
    if (!this.chatId || !card) return;
    const data = this.data.get(card.dataset.card) || {};
    this.setBusy(true);
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    this.pinNext = true;
    let out;
    try {
      out = await api('POST', `/api/home-chat/${this.chatId}/cards/${encodeURIComponent(card.dataset.card)}/agree`, { agreed: true, version: data.version, details_opened: Boolean(card.querySelector('[data-agree-details]')?.open) });
    } catch (e) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      this.pinNext = false;
      this.say(e.message || FAILED);
      this.setBusy(false);
      // The words changed under this card: the same Make again brings the fresh card, and this one is superseded by it.
      if (e.code === 'terms_changed' && data.for_card) await this.make(data.for_card, button);
      return;
    }
    this.setBusy(false);
    if (out?.agreement) this.putCard(out.agreement);
    if (out?.card) this.putCard(out.card);
    if (out?.card?.run?.tool === 'request_plan_step' && out.card.state === 'made') this.stepWatch = Date.now();
    this.watch();
  }

  // ---- What a tile can do ----

  tile(id) { return this.tiles.get(id); }

  // The app's viewer (web/viewer.js) asks for the list as a function each time it steps, as the Plan tab hands it.
  openTile(id) {
    const t = this.tile(id);
    if (!t) return;
    const list = () => [...this.tiles.values()].filter((x) => x.state === 'success' && x.kind === t.kind);
    document.dispatchEvent(new CustomEvent('cs:open-tile', { detail: { tile: t, list } }));
  }

  // Regenerate asks the chat for the redo (round 8, B6): the chat prices it and runs it on the member's yes (5.12 FX3, FX4,
  // the regenerate runner). The app's own Regenerate window only files a request for the member's agent, which an in-house
  // chat member has none of, so a click there sat open for good and the thread said nothing.
  regenerate(id) {
    const t = this.tile(id);
    if (!t) return;
    if (this.busy) { this.say(STILL_BUSY); return; }
    this.sendMessage(`Make ${t.label ? `"${t.label}"` : 'that'} again`);
  }

  // Fix a spot: the repair editor when the page has one, else a small window that says it is on its way.
  fix(id) {
    const t = this.tile(id);
    if (!t) return;
    if (window.csRepair?.open) { window.csRepair.open({ task_id: t.id, job_id: t.job_id, kind: t.kind, url: t.full_url || t.preview_url }); return; }
    this.fixWindow();
  }

  fixWindow() {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="hm-fix-t"><strong id="hm-fix-t">Fix a spot</strong><p>Chase: put editor here</p><div class="modal-actions"><button type="button" class="pill-btn ghost" data-close>Close</button></div></div>';
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); this.lastFocus?.focus?.(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    this.lastFocus = document.activeElement;
    back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey);
    document.body.append(back);
    back.querySelector('[data-close]').focus();
  }

  // ---- Tiles that fill in ----

  // While any shown piece is still being made, or a card is making and has no pieces yet, the
  // chat is read again every 5 seconds, and only the cards that changed are drawn again (so a clip being played is not
  // cut off).
  watch() {
    const stepping = this.stepWatch && Date.now() - this.stepWatch < STEP_WATCH_MS;
    const after = this.afterStep && Date.now() - this.afterStep < AFTER_STEP_MS;
    const waiting = stepping || after || [...this.tiles.values()].some(unfinished) || [...this.data.values()].some((c) => RUN_TYPES.includes(c?.type) && c.state === 'making');
    if (!waiting) { this.stopPoll(); return; }
    if (!this.poll) this.poll = setInterval(() => this.tick(), POLL_MS);
  }

  stopPoll() { if (this.poll) { clearInterval(this.poll); this.poll = null; } }

  // The tiles still being made are looked at through the same call the Dashboard's poll makes, which is what finishes a task
  // (the minute cron is not everywhere, and a member who stays on this tab never opens the Dashboard). A tile still waiting
  // in the queue is sent, one at a time, as the Dashboard does. The chat is read again right after, so the tile that
  // finished is drawn.
  async advance() {
    const ids = [...this.tiles.values()].filter(unfinished).map((t) => t.id).slice(0, 30);
    if (!ids.length) return;
    try {
      const { items } = await api('GET', `/api/tasks/status?ids=${ids.join(',')}`);
      this.submitQueued(items || []);
    } catch (e) { console.warn(e.message); }
  }

  async submitQueued(items) {
    for (const t of items.filter((x) => x.state === 'queued' && !this.submitting.has(x.id))) {
      this.submitting.add(t.id);
      try { await api('POST', `/api/tasks/${t.id}/submit`); } catch (e) { console.warn(e.message); } finally { this.submitting.delete(t.id); }
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  async tick() {
    if (this.busy || !this.chatId || this.root.hidden || document.hidden) return;
    const id = this.chatId;
    await this.advance();
    if (id !== this.chatId || this.busy) return;
    let view;
    try { view = await api('GET', `/api/home-chat/${id}`); } catch { return; }
    if (id !== this.chatId || this.busy) return;
    if (view.chat?.playbook_id) { this.flow = view.chat.playbook_id; this.syncDeck(); }
    if (view.chat) { const before = JSON.stringify([this.planId, this.reuse, this.voiceDone]); this.notePlan(view.chat); if (JSON.stringify([this.planId, this.reuse, this.voiceDone]) !== before) this.redrawTiles(); }
    this.noteBrand(view.chat);
    for (const m of view.messages || []) {
      // A line about a step the chat is carrying out, or a card it added, that is not on the page yet is added at the end.
      if (m.role === 'user' && m.content?.note && m.content?.step && !this.stepIds.has(m.id)) {
        this.addRow(m);
        this.toEnd();
        // A new line of a run that is going on keeps the watch going; the run's last line (done or failed) ends it.
        this.stepWatch = m.content.done || m.content.failed ? null : Date.now();
        if (m.content.done || m.content.failed) this.afterStep = Date.now();
        continue;
      }
      // A step line that shows tiles is drawn again in place when a tile changed (a clip finished).
      if (m.role === 'user' && m.content?.created && this.steps.has(m.id)) { this.noteCard(m.content); this.putStep(m); continue; }
      if (m.role === 'card' && m.content?.card_id && !this.data.has(m.content.card_id)) { this.addRow(m); this.toEnd(); continue; }
      // A card that was making and is now failed is drawn too, so a run that ended while the poll watched it shows how.
      const was = this.data.get(m.content?.card_id)?.state;
      // Every piece's state is noted even when the card draws the same (queued to generating is progress the clock counts).
      if (m.role === 'card' && m.content?.created) this.noteCard(m.content);
      if (m.role !== 'card' || !RUN_TYPES.includes(m.content?.type) || !(m.content.state === 'made' || m.content.state === 'making' || (m.content.state === 'failed' && was === 'making'))) continue;
      const html = renderCard(m.content, { ...this.ctx, picked: [] });
      if (this.cards.get(m.content.card_id) !== html) this.putCard(m.content);
    }
    this.watch();
  }
}
