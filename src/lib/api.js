import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configured = Boolean(url && key);

const supabase = configured
  ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const MESSAGES = {
  SESSIO_INVALIDA: "La sessió ha caducat. Torna a entrar.",
  PIN_INCORRECTE: "PIN incorrecte.",
  PIN_FORMAT: "El PIN ha de tenir exactament 4 dígits.",
  PIN_IGUAL: "El PIN nou ha de ser diferent de l'actual.",
  PIN_FEBLE: "Aquest PIN és massa fàcil d'endevinar. Evita xifres repetides o seguides.",
  PIN_ADMIN_FORMAT: "El PIN d'administració ha de tenir exactament 6 dígits.",
  NOM_OBLIGATORI: "El nom és obligatori.",
  JA_DINS: "Ja hi ha un fitxatge obert per a aquesta persona.",
  NO_DINS: "No hi ha cap fitxatge obert.",
  JA_EN_PAUSA: "Ja estàs en pausa.",
  NO_EN_PAUSA: "No hi ha cap pausa oberta.",
  OBERT_ANTIC: "Aquest fitxatge porta massa hores obert. Indica l'hora real de sortida.",
  MOTIU_OBLIGATORI: "Cal indicar el motiu del canvi.",
  HORA_INCOHERENT: "Les hores no són coherents (la sortida ha de ser posterior a l'entrada i no pot ser futura).",
  PAUSA_ABANS_ENTRADA: "Una pausa comença abans de l'entrada.",
  PAUSA_DESPRES_SORTIDA: "Una pausa acaba després de la sortida o no està tancada.",
  PAUSA_INCOHERENT: "Una pausa acaba abans de començar.",
  PAUSES_SOLAPADES: "Hi ha pauses que se solapen.",
  TE_FITXATGE_OBERT: "Aquesta persona té un fitxatge obert. Tanca'l abans de desactivar-la.",
  NO_TROBAT: "No s'ha trobat el registre.",
};

export class ApiError extends Error {
  constructor(code, raw) {
    super(MESSAGES[code] || raw || "Error inesperat. Torna-ho a provar.");
    this.code = code;
  }
}

/** Crida una funció RPC de Supabase i retorna les dades o llença ApiError amb missatge en català */
export async function rpc(fn, params = {}) {
  if (!supabase) throw new ApiError("CONFIG", "Falta configurar la connexió amb Supabase.");
  const { data, error } = await supabase.rpc(fn, params);
  if (error) {
    const code = Object.keys(MESSAGES).find((k) => (error.message || "").includes(k));
    if (!code && /fetch|network/i.test(error.message || "")) {
      throw new ApiError("XARXA", "No hi ha connexió. Comprova internet i torna-ho a provar.");
    }
    throw new ApiError(code, error.message);
  }
  return data;
}

// ---- Sessió desada al dispositiu ----
const KEY = "fitxatge.sessio";

export function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.expires > Date.now()) return s;
  } catch { /* res */ }
  return null;
}

export function saveSession(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* res */ }
}

export function clearSession() {
  try { localStorage.removeItem(KEY); } catch { /* res */ }
}
