"use client";

import { condizioniWhatsApp } from "@/app/lib/condizioni-whatsapp";
import TempiServizio from "@/components/TempiServizio";
import RiepilogoEconomicoServizio from "@/components/RiepilogoEconomicoServizio";
import { leggiConIncasso, type IncassoRegistrato, type PreventivoIncasso } from "@/app/lib/incassi";
import { economiaServizio } from "@/app/lib/economia-servizio";

import { formattaNumero } from "@/app/lib/formatta-numero";

import React, { useEffect, useState, Suspense } from "react";
import { supabase } from "@/app/lib/supabase";
import ErroreCaricamento from "@/components/ErroreCaricamento";
import { statoPrenotazione, formattaImporto } from "@/app/lib/stato-prenotazione";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import ComunicazioniEmail, { pulsanteWhatsApp } from "@/components/ComunicazioniEmail";
import EmissioneRicevuta from "@/components/EmissioneRicevuta";
import AvvisaAutista from "@/components/AvvisaAutista";
import { 
  ArrowLeft, 
  User, 
  MapPin, 
  Activity, 
  CreditCard, 
  Timer, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Navigation, 
  Phone, 
  MessageCircle, 
  ShieldCheck, 
  Building2, 
  Wind, 
  Stethoscope, 
  ArrowUpCircle
} from "lucide-react";

