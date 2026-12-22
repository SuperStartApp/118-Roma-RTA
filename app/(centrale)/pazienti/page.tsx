"use client";

import { formattaNumero } from "@/app/lib/formatta-numero";

import React, { useEffect, useState } from "react";
import { supabase } from "@/app/lib/supabase";
import ErroreCaricamento from "@/components/ErroreCaricamento";
import { caricaPazienti, corrispondeRicercaPaziente } from "@/app/lib/pazienti";
import Link from "next/link";
import ComunicazioniEmail, { pulsanteWhatsApp } from "@/components/ComunicazioniEmail";
import { numeroWhatsApp } from "@/app/lib/whatsapp";
import { inviaEmail, leggiConfigurazioneEmail } from "@/app/lib/email-client";
import { emailValida } from "@/app/lib/comunicazioni-email";
import { condividiTessera } from "@/app/lib/condivisione-tessera";
import { apriTesseraWhatsApp } from "@/app/lib/invio-tessera-whatsapp";
import { idPazienteValido, linkTesseraInterna } from "@/app/lib/id-paziente";
import { 
  Users, 
  Search, 
  Phone, 
  MessageSquare, 
  Clock, 
  PlusCircle, 
  ShieldCheck, 
  Activity, 
  Loader2,
  MapPin,
  ArrowRight,
  Edit,
  X,
  Save,
  UserPlus
} from "lucide-react";

interface PazienteConStorico {
  id: string;
  nome: string;
  cognome: string;
  telefono: string | null;
  email?: string | null;
  codice_fiscale: string | null;
  residenza: string | null;
  data_nascita?: string | null;
  luogo_nascita?: string | null;
  peso_approssimativo?: string | number | null;
  patologia: string | null;
  numero_tessera?: number | null;
  anno_tessera?: number | null;
  totaleCorse: number;
  corseAnnullate: number;
  ultimaCorsa: string | null;
}

