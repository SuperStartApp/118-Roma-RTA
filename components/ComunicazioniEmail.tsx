"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, Clock3, History, Mail, Send, Settings2 } from "lucide-react";
import { emailServizi, emailValida, tipiEmail, type ConfigurazioneEmail, type DestinatarioEmail, type TipoEmail } from "@/app/lib/comunicazioni-email";
import { inviaEmail, leggiConfigurazioneEmail, richiestaEmail } from "@/app/lib/email-client";

type Storico = {
  id: string; tipo: TipoEmail; destinatario: string; creato_il: string; esito: string; errore: string | null;
  scade_il: string | null; revocato_il: string | null; prova: boolean;
};
type Dati = ConfigurazioneEmail & {
  email: { paziente: string | null; alternativa: string | null };
  storico: Storico[];
};

const attesa = { testo: "In attesa", icona: Clock3, stile: "bg-slate-100 text-slate-800" };
const mancata = { testo: "Mancata consegna", icona: AlertCircle, stile: "bg-red-100 text-red-900" };
const stati: Record<string, typeof attesa> = {
  in_corso: attesa, incerto: attesa,
  accettata: { testo: "Accettata da Resend", icona: Send, stile: "bg-blue-100 text-blue-900" },
  consegnata: { testo: "Consegnata", icona: CheckCircle2, stile: "bg-emerald-100 text-emerald-900" },
  ritardata: { ...attesa, testo: "In attesa · consegna ritardata", stile: "bg-amber-100 text-amber-950" },
  respinta: mancata,
  errore: { ...mancata, testo: "Errore di invio" },
};
const dataRoma = new Intl.DateTimeFormat("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" });
const campo = "rounded-lg border border-slate-300 bg-white p-2";
const azione = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const blu = azione + " border-blue-200 bg-blue-50 text-blue-900 enabled:hover:bg-blue-100 focus-visible:outline-blue-700";
const neutro = azione + " border-slate-200 bg-white text-slate-700 enabled:hover:bg-slate-100 focus-visible:outline-slate-600";
export const pulsanteWhatsApp = azione + " border-emerald-200 bg-emerald-50 text-emerald-900 enabled:hover:bg-emerald-100 focus-visible:outline-emerald-700";

const ConfigEmail = createContext<ConfigurazioneEmail | null>(null);

