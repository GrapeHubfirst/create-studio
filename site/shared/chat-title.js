// A new chat's title: the first words of what the member typed first (the server titles a chat with it, and the rail shows
// the same until the saved one arrives). Never cut mid-word: a title or a label that would run over its cap ends at the last
// whole word that fits (home_chat_revamp 4.3; the cards' labels use the same cut).
export const TITLE_WORDS = 6;
export const TITLE_MAX = 80;

// `s` cut to at most `max` characters at a word boundary. A first word longer than the cap is the one exception: it is cut
// so the label is never empty.
export function cutWords(s, max) {
  const text = String(s ?? '').trim().replace(/\s+/g, ' ');
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const at = head.lastIndexOf(' ');
  return (at > 0 ? head.slice(0, at) : head).trim();
}

export function chatTitle(text) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean).slice(0, TITLE_WORDS).join(' ');
  return cutWords(words, TITLE_MAX);
}
