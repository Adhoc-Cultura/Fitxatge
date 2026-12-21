import { useState } from "react";
import { rpc } from "../lib/api.js";
import { Avatar, COLORS, Modal } from "../components/ui.jsx";
import { toLocalInput, fromLocalInput, workedMs, dur } from "../lib/time.js";

/** Crear o corregir un fitxatge. Tot canvi demana motiu i queda auditat. */
export function EntryModal({ tok, entry, employees, defaultEmployeeId, onClose, onSaved, onErr }) {
  const isNew = !entry?.id;
  const [empId, setEmpId] = useState(entry?.employee_id || defaultEmployeeId || employees.find((e) => e.active)?.id || "");
  const [cin, setCin] = useState(toLocalInput(entry?.clock_in) || toLocalInput(new Date(new Date().setHours(9, 0, 0, 0))));
  const [cout, setCout] = useState(toLocalInput(entry?.clock_out) || (isNew ? toLocalInput(new Date(new Date().setHours(17, 0, 0, 0))) : ""));
  const [note, setNote] = useState(entry?.note || "");
  const [breaks, setBreaks] = useState((entry?.breaks || []).map((b) => ({ start: toLocalInput(b.start), end: toLocalInput(b.end) })));
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const preview = cin ? workedMs({
    clock_in: fromLocalInput(cin), clock_out: fromLocalInput(cout) || new Date().toISOString(),
    breaks: breaks.filter((b) => b.start).map((b) => ({ start: fromLocalInput(b.start), end: fromLocalInput(b.end) })),
  }) : 0;

  const setBreak = (i, k, v) => setBreaks((bs) => bs.map((b, j) => (j === i ? { ...b, [k]: v } : b)));

  const save = async () => {
    if (!empId) return setErr("Tria la persona.");
    if (!cin) return setErr("Indica l'hora d'entrada.");
    if (!reason.trim()) return setErr("Cal indicar el motiu del canvi.");
    setBusy(true); setErr("");
    try {
      await rpc("admin_save_entry", {
        p_token: tok, p_id: entry?.id || null, p_employee_id: empId,
        p_clock_in: fromLocalInput(cin), p_clock_out: fromLocalInput(cout), p_note: note,
        p_breaks: breaks.filter((b) => b.start).map((b) => ({ start: fromLocalInput(b.start), end: fromLocalInput(b.end) })),
        p_reason: reason,
      });
      onSaved(isNew ? "Fitxatge afegit" : "Fitxatge corregit");
    } catch (e) {
      if (e.code === "SESSIO_INVALIDA") return onErr(e);
      setErr(e.message);
    }
    setBusy(false);
  };

  const archive = async () => {
    if (!reason.trim()) return setErr("Cal indicar el motiu per arxivar el fitxatge.");
    setBusy(true); setErr("");
    try {
      await rpc("admin_delete_entry", { p_token: tok, p_id: entry.id, p_reason: reason });
      onSaved("Fitxatge arxivat");
    } catch (e) {
      if (e.code === "SESSIO_INVALIDA") return onErr(e);
      setErr(e.message);
    }
    setBusy(false);
  };

  return (
    <Modal onClose={onClose} wide>
      <p className="title">{isNew ? "Afegir fitxatge" : "Corregir fitxatge"}</p>
      <div>
        <label className="label">Persona</label>
        <select className="input" value={empId} disabled={!isNew} onChange={(e) => setEmpId(e.target.value)}>
          {employees.filter((e) => e.active || e.id === empId).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </div>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="grow"><label className="label">Entrada</label><input type="datetime-local" className="input" value={cin} onChange={(e) => setCin(e.target.value)} /></div>
        <div className="grow"><label className="label">Sortida</label><input type="datetime-local" className="input" value={cout} onChange={(e) => setCout(e.target.value)} /></div>
      </div>
      {!cout && <p className="tiny" style={{ color: "var(--amber)" }}>Sense sortida, el fitxatge queda obert.</p>}

      <div>
        <div className="between" style={{ marginBottom: 6 }}>
          <span className="label" style={{ margin: 0 }}>Pauses</span>
          <button className="btn-link" onClick={() => setBreaks((b) => [...b, { start: cin, end: "" }])}>+ Afegir pausa</button>
        </div>
        {breaks.length === 0 && <p className="tiny muted">Cap pausa.</p>}
        <div className="stack" style={{ gap: 6 }}>
          {breaks.map((b, i) => (
            <div key={i} className="row">
              <input type="datetime-local" className="input grow" value={b.start} onChange={(e) => setBreak(i, "start", e.target.value)} aria-label="Inici pausa" />
              <input type="datetime-local" className="input grow" value={b.end} onChange={(e) => setBreak(i, "end", e.target.value)} aria-label="Fi pausa" />
              <button className="btn btn-sm" onClick={() => setBreaks((bs) => bs.filter((_, j) => j !== i))} aria-label="Treure pausa">✕</button>
            </div>
          ))}
        </div>
      </div>

      <div><label className="label">Nota</label><input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="panel between" style={{ padding: "10px 14px" }}><span className="small muted">Temps treballat resultant</span><b>{dur(preview)}</b></div>
      <div>
        <label className="label">Motiu del canvi (obligatori)</label>
        <input className="input" value={reason} maxLength={300} placeholder="Ex.: Oblit de fitxatge comunicat per la persona" onChange={(e) => setReason(e.target.value)} />
      </div>
      {err && <div className="alert alert-red">{err}</div>}

      {confirmDel ? (
        <div className="stack" style={{ gap: 8 }}>
          <p className="small">El fitxatge deixarà de comptar, però es conservarà a l'historial de canvis.</p>
          <div className="row">
            <button className="btn grow" onClick={() => setConfirmDel(false)}>Cancel·lar</button>
            <button className="btn btn-red grow" disabled={busy} onClick={archive}>Arxivar</button>
          </div>
        </div>
      ) : (
        <div className="row">
          {!isNew && <button className="btn" style={{ color: "var(--red)" }} onClick={() => setConfirmDel(true)}>Arxivar</button>}
          <button className="btn grow" onClick={onClose}>Cancel·lar</button>
          <button className="btn btn-green grow" disabled={busy} onClick={save}>{isNew ? "Afegir" : "Desar"}</button>
        </div>
      )}
    </Modal>
  );
}

export function EmployeeModal({ tok, emp, onClose, onSaved, onErr }) {
  const isNew = !emp;
  const [name, setName] = useState(emp?.name || "");
  const [pin, setPin] = useState("");
  const [colIdx, setColIdx] = useState(Math.max(0, COLORS.findIndex((c) => c.color.toLowerCase() === (emp?.color || "").toLowerCase())));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const col = COLORS[colIdx];
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");

  const save = async () => {
    if (!name.trim()) return setErr("El nom és obligatori.");
    if ((isNew || pin) && !/^\d{4}$/.test(pin)) return setErr("El PIN ha de tenir exactament 4 dígits.");
    setBusy(true); setErr("");
    try {
      await rpc("admin_save_employee", { p_token: tok, p_id: emp?.id || null, p_name: name, p_color: col.color, p_bg: col.bg, p_pin: pin || null });
      onSaved(isNew ? "Persona afegida" : "Canvis desats");
    } catch (e) {
      if (e.code === "SESSIO_INVALIDA") return onErr(e);
      setErr(e.message);
    }
    setBusy(false);
  };

  return (
    <Modal onClose={onClose}>
      <p className="title">{isNew ? "Nova persona" : "Editar persona"}</p>
      <div><label className="label">Nom complet</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom Cognom" autoFocus /></div>
      <div>
        <label className="label">{isNew ? "PIN (4 dígits)" : "Nou PIN (deixa-ho buit per mantenir l'actual)"}</label>
        <input className="input" inputMode="numeric" value={pin} maxLength={4} placeholder={isNew ? "1234" : "····"} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} />
        {!isNew && <p className="tiny muted" style={{ marginTop: 4 }}>Els PIN es guarden xifrats: no es poden consultar, només restablir. Restablir-lo també desbloqueja l'accés i la persona haurà de triar-ne un de nou en entrar.</p>}
      </div>
      <div>
        <label className="label">Color</label>
        <div className="swatches">
          {COLORS.map((c, i) => (
            <button key={i} className="swatch" onClick={() => setColIdx(i)} style={{ background: c.bg, borderColor: i === colIdx ? c.color : "transparent" }} aria-label={`Color ${i + 1}`}>
              <span style={{ width: 14, height: 14, borderRadius: "50%", background: c.color }} />
            </button>
          ))}
        </div>
      </div>
      <div className="panel row" style={{ padding: "10px 14px" }}>
        <Avatar emp={{ initials: initials || "??", ...col }} size={38} />
        <span style={{ fontWeight: 600 }}>{name || "Nom de la persona"}</span>
      </div>
      {err && <div className="alert alert-red">{err}</div>}
      <div className="row">
        <button className="btn grow" onClick={onClose}>Cancel·lar</button>
        <button className="btn btn-green grow" disabled={busy} onClick={save}>{isNew ? "Afegir" : "Desar"}</button>
      </div>
    </Modal>
  );
}

export function AdminPinModal({ tok, onClose, onSaved, onErr }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [rep, setRep] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const digits = (f) => (e) => f(e.target.value.replace(/\D/g, "").slice(0, 6));

  const save = async () => {
    if (!/^\d{6}$/.test(next)) return setErr("El nou PIN ha de tenir 6 dígits.");
    if (next !== rep) return setErr("Els dos PIN nous no coincideixen.");
    if (next === "123456") return setErr("Tria un PIN diferent del de per defecte.");
    setBusy(true); setErr("");
    try {
      await rpc("admin_change_pin", { p_token: tok, p_current: cur, p_new: next });
      onSaved("PIN d'administració actualitzat");
    } catch (e) {
      if (e.code === "SESSIO_INVALIDA") return onErr(e);
      setErr(e.message);
    }
    setBusy(false);
  };

  return (
    <Modal onClose={onClose}>
      <p className="title">Canviar PIN d'administració</p>
      <div><label className="label">PIN actual</label><input className="input" type="password" inputMode="numeric" value={cur} onChange={digits(setCur)} /></div>
      <div><label className="label">Nou PIN (6 dígits)</label><input className="input" type="password" inputMode="numeric" value={next} onChange={digits(setNext)} /></div>
      <div><label className="label">Repeteix el nou PIN</label><input className="input" type="password" inputMode="numeric" value={rep} onChange={digits(setRep)} /></div>
      {err && <div className="alert alert-red">{err}</div>}
      <div className="row">
        <button className="btn grow" onClick={onClose}>Cancel·lar</button>
        <button className="btn btn-green grow" disabled={busy} onClick={save}>Desar</button>
      </div>
    </Modal>
  );
}
