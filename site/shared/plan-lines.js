// Settings' Plan section in member words (F154): a trial says when it ends and what the plan then costs; a move down
// says which plan runs until when and what the lower plan then costs. Each wording is whole, so the translator keeps
// it whole (worker/switch.js does the same). Read by web/app.js showAccount and showPlanRow.
const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const money = (n) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const NAME = { starter: 'Starter', pro: 'Pro', scale: 'Scale' };

// The sentence under the plan for a trial or a move down, or null to keep the Subscription line as it is.
export function planStateLine(a, now = Date.now()) {
  if (!a?.plan || !a.current_period_end || (a.paused_until && Date.parse(a.paused_until) > now)) return null;
  const sw = a.billing?.switch;
  const until = day(a.current_period_end);
  const own = NAME[a.plan] || 'Pro';
  if (sw?.pending?.status === 'pending') {
    const to = (sw.choices || []).find((x) => x.plan === sw.pending.to_plan);
    if (!to?.price) return null;
    const next = NAME[to.plan];
    return to.interval === 'year'
      ? `You keep ${own} until ${until}. Then ${next} starts at ${money(to.price)} a year.`
      : `You keep ${own} until ${until}. Then ${next} starts at ${money(to.price)} a month.`;
  }
  if (a.status === 'trialing' && !a.cancel_at_period_end && sw?.current?.price) {
    return sw.current.interval === 'year'
      ? `You're on a trial until ${until}. Then ${own} starts at ${money(sw.current.price)} a year.`
      : `You're on a trial until ${until}. Then ${own} starts at ${money(sw.current.price)} a month.`;
  }
  return null;
}

// The button that undoes a move down names the plan the member keeps, never the plan they are moving to.
export const keepLabel = (a) => (a?.plan === 'scale' ? 'Keep Scale' : 'Keep Pro');
