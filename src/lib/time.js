// Utilitats de temps compartides per tota l'app (sense dependències del navegador)

export const MONTHS = ["Gener","Febrer","Març","Abril","Maig","Juny","Juliol","Agost","Setembre","Octubre","Novembre","Desembre"];

const t = (d) => (d == null ? null : new Date(d).getTime());

/** Temps de pausa d'un fitxatge, en ms. Una pausa oberta compta fins ara (o fins a la sortida). */
export function breakMs(entry, now = Date.now()) {
  const end = t(entry.clock_out) ?? now;
  return (entry.breaks || []).reduce((acc, b) => {
    const s = t(b.start);
    const e = t(b.end) ?? Math.min(now, end);
    return acc + Math.max(0, e - s);
  }, 0);
}

/** Temps efectiu treballat d'un fitxatge (durada menys pauses), en ms. */
export function workedMs(entry, now = Date.now()) {
  const start = t(entry.clock_in);
  const end = t(entry.clock_out) ?? now;
  return Math.max(0, end - start - breakMs(entry, now));
}

export const sumWorked = (entries, now = Date.now()) =>
  (entries || []).reduce((a, e) => a + workedMs(e, now), 0);

export const sumBreaks = (entries, now = Date.now()) =>
  (entries || []).reduce((a, e) => a + breakMs(e, now), 0);

export const isOnBreak = (entry) => !!entry && (entry.breaks || []).some((b) => !b.end);

/** Clau de dia local AAAA-MM-DD */
export const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

export const isToday = (d) => dayKey(d) === dayKey(new Date());

export function monthRange(year, month) {
  return { from: new Date(year, month, 1), to: new Date(year, month + 1, 1) };
}

export function dayRange(date = new Date()) {
  const from = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return { from, to: new Date(from.getTime() + 86400000) };
}

// ---- Formats ----
export const dur = (ms) => {
  const m = Math.floor(ms / 60000);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};
export const hhmm = (ms) => {
  const m = Math.round(ms / 60000);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};
export const decHours = (ms) => (ms / 3600000).toFixed(2).replace(".", ",");
export const fmtTime = (d) => new Date(d).toLocaleTimeString("ca-ES", { hour: "2-digit", minute: "2-digit" });
export const fmtClock = (d) => new Date(d).toLocaleTimeString("ca-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const fmtDay = (d) => cap(new Date(d).toLocaleDateString("ca-ES", { weekday: "short", day: "numeric", month: "short" }));
export const fmtDate = (d) => new Date(d).toLocaleDateString("ca-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
export const fmtLongDate = (d) => cap(new Date(d).toLocaleDateString("ca-ES", { weekday: "long", day: "numeric", month: "long" }));
export const fmtDateTime = (d) => `${fmtDate(d)} ${fmtTime(d)}`;

/** Converteix una data a valor per a <input type="datetime-local"> (hora local) */
export const toLocalInput = (d) => {
  if (!d) return "";
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
};
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

/** Agrupa fitxatges per dia (clau AAAA-MM-DD segons l'hora d'entrada) */
export function groupByDay(entries) {
  const out = {};
  for (const e of entries || []) (out[dayKey(e.clock_in)] ||= []).push(e);
  return out;
}