function CorsaDetailContent() {
  const params = useParams();
  const router = useRouter();
  const [corsa, setCorsa] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [erroreCaricamento, setErroreCaricamento] = useState<string | null>(null);
  const [tentativo, setTentativo] = useState(0);

  useEffect(() => {
    let attivo = true;
    let attesa = false;
    async function fetchDettagli(iniziale = true) {
      if (!params || !params.id || attesa) return;
      attesa = true;
      if (iniziale) {
        setLoading(true);
        setErroreCaricamento(null);
      }
      try {
        const { data: risultato, error } = await leggiConIncasso((includiIncasso) => supabase
          .from("prenotazioni")
          .select(`*, pazienti(*), ricevuta:roma_rta_ricevute(importo,metodo_pagamento), assegnazioni:roma_rta_prenotazioni_autisti(autista_id, autisti(nome,cognome,telefono))${includiIncasso ? ", incasso:roma_rta_incassi(supplemento,totale,metodo,incassato_il,autista_id,autisti(nome,cognome)), roma_rta_preventivo" : ""}` as string)
          .eq("id", params.id)
          .single());

        if (error || !risultato) throw error ?? new Error("Prenotazione non disponibile");
        const data = risultato as unknown as {
          inizio_registrato_da: string | null;
          fine_registrata_da: string | null;
          incasso?: IncassoRegistrato | null;
          roma_rta_preventivo?: PreventivoIncasso | null;
        };
        const ids = [data.inizio_registrato_da, data.fine_registrata_da].filter((id): id is string => typeof id === "string");
        const { data: registranti } = ids.length
          ? await supabase.from("autisti").select("id,nome,cognome").in("id", ids)
          : { data: [] };
        if (!attivo) return;
        setCorsa({ ...data,
          incasso: data.incasso ?? null,
          inizio_da: registranti?.find((autista) => autista.id === data.inizio_registrato_da),
          fine_da: registranti?.find((autista) => autista.id === data.fine_registrata_da),
        });
      } catch (error: any) {
        console.error("Errore caricamento dettagli:", error.message);
        if (attivo && iniziale) setErroreCaricamento("Impossibile leggere la scheda della corsa. Verifica il collegamento e riprova.");
      } finally {
        attesa = false;
        if (attivo && iniziale) setLoading(false);
      }
    }
    void fetchDettagli();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchDettagli(false);
    }, 30_000);
    return () => { attivo = false; window.clearInterval(timer); };
  }, [params, tentativo]);

  // APRI NAVIGATORE IN 1 TAP (Google Maps)
  const apriNavigatore = (via?: string, civico?: string, citta?: string) => {
    if (!via) return;
    const query = encodeURIComponent(`${via} ${civico || ""}, ${citta || ""}`);
    window.open(`https://www.google.com/maps/search/?api=1&query=${query}`, "_blank");
  };

  // CONDIVISIONE TESSERA / DETTAGLI VIA WHATSAPP
  const inviaWhatsApp = () => {
    if (!corsa?.pazienti?.telefono) {
      alert("Nessun numero di telefono registrato per questo paziente.");
      return;
    }
    const cleanPhone = corsa.pazienti.telefono.replace(/\D/g, "");
    const numeroWhatsapp = cleanPhone.startsWith("39") ? cleanPhone : `39${cleanPhone}`;

    const haTessera = corsa.pazienti.numero_tessera;
    const testoTessera = haTessera
      ? `\n💳 *Tessera Socio Sostenitore:* N° ${formattaNumero(corsa.pazienti.numero_tessera)}/${corsa.pazienti.anno_tessera || new Date().getFullYear()}\n`
      : "";

    const condizioni = condizioniWhatsApp(corsa);
    const messaggio = 
      `🚑 *Riepilogo Servizio Trasporto Sanitario*\n\n` +
      `Gentile *${corsa.pazienti.nome} ${corsa.pazienti.cognome}*,${testoTessera}\n` +
      `Le confermiamo il servizio per il giorno *${corsa.data_appuntamento ? new Date(corsa.data_appuntamento).toLocaleDateString("it-IT") : ""}* alle ore *${corsa.ora_appuntamento || ""}*.\n\n` +
      `📍 *Ritiro:* ${corsa.partenza_via || ""} ${corsa.partenza_civico || ""}, ${corsa.partenza_citta || ""}\n` +
      `🏥 *Destinazione:* ${corsa.arrivo_via || ""} ${corsa.arrivo_civico || ""}, ${corsa.arrivo_citta || ""}\n` +
      (condizioni ? condizioni + "\n" : "") +
      `\nGrazie per la fiducia! Per qualsiasi informazione restiamo a completa disposizione.`;

    window.open(`https://wa.me/${numeroWhatsapp}?text=${encodeURIComponent(messaggio)}`, "_blank");
  };

  if (loading) {
    return (
      <div className="flex flex-col justify-center items-center py-24 space-y-3">
        <Loader2 className="animate-spin text-blue-600" size={36} />
        <p className="text-sm font-semibold text-slate-600">Caricamento scheda di viaggio...</p>
      </div>
    );
  }

  if (erroreCaricamento) return <ErroreCaricamento messaggio={erroreCaricamento} onRiprova={() => setTentativo((n) => n + 1)} />;

  if (!corsa) {
    return (
      <div className="bg-white rounded-2xl border border-red-200 p-8 text-center space-y-3">
        <AlertCircle className="mx-auto text-red-500" size={32} />
        <h2 className="text-lg font-bold text-slate-800">Servizio non trovato</h2>
        <p className="text-sm text-slate-500">La prenotazione richiesta non esiste o è stata archiviata.</p>
        <button 
          onClick={() => router.push('/prenotazioni')}
          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition"
        >
          <ArrowLeft size={14} /> Torna all'archivio
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      
      {/* TESTATA OPERATIVA */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 md:p-6 shadow-md border border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono tracking-wider uppercase text-blue-400">
                Missione #{corsa.id ? corsa.id.slice(0, 8).toUpperCase() : "N/D"}
              </span>
              {corsa.pazienti?.numero_tessera && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  <ShieldCheck size={11} /> SOCIO SOSTENITORE N° {formattaNumero(corsa.pazienti.numero_tessera)}
                </span>
              )}
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white mt-1">
              {corsa.pazienti ? `${corsa.pazienti.nome} ${corsa.pazienti.cognome}` : "Paziente non assegnato"}
            </h1>
          </div>

          {/* Badge Stato Pagamento */}
          <div className="self-start sm:self-auto">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                corsa.pagato
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                  : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
              }`}
            >
              <CreditCard size={13} />
              {statoPrenotazione(corsa)}
            </span>
          </div>
        </div>

        {corsa.annullata_il && (
          <div className="mt-3 rounded-lg border border-slate-600 bg-slate-800 p-3 text-xs text-slate-100">
            <p>Annullata il {new Date(corsa.annullata_il).toLocaleString("it-IT")}. Costo originale: {formattaImporto(corsa.costo)}.</p>
            {corsa.pagato && <p>Rimborso integrale {corsa.rimborso_effettuato_il ? `effettuato il ${new Date(corsa.rimborso_effettuato_il).toLocaleString("it-IT")}` : "da effettuare"}: {formattaImporto(corsa.incasso?.totale ?? corsa.costo)}. Incasso originale conservato.</p>}
          </div>
        )}

        {/* METADATI MISSIONE */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-4 text-xs">
          <div>
            <span className="text-slate-400 block">Data Servizio</span>
            <span className="font-semibold text-slate-200">
              {corsa.data_appuntamento ? new Date(corsa.data_appuntamento).toLocaleDateString("it-IT") : "--"}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Orario Convocazione</span>
            <span className="font-semibold text-slate-200">
              {corsa.ora_appuntamento || "--:--"}
            </span>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <span className="text-slate-400 block">Equipaggio / Autista</span>
            <span className="font-semibold text-blue-300">
              {corsa.assegnazioni?.map((a: { autisti: { nome: string; cognome: string } | null }) => a.autisti ? a.autisti.nome + " " + a.autisti.cognome : "").filter(Boolean).join(", ") || "Non ancora assegnato"}
            </span>
          </div>
        </div>
      </div>

      {/* AZIONI RAPIDE OPERATIVE PER AUTISTA */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {corsa.pazienti?.telefono && (
          <a
            href={`tel:${corsa.pazienti.telefono}`}
            className="flex items-center justify-center gap-2 p-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow transition"
          >
            <Phone size={18} /> Chiama Paziente ({corsa.pazienti.telefono})
          </a>
        )}
        {corsa.assegnazioni?.map((a: { autista_id: string; autisti: { nome: string; cognome: string; telefono?: string } | null }) => <div key={a.autista_id}>
          <span>{a.autisti?.nome} {a.autisti?.cognome}</span> <AvvisaAutista autistaId={a.autista_id} telefono={a.autisti?.telefono} />
        </div>)}
      </div>
      <ComunicazioniEmail key={corsa.id} tipo="prenotazione" id={corsa.id} modifica invioConsentito={!corsa.annullata_il}
        whatsapp={<button type="button" onClick={inviaWhatsApp} className={pulsanteWhatsApp}>
          <MessageCircle size={16} aria-hidden /> Invia Dettagli & Tessera via WhatsApp
        </button>} />

      {/* DETTAGLI TRATTA CON NAVIGATORE 1-TAP */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
          <MapPin size={18} className="text-blue-600" />
          <span>Itinerario e Logistica Piani</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Partenza */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-blue-700 uppercase tracking-wider">
                  <span className="w-2 h-2 rounded-full bg-blue-600"></span> Partenza / Ritiro
                </span>
                <span className="text-[11px] font-semibold text-slate-500">
                  {corsa.partenza_piano ? `Piano ${corsa.partenza_piano}` : "P. Terra"} {corsa.partenza_ascensore ? "• Con Ascensore" : "• Senza Ascensore"}
                </span>
              </div>
              <p className="text-base font-bold text-slate-900 pt-2">
                {corsa.partenza_via ? `${corsa.partenza_via}, ${corsa.partenza_civico || ""}` : "Indirizzo non inserito"}
              </p>
              <p className="text-xs font-semibold text-slate-500">
                {corsa.partenza_citta || "Città non specificata"}
              </p>
              {corsa.partenza_dettagli_ospedale && (
                <p className="text-xs font-medium text-amber-700 bg-amber-50 p-2 rounded-lg mt-2">
                  Dettagli: {corsa.partenza_dettagli_ospedale}
                </p>
              )}
            </div>

            <button
              onClick={() => apriNavigatore(corsa.partenza_via, corsa.partenza_civico, corsa.partenza_citta)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 transition"
            >
              <Navigation size={14} /> Avvia Navigatore Ritiro
            </button>
          </div>

          {/* Destinazione */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 uppercase tracking-wider">
                  <span className="w-2 h-2 rounded-full bg-emerald-600"></span> Arrivo / Destinazione
                </span>
                <span className="text-[11px] font-semibold text-slate-500">
                  {corsa.arrivo_piano ? `Piano ${corsa.arrivo_piano}` : "P. Terra"} {corsa.arrivo_ascensore ? "• Con Ascensore" : "• Senza Ascensore"}
                </span>
              </div>
              <p className="text-base font-bold text-slate-900 pt-2">
                {corsa.arrivo_via ? `${corsa.arrivo_via}, ${corsa.arrivo_civico || ""}` : "Indirizzo non inserito"}
              </p>
              <p className="text-xs font-semibold text-slate-500">
                {corsa.arrivo_citta || "Città non specificata"}
              </p>
              {corsa.arrivo_dettagli_ospedale && (
                <p className="text-xs font-medium text-amber-700 bg-amber-50 p-2 rounded-lg mt-2">
                  Dettagli: {corsa.arrivo_dettagli_ospedale}
                </p>
              )}
            </div>

            <button
              onClick={() => apriNavigatore(corsa.arrivo_via, corsa.arrivo_civico, corsa.arrivo_citta)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 transition"
            >
              <Navigation size={14} /> Avvia Navigatore Destinazione
            </button>
          </div>
        </div>
      </div>

      {/* DOTAZIONI SPECIALI & PROFILO CLINICO */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Clinico & Note */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-2">
            <Activity size={16} className="text-red-500" />
            <span>Note Sanitarie & Trasporto</span>
          </div>
          <div className="space-y-3 text-xs">
            {/* Badge Sanitari */}
            <div className="flex flex-wrap gap-2">
              {corsa.serve_ossigeno && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-cyan-50 text-cyan-800 border border-cyan-200">
                  <Wind size={13} /> Serve Ossigeno
                </span>
              )}
              {corsa.serve_medico && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-800 border border-purple-200">
                  <Stethoscope size={13} /> Personale Medico a Bordo
                </span>
              )}
            </div>

            <div>
              <span className="text-slate-400 block font-medium">Patologia Paziente</span>
              <p className="text-slate-800 font-semibold text-sm mt-0.5">
                {corsa.pazienti?.patologia || "Nessuna patologia inserita"}
              </p>
            </div>

            {corsa.note && (
              <div>
                <span className="text-slate-400 block font-medium">Note Operative</span>
                <p className="text-slate-800 bg-slate-50 p-2.5 rounded-lg border border-slate-100 text-xs mt-0.5">
                  {corsa.note}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Tempi & Costi */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-2">
            <Timer size={16} className="text-blue-600" />
            <span>Riepilogo Tariffa ed Esecuzione</span>
          </div>

          <TempiServizio corsa={corsa} />
          <RiepilogoEconomicoServizio economia={economiaServizio(corsa, null, corsa.roma_rta_preventivo ?? null)}
            preventivoDisponibile={Boolean(corsa.roma_rta_preventivo)}
            conclusa={Boolean(corsa.ora_fine_effettiva)} metodo={corsa.metodo_pagamento} incasso={corsa.incasso}
            ricevuta={Array.isArray(corsa.ricevuta) ? corsa.ricevuta[0] : corsa.ricevuta} />
          {(corsa.inizio_da || corsa.fine_da) && (
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <span className="text-xs font-bold text-slate-600">Registrazione servizio</span>
              {corsa.inizio_da && <p className="text-xs text-slate-600">Inizio: {corsa.inizio_da.nome} {corsa.inizio_da.cognome}</p>}
              {corsa.fine_da && <p className="text-xs text-slate-600">Fine: {corsa.fine_da.nome} {corsa.fine_da.cognome}</p>}
            </div>
          )}
        </div>
      </div>

        <EmissioneRicevuta email={corsa.pazienti?.email} alternativa={corsa.email_alternativa} key={`${corsa.id}:${corsa.incasso?.incassato_il ?? ""}`} id={corsa.id}
          emettibile={corsa.pagato === true && Number(corsa.incasso?.totale ?? corsa.costo) > 0 && !corsa.annullata_il && !corsa.rimborso_effettuato_il}
          importo={Number(corsa.incasso?.totale ?? corsa.costo)} metodo={corsa.incasso?.metodo ?? corsa.metodo_pagamento} dataServizio={corsa.data_appuntamento}
          intestatario={[corsa.pazienti?.nome, corsa.pazienti?.cognome].filter(Boolean).join(" ")}
          telefonoProposto={corsa.pazienti?.telefono} />
    </div>
  );
}

export default function DettaglioCorsaPage() {
  return (
    <div className="min-h-screen bg-slate-50 py-6 px-4 md:px-8">
      <div className="max-w-3xl mx-auto space-y-4">
        <Link 
          href="/prenotazioni" 
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition mb-2"
        >
          <ArrowLeft size={16} /> Torna all'elenco corse
        </Link>

        <Suspense fallback={
          <div className="flex justify-center items-center py-20 text-slate-400 space-y-2">
            <Loader2 className="animate-spin text-blue-600" size={32} />
          </div>
        }>
          <CorsaDetailContent />
        </Suspense>
      </div>
    </div>
  );
}
