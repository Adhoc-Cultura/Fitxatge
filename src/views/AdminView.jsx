import { useCallback, useEffect, useMemo, useState } from "react";
import { rpc } from "../lib/api.js";
import { Avatar, Spinner, Toast, useNow } from "../components/ui.jsx";
import { EntryModal, EmployeeModal, AdminPinModal } from "./AdminModals.jsx";
import { downloadCSV, printReport } from "../lib/export.js";
import {
  MONTHS, workedMs, breakMs, sumWorked, sumBreaks, isOnBreak, isToday, groupByDay, monthRange, dayRange,
  dur, fmtTime, fmtDay, fmtDateTime, fmtClock, fmtLongDate,
} from "../lib/time.js";

const TABS = [["now", "Ara"], ["entries", "Registres"], ["people", "Equip"], ["reports", "Informes"], ["audit", "Canvis"]];

export default function AdminView({ session, onLogout }) {
  const tok = session.token;
  const [tab, setTab] = useState("now");
  const [ov, setOv] = useState(null);
  const [toast, setToast] = useState("");
  const [modal, setModal] = useState(null); // {type, data}
  const [version, setVersion] = useState(0);
  const now = useNow(1000);

  const onErr = useCallback((e) => (e.code === "SESSIO_INVALIDA" ? onLogout() : setToast(e.message)), [onLogout]);
  const loadOv = useCallback(() => rpc("admin_overview", { p_token: tok }).then(setOv).catch(onErr), [tok, onErr]);
  useEffect(() => { loadOv(); }, [loadOv, version]);

  const saved = (msg) => { setModal(null); setToast(msg); setVersion((v) => v + 1); };

  if (!ov) return <div className="page"><Spinner /></div>;
  const employees = ov.employees;
  const stale = ov.open_entries.filter((e) => now - new Date(e.clock_in) > ov.max_open_hours * 3600e3);
  const empById = Object.fromEntries(employees.map((e) => [e.id, e]));

  return (
    <div className="page-wide stack" style={{ gap: 16 }}>
      <div className="between" style={{ alignItems: "flex-start" }}>
        <div>
          <p className="h1" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtClock(now)}</p>
          <p className="small muted">{fmtLongDate(now)}</p>
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={() => setModal({ type: "pin" })} title="Canviar PIN d'administració">PIN</button>
          <button className="btn btn-sm" onClick={onLogout}>Sortir</button>
        </div>
      </div>

      {ov.pin_default && (
        <div className="alert alert-red between">
          <span>Encara fas servir el PIN d'administració per defecte (123456). Canvia'l ara.</span>
          <button className="btn btn-sm btn-red" onClick={() => setModal({ type: "pin" })}>Canviar</button>
        </div>
      )}

      {stale.length > 0 && (
        <div className="card warn stack" style={{ gap: 8 }}>
          <p style={{ fontWeight: 600, color: "var(--amber)" }}>Fitxatges oberts de fa més de {ov.max_open_hours} hores</p>
          {stale.map((e) => (
            <div key={e.id} className="between">
              <span className="small">{empById[e.employee_id]?.name} · entrada {fmtDateTime(e.clock_in)}</span>
              <button className="btn btn-sm btn-amber" onClick={() => setModal({ type: "entry", data: e })}>Corregir</button>
            </div>
          ))}
        </div>
      )}

      <div className="tabs">
        {TABS.map(([k, l]) => <button key={k} className={`tab ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === "now" && <NowTab tok={tok} employees={employees} openEntries={ov.open_entries} now={now} version={version} onErr={onErr} onRefresh={loadOv} />}
      {tab === "entries" && <EntriesTab tok={tok} employees={employees} empById={empById} now={now} version={version} onErr={onErr} onEdit={(e) => setModal({ type: "entry", data: e })} />}
      {tab === "people" && <PeopleTab tok={tok} employees={employees} ov={ov} onErr={onErr} onEdit={(emp) => setModal({ type: "emp", data: emp })} onChanged={saved} />}
      {tab === "reports" && <ReportsTab tok={tok} employees={employees} now={now} onErr={onErr} />}
      {tab === "audit" && <AuditTab tok={tok} version={version} onErr={onErr} />}

      {modal?.type === "entry" && <EntryModal tok={tok} entry={modal.data} employees={employees} defaultEmployeeId={modal.empId} onClose={() => setModal(null)} onSaved={saved} onErr={onErr} />}
      {modal?.type === "emp" && <EmployeeModal tok={tok} emp={modal.data} onClose={() => setModal(null)} onSaved={saved} onErr={onErr} />}
      {modal?.type === "pin" && <AdminPinModal tok={tok} onClose={() => setModal(null)} onSaved={saved} onErr={onErr} />}

      <Toast msg={toast} onDone={() => setToast("")} />
    </div>
  );
}

function useEntries(tok, from, to, version, onErr) {
  const [entries, setEntries] = useState(null);
  const f = from.toISOString(), t = to.toISOString();
  useEffect(() => {
    let alive = true;
    rpc("admin_entries", { p_token: tok, p_from: f, p_to: t }).then((d) => alive && setEntries(d)).catch(onErr);
    return () => { alive = false; };
  }, [tok, f, t, version, onErr]);
  return entries;
}

function useMonthPicker() {
  const d = new Date();
  const [ym, setYm] = useState({ y: d.getFullYear(), m: d.getMonth() });
  const shift = (k) => setYm(({ y, m }) => { const x = new Date(y, m + k, 1); return { y: x.getFullYear(), m: x.getMonth() }; });
  const isCurrent = ym.y === d.getFullYear() && ym.m === d.getMonth();
  const range = useMemo(() => monthRange(ym.y, ym.m), [ym]);
  const picker = (
    <div className="row">
      <button className="btn btn-sm" onClick={() => shift(-1)} aria-label="Mes anterior">‹</button>
      <span style={{ fontWeight: 600, minWidth: 120, textAlign: "center" }}>{MONTHS[ym.m]} {ym.y}</span>
      <button className="btn btn-sm" onClick={() => shift(1)} disabled={isCurrent} aria-label="Mes següent">›</button>
    </div>
  );
  return { ...ym, range, picker };
}

// ---------------- Ara ----------------
function NowTab({ tok, employees, openEntries, now, version, onErr, onRefresh }) {
  const today = useMemo(() => dayRange(), []);
  const [tick, setTick] = useState(0);
  const entries = useEntries(tok, today.from, today.to, version + tick, onErr);

  // Refresc automàtic cada 30 s per veure qui entra i surt
  useEffect(() => {
    const t = setInterval(() => { setTick((x) => x + 1); onRefresh(); }, 30000);
    return () => clearInterval(t);
  }, [onRefresh]);

  if (!entries) return <Spinner />;
  const active = employees.filter((e) => e.active);
  const openBy = Object.fromEntries(openEntries.map((e) => [e.employee_id, e]));
  const countIn = active.filter((e) => openBy[e.id] && !isOnBreak(openBy[e.id])).length;
  const countBreak = active.filter((e) => openBy[e.id] && isOnBreak(openBy[e.id])).length;

  if (active.length === 0) return <p className="muted small">Encara no hi ha ningú a l'equip. Afegeix-hi persones des de la pestanya «Equip».</p>;

  return (
    <div className="stack">
      <div className="row" style={{ gap: 8 }}>
        <span className="badge badge-green">{countIn} treballant</span>
        {countBreak > 0 && <span className="badge badge-amber">{countBreak} en pausa</span>}
        <span className="badge badge-grey">{active.length - countIn - countBreak} fora</span>
      </div>
      <div className="grid-cards">
        {active.map((emp) => {
          const open = openBy[emp.id];
          const mine = entries.filter((e) => e.employee_id === emp.id);
          if (open && !mine.find((e) => e.id === open.id)) mine.push(open);
          const worked = sumWorked(mine.filter((e) => isToday(e.clock_in) || e.id === open?.id), now);
          const last = mine.filter((e) => e.clock_out).sort((a, b) => new Date(b.clock_out) - new Date(a.clock_out))[0];
          const st = open ? (isOnBreak(open) ? "break" : "in") : "out";
          return (
            <div key={emp.id} className={`card ${st === "in" ? "live" : ""}`}>
              <div className="row">
                <Avatar emp={emp} size={40} status={st} />
                <div className="grow">
                  <p style={{ fontWeight: 600, fontSize: 14 }}>{emp.name}</p>
                  <p className="tiny" style={{ color: st === "in" ? "var(--green)" : st === "break" ? "var(--amber)" : "var(--text-2)" }}>
                    {open ? `${st === "break" ? "En pausa" : "Dins"} des de les ${fmtTime(open.clock_in)}` : last ? `Sortida a les ${fmtTime(last.clock_out)}` : "Sense fitxatges avui"}
                  </p>
                  {open?.note && <p className="tiny muted">📝 {open.note}</p>}
                </div>
                <span className="small" style={{ fontWeight: 600 }}>{worked > 0 ? dur(worked) : "—"}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- Registres ----------------
function EntriesTab({ tok, employees, empById, now, version, onErr, onEdit }) {
  const mp = useMonthPicker();
  const [who, setWho] = useState("all");
  const entries = useEntries(tok, mp.range.from, mp.range.to, version, onErr);
  const list = (entries || []).filter((e) => who === "all" || e.employee_id === who).sort((a, b) => new Date(b.clock_in) - new Date(a.clock_in));

  return (
    <div className="stack">
      <div className="between" style={{ flexWrap: "wrap" }}>
        {mp.picker}
        <div className="row">
          <select className="input" style={{ width: "auto" }} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="all">Tothom</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}{e.active ? "" : " (inactiu)"}</option>)}
          </select>
          <button className="btn btn-sm btn-green" onClick={() => onEdit({ employee_id: who !== "all" ? who : undefined })}>+ Afegir</button>
        </div>
      </div>
      {!entries ? <Spinner /> : (
        <>
          <div className="panel between">
            <span className="small muted">{list.length} fitxatges · {Object.keys(groupByDay(list)).length} dies</span>
            <span className="small">Treballat <b>{dur(sumWorked(list, now))}</b> · Pauses {dur(sumBreaks(list, now))}</span>
          </div>
          {list.length === 0 ? <p className="small muted center">Sense registres.</p> : (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Dia</th>{who === "all" && <th>Persona</th>}<th>Entrada</th><th>Sortida</th><th className="num">Pauses</th><th className="num">Treballat</th><th className="hide-sm">Nota</th></tr></thead>
                <tbody>
                  {list.map((e) => (
                    <tr key={e.id} className="clickable" onClick={() => onEdit(e)} title="Clica per corregir">
                      <td style={{ whiteSpace: "nowrap" }}>{fmtDay(e.clock_in)}</td>
                      {who === "all" && <td>{empById[e.employee_id]?.name}</td>}
                      <td>{fmtTime(e.clock_in)}</td>
                      <td>{e.clock_out ? fmtTime(e.clock_out) : <span className="badge badge-green">en curs</span>}</td>
                      <td className="num">{e.breaks.length ? dur(breakMs(e, now)) : "—"}</td>
                      <td className="num"><b>{dur(workedMs(e, now))}</b></td>
                      <td className="hide-sm">{e.note}{e.source === "admin" && <span className="badge badge-amber" style={{ marginLeft: 6 }}>manual</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------- Equip ----------------
function PeopleTab({ tok, employees, ov, onErr, onEdit, onChanged }) {
  const [confirm, setConfirm] = useState(null);
  const openIds = new Set(ov.open_entries.map((e) => e.employee_id));

  const toggleActive = async (emp) => {
    try {
      await rpc("admin_set_employee_active", { p_token: tok, p_id: emp.id, p_active: !emp.active });
      setConfirm(null);
      onChanged(emp.active ? `${emp.name} desactivat/da` : `${emp.name} reactivat/da`);
    } catch (e) { setConfirm(null); onErr(e); }
  };

  return (
    <div className="stack">
      <div className="between">
        <p className="small muted">{employees.filter((e) => e.active).length} persones actives</p>
        <button className="btn btn-sm btn-green" onClick={() => onEdit(null)}>+ Afegir persona</button>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        {employees.map((emp) => (
          <div key={emp.id} className="card row" style={{ opacity: emp.active ? 1 : 0.6 }}>
            <Avatar emp={emp} size={40} />
            <div className="grow">
              <p style={{ fontWeight: 600, fontSize: 14 }}>{emp.name}</p>
              <p className="tiny">
                {!emp.active && <span className="badge badge-grey">Inactiu</span>}
                {emp.active && emp.pin_must_change && <span className="badge badge-amber" style={{ marginLeft: 4 }}>PIN provisional</span>}
                {emp.locked && <span className="badge badge-red" style={{ marginLeft: 4 }}>Bloquejat per intents</span>}
                {openIds.has(emp.id) && <span className="badge badge-green" style={{ marginLeft: 4 }}>Fitxatge obert</span>}
              </p>
            </div>
            <button className="btn btn-sm" onClick={() => onEdit(emp)}>Editar</button>
            <button className="btn btn-sm" style={{ color: emp.active ? "var(--red)" : "var(--green)" }} onClick={() => (emp.active ? setConfirm(emp) : toggleActive(emp))}>
              {emp.active ? "Desactivar" : "Reactivar"}
            </button>
          </div>
        ))}
      </div>
      <p className="tiny muted">Les persones no s'esborren: es desactiven perquè els seus registres s'han de conservar com a mínim quatre anys.</p>
      {confirm && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setConfirm(null)}>
          <div className="modal">
            <p className="title">Desactivar {confirm.name}?</p>
            <p className="small muted">No podrà fitxar ni apareixerà a la llista. Els seus registres es conserven i es pot reactivar quan calgui.</p>
            <div className="row">
              <button className="btn grow" onClick={() => setConfirm(null)}>Cancel·lar</button>
              <button className="btn btn-red grow" onClick={() => toggleActive(confirm)}>Desactivar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Informes ----------------
function ReportsTab({ tok, employees, now, onErr }) {
  const mp = useMonthPicker();
  const entries = useEntries(tok, mp.range.from, mp.range.to, 0, onErr);
  const rows = employees
    .map((emp) => {
      const recs = (entries || []).filter((e) => e.employee_id === emp.id);
      return { emp, recs, days: Object.keys(groupByDay(recs)).length, worked: sumWorked(recs, now), breaks: sumBreaks(recs, now) };
    })
    .filter((r) => r.emp.active || r.recs.length);

  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <div className="between" style={{ flexWrap: "wrap" }}>
        {mp.picker}
        <div className="row">
          <button className="btn btn-sm" disabled={!entries} onClick={() => downloadCSV(entries, employees, mp.y, mp.m)}>⬇ CSV / Excel</button>
          <button className="btn btn-sm btn-green" disabled={!entries} onClick={() => printReport(entries, employees, mp.y, mp.m)}>🖨 Informe PDF</button>
        </div>
      </div>
      {!entries ? <Spinner /> : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Persona</th><th className="num">Dies</th><th className="num">Treballat</th><th className="num">Pauses</th><th className="num">Mitjana/dia</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.emp.id}>
                  <td><div className="row"><Avatar emp={r.emp} size={28} />{r.emp.name}</div></td>
                  <td className="num">{r.days}</td>
                  <td className="num"><b>{r.recs.length ? dur(r.worked) : "—"}</b></td>
                  <td className="num">{r.recs.length ? dur(r.breaks) : "—"}</td>
                  <td className="num">{r.days ? dur(r.worked / r.days) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="tiny muted">L'informe PDF s'obre en una pestanya nova llesta per imprimir o desar com a PDF, amb una pàgina per persona i espai per signar. El CSV s'obre directament amb Excel.</p>
    </div>
  );
}

// ---------------- Historial de canvis ----------------
const ACTIONS = {
  create: ["Fitxatge afegit", "badge-green"],
  update: ["Fitxatge corregit", "badge-amber"],
  delete: ["Fitxatge arxivat", "badge-red"],
  close_stale: ["Oblit tancat per la persona", "badge-amber"],
  employee_create: ["Persona afegida", "badge-grey"],
  employee_update: ["Persona modificada", "badge-grey"],
  employee_deactivate: ["Persona desactivada", "badge-grey"],
  employee_activate: ["Persona reactivada", "badge-grey"],
  admin_pin_change: ["PIN admin canviat", "badge-grey"],
  pin_change_self: ["PIN canviat per la persona", "badge-grey"],
};

const span = (d) => (d ? `${fmtDateTime(d.clock_in)} – ${d.clock_out ? fmtTime(d.clock_out) : "obert"}${d.breaks?.length ? ` (${d.breaks.length} ${d.breaks.length > 1 ? "pauses" : "pausa"})` : ""}` : "");

function AuditTab({ tok, version, onErr }) {
  const mp = useMonthPicker();
  const [rows, setRows] = useState(null);
  const f = mp.range.from.toISOString(), t = mp.range.to.toISOString();
  useEffect(() => {
    setRows(null);
    rpc("admin_audit", { p_token: tok, p_from: f, p_to: t }).then(setRows).catch(onErr);
  }, [tok, f, t, version, onErr]);

  return (
    <div className="stack">
      <div className="between">{mp.picker}<span className="tiny muted">Aquest registre no es pot modificar ni esborrar.</span></div>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="small muted center">Cap canvi aquest mes.</p> : (
        <div className="stack" style={{ gap: 8 }}>
          {rows.map((r) => {
            const [label, cls] = ACTIONS[r.action] || [r.action, "badge-grey"];
            const isEntry = ["create", "update", "delete", "close_stale"].includes(r.action);
            return (
              <div key={r.id} className="card" style={{ padding: "10px 14px" }}>
                <div className="between" style={{ flexWrap: "wrap" }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className={`badge ${cls}`}>{label}</span>
                    <span className="small" style={{ fontWeight: 600 }}>{r.employee_name || ""}</span>
                  </div>
                  <span className="tiny muted">{fmtDateTime(r.changed_at)} · per {r.changed_by === "admin" ? "administració" : r.changed_by}</span>
                </div>
                {isEntry && (
                  <p className="diff" style={{ marginTop: 6 }}>
                    {r.old_data && <del>{span(r.old_data)}</del>}
                    {r.old_data && r.new_data && " → "}
                    {r.new_data && <ins>{span(r.new_data)}</ins>}
                  </p>
                )}
                {r.reason && <p className="tiny" style={{ marginTop: 4 }}>Motiu: {r.reason}</p>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
