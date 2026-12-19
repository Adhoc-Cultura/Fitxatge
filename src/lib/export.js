import { MONTHS, workedMs, breakMs, sumWorked, sumBreaks, groupByDay, dur, hhmm, decHours, fmtDate, fmtTime, fmtDay } from "./time.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const csvCell = (v) => {
  const s = String(v ?? "");
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Construeix el CSV (separador ; i BOM perquè l'Excel en català/castellà l'obri bé) */
export function buildCSV(entries, employees, now = Date.now()) {
  const byId = Object.fromEntries(employees.map((e) => [e.id, e]));
  const head = ["Treballador/a", "Data", "Entrada", "Sortida", "Pauses (min)", "Temps treballat", "Hores (decimal)", "Nota", "Origen"];
  const rows = [...entries]
    .sort((a, b) => (byId[a.employee_id]?.name || "").localeCompare(byId[b.employee_id]?.name || "") || new Date(a.clock_in) - new Date(b.clock_in))
    .map((e) => [
      byId[e.employee_id]?.name || "—",
      fmtDate(e.clock_in),
      fmtTime(e.clock_in),
      e.clock_out ? fmtTime(e.clock_out) : "En curs",
      Math.round(breakMs(e, now) / 60000),
      hhmm(workedMs(e, now)),
      decHours(workedMs(e, now)),
      e.note || "",
      e.source === "admin" ? "Administració" : "Treballador/a",
    ]);
  return "\uFEFF" + [head, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
}

export function downloadCSV(entries, employees, year, month) {
  const blob = new Blob([buildCSV(entries, employees)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `fitxatges-${year}-${String(month + 1).padStart(2, "0")}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Informe mensual imprimible: resum de l'equip i una pàgina per persona amb espai per signar */
export function buildReportHTML(entries, employees, year, month, now = Date.now()) {
  const title = `Registre de jornada · ${MONTHS[month]} ${year}`;
  const people = employees
    .map((emp) => {
      const recs = entries.filter((e) => e.employee_id === emp.id).sort((a, b) => new Date(a.clock_in) - new Date(b.clock_in));
      return { emp, recs, days: Object.keys(groupByDay(recs)).length, worked: sumWorked(recs, now), breaks: sumBreaks(recs, now) };
    })
    .filter((p) => p.recs.length > 0 || p.emp.active);

  const summary = people.map((p) => `<tr><td>${esc(p.emp.name)}</td><td>${p.days}</td><td>${p.recs.length ? dur(p.worked) : "—"}</td><td>${p.recs.length ? dur(p.breaks) : "—"}</td><td>${p.days ? dur(p.worked / p.days) : "—"}</td></tr>`).join("");

  const detail = people.map((p) => `
    <section class="person">
      <h2>${esc(p.emp.name)}</h2>
      <p class="meta">${MONTHS[month]} ${year} · ${p.days} dies · Total treballat: <b>${p.recs.length ? dur(p.worked) : "0h 00m"}</b></p>
      ${p.recs.length === 0 ? `<p class="empty">Sense registres aquest mes.</p>` : `
      <table><thead><tr><th>Dia</th><th>Entrada</th><th>Sortida</th><th>Pauses</th><th>Treballat</th><th>Nota</th></tr></thead><tbody>
      ${p.recs.map((e) => `<tr><td>${fmtDay(e.clock_in)}</td><td>${fmtTime(e.clock_in)}</td><td>${e.clock_out ? fmtTime(e.clock_out) : "En curs"}</td><td>${hhmm(breakMs(e, now))}</td><td>${hhmm(workedMs(e, now))}</td><td>${esc(e.note)}${e.source === "admin" ? ' <span class="tag">registre manual</span>' : ""}</td></tr>`).join("")}
      </tbody></table>`}
      <div class="sign"><div>Signatura treballador/a</div><div>Signatura empresa</div></div>
    </section>`).join("");

  return `<!DOCTYPE html><html lang="ca"><head><meta charset="UTF-8"><title>${esc(title)}</title><style>
  @page{size:A4;margin:16mm}
  body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#222;margin:0}
  h1{font-size:18px;margin:0 0 2px}h2{font-size:14px;margin:0 0 4px}
  .sub,.meta{color:#666;margin:0 0 14px}
  table{width:100%;border-collapse:collapse;margin-bottom:14px}
  th{background:#f2f2f2;text-align:left;padding:6px 8px;border-bottom:1px solid #ccc;font-size:10px}
  td{padding:5px 8px;border-bottom:0.5px solid #e5e5e5;vertical-align:top}
  .person{page-break-before:always}
  .empty{color:#999}.tag{font-size:9px;color:#854F0B;background:#FAEEDA;padding:1px 5px;border-radius:8px}
  .sign{display:flex;gap:40px;margin-top:40px}.sign div{flex:1;border-top:1px solid #999;padding-top:4px;color:#666}
  </style></head><body>
  <h1>${esc(title)}</h1>
  <p class="sub">Adhoc Cultura · Generat el ${fmtDate(now)} a les ${fmtTime(now)}</p>
  <table><thead><tr><th>Treballador/a</th><th>Dies</th><th>Temps treballat</th><th>Pauses</th><th>Mitjana diària</th></tr></thead><tbody>${summary}</tbody></table>
  ${detail}
  </body></html>`;
}

export function printReport(entries, employees, year, month) {
  const html = buildReportHTML(entries, employees, year, month);
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const win = window.open(url, "_blank");
  if (win) {
    win.addEventListener("load", () => setTimeout(() => win.print(), 300));
  } else {
    // Finestres emergents bloquejades: descarreguem l'HTML per obrir-lo i imprimir-lo
    const a = document.createElement("a");
    a.href = url;
    a.download = `registre-${year}-${String(month + 1).padStart(2, "0")}.html`;
    a.click();
  }
}