export default function PazientiPage() {
  const [pazienti, setPazienti] = useState<PazienteConStorico[]>([]);
  const [loading, setLoading] = useState(true);
  const [erroreCaricamento, setErroreCaricamento] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // STATI MODAL MODIFICA / CREAZIONE
  const [posta, setPosta] = useState(false);
  const [chat, setChat] = useState(false);
  const [ultimo, setUltimo] = useState<string>();
  const [modalAperto, setModalAperto] = useState(false);
  const [isNuovoPaziente, setIsNuovoPaziente] = useState(false);
  const [salvataggioInCorso, setSalvataggioInCorso] = useState(false);
  const [erroreSalvataggio, setErroreSalvataggio] = useState("");
  const [esitoSalvataggio, setEsitoSalvataggio] = useState("");
  const [formPaziente, setFormPaziente] = useState<any>({
    id: "",
    nome: "",
    cognome: "",
    telefono: "",
    email: "",
    codice_fiscale: "",
    residenza: "",
    data_nascita: "",
    luogo_nascita: "",
    peso_approssimativo: "",
    patologia: "",
    numero_tessera: "",
    anno_tessera: ""
  });

  useEffect(() => {
    fetchPazientiEStorico();
  }, []);

  async function fetchPazientiEStorico() {
    setLoading(true);
    setErroreCaricamento(null);
    try {
      const [{ data: pazList, error: pErr }, { data: corseList, error: cErr }] = await Promise.all([
        caricaPazienti(),
        supabase.from("prenotazioni")
          .select("paziente_id, data_appuntamento, annullata_il")
          .order("data_appuntamento", { ascending: false }),
      ]);
      if (pErr) throw pErr;
      if (cErr) throw cErr;

      const corseMap: Record<string, { count: number; cancelled: number; lastDate: string | null }> = {};
      (corseList || []).forEach((c) => {
        if (!c.paziente_id) return;
        if (!corseMap[c.paziente_id]) {
          corseMap[c.paziente_id] = { count: 1, cancelled: c.annullata_il ? 1 : 0, lastDate: c.data_appuntamento };
        } else {
          corseMap[c.paziente_id].count += 1;
          if (c.annullata_il) corseMap[c.paziente_id].cancelled += 1;
        }
      });

      const arricchiti: PazienteConStorico[] = (pazList || []).map((p) => ({
        ...p,
        totaleCorse: corseMap[p.id]?.count || 0,
        corseAnnullate: corseMap[p.id]?.cancelled || 0,
        ultimaCorsa: corseMap[p.id]?.lastDate || null,
      }));

      setPazienti(arricchiti);
    } catch (err: any) {
      console.error("Errore caricamento pazienti:", err);
      setErroreCaricamento("Impossibile caricare pazienti e storico. Verifica la connessione e riprova.");
    } finally {
      setLoading(false);
    }
  }

  // APRI MODAL MODIFICA
  const apriModifica = (p: PazienteConStorico, emetti = false) => {
    setErroreSalvataggio("");
    setIsNuovoPaziente(false);
    setFormPaziente({
      id: p.id,
      nome: p.nome || "",
      cognome: p.cognome || "",
      telefono: p.telefono || "",
      email: p.email || "",
      emailOriginale: p.email ?? null,
      codice_fiscale: p.codice_fiscale || "",
      residenza: p.residenza || "",
      data_nascita: p.data_nascita || "",
      luogo_nascita: p.luogo_nascita || "",
      peso_approssimativo: String(p.peso_approssimativo ?? ""),
      patologia: p.patologia || "",
      numero_tessera: emetti ? "auto" : p.numero_tessera || "",
      anno_tessera: p.anno_tessera ?? ""
    });
    setPosta(false); setChat(false);
    setModalAperto(true);
  };

  // APRI MODAL NUOVO PAZIENTE
  const apriNuovo = () => {
    setErroreSalvataggio("");
    setIsNuovoPaziente(true);
    setFormPaziente({
      id: crypto.randomUUID(),
      nome: "",
      cognome: "",
      telefono: "",
      email: "",
      emailOriginale: null,
      codice_fiscale: "",
      residenza: "",
      data_nascita: "",
      luogo_nascita: "",
      peso_approssimativo: "",
      patologia: "",
      numero_tessera: "",
      anno_tessera: ""
    });
    setPosta(false); setChat(false);
    setModalAperto(true);
  };

  // SALVATAGGIO MODIFICHE O NUOVO
  const handleSalvaPaziente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (salvataggioInCorso) return;
    setErroreSalvataggio("");
    const email = formPaziente.email.trim();
    if (email && !emailValida(email)) {
      setErroreSalvataggio("Controlla l'indirizzo email.");
      return;
    }
    const emettiTessera = formPaziente.numero_tessera === "auto";
    const codiceFiscale = formPaziente.codice_fiscale.replace(/\s/g, "").toUpperCase();
    if (emettiTessera && !codiceFiscale) {
      setErroreSalvataggio("Inserisci il codice fiscale per emettere la tessera.");
      return;
    }
    if (emettiTessera && !window.confirm("Confermi l'emissione della tessera per questo paziente?")) return;
    const telefono = formPaziente.telefono.trim();
    if ((posta || chat) && (!codiceFiscale || !formPaziente.numero_tessera)) {
      setErroreSalvataggio("Per condividere servono tessera e codice fiscale.");
      return;
    }
    if ((posta && !emailValida(email)) || (chat && !numeroWhatsApp(telefono))) {
      setErroreSalvataggio("Controlla i recapiti selezionati per la tessera.");
      return;
    }
    if ((posta || chat) && !window.confirm("Confermi dopo il salvataggio?" +
      (posta ? "\nInvio tessera a " + email : "") +
      (chat ? "\nApertura WhatsApp per " + telefono : ""))) return;
    const finestra = chat ? window.open("about:blank", "_blank") : null;
    if (finestra) finestra.opener = null;
    setUltimo(undefined);
    setEsitoSalvataggio("");
    setSalvataggioInCorso(true);

    const richiesta = new AbortController();
    const timeout = setTimeout(() => richiesta.abort(), 15000);
    try {
      const payload = {
        nome: formPaziente.nome.trim(),
        cognome: formPaziente.cognome.trim(),
        telefono: formPaziente.telefono.trim() || null,
        ...((email || null) !== formPaziente.emailOriginale ? { email: email || null } : {}),
        codice_fiscale: codiceFiscale || null,
        residenza: formPaziente.residenza.trim() || null,
        data_nascita: formPaziente.data_nascita || null,
        luogo_nascita: formPaziente.luogo_nascita.trim() || null,
        peso_approssimativo: formPaziente.peso_approssimativo.trim() || null,
        patologia: formPaziente.patologia.trim() || null,
        ...(emettiTessera ? { numero_tessera: 0 } : {}),
      };

      const salvataggio = isNuovoPaziente ? supabase.from("pazienti").insert([{ ...payload, id: formPaziente.id }])
        : supabase.from("pazienti").update(payload).eq("id", formPaziente.id);
      const campi = "*";
      const esito = await salvataggio.select(campi).abortSignal(richiesta.signal).single();
      const conferma = isNuovoPaziente && esito.error?.code === "23505"
        ? await supabase.from("pazienti").select(campi).eq("id", formPaziente.id).abortSignal(richiesta.signal).single()
        : esito;
      if (conferma.error) throw conferma.error;
      const salvato = conferma.data;

      setPazienti((precedenti) => {
        const esistente = precedenti.find((p) => p.id === salvato.id);
        const aggiornato = { ...esistente, ...salvato, totaleCorse: esistente?.totaleCorse ?? 0,
          corseAnnullate: esistente?.corseAnnullate ?? 0, ultimaCorsa: esistente?.ultimaCorsa ?? null };
        return [...precedenti.filter((p) => p.id !== salvato.id), aggiornato]
          .sort((a, b) => a.cognome.localeCompare(b.cognome, "it"));
      });

      setModalAperto(false);
      if (emettiTessera) {
        if (salvato.numero_tessera && salvato.anno_tessera) {
          setEsitoSalvataggio("Tessera n. " + formattaNumero(salvato.numero_tessera) + " assegnata per il " + salvato.anno_tessera + ".");
        } else {
          setEsitoSalvataggio("Scheda salvata. Il database non ha assegnato la tessera.");
        }
      }
      if (posta || chat) {
        if (!salvato.numero_tessera || !salvato.codice_fiscale || !Number.isInteger(salvato.anno_tessera) || salvato.anno_tessera < annoCorrente
          || (chat && salvato.telefono !== telefono) || (posta && salvato.email !== email)) {
          finestra?.close();
          setEsitoSalvataggio("Scheda salvata. Nessun invio. Verifica tessera, anno e recapiti prima di riprovare.");
          return;
        }
        setUltimo(salvato.id);
        setEsitoSalvataggio("Scheda e tessera salvate.");
        if (chat) await apriWhatsApp(salvato, finestra);
        if (posta) {
          try {
            const config = await leggiConfigurazioneEmail();
            const messaggio = config.modo === "reale"
              ? await inviaEmail("tessera", salvato.id, "paziente", email, false)
              : "Email non inviata. Invio reale disabilitato.";
            setEsitoSalvataggio("Scheda e tessera salvate. " + messaggio);
          } catch {
            setEsitoSalvataggio("Scheda e tessera salvate. Servizio email non disponibile.");
          }
        }
      }
    } catch {
      finestra?.close();
      setErroreSalvataggio(richiesta.signal.aborted
        ? "Il database non ha risposto in tempo. Verifica nella rubrica se la scheda è stata salvata prima di riprovare."
        : "Impossibile confermare il salvataggio. Verifica la scheda paziente e riprova.");
    } finally {
      clearTimeout(timeout);
      setSalvataggioInCorso(false);
    }
  };

  const [condivisioneInCorso, setCondivisioneInCorso] = useState(false);
  const [whatsappPronto, setWhatsappPronto] = useState<string | null>(null);
  const [esitoCondivisione, setEsitoCondivisione] = useState("");
  const [pazienteCondivisione, setPazienteCondivisione] = useState<string | null>(null);
  const [erroreCondivisione, setErroreCondivisione] = useState(false);
  const revocaLink = async (id: string) => {
    if (condivisioneInCorso || !window.confirm("Revocare il link pubblico? Il cliente non potrà più usarlo.")) return;
    setCondivisioneInCorso(true); setWhatsappPronto(null); setPazienteCondivisione(String(id)); setErroreCondivisione(false);
    try { await condividiTessera(id, "revoca"); setEsitoCondivisione("Link revocato."); }
    catch (error) { setErroreCondivisione(true); setEsitoCondivisione(error instanceof Error ? error.message : "Revoca non riuscita."); }
    finally { setCondivisioneInCorso(false); }
  };

  // WHATSAPP
  const apriWhatsApp = async (p: PazienteConStorico, finestra?: Window | null) => {
    if (condivisioneInCorso) return;
    setPazienteCondivisione(String(p.id)); setErroreCondivisione(false); setWhatsappPronto(null);
    if (!p.numero_tessera) {
      setErroreCondivisione(true); setEsitoCondivisione("Assegna e salva il numero tessera prima di condividerla."); return;
    }
    setCondivisioneInCorso(true); setEsitoCondivisione("Preparazione del link e apertura di WhatsApp...");
    try {
      const risultato = await apriTesseraWhatsApp(p.id, p.telefono || "", {
        creaLink: id => condividiTessera(id, "crea"),
        apriFinestra: () => finestra === undefined ? window.open("about:blank", "_blank") : finestra,
      });
      setWhatsappPronto(risultato.url);
      setEsitoCondivisione(risultato.aperto
        ? "WhatsApp aperto con il messaggio pronto. Premi Invia in WhatsApp per consegnarlo. Il precedente link tessera non è più valido."
        : "Il browser non ha aperto WhatsApp. Usa Apri WhatsApp qui sotto: il link è già pronto, non occorre rigenerarlo.");
    } catch (error) {
      setErroreCondivisione(true);
      setEsitoCondivisione(error instanceof Error ? error.message : "Impossibile preparare WhatsApp. Riprova o contatta la centrale.");
    } finally { setCondivisioneInCorso(false); }
  };

  const filteredPazienti = pazienti.filter((p) => corrispondeRicercaPaziente(p, search));
  const annoCorrente = Number(new Intl.DateTimeFormat("it-IT", { year: "numeric", timeZone: "Europe/Rome" }).format(new Date()));

  if (erroreCaricamento && !loading) return <ErroreCaricamento messaggio={erroreCaricamento} onRiprova={() => void fetchPazientiEStorico()} />;

  return (
    <div className="min-h-screen bg-slate-50 py-6 px-4 md:px-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {ultimo && <div className="space-y-2 rounded-xl border bg-white p-3 text-sm">
          {ultimo === pazienteCondivisione && <p role="status">{esitoCondivisione}</p>}
          {ultimo === pazienteCondivisione && whatsappPronto && <a className="block text-green-800 underline" href={whatsappPronto} target="_blank" rel="noopener noreferrer">Apri WhatsApp</a>}
          <p>In caso di errore controlla lo storico prima di riprovare.</p>
          <ComunicazioniEmail key={ultimo} tipo="tessera" id={ultimo} whatsapp={<button className={pulsanteWhatsApp}
            disabled={condivisioneInCorso} onClick={() => {
              const paziente = pazienti.find(p => p.id === ultimo);
              if (paziente && window.confirm("Preparare un nuovo link per " + paziente.telefono + "?")) void apriWhatsApp(paziente);
            }}>Riprova WhatsApp</button>} />
        </div>}
        {esitoSalvataggio && <p role="status" className="rounded-lg bg-blue-50 p-3 text-sm text-blue-950">{esitoSalvataggio}</p>}
        
        {/* INTESTAZIONE */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
              <Users size={14} /> Anagrafica e Tessere
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Rubrica Pazienti & Soci
            </h1>
            <p className="text-sm text-slate-500">
              Gestisci le schede complete, rilascia le tessere socio e avvia i trasporti sanitari.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              onClick={apriNuovo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white transition shadow-sm"
            >
              <UserPlus size={15} />
              <span>Nuovo Paziente</span>
            </button>
            <Link
              href="/prenotazione"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition shadow-sm"
            >
              <PlusCircle size={15} />
              <span>Nuovo Trasporto</span>
            </Link>
          </div>
        </div>

        {/* BARRA RICERCA */}
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
          <Search size={18} className="text-slate-400 shrink-0" />
          <input
            type="text"
            placeholder="Cerca per nome, cognome, codice fiscale o cellulare..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-sm bg-transparent outline-none text-slate-800 placeholder-slate-400"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="text-xs font-semibold text-slate-400 hover:text-slate-600"
            >
              Azzera
            </button>
          )}
        </div>

        {/* LISTA PAZIENTI */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400 space-y-3">
            <Loader2 className="animate-spin text-blue-600" size={32} />
            <p className="text-sm font-medium">Caricamento anagrafiche in corso...</p>
          </div>
        ) : filteredPazienti.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
            <Users size={36} className="mx-auto text-slate-300 mb-2" />
            <p className="font-bold text-slate-700">Nessun paziente trovato</p>
            <p className="text-xs text-slate-400 mt-1">Verifica i parametri di ricerca o inseriscine uno nuovo.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredPazienti.map((p) => {
              const haTessera = Boolean(p.numero_tessera);
              const condivisibile = haTessera && (p.anno_tessera ?? 0) >= annoCorrente;
              const tesseraCompleta = haTessera && Boolean(p.codice_fiscale?.trim());
              const whatsapp = <button
                type="button"
                onClick={() => apriWhatsApp(p)}
                disabled={condivisioneInCorso || !p.telefono?.trim() || !condivisibile}
                className={pulsanteWhatsApp}
                title={!p.telefono?.trim() ? "Aggiungi un numero telefonico nella scheda paziente" : "Invia il collegamento alla tessera su WhatsApp"}
              >
                <MessageSquare size={16} aria-hidden />
                <span>{!p.telefono?.trim() ? "Telefono mancante" : condivisioneInCorso && pazienteCondivisione === String(p.id) ? "Preparazione WhatsApp..." : "Invia tessera WhatsApp"}</span>
              </button>;

              return (
                <div
                  key={p.id}
                  className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:border-slate-300 transition flex flex-col justify-between space-y-4"
                >
                  <div>
                    {/* Testata Card */}
                    <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-lg font-bold text-slate-900 leading-tight">
                            {p.nome} {p.cognome}
                          </h2>
                          {haTessera && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full">
                              <ShieldCheck size={11} className="text-amber-600" />
                              {condivisibile ? "Tessera valida" : "Tessera scaduta"} · #{formattaNumero(p.numero_tessera)}
                            </span>
                          )}
                        </div>

                        {p.codice_fiscale && (
                          <span className="text-xs font-mono text-slate-400 block mt-0.5">
                            CF: {p.codice_fiscale}
                          </span>
                        )}
                      </div>

                      {/* Tasto Modifica Anagrafica */}
                      <button
                        onClick={() => apriModifica(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition"
                        title="Modifica scheda anagrafica"
                      >
                        <Edit size={13} />
                        <span>Modifica</span>
                      </button>
                    </div>

                    {/* Dati Clinici & Recapiti */}
                    <p className="mt-3 text-xs text-slate-600">Prenotazioni: {p.totaleCorse} · Non annullate: {p.totaleCorse - p.corseAnnullate} · Annullate: {p.corseAnnullate}</p>
                    <div className="pt-3 space-y-2 text-xs text-slate-600">
                      {p.telefono && (
                        <div className="flex items-center gap-1.5 font-medium text-slate-700">
                          <Phone size={13} className="text-blue-600 shrink-0" />
                          <span>{p.telefono}</span>
                        </div>
                      )}

                      {p.residenza && (
                        <div className="flex items-center gap-1.5">
                          <MapPin size={13} className="text-slate-400 shrink-0" />
                          <span>{p.residenza}</span>
                        </div>
                      )}

                      {p.patologia && (
                        <div className="flex items-start gap-1.5 bg-slate-50 p-2 rounded-lg border border-slate-100 mt-2">
                          <Activity size={13} className="text-rose-500 shrink-0 mt-0.5" />
                          <span className="text-slate-700 font-medium">{p.patologia}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {pazienteCondivisione === String(p.id) && <div role={erroreCondivisione ? "alert" : "status"} className={erroreCondivisione ? "rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900" : "rounded-lg border bg-slate-50 p-3 text-sm"}>
                    <p>{esitoCondivisione}</p>
                    {whatsappPronto && <a href={whatsappPronto} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-green-700 px-4 font-bold text-white">Apri WhatsApp</a>}
                  </div>}
                  {/* Barra Azioni */}
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                    {!haTessera && idPazienteValido(p.id) && <button type="button" className={pulsanteWhatsApp}
                      onClick={() => apriModifica(p, true)}>Emetti tessera</button>}
                    {tesseraCompleta && idPazienteValido(p.id) && <ComunicazioniEmail tipo="tessera" id={p.id}
                      invioConsentito={condivisibile} whatsapp={condivisibile ? whatsapp : undefined} />}
                    {haTessera && !tesseraCompleta && <p className="text-sm text-amber-900">Aggiungi il codice fiscale nella scheda per stampare o condividere la tessera.</p>}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {haTessera && <button type="button" disabled={condivisioneInCorso} onClick={() => void revocaLink(p.id)} className="min-h-11 rounded-lg border px-3 text-xs font-bold disabled:opacity-50">Revoca link</button>}
                      {haTessera && idPazienteValido(p.id) && (
                        <Link
                          href={linkTesseraInterna(p)}
                          prefetch={false}
                          target="_blank"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold transition"
                          title="Vedi Tessera Ufficiale"
                        >
                          <ShieldCheck size={13} className="text-amber-600" />
                          <span>Tessera</span>
                        </Link>
                      )}
                      {!idPazienteValido(p.id) && <p role="alert" className="text-xs text-rose-800">Identificativo scheda non valido. Aggiorna l’elenco prima di aprire o condividere la tessera.</p>}
                    </div>

                    <Link
                      href={`/prenotazione?paziente_id=${p.id}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition ml-auto shadow-sm"
                    >
                      <span>Nuova Corsa</span>
                      <ArrowRight size={13} />
                    </Link>
                  </div>

                </div>
              );
            })}
          </div>
        )}

      </div>

      {/* MODAL MODIFICA / CREAZIONE PAZIENTE COMPLETO */}
      {modalAperto && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 my-8">
            
            {/* Header Modal */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {isNuovoPaziente ? "Inserimento Nuovo Paziente" : "Modifica Scheda Paziente"}
                </h2>
                <p className="text-xs text-slate-500">
                  Aggiorna recapiti, patologia e riferimenti della tessera socio.
                </p>
              </div>
              <button
                onClick={() => setModalAperto(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSalvaPaziente} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Nome *</label>
                  <input
                    type="text"
                    required
                    value={formPaziente.nome}
                    onChange={(e) => setFormPaziente({ ...formPaziente, nome: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:bg-white focus:ring-2 focus:ring-blue-600 font-semibold"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Cognome *</label>
                  <input
                    type="text"
                    required
                    value={formPaziente.cognome}
                    onChange={(e) => setFormPaziente({ ...formPaziente, cognome: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:bg-white focus:ring-2 focus:ring-blue-600 font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Telefono</label>
                  <input
                    type="tel"
                    placeholder="es. 3331234567"
                    value={formPaziente.telefono}
                    onChange={(e) => setFormPaziente({ ...formPaziente, telefono: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="paziente-codice-fiscale" className="font-bold text-slate-700 block mb-1">Codice fiscale{formPaziente.numero_tessera === "auto" ? " *" : ""}</label>
                  <input
                    type="text"
                    id="paziente-codice-fiscale"
                    required={formPaziente.numero_tessera === "auto"}
                    placeholder="16 caratteri"
                    value={formPaziente.codice_fiscale}
                    onChange={(e) => setFormPaziente({ ...formPaziente, codice_fiscale: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-mono outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Indirizzo di Residenza</label>
                <input
                  type="text"
                  placeholder="Via, Civico, Città"
                  value={formPaziente.residenza}
                  onChange={(e) => setFormPaziente({ ...formPaziente, residenza: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Data di Nascita</label>
                  <input
                    type="date"
                    value={formPaziente.data_nascita}
                    onChange={(e) => setFormPaziente({ ...formPaziente, data_nascita: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Peso Approx (kg)</label>
                  <input
                    type="text"
                    placeholder="es. 75 kg"
                    value={formPaziente.peso_approssimativo}
                    onChange={(e) => setFormPaziente({ ...formPaziente, peso_approssimativo: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Patologia / Segnalazioni Cliniche</label>
                <textarea
                  rows={2}
                  placeholder="Note sulle condizioni sanitarie o mobilità..."
                  value={formPaziente.patologia}
                  onChange={(e) => setFormPaziente({ ...formPaziente, patologia: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <label className="block font-bold text-slate-700">Email anagrafica facoltativa
                <input type="email" autoComplete="email" maxLength={254} value={formPaziente.email}
                  className="block w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5" />
              </label>

              {/* SEZIONE TESSERA SOCIO SOSTENITORE */}
              <div className="bg-amber-50/70 p-3.5 rounded-2xl border border-amber-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-900 flex items-center gap-1.5 text-xs">
                    <ShieldCheck size={15} className="text-amber-600" />
                    Tessera Socio Sostenitore
                  </span>
                  {!formPaziente.numero_tessera && (
                    <button
                      type="button"
                      disabled={salvataggioInCorso}
                      onClick={() => setFormPaziente({ ...formPaziente, numero_tessera: "auto" })}
                      className="text-[11px] font-bold text-amber-800 bg-amber-200/60 hover:bg-amber-200 px-2.5 py-1 rounded-lg transition"
                    >
                      Assegna al salvataggio
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-amber-800 uppercase block mb-0.5">N° Tessera</label>
                    <input
                      readOnly
                      value={formPaziente.numero_tessera === "auto" ? "Automatico" : formattaNumero(formPaziente.numero_tessera, "")}
                      className="w-full bg-white border border-amber-200 rounded-xl p-2 text-xs font-bold font-mono outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-amber-800 uppercase block mb-0.5">Anno Validità</label>
                    <input
                      readOnly
                      value={formPaziente.numero_tessera === "auto"
                        ? new Intl.DateTimeFormat("it-IT", { year: "numeric", timeZone: "Europe/Rome" }).format(new Date())
                        : formPaziente.anno_tessera}
                      className="w-full bg-white border border-amber-200 rounded-xl p-2 text-xs font-bold font-mono outline-none"
                    />
                  </div>
                </div>
              </div>

              {formPaziente.numero_tessera && (formPaziente.numero_tessera === "auto" || formPaziente.anno_tessera >= annoCorrente) &&
                <fieldset disabled={salvataggioInCorso} className="rounded-xl bg-blue-50 p-3 text-sm text-blue-950">
                  <legend className="font-bold">Tessera al salvataggio</legend>
                  <label className="flex min-h-11 items-center gap-2 break-all"><input type="checkbox" checked={posta}
                    onChange={e => setPosta(e.target.checked)} />Invia email {formPaziente.email}</label>
                  <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={chat}
                    onChange={e => setChat(e.target.checked)} />Apri WhatsApp {formPaziente.telefono}</label>
                </fieldset>}
              {erroreSalvataggio && <p role="alert" className="text-sm font-semibold text-red-700">{erroreSalvataggio}</p>}
              {/* Pulsanti Modal */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalAperto(false)}
                  className="px-4 py-2.5 rounded-xl font-semibold text-slate-600 hover:bg-slate-100 transition"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={salvataggioInCorso}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl font-bold bg-blue-600 hover:bg-blue-700 text-white transition shadow-sm disabled:opacity-50"
                >
                  {salvataggioInCorso ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Save size={16} />
                  )}
                  <span>Salva Scheda</span>
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

    </div>
  );
}
