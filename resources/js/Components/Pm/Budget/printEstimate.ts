import { estimate, hoursText, money, type BudgetInput, type CostRate, type ProjectBudget } from '../../../lib/pmBudget';

const esc = (s: string | null | undefined) => (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>');

/** One-page estimate to send for approval. An approved revision prints its frozen figures. */
export function printEstimate(projectName: string, input: BudgetInput, rates: CostRate[], approved?: ProjectBudget) {
  const live = estimate(rates, input.lines, input.contingency_percent);
  const lines = approved ? approved.lines : live.lines;
  const hours = approved?.approved_hours ?? live.hours;
  const amount = approved?.approved_amount ?? live.amount;
  const labour = lines.reduce((sum, l) => sum + l.hours * (l.hourly_rate ?? 0), 0);
  const labourHours = lines.reduce((sum, l) => sum + l.hours, 0);
  const rows = lines.map((l) => `<tr><td>${esc(l.description) || '—'}</td><td>${esc(l.person) || '—'}</td><td class="n">${hoursText(l.hours)}</td><td class="n">${l.hourly_rate == null ? 'No rate' : money(l.hours * l.hourly_rate)}</td></tr>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Project estimate - ${esc(projectName)}</title><style>
@page{margin:16mm}body{font:13px/1.45 system-ui,sans-serif;color:#0f172a;margin:0}h1{font-size:20px;margin:0 0 2px}p{margin:6px 0}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f1f5f9}.n{text-align:right;white-space:nowrap}.total td{font-weight:700}.muted{color:#475569}.sign{margin-top:36px}</style></head><body>
<h1>Project estimate: ${esc(projectName)}</h1>
<p class="muted">${approved ? `Revision ${approved.revision} · Approved by ${esc(approved.approved_by)} on ${esc(approved.approved_on)}` : 'For approval'}${input.start_date ? ` · Start ${esc(input.start_date)}` : ''}${input.target_date ? ` · Target ${esc(input.target_date)}` : ''}</p>
${input.scope ? `<p>${esc(input.scope)}</p>` : ''}
<table><thead><tr><th>Work</th><th>Person</th><th class="n">Hours</th><th class="n">Cost</th></tr></thead><tbody>${rows}
<tr><td colspan="2">Subtotal</td><td class="n">${hoursText(labourHours)}</td><td class="n">${money(labour)}</td></tr>
<tr><td colspan="2">Contingency ${input.contingency_percent}%</td><td class="n">${hoursText(hours - labourHours)}</td><td class="n">${money(amount - labour)}</td></tr>
<tr class="total"><td colspan="2">Total budget</td><td class="n">${hoursText(hours)}</td><td class="n">${money(amount)}</td></tr></tbody></table>
${approved ? (approved.approval_note ? `<p>Note: ${esc(approved.approval_note)}</p>` : '') : '<p class="sign">Approved by: ______________________ &nbsp;&nbsp; Date: ______________</p>'}
</body></html>`;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); window.setTimeout(() => frame.remove(), 60000); };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
