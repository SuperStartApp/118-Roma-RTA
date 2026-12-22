"use client";
import LogoRta from "@/components/LogoRta";
import { gruppo, oraRoma, ordinaCorse } from "@/app/lib/ordine-corse";

import TempiServizio from "@/components/TempiServizio";
import RiepilogoEconomicoServizio from "@/components/RiepilogoEconomicoServizio";
import ConfermaIncassoAutista from "@/components/ConfermaIncassoAutista";
import type { IncassoRegistrato } from "@/app/lib/incassi";
import type { EconomiaServizio } from "@/app/lib/economia-servizio";
import type { TempiPrenotazione } from "@/app/lib/tempi-servizio";

import React, { useEffect, useRef, useState } from "react";


import { useRouter } from "next/navigation";
import { 
  Play, 
  CheckCircle2, 
  LogOut, 
  MapPin, 
  AlertCircle, 
  Navigation, 
  Loader2,
  Phone,
  MessageCircle,
  Calendar,
  Wind,
  Stethoscope,
  ShieldCheck,
  RotateCcw
} from "lucide-react";

type Luogo = "partenza" | "arrivo";
type CorsaAutista = TempiPrenotazione
  & Record<`${Luogo}_${"via" | "civico" | "citta" | "piano" | "interno" | "dettagli_ospedale"}`, string | null>
  & Record<`${Luogo}_ascensore`, boolean | null>
  & {
    id: string;
    data_appuntamento: string;
    ora_appuntamento: string | null;
    serve_ossigeno: boolean | null;
    serve_medico: boolean | null;
    note: string | null;
    economia: EconomiaServizio;
    incasso: IncassoRegistrato | null;
    incassoConfermabile: boolean;
    metodo_pagamento: string | null;
    pazienti: { nome: string; cognome: string; telefono: string | null; peso_approssimativo: string | null } | null;
  };

