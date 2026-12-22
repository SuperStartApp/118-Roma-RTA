"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ComunicazioniEmail from "@/components/ComunicazioniEmail";
import DocumentoRicevuta from "@/components/DocumentoRicevuta";
import InviaRicevutaWhatsApp from "@/components/InviaRicevutaWhatsApp";
import { identificativoRicevuta, type Ricevuta } from "@/app/lib/ricevute";
import { formattaImporto } from "@/app/lib/stato-prenotazione";
import { supabase } from "@/app/lib/supabase";

const dimensionePagina = 25;
type VoceArchivio = Ricevuta & { prenotazioni: { pazienti: { telefono: string | null } | null } | null };

export default function ArchivioRicevute() {
  type DaEmettere = { id: string; data_appuntamento: string; pazienti: { nome: string; cognome: string } | null };
  const [attese, setAttese] = useState<DaEmettere[] | null>();
  useEffect(() => {
    let attivo = true;
    void supabase.from("prenotazioni")
      .select("id,data_appuntamento,pazienti(nome,cognome),roma_rta_ricevute()")
      .eq("pagato", true).gt("costo", 0).is("annullata_il", null)
      .is("rimborso_effettuato_il", null).is("roma_rta_ricevute", null)
      .order("data_appuntamento").order("id").returns<DaEmettere[]>()
      .then(({ data, error }) => { if (attivo) setAttese(error ? null : data); });
    return () => { attivo = false; };
  }, []);
  const [pagina, setPagina] = useState(0);
  const [risultato, setRisultato] = useState<{ pagina: number; documenti: VoceArchivio[]; totale: number; errore: boolean }>();
  const [aperta, setAperta] = useState<string>();
  const corrente = risultato?.pagina === pagina ? risultato : undefined;

  useEffect(() => {
    let attivo = true;
    const inizio = pagina * dimensionePagina;
    void supabase.from("roma_rta_ricevute").select("*, prenotazioni(pazienti(telefono))", { count: "exact" })
      .order("emessa_il", { ascending: false }).order("id")
      .range(inizio, inizio + dimensionePagina - 1).returns<VoceArchivio[]>().then(({ data, count, error }) => {
        if (attivo) setRisultato({ pagina, documenti: data || [], totale: count || 0, errore: !!error });
      });
    return () => { attivo = false; };
  }, [pagina]);

  return <div className="mx-auto max-w-4xl space-y-4 p-4">
    <h1 className="text-2xl font-bold text-slate-900">Ricevute</h1>
    <a className="inline-block py-2 font-semibold text-blue-800 underline" href="#archivio">Vai alle ricevute emesse</a>
    <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      <h2 className="font-bold">Da emettere · Corse incassate {attese && '(' + attese.length + ')'}</h2>
      {attese === undefined ? "Caricamento…" : attese === null ? <p role="alert">Incassi non disponibili.</p>
        : !attese.length ? "Nessuna ricevuta in sospeso." : attese.map(voce =>
          <Link key={voce.id} className="flex flex-wrap justify-between gap-2 border-t border-amber-200 py-3"
            href={"/prenotazioni/" + voce.id + "#ricevuta"}>
            <span>{voce.data_appuntamento.split("-").reverse().join("/")} · {voce.pazienti?.cognome} {voce.pazienti?.nome}</span>
            <strong className="text-blue-800 underline">Prepara ricevuta</strong>
          </Link>)}
    </section>
    <h2 id="archivio" className="scroll-mt-24 text-xl font-bold">Archivio ricevute emesse</h2>
    {!corrente ? <p role="status">Caricamento…</p> : corrente.errore ? <p role="alert">Archivio non disponibile.</p>
      : corrente.documenti.length === 0 ? <p>Nessuna ricevuta emessa.</p>
      : <ul className="space-y-2">
        {corrente.documenti.map((documento) => <li key={documento.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <strong>{identificativoRicevuta(documento)}</strong>
            <span>{documento.intestatario}</span>
            <span>{formattaImporto(documento.importo)}</span>
            <Link href={`/prenotazioni/${documento.prenotazione_id}`} className="text-blue-800 underline">Prenotazione</Link>
            <button type="button" aria-expanded={aperta === documento.id} className="text-blue-800 underline"
              onClick={() => setAperta(aperta === documento.id ? undefined : documento.id)}>PDF e ristampa</button>
          </div>
          <ComunicazioniEmail tipo="ricevuta" id={documento.id}
            whatsapp={<InviaRicevutaWhatsApp id={documento.id} telefonoProposto={documento.prenotazioni?.pazienti?.telefono} />} />
          {aperta === documento.id && <DocumentoRicevuta ricevuta={documento} />}
        </li>)}
      </ul>}
    {corrente && corrente.totale > dimensionePagina && <div className="flex items-center gap-3 text-sm">
      <button type="button" disabled={pagina === 0} className="underline disabled:opacity-40" onClick={() => setPagina(pagina - 1)}>Indietro</button>
      <span>Pagina {pagina + 1}</span>
      <button type="button" disabled={(pagina + 1) * dimensionePagina >= corrente.totale} className="underline disabled:opacity-40" onClick={() => setPagina(pagina + 1)}>Avanti</button>
    </div>}
  </div>;
}
