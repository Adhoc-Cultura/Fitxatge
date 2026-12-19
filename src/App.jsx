import { useCallback, useEffect, useState } from "react";
import { configured, rpc, loadSession, saveSession, clearSession } from "./lib/api.js";
import { Avatar, Logo, PinPad, Spinner } from "./components/ui.jsx";
import EmployeeView from "./views/EmployeeView.jsx";
import AdminView from "./views/AdminView.jsx";

export default function App() {
  const [session, setSession] = useState(loadSession);

  const login = (s) => { saveSession(s); setSession(s); };
  const logout = useCallback(async () => {
    const tok = session?.token;
    clearSession();
    setSession(null);
    if (tok) rpc("logout", { p_token: tok }).catch(() => {});
  }, [session]);

  if (!configured) return <NotConfigured />;
  if (session?.role === "employee") return <EmployeeView session={session} onLogout={logout} />;
  if (session?.role === "admin") return <AdminView session={session} onLogout={logout} onSession={login} />;
  return <Login onLogin={login} />;
}

function Login({ onLogin }) {
  const [step, setStep] = useState("home");
  const [employees, setEmployees] = useState(null);
  const [sel, setSel] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (step !== "select") return;
    setEmployees(null);
    rpc("list_employees").then(setEmployees).catch((e) => { setErr(e.message); setEmployees([]); });
  }, [step]);

  const go = (s) => { setErr(""); setStep(s); };

  const handleResult = (res, build) => {
    if (res.ok) return onLogin(build(res));
    if (res.error === "BLOQUEJAT") setErr(`Massa intents fallits. Torna-ho a provar d'aquí a ${res.minutes} min.`);
    else setErr(res.remaining === 0 ? "PIN incorrecte. Accés bloquejat 10 minuts." : `PIN incorrecte. Et queden ${res.remaining} intents.`);
  };

  const tryEmployee = async (pin) => {
    setBusy(true); setErr("");
    try {
      const res = await rpc("login_employee", { p_employee_id: sel.id, p_pin: pin });
      handleResult(res, (r) => ({ role: "employee", token: r.token, employee: r.employee, expires: Date.now() + 12 * 3600e3 }));
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const tryAdmin = async (pin) => {
    setBusy(true); setErr("");
    try {
      const res = await rpc("login_admin", { p_pin: pin });
      handleResult(res, (r) => ({ role: "admin", token: r.token, pinDefault: r.pin_default, expires: Date.now() + 8 * 3600e3 }));
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  if (step === "home") return (
    <div className="page stack" style={{ gap: 12, paddingTop: "3rem" }}>
      <div style={{ marginBottom: "1.5rem" }}><Logo /></div>
      <p className="center muted small" style={{ marginBottom: 8 }}>Registre de jornada</p>
      <button className="btn btn-lg btn-dark" onClick={() => go("select")}>Fitxar</button>
      <button className="btn btn-lg" onClick={() => go("admin")} style={{ fontWeight: 400 }}>Administració</button>
    </div>
  );

  if (step === "select") return (
    <div className="page">
      <button className="btn-link" onClick={() => go("home")}>← Tornar</button>
      <p className="title" style={{ margin: "1rem 0" }}>Qui ets?</p>
      {err && <div className="alert alert-red" style={{ marginBottom: 10 }}>{err}</div>}
      {!employees ? <Spinner /> : employees.length === 0 ? (
        <p className="muted small">Encara no hi ha cap treballador/a. Entra a Administració per afegir-ne.</p>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {employees.map((emp) => (
            <button key={emp.id} className="card row" style={{ textAlign: "left" }} onClick={() => { setSel(emp); go("pin"); }}>
              <Avatar emp={emp} size={38} />
              <span style={{ fontSize: 15 }}>{emp.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  if (step === "pin") return (
    <div className="page stack" style={{ gap: 18 }}>
      <button className="btn-link" style={{ alignSelf: "flex-start" }} onClick={() => go("select")}>← Tornar</button>
      <div className="stack center" style={{ alignItems: "center", gap: 6 }}>
        <Avatar emp={sel} size={52} />
        <p className="title">{sel.name}</p>
        <p className="small muted">Introdueix el teu PIN</p>
      </div>
      <PinPad length={4} onComplete={tryEmployee} error={err} busy={busy} />
    </div>
  );

  return (
    <div className="page stack" style={{ gap: 18 }}>
      <button className="btn-link" style={{ alignSelf: "flex-start" }} onClick={() => go("home")}>← Tornar</button>
      <div className="center stack" style={{ gap: 4 }}>
        <p className="title">Administració</p>
        <p className="small muted">PIN de 6 dígits</p>
      </div>
      <PinPad length={6} onComplete={tryAdmin} error={err} busy={busy} />
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="page stack" style={{ paddingTop: "3rem" }}>
      <Logo />
      <div className="alert alert-amber">
        <b>Falta la connexió amb Supabase.</b>
        <p style={{ marginTop: 6 }}>Cal definir <code>VITE_SUPABASE_URL</code> i <code>VITE_SUPABASE_ANON_KEY</code>. Consulta el README, apartat «Publicar a GitHub Pages».</p>
      </div>
    </div>
  );
}