export function ConfigurazioneComunicazioni({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ConfigurazioneEmail | null>(null);
  const richiesta = useRef<Promise<ConfigurazioneEmail> | null>(null);
  useEffect(() => {
    let attivo = true;
    richiesta.current ??= leggiConfigurazioneEmail();
    void richiesta.current.then((dati) => { if (attivo) setConfig(dati); }).catch(() => {
      if (attivo) setConfig({ modo: "sospeso", automatici: false });
    });
    return () => { attivo = false; };
  }, []);

  return <ConfigEmail.Provider value={config}>
    {config?.modo === "prova" && <aside role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950 print:hidden">
      <div className="mx-auto max-w-6xl"><strong>Collaudo email.</strong> Gli invii dimostrativi vanno esclusivamente a <strong>{emailServizi}</strong>. Gli invii automatici sono sospesi.</div>
    </aside>}
    {children}
  </ConfigEmail.Provider>;
}

export function SceltaInvioEmail({ email, alternativa, scelta, onChange, etichetta }: {
  email?: string | null; alternativa?: string | null; scelta: DestinatarioEmail | ""; etichetta: string;
  onChange: (scelta: DestinatarioEmail | "") => void;
}) {
  const config = useContext(ConfigEmail);
  if (!config?.automatici) return null;
  return <label className="block min-w-0 space-y-1 text-sm font-semibold">
    <span className="block">{etichetta}</span>
    <select className={campo + " w-full"} value={scelta}
      onChange={(event) => onChange(event.target.value as DestinatarioEmail | "")}>
      <option value="">Nessun invio al salvataggio</option>
      {emailValida(email) && <option value="paziente">Email anagrafica · {email}</option>}
      {emailValida(alternativa) && <option value="alternativo">Destinatario autorizzato · {alternativa}</option>}
    </select>
  </label>;
}

type Pannello = "invio" | "storico" | "recapiti";

export default function ComunicazioniEmail({ tipo, id, modifica = false, invioConsentito = true, whatsapp }: {
  tipo: TipoEmail; id: string; modifica?: boolean; invioConsentito?: boolean; whatsapp?: ReactNode;
}) {
  const config = useContext(ConfigEmail);
  const pannelloId = useId();
  const operazione = useRef(false);
  const [pannello, setPannello] = useState<Pannello>();
  const [dati, setDati] = useState<Dati>();
  const [occupato, setOccupato] = useState(false);
  const [messaggio, setMessaggio] = useState("");
  const [scelta, setScelta] = useState<DestinatarioEmail | "">("");
  const [alternativa, setAlternativa] = useState("");
  const [paziente, setPaziente] = useState("");
  const modo = dati?.modo ?? config?.modo;
  const invioAbilitato = invioConsentito && (modo === "prova" || modo === "reale");
  const indirizzo = scelta === "prova" && modo === "prova" ? emailServizi
    : scelta === "paziente" && modo === "reale" ? dati?.email.paziente
    : scelta === "alternativo" && modo === "reale" ? dati?.email.alternativa : null;

  async function esegui(attivita?: () => Promise<string>) {
    if (operazione.current) return;
    operazione.current = true;
    setOccupato(true);
    setMessaggio("");
    try {
      if (attivita) setMessaggio(await attivita());
      const nuovo = await richiestaEmail<Dati>(tipo, id, { azione: "storico" });
      setDati(nuovo);
      setAlternativa(nuovo.email.alternativa ?? "");
      setPaziente(nuovo.email.paziente ?? "");
      setScelta(nuovo.modo === "prova" ? "prova" : "");
    } catch (err) {
      setDati(undefined);
      setMessaggio(err instanceof Error ? err.message : "Comunicazioni non disponibili.");
    } finally {
      operazione.current = false;
      setOccupato(false);
    }
  }

  function apri(vista: Pannello) {
    if (pannello === vista) {
      setPannello(undefined);
      setMessaggio("");
      return;
    }
    setPannello(vista);
    if (!pannello || !dati) void esegui();
  }

  const controllo = (vista: Pannello) => ({
    "aria-expanded": pannello === vista,
    "aria-controls": pannello === vista ? pannelloId : undefined,
    onClick: () => apri(vista),
  });
  const azioneInvio = tipo === "tessera" ? "Invia tessera email" : "Invia email";

  return <section aria-label={tipiEmail[tipo]} className="w-full min-w-0 space-y-2 text-sm print:hidden">
    <div className="flex flex-wrap items-start gap-2">
      {whatsapp}
      <button type="button" className={blu} disabled={occupato || !invioAbilitato} {...controllo("invio")}>
        <Mail size={16} aria-hidden /> {azioneInvio}
      </button>
      <button type="button" className={neutro} disabled={occupato} {...controllo("storico")}>
        <History size={16} aria-hidden /> Storico email
      </button>
      {modifica && <button type="button" className={neutro} disabled={occupato} {...controllo("recapiti")}>
        <Settings2 size={16} aria-hidden /> Recapiti email
      </button>}
    </div>
    {!invioAbilitato && <p className="text-slate-600">{!invioConsentito ? "Invio email non disponibile per questa scheda."
      : modo === undefined ? "Verifica disponibilità email…" : "Invii email sospesi."}</p>}
    {pannello && <div id={pannelloId} aria-busy={occupato} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      {occupato && !dati && <p role="status">Caricamento…</p>}
      {dati && pannello === "recapiti" && <div className="grid gap-2 sm:grid-cols-2">
        <label className="min-w-0">Email anagrafica
          <input type="email" autoComplete="email" maxLength={254} className={campo + " block w-full"}
            value={paziente} onChange={(e) => setPaziente(e.target.value)} />
        </label>
        <label className="min-w-0">Email alternativa autorizzata per questa prenotazione
          <input type="email" maxLength={254} className={campo + " block w-full"}
            value={alternativa} onChange={(e) => setAlternativa(e.target.value)} />
        </label>
        <button type="button" disabled={occupato || (!!paziente.trim() && !emailValida(paziente.trim())) ||
            (!!alternativa.trim() && !emailValida(alternativa.trim())) ||
            (paziente === (dati.email.paziente ?? "") && alternativa === (dati.email.alternativa ?? ""))}
          className={blu + " justify-self-start"} onClick={() => void esegui(async () => {
            await richiestaEmail(tipo, id, { azione: "contatti", paziente: paziente.trim(), alternativa: alternativa.trim(),
              pazientePrecedente: dati.email.paziente, alternativaPrecedente: dati.email.alternativa });
            return "Recapiti salvati.";
          })}>Salva recapiti</button>
      </div>}
      {dati && pannello === "invio" && invioAbilitato && <div className="flex flex-wrap items-end gap-2">
        {modo === "prova" ? <p className="break-all">Destinatario di prova <strong>{emailServizi}</strong></p>
          : <label className="min-w-0 max-w-full">Destinatario
              <select className={campo + " block max-w-full"} value={scelta} disabled={occupato}
                onChange={(e) => setScelta(e.target.value as DestinatarioEmail | "")}>
                <option value="">Seleziona destinatario</option>
                {emailValida(dati.email.paziente) && <option value="paziente">Anagrafica · {dati.email.paziente}</option>}
                {emailValida(dati.email.alternativa) && <option value="alternativo">Alternativo · {dati.email.alternativa}</option>}
              </select>
            </label>}
        <button type="button" disabled={occupato || !scelta || !emailValida(indirizzo)} className={blu}
          onClick={() => {
            if (scelta && indirizzo && window.confirm("Confermi l’invio email a " + indirizzo + "?")) {
              void esegui(() => inviaEmail(tipo, id, scelta, indirizzo));
            }
          }}>
          <Mail size={16} aria-hidden />
          {modo === "prova" ? "Invia prova" : dati.storico.some((voce) => !voce.prova) ? "Reinvia email" : "Conferma invio"}
        </button>
        {modo === "reale" && !emailValida(dati.email.paziente) && !emailValida(dati.email.alternativa) &&
          <p className="w-full text-slate-600">Nessun indirizzo email disponibile per questa scheda.</p>}
      </div>}
      {dati && pannello === "storico" && <>
        <button type="button" className={neutro} disabled={occupato} onClick={() => void esegui()}>Aggiorna storico</button>
        {dati.storico.length ? <ul className="divide-y divide-slate-200">
          {dati.storico.map((voce) => {
            const stato = stati[voce.esito] ?? attesa;
            const Icona = stato.icona;
            return <li key={voce.id} className="space-y-1 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={"inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold " + stato.stile}>
                  <Icona size={14} aria-hidden /> {stato.testo}
                </span>
                <span className="break-all font-semibold">{voce.destinatario}{voce.prova && " · Prova"}</span>
              </div>
              <p className="text-slate-600">{dataRoma.format(new Date(voce.creato_il))}</p>
              {voce.errore && <p>{voce.errore}</p>}
              {voce.revocato_il ? <p>Link revocato</p> : voce.scade_il && <button type="button" disabled={occupato} className={neutro} onClick={() => {
                if (window.confirm("Revocare il link associato a questo invio?")) void esegui(async () => {
                  await richiestaEmail(tipo, id, { azione: "revoca", tentativo: voce.id });
                  return "Link revocato.";
                });
              }}>Revoca link</button>}
            </li>;
          })}
        </ul> : <p>Nessun tentativo registrato.</p>}
      </>}
      {messaggio && <p role="status">{messaggio}</p>}
    </div>}
  </section>;
}
