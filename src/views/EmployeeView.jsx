import { useCallback, useEffect, useState } from "react";
import { rpc, ApiError } from "../lib/api.js";
import { Avatar, Modal, Spinner, Toast, useNow } from "../components/ui.jsx";
import {
  MONTHS, workedMs, breakMs, sumWorked, sumBreaks, isOnBreak, isToday, groupByDay, monthRange,
  dur, fmtTime, fmtDay, fmtDateTime, toLocalInput, fromLocalInput,
} from "../lib/time.js";

const NOTE_CHIPS = ["Oficina", "Teletreball", "Sortida a projecte", "Reunió externa"];

export default function EmployeeView({ session, onLogout }) {
  const tok = session.token;
  const now = useNow(1000);
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState("");
  const [note, setNote] = useState("");
  const [editNote, setEditNote] = useState(false);
  const [tab, setTab] = useState("today");
  const [pinModal, setPinModal] = useState(false);

  const handleErr = useCallback((e) => {
    if (e.code === "SESSIO_INVALIDA") return onLogout();
    setErr(e.message);
  }, [onLogout]);

  const load = useCallback(() => rpc("emp_state", { p_token: tok }).then(setState).catch(handleErr), [tok, handleErr]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn, params = {}, okMsg) => {
    setBusy(true); setErr("");
    try {
      await rpc(fn, { p_token: tok, ...params });
      await load();
      if (okMsg) setToast(okMsg);
      return true;
    } catch (e) { handleErr(e); return false; }
    finally { setBusy(false); }
  };

  if (!state) return <div className="page">{err ? <div className="alert alert-red">{err}</div> : <Spinner />}</div>;

  const emp = state.employee;
  const open = state.open_entry;
  const onBreak = isOnBreak(open);
  const todayEntries = state.entries.filter((e) => isToday(e.clock_in));
  const todayWorked = sumWorked(todayEntries, now);
  const todayBreaks = sumBreaks(todayEntries, now);
  const status = open ? (onBreak ? "break" : "in") : "out";

  return (
    <div className="page stack" style={{ gap: 14 }}>
      <div className="between">
        <div className="row">
          <Avatar emp={emp} size={42} status={status} />
          <div>
            <p style={{ fontWeight: 600 }}>{emp.name}</p>
            <p className="tiny" style={{ color: status === "in" ? "var(--green)" : status === "break" ? "var(--amber)" : "var(--text-2)" }}>
              {state.stale ? "Fitxatge pendent de tancar" : status === "in" ? "Treballant" : status === "break" ? "En pausa" : "Fora"}
            </p>
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn btn-sm" onClick={() => setPinModal(true)} title="Canviar el meu PIN">PIN</button>
          <button className="btn btn-sm" onClick={onLogout}>Sortir</button>
        </div>
      </div>

      {emp.pin_must_change && (
        <div className="alert alert-amber between">
          <span>Fas servir el PIN que t'ha donat l'administració. Canvia'l per un que només sàpigues tu.</span>
          <button className="btn btn-sm btn-amber" onClick={() => setPinModal(true)}>Canviar</button>
        </div>
      )}

      {err && <div className="alert alert-red">{err}</div>}

      {state.stale ? (
        <StaleEntry entry={open} busy={busy} onClose={(out, reason) => act("emp_close_stale", { p_clock_out: out, p_reason: reason }, "Fitxatge tancat i registrat")} />
      ) : (
        <>
          <div className="panel center">
            <p className="small muted">Avui treballat</p>
            <p className="big-time">{todayWorked > 0 ? dur(todayWorked) : "0h 00m"}</p>
            <p className="tiny muted" style={{ marginTop: 4 }}>
              {open ? `Entrada a les ${fmtTime(open.clock_in)}` : todayEntries[0]?.clock_out ? `Última sortida a les ${fmtTime(todayEntries[0].clock_out)}` : "Encara no has fitxat avui"}
              {todayBreaks > 0 && ` · Pauses: ${dur(todayBreaks)}`}
            </p>
          </div>

          {!open && (
            <div className="stack" style={{ gap: 8 }}>
              <input className="input" placeholder="Nota opcional (teletreball, projecte…)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
              <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                {NOTE_CHIPS.map((c) => <button key={c} className="btn btn-sm" style={note === c ? { borderColor: "var(--text)", color: "var(--text)" } : undefined} onClick={() => setNote(note === c ? "" : c)}>{c}</button>)}
              </div>
              <button className="btn btn-lg btn-green" disabled={busy} onClick={async () => { if (await act("emp_clock_in", { p_note: note }, "Entrada registrada")) setNote(""); }}>
                ▶ Fitxar entrada
              </button>
            </div>
          )}

          {open && (
            <div className="stack" style={{ gap: 8 }}>
              {onBreak ? (
                <button className="btn btn-lg btn-green" disabled={busy} onClick={() => act("emp_break_end", {}, "Pausa acabada")}>↩ Tornar de la pausa</button>
              ) : (
                <button className="btn btn-lg btn-amber" disabled={busy} onClick={() => act("emp_break_start", {}, "Pausa iniciada")}>⏸ Iniciar pausa</button>
              )}
              <button className="btn btn-lg btn-red" disabled={busy} onClick={() => act("emp_clock_out", {}, "Sortida registrada")}>⏹ Fitxar sortida</button>

              <div className="card" style={{ padding: "10px 14px" }}>
                {editNote ? (
                  <div className="row">
                    <input className="input grow" autoFocus value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Nota del fitxatge" />
                    <button className="btn btn-sm btn-green" disabled={busy} onClick={async () => { if (await act("emp_set_note", { p_note: note })) setEditNote(false); }}>Desar</button>
                  </div>
                ) : (
                  <div className="between">
                    <span className="small">{open.note ? <>📝 {open.note}</> : <span className="muted">Sense nota</span>}</span>
                    <button className="btn-link" onClick={() => { setNote(open.note || ""); setEditNote(true); }}>{open.note ? "Editar" : "Afegir nota"}</button>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      <div className="tabs" style={{ marginTop: 8 }}>
        <button className={`tab ${tab === "today" ? "active" : ""}`} onClick={() => setTab("today")}>Avui</button>
        <button className={`tab ${tab === "month" ? "active" : ""}`} onClick={() => setTab("month")}>El meu historial</button>
      </div>

      {tab === "today" ? <EntryList entries={todayEntries} now={now} empty="Sense fitxatges avui." /> : <MonthHistory tok={tok} now={now} onErr={handleErr} />}

      {pinModal && (
        <ChangePinModal
          tok={tok}
          onClose={() => setPinModal(false)}
          onDone={() => { setPinModal(false); setToast("PIN canviat"); load(); }}
          onLocked={onLogout}
          onErr={handleErr}
        />
      )}

      <Toast msg={toast} onDone={() => setToast("")} />
    </div>
  );
}

function ChangePinModal({ tok, onClose, onDone, onLocked, onErr }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [rep, setRep] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const digits = (f) => (e) => f(e.target.value.replace(/\D/g, "").slice(0, 4));

  const save = async () => {
    if (cur.length !== 4) return setErr("Escriu el teu PIN actual.");
    if (next.length !== 4) return setErr("El PIN nou ha de tenir 4 dígits.");
    if (next !== rep) return setErr("Els dos PIN nous no coincideixen.");
    setBusy(true); setErr("");
    try {
      const res = await rpc("emp_change_pin", { p_token: tok, p_current: cur, p_new: next });
      if (res.ok) return onDone();
      if (res.error === "PIN_INCORRECTE") {
        if (res.remaining === 0) return onLocked();
        setErr(`El PIN actual no és correcte. Et queden ${res.remaining} intents.`);
        setCur("");
      } else {
        setErr(new ApiError(res.error).message);
      }
    } catch (e) {
      if (e.code === "SESSIO_INVALIDA") return onErr(e);
      setErr(e.message);
    }
    setBusy(false);
  };

  return (
    <Modal onClose={onClose}>
      <p className="title">Canviar el meu PIN</p>
      <div><label className="label" htmlFor="pin-actual">PIN actual</label><input id="pin-actual" className="input" type="password" inputMode="numeric" autoComplete="current-password" value={cur} onChange={digits(setCur)} autoFocus /></div>
      <div><label className="label" htmlFor="pin-nou">PIN nou (4 dígits)</label><input id="pin-nou" className="input" type="password" inputMode="numeric" autoComplete="new-password" value={next} onChange={digits(setNext)} /></div>
      <div><label className="label" htmlFor="pin-repetit">Repeteix el PIN nou</label><input id="pin-repetit" className="input" type="password" inputMode="numeric" autoComplete="new-password" value={rep} onChange={digits(setRep)} /></div>
      <p className="tiny muted">Evita xifres repetides (1111) o seguides (1234). Ningú més, tampoc l'administració, podrà veure el teu PIN.</p>
      {err && <div className="alert alert-red">{err}</div>}
      <div className="row">
        <button className="btn grow" onClick={onClose}>Cancel·lar</button>
        <button className="btn btn-green grow" disabled={busy} onClick={save}>Desar</button>
      </div>
    </Modal>
  );
}

function EntryList({ entries, now, empty }) {
  if (!entries.length) return <p className="small muted center">{empty}</p>;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {entries.map((e) => (
        <div key={e.id} className="card" style={{ padding: "10px 14px" }}>
          <div className="between">
            <span className="small">
              {fmtTime(e.clock_in)} – {e.clock_out ? fmtTime(e.clock_out) : <span style={{ color: "var(--green)" }}>en curs</span>}
            </span>
            <span className="small" style={{ fontWeight: 600 }}>{dur(workedMs(e, now))}</span>
          </div>
          {(e.breaks.length > 0 || e.note || e.source === "admin") && (
            <p className="tiny muted" style={{ marginTop: 4 }}>
              {e.breaks.length > 0 && `Pauses: ${dur(breakMs(e, now))}`}
              {e.breaks.length > 0 && e.note && " · "}
              {e.note}
              {e.source === "admin" && <span className="badge badge-amber" style={{ marginLeft: 6 }}>registre manual</span>}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function MonthHistory({ tok, now, onErr }) {
  const d = new Date();
  const [ym, setYm] = useState({ y: d.getFullYear(), m: d.getMonth() });
  const [entries, setEntries] = useState(null);

  useEffect(() => {
    setEntries(null);
    const { from, to } = monthRange(ym.y, ym.m);
    rpc("emp_entries", { p_token: tok, p_from: from.toISOString(), p_to: to.toISOString() }).then(setEntries).catch(onErr);
  }, [ym, tok, onErr]);

  const shift = (k) => setYm(({ y, m }) => { const x = new Date(y, m + k, 1); return { y: x.getFullYear(), m: x.getMonth() }; });
  const days = groupByDay(entries || []);

  return (
    <div className="stack">
      <div className="between">
        <button className="btn btn-sm" onClick={() => shift(-1)}>‹</button>
        <span style={{ fontWeight: 600 }}>{MONTHS[ym.m]} {ym.y}</span>
        <button className="btn btn-sm" onClick={() => shift(1)} disabled={ym.y === d.getFullYear() && ym.m === d.getMonth()}>›</button>
      </div>
      {!entries ? <Spinner /> : (
        <>
          <div className="panel between">
            <span className="small muted">{Object.keys(days).length} {Object.keys(days).length === 1 ? "dia treballat" : "dies treballats"}</span>
            <span style={{ fontWeight: 600 }}>{dur(sumWorked(entries, now))}</span>
          </div>
          {Object.keys(days).length === 0 && <p className="small muted center">Sense registres aquest mes.</p>}
          {Object.entries(days).sort(([a], [b]) => b.localeCompare(a)).map(([k, recs]) => (
            <div key={k} className="card" style={{ padding: "10px 14px" }}>
              <div className="between">
                <span className="small" style={{ fontWeight: 600 }}>{fmtDay(recs[0].clock_in)}</span>
                <span className="small" style={{ fontWeight: 600 }}>{dur(sumWorked(recs, now))}</span>
              </div>
              <p className="tiny muted" style={{ marginTop: 3 }}>
                {recs.map((e) => `${fmtTime(e.clock_in)}–${e.clock_out ? fmtTime(e.clock_out) : "…"}`).join(" · ")}
                {sumBreaks(recs, now) > 0 && ` · Pauses ${dur(sumBreaks(recs, now))}`}
              </p>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function StaleEntry({ entry, busy, onClose }) {
  const [out, setOut] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");

  const submit = () => {
    if (!out) return setErr("Indica l'hora real de sortida.");
    const o = new Date(out);
    if (o <= new Date(entry.clock_in) || o > new Date()) return setErr("L'hora ha de ser posterior a l'entrada i no pot ser futura.");
    if (!reason.trim()) return setErr("Explica breument què va passar.");
    setErr("");
    onClose(fromLocalInput(out), reason);
  };

  return (
    <div className="card warn stack">
      <p style={{ fontWeight: 600, color: "var(--amber)" }}>Tens un fitxatge obert des de {fmtDateTime(entry.clock_in)}</p>
      <p className="small muted">Sembla que et vas oblidar de fitxar la sortida. Indica a quina hora vas acabar realment. El canvi quedarà registrat i l'administració el podrà revisar.</p>
      <div>
        <label className="label">Hora real de sortida</label>
        <input type="datetime-local" className="input" value={out} min={toLocalInput(entry.clock_in)} max={toLocalInput(new Date())} onChange={(e) => setOut(e.target.value)} />
      </div>
      <div>
        <label className="label">Motiu</label>
        <input className="input" value={reason} maxLength={200} placeholder="Ex.: Em vaig oblidar de fitxar en marxar" onChange={(e) => setReason(e.target.value)} />
      </div>
      {err && <p className="small" style={{ color: "var(--red)" }}>{err}</p>}
      <button className="btn btn-amber btn-block" disabled={busy} onClick={submit}>Tancar el fitxatge</button>
    </div>
  );
}
