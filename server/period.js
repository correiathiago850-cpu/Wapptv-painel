// PERÍODO escolhido na tela (visitas e funil), sempre em dias de Brasília.
//   ?dias=hoje | ontem | 7 | 30 | 90   ou   ?de=AAAA-MM-DD&ate=AAAA-MM-DD (só "de" = um dia).
import { DAY } from './util.js';

const H3 = 3 * 3600_000;
const OK = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(`${d}T00:00:00-03:00`));
export const dayOf = (ms) => new Date(Number(ms) - H3).toISOString().slice(0, 10);
const start = (d) => Date.parse(`${d}T00:00:00-03:00`);

export function periodOf(q = {}, def = '30') {
  const today = dayOf(Date.now()); let from; let to;
  if (OK(q.de)) { from = q.de; to = OK(q.ate) ? q.ate : q.de; if (to < from) [from, to] = [to, from]; if (to > today) to = today; if (from > to) from = to; } else {
    const k = String(q.dias || def); const n = k === 'hoje' ? 1 : Math.min(180, Math.max(1, Number(k) || Number(def) || 30));
    to = k === 'ontem' ? dayOf(Date.now() - DAY) : today; from = k === 'ontem' ? to : dayOf(start(to) - (n - 1) * DAY + H3);
  }
  const since = new Date(start(from)).toISOString(); const until = new Date(start(to) + DAY).toISOString();
  const days = []; for (let t = start(from); t < Date.parse(until) && days.length < 400; t += DAY) days.push(dayOf(t));
  return { from, to, since, until, days, one: from === to, today };
}
