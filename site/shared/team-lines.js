// The lines a team member reads (PRD create-studio-team-seats §9.3, §9.5, §9.8), shared by the studio (web/app.js
// through web/team.js) and the join page. Each names the owner by email. The banner and join sentences are plain text
// with the email filled in, so the translator keeps each sentence whole ({s0} carries the email through untouched,
// as with the lapsed banner's "You're logged in as"); the card's short line marks the email translate="no".
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The membership card's plan line (markup): who the member works for.
export const memberPlanHTML = (team) => `Team member · <span translate="no">${esc(team?.owner_email || '')}</span>`;

// The banner when the owner's plan gives the member no seat right now, by why: the same words as worker/auth.js
// teamLocked. trial_canceled and paused read as not_paid. No manage or switch link: only the owner can fix it.
export function teamLockedText(team) {
  const owner = team?.owner_email || '';
  if (team?.reason === 'not_pro') return `Your team's Rendr plan doesn't include team members right now. Ask ${owner} to move to Pro.`;
  if (team?.reason === 'no_seat') return `There's no paid seat for you on this team right now. Ask ${owner} to add a seat.`;
  return `Your team's Rendr plan isn't active right now. Ask ${owner} to renew it.`;
}

// The join page, above the form, for a team invite (POST /api/join/check answers team: true and owner_email).
export const joinTeamLine = (ownerEmail) => `You're joining ${ownerEmail}'s Rendr team.`;