export default function AutistaDashboard() {
  const [corse, setCorse] = useState<CorsaAutista[]>([]);
  const [incassiDisponibili, setIncassiDisponibili] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [nomeAutista, setNomeAutista] = useState("");
  const [tesseraAutista, setTesseraAutista] = useState<string | null>(null);
  const [erroreTesseraAutista, setErroreTesseraAutista] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // DATA ODIERNA DEFERITA (risolve l'avviso di Next.js)
  const [adesso, setAdesso] = useState("");
  const today = adesso.slice(0, 10);

  // STATI TAB E FILTRI
  const [tabAttivo, setTabAttivo] = useState<"oggi" | "future" | "storico">("oggi");
  const [filtroDataSpecifica, setFiltroDataSpecifica] = useState<string>("");

  const router = useRouter();
  const lettura = useRef({ versione: 0, inCorso: false });

  useEffect(() => {
    setAdesso(oraRoma());
    void carica();
    const aggiorna = () => {
      setAdesso(oraRoma());
      if (!lettura.current.inCorso && document.visibilityState === "visible") void carica(false);
    };
    const timer = window.setInterval(aggiorna, 30000);
    document.addEventListener("visibilitychange", aggiorna);
    return () => {
      lettura.current.versione++;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", aggiorna);
    };
  }, []);
  async function carica(mostraCaricamento = true){
    const versione = ++lettura.current.versione;
    lettura.current.inCorso = true;
    if (mostraCaricamento) setLoading(true);
    try{
      const risposta = await fetch("/api/autista/corse", { cache: "no-store" });
      if (versione !== lettura.current.versione) return;
      if (risposta.status === 401) { router.replace("/autista"); return; }
      if (!risposta.ok) throw new Error("Impossibile caricare i dati del turno");
      const c = await risposta.json();
      if (versione !== lettura.current.versione) return;
      const { nome, cognome, numero_tessera, anno_tessera } = c.autista;
      setNomeAutista(`${nome} ${cognome || ""}`.trim());
      setTesseraAutista(numero_tessera ? `${numero_tessera}/${anno_tessera || ""}` : null);
      setCorse(c.corse||[]);setError(null);
      setIncassiDisponibili(c.incassiDisponibili === true);
    } catch (e) {
      if (versione === lettura.current.versione) setError(e instanceof Error ? e.message : "Errore di connessione");
    } finally {
      if (versione === lettura.current.versione) {
        lettura.current.inCorso = false;
        setLoading(false);
      }
    }
  }
  async function registraOra(id:string,tipo:"inizio"|"fine"){
    setActionLoading(id);try{
      const r=await fetch("/api/autista/registra-ora",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,tipo})});
      const j=await r.json();if(!r.ok)throw new Error(j.errore||"Operazione non riuscita");
      await carica();
      if (tipo === "fine") {
        setTabAttivo("storico");
        setFiltroDataSpecifica("");
      }
    }catch(e){await carica();alert("Errore registrazione: "+(e instanceof Error?e.message:"Riprova"));}finally{setActionLoading(null);}
  }
  async function logout(){if(!confirm("Vuoi uscire dal turno?"))return;await fetch("/api/autista/logout",{method:"POST"});router.replace("/autista");router.refresh();}

  const apriNavigatore = (via: string | null, civico: string | null, citta: string | null) => {
    if (!via && !citta) return;
    const indirizzo = [via, civico].filter(Boolean).join(" ");
    const query = encodeURIComponent([indirizzo, citta].filter(Boolean).join(", "));
    window.open(`https://www.google.com/maps/search/?api=1&query=${query}`, "_blank");
  };

  // 1. MESSAGGIO RAPIDO DI ARRIVO
  const inviaWhatsAppArrivo = (corsa: CorsaAutista) => {
    if (!corsa?.pazienti?.telefono) {
      alert("Nessun recapito telefonico memorizzato per questo paziente.");
      return;
    }
    const cleanPhone = corsa.pazienti.telefono.replace(/\D/g, "");
    const numero = cleanPhone.startsWith("39") ? cleanPhone : `39${cleanPhone}`;
    const msg = `Buongiorno ${corsa.pazienti.nome}, sono l'autista dell'ambulanza. Ti avviso che siamo in arrivo per il tuo trasporto sanitario.`;
    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  // Emissione e condivisione tessera sospese finché non è disponibile una API dedicata autorizzata.

  // DIVISIONE IN CATEGORIE (OGGI, FUTURE, STORICO)
  const corseOggi = today ? corse.filter(c => !c.ora_fine_effettiva && (c.data_appuntamento <= today || c.ora_inizio_effettiva)) : [];
  const corseFuture = today ? corse.filter(c => c.data_appuntamento > today && !c.ora_inizio_effettiva && !c.ora_fine_effettiva) : [];
  const corseStorico = today ? corse.filter(c => Boolean(c.ora_fine_effettiva)) : [];

  // APPLICAZIONE FILTRO ATTIVO
  let corseVisualizzate = [];
  if (filtroDataSpecifica) {
    corseVisualizzate = corse.filter(c => c.data_appuntamento === filtroDataSpecifica);
  } else {
    if (tabAttivo === "oggi") corseVisualizzate = corseOggi;
    else if (tabAttivo === "future") corseVisualizzate = corseFuture;
    else corseVisualizzate = corseStorico;
  }

  corseVisualizzate = ordinaCorse(corseVisualizzate);
  if (loading) {
    return (
      <div className="min-h-screen flex flex-col justify-center items-center bg-slate-900 text-white space-y-3">
        <Loader2 className="animate-spin text-blue-400" size={38} />
        <p className="text-sm font-semibold tracking-wide text-slate-300">Caricamento foglio servizio...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6 text-center space-y-4">
        <AlertCircle size={44} className="text-red-500" />
        <div>
          <p className="text-slate-800 font-bold text-base">Impossibile caricare le corse</p>
          <p className="text-xs text-rose-600 font-mono mt-1 max-w-md mx-auto">{error}</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void carica()}
            className="bg-slate-900 text-white px-5 py-2.5 rounded-xl font-medium text-sm hover:bg-slate-800 transition"
          >
            Ricarica Dati
          </button>
          <button
            onClick={logout}
            className="bg-slate-200 text-slate-700 px-4 py-2.5 rounded-xl font-medium text-sm hover:bg-slate-300 transition"
          >
            Rifai Login PIN
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-16">
      
      {/* TESTATA OPERATIVA DI BORDO */}
      <header className="bg-slate-900 text-white sticky top-0 z-30 shadow-md border-b border-slate-800">
        <div className="max-w-2xl mx-auto px-4 py-3 flex justify-between items-center">
          <div className="flex items-center space-x-3">
            <LogoRta />
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">In Servizio</span>
                {tesseraAutista && (
                  <span className="text-[10px] font-bold px-1.5 py-0.2 bg-amber-500/20 text-amber-300 rounded border border-amber-500/30">
                    Socio #{tesseraAutista}
                  </span>
                )}
              </div>
              <h1 className="text-base font-bold text-white leading-tight">
                {nomeAutista}
              </h1>
            </div>
          </div>

          <button
            onClick={logout}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-300 bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/20 transition"
            title="Fine Turno"
          >
            <LogOut size={15} />
            <span>Esci</span>
          </button>
        </div>
      </header>

      {/* CONTENUTO DASHBOARD */}
      <main className="max-w-2xl mx-auto p-4 space-y-4">
        {erroreTesseraAutista && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{erroreTesseraAutista} <button type="button" className="font-semibold underline" onClick={() => void carica()}>Riprova</button></div>}
        
        {/* SELEZIONE TABS (OGGI / FUTURE / STORICO) */}
        <div className="bg-white p-1 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-3 gap-1">
          <button
            onClick={() => { setTabAttivo("oggi"); setFiltroDataSpecifica(""); }}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              tabAttivo === "oggi" && !filtroDataSpecifica
                ? "bg-blue-600 text-white shadow"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <span>Oggi</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
              tabAttivo === "oggi" && !filtroDataSpecifica ? "bg-white text-blue-700" : "bg-slate-200 text-slate-700"
            }`}>
              {corseOggi.length}
            </span>
          </button>

          <button
            onClick={() => { setTabAttivo("future"); setFiltroDataSpecifica(""); }}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              tabAttivo === "future" && !filtroDataSpecifica
                ? "bg-blue-600 text-white shadow"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <span>Future</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
              tabAttivo === "future" && !filtroDataSpecifica ? "bg-white text-blue-700" : "bg-slate-200 text-slate-700"
            }`}>
              {corseFuture.length}
            </span>
          </button>

          <button
            onClick={() => { setTabAttivo("storico"); setFiltroDataSpecifica(""); }}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              tabAttivo === "storico" && !filtroDataSpecifica
                ? "bg-blue-600 text-white shadow"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <span>Storico</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
              tabAttivo === "storico" && !filtroDataSpecifica ? "bg-white text-blue-700" : "bg-slate-200 text-slate-700"
            }`}>
              {corseStorico.length}
            </span>
          </button>
        </div>

        {/* FILTRO PER DATA RAPIDA */}
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-600 font-semibold shrink-0">
            <Calendar size={16} className="text-blue-600" />
            <span>Filtra Data:</span>
          </div>
          <div className="flex items-center gap-2 w-full">
            <input
              type="date"
              value={filtroDataSpecifica}
              onChange={(e) => setFiltroDataSpecifica(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-blue-600"
            />
            {filtroDataSpecifica && (
              <button
                onClick={() => setFiltroDataSpecifica("")}
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg shrink-0 border border-slate-200"
                title="Azzera filtro data"
              >
                <RotateCcw size={14} />
              </button>
            )}
          </div>
        </div>

        {/* LISTA DELLE MISSIONI */}
        <div className="space-y-4">
          {corseVisualizzate.length === 0 ? (
            <div className="bg-white p-12 rounded-2xl text-center text-slate-500 border border-slate-200 space-y-2">
              <CheckCircle2 size={36} className="mx-auto text-emerald-500 mb-2" />
              <p className="font-bold text-slate-800">Nessuna missione trovata</p>
              <p className="text-xs text-slate-400">Nessuna corsa corrisponde alla vista selezionata.</p>
            </div>
          ) : (
            corseVisualizzate.map((corsa, i) => {
              const haIniziato = Boolean(corsa.ora_inizio_effettiva);
              const haFinito = Boolean(corsa.ora_fine_effettiva);
              const isInCorso = haIniziato && !haFinito;
              const isWorking = actionLoading === corsa.id;

              return (
                <div
                  key={corsa.id}
                  className={`bg-white rounded-2xl p-5 shadow-sm border transition-all space-y-3.5 ${
                    isInCorso 
                      ? "border-amber-400 ring-2 ring-amber-400/20" 
                      : haFinito 
                      ? "border-slate-200 opacity-80" 
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                    {(i === 0 || gruppo(corseVisualizzate[i - 1], adesso) !== gruppo(corsa, adesso)) &&
                      <div className="mb-1 rounded-lg bg-blue-900 px-2 py-1 text-sm font-bold text-white">{gruppo(corsa, adesso)}</div>}
                    {gruppo(corsa, adesso).startsWith("Da verificare") && <strong className="block text-sm text-red-700">Orario passato · Corsa aperta</strong>}
                    {corsa.ora_inizio_effettiva && !corsa.ora_fine_effettiva && <strong className="block text-sm text-amber-800">In corso</strong>}
                  
                  {/* INTESTAZIONE SCHEDA */}
                  <div className="flex justify-between items-start border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-2xl font-black text-slate-900 tracking-tight">
                          {corsa.ora_appuntamento || "--:--"}
                        </span>
                        {isInCorso && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full border border-amber-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-ping"></span>
                            In Viaggio
                          </span>
                        )}
                        {haFinito && (
                          <span className="text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full border border-slate-200">
                            Completata
                          </span>
                        )}
                      </div>
                      
                      <div className="font-bold text-slate-900 text-base mt-1 flex items-center gap-1.5">
                        <span>{corsa.pazienti ? `${corsa.pazienti.nome} ${corsa.pazienti.cognome}` : "Paziente non specificato"}</span>
                      </div>

                    </div>

                    <div className="text-right text-xs font-semibold text-slate-500">
                      {corsa.data_appuntamento ? new Date(corsa.data_appuntamento).toLocaleDateString("it-IT") : ""}
                    </div>
                  </div>

                  <TempiServizio corsa={corsa} />
                  <RiepilogoEconomicoServizio economia={corsa.economia} conclusa={haFinito}
                    metodo={corsa.metodo_pagamento} incasso={corsa.incasso} autista />
                  {haFinito && !corsa.economia.giaIncassato && !corsa.incasso && (
                    incassiDisponibili && corsa.incassoConfermabile && corsa.economia.totale !== null
                      ? <ConfermaIncassoAutista id={corsa.id} totale={corsa.economia.totale} metodoPrevisto={corsa.metodo_pagamento} aggiorna={() => carica(false)} />
                      : <p className="text-xs text-slate-600">Per registrare l’incasso, contatta la centrale.</p>
                  )}

                  <div className="space-y-2 text-sm text-slate-700">
                    {(["partenza", "arrivo"] as const).map((luogo) => {
                      const via = corsa[`${luogo}_via`];
                      const civico = corsa[`${luogo}_civico`];
                      const citta = corsa[`${luogo}_citta`];
                      const piano = corsa[`${luogo}_piano`];
                      const interno = corsa[`${luogo}_interno`];
                      const ascensore = corsa[`${luogo}_ascensore`];
                      const struttura = corsa[`${luogo}_dettagli_ospedale`];
                      const accesso = [
                        piano && `Piano ${piano}`,
                        interno && `Interno / scala ${interno}`,
                        ascensore === true && "Ascensore presente",
                        ascensore === false && "Ascensore assente",
                      ].filter(Boolean).join(" | ");

                      return (
                        <section key={luogo} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                          <MapPin size={16} className="mt-0.5 shrink-0 text-blue-600" />
                          <div className="min-w-0 flex-1 wrap-break-word">
                            <h2 className="text-xs font-bold uppercase text-blue-800">{luogo === "partenza" ? "Ritiro" : "Destinazione"}</h2>
                            <p className="font-bold text-slate-900">
                              {[[via, civico].filter(Boolean).join(" "), citta].filter(Boolean).join(", ") || "Indirizzo non inserito"}
                            </p>
                            {struttura && <p className="whitespace-pre-wrap">{struttura}</p>}
                            {accesso && <p className="mt-1 text-xs">{accesso}</p>}
                          </div>
                          {(via || citta) && (
                            <button onClick={() => apriNavigatore(via, civico, citta)}
                              className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-blue-100 px-2 text-xs font-bold text-blue-800"
                              aria-label={luogo === "partenza" ? "Apri ritiro in Google Maps" : "Apri destinazione in Google Maps"}>
                              <Navigation size={15} /> Maps
                            </button>
                          )}
                        </section>
                      );
                    })}
                  </div>

                  {(corsa.serve_ossigeno || corsa.serve_medico || corsa.pazienti?.peso_approssimativo || corsa.note?.trim()) && (
                    <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                      <h2 className="text-xs font-bold uppercase text-slate-900">Trasporto e indicazioni della centrale</h2>
                      <div className="flex flex-wrap gap-2 text-xs">
                        {corsa.serve_ossigeno && <span className="inline-flex items-center gap-1 font-bold text-cyan-800"><Wind size={14} /> Ossigeno necessario</span>}
                        {corsa.serve_medico && <span className="inline-flex items-center gap-1 font-bold text-purple-800"><Stethoscope size={14} /> Medico necessario</span>}
                        {corsa.pazienti?.peso_approssimativo && <span>Peso indicativo ? {corsa.pazienti.peso_approssimativo}</span>}
                      </div>
                      {corsa.note?.trim() && <p className="whitespace-pre-wrap wrap-break-word">{corsa.note}</p>}
                    </section>
                  )}

                  {/* CONTATTO OPERATIVO */}
                  {corsa.pazienti?.telefono && (
                    <section className="space-y-2 pt-1">
                      <h2 className="text-xs font-bold uppercase text-slate-900">Recapito operativo</h2>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <a
                          href={`tel:${corsa.pazienti.telefono}`}
                          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition"
                        >
                          <Phone size={14} className="text-blue-600" /> Chiama {corsa.pazienti.telefono}
                        </a>
                        <button
                          onClick={() => inviaWhatsAppArrivo(corsa)}
                          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold text-xs transition"
                        >
                          <MessageCircle size={14} className="text-blue-600" /> Avviso Arrivo
                        </button>
                      </div>

                      {/* PULSANTE TESSERA SOCIO SOSTENITORE */}
                      <button
                        disabled
                        className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-bold text-xs shadow-sm transition active:scale-[0.98]"
                      >
                        <ShieldCheck size={16} /> 
                        <span>Emissione tessera: contatta la centrale</span>
                      </button>
                    </section>
                  )}

                  {/* PULSANTI OPERATIVI INIZIO / FINE */}
                  <div className="pt-2 border-t border-slate-100">
                    {!haIniziato ? (
                      <button
                        disabled={isWorking}
                        onClick={() => registraOra(corsa.id, "inizio")}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98] disabled:opacity-50"
                      >
                        {isWorking ? (
                          <Loader2 size={18} className="animate-spin" />
                        ) : (
                          <>
                            <Play size={18} fill="currentColor" />
                            <span>AVVIA CORSA</span>
                          </>
                        )}
                      </button>
                    ) : !haFinito ? (
                      <button
                        disabled={isWorking}
                        onClick={() => registraOra(corsa.id, "fine")}
                        className="w-full bg-amber-600 hover:bg-amber-700 text-white py-3.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98] disabled:opacity-50 animate-pulse"
                      >
                        {isWorking ? (
                          <Loader2 size={18} className="animate-spin" />
                        ) : (
                          <>
                            <CheckCircle2 size={18} />
                            <span>TERMINA CORSA</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="w-full bg-slate-100 text-slate-500 py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 border border-slate-200">
                        <CheckCircle2 size={14} className="text-emerald-600" />
                        <span>Missione conclusa</span>
                      </div>
                    )}
                  </div>

                </div>
              );
            })
          )}
        </div>

      </main>
    </div>
  );
}
