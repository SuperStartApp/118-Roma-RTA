import Link from "next/link";
import { BookOpen, ArrowRight } from "lucide-react";

const sezioni = [
  {
    titolo: "Nuova prenotazione", href: "/prenotazione",
    passi: [
      "Cerca prima il paziente in rubrica oppure scegli Nuovo paziente. Il codice fiscale è facoltativo.",
      "Scegli l’autista oppure assegnalo in seguito. Inserisci data, ora, partenza e destinazione.",
      "Compila costo, eventuali ore incluse e tariffa supplementare. Controlla il riepilogo e conferma.",
    ],
    nota: "Se la corsa non viene salvata dopo la creazione del paziente, riprova nello stesso modulo: l’anagrafica appena creata viene riutilizzata.",
  },
  {
    titolo: "Pazienti e tessere", href: "/pazienti",
    passi: [
      "Cerca per nome, cognome, telefono o codice fiscale. Usa Modifica per aggiornare l’anagrafica.",
      "Per emettere una tessera, scegli Assegna al salvataggio e salva la scheda. Il gestionale assegna numero progressivo e anno.",
      "Apri Tessera dalla centrale autenticata per stamparla o salvarla in PDF. Per il cliente usa Invia tessera WhatsApp, poi Apri WhatsApp e invia tessera.",
    ],
    nota: "Il nuovo link personale scade il 31 dicembre dell’anno associativo e sostituisce il precedente; Revoca link lo disabilita. Richiede la migrazione SQL dedicata. I vecchi link con ID restano riservati alla centrale.",
  },
  {
    titolo: "Gestione corse", href: "/prenotazioni",
    passi: [
      "Consulta il turno di oggi, le corse da assegnare oppure Tutte / Archivio.",
      "Cerca il paziente e usa i filtri. Apri Scheda o Dettagli per vedere il servizio completo.",
      "Sulle prenotazioni attive puoi cambiare l’autista. Usa Aggiorna elenco per leggere lo stato più recente.",
    ],
    nota: "Le prenotazioni annullate restano nello storico e non compaiono tra le attività da eseguire.",
  },
  {
    titolo: "Pagamenti, annullamenti e rimborsi", href: "/prenotazioni",
    passi: [
      "Il metodo di pagamento indica come si pagherà. Conferma Pagamento già ricevuto soltanto dopo l’incasso; la centrale può aggiornare lo stato anche da Gestione corse.",
      "Per annullare, scegli Annulla prenotazione e conferma i dati. Una corsa non pagata non richiede rimborso; se era pagata, il rimborso è obbligatorio e integrale.",
      "Restituisci effettivamente tutto l’importo al cliente, poi scegli Registra rimborso e conferma. Usa il filtro Rimborsi da effettuare per i casi ancora aperti.",
    ],
    nota: "La registrazione del rimborso non trasferisce denaro. Non sono previsti rimborsi parziali o penali. L’incasso originale resta nello storico.",
  },
  {
    titolo: "Autisti e accesso", href: "/autisti",
    passi: [
      "La centrale può gestire gli autisti e assegnare le corse dal gestionale.",
      "Ogni autista accede al pannello con il proprio PIN e vede le corse assegnate.",
      "Usa Avvisa autista per inviare il collegamento al pannello operativo.",
    ],
    nota: "La conferma dell’incasso dal pannello autista NON è attiva. Gli incassi vengono registrati dalla centrale.",
  },
  {
    titolo: "Comunicazioni email", href: "/prenotazioni",
    passi: [
      "Dopo il salvataggio o dalla scheda corsa, scegli Invia email accanto a WhatsApp. Verifica il destinatario proposto o alternativo e conferma. Per aggiornarli, usa Recapiti email.",
      "Per una ricevuta già emessa, usa Invia email nella scheda della corsa o nell’Archivio ricevute. PDF e ristampa restano disponibili.",
      "Per una tessera valida, usa Invia tessera email dalla scheda paziente o dalla schermata della tessera.",
      "Apri Storico email per distinguere l’accettazione da parte di Resend dalla consegna. Per un nuovo invio torna su Invia email. Da Storico email puoi revocare il link associato al singolo tentativo.",
    ],
    nota: "In modalità Collaudo email gli invii dimostrativi vanno solo a servizi@romarta.it e gli automatici sono sospesi. Se gli invii sono sospesi, puoi comunque consultare lo storico. Ricevute e tessere già emesse mantengono la loro numerazione.",
  },
  {
    titolo: "Report e statistiche", href: "/report",
    passi: [
      "Scegli l’intervallo e premi Filtra Risultati. Azzera filtri ricarica tutto lo storico disponibile.",
      "Leggi separatamente valore delle corse attive, importi da incassare, incassi, rimborsi pendenti, rimborsi effettuati e saldo netto.",
      "Esporta Excel o PDF per il riepilogo, oppure scarica il documento della singola corsa.",
    ],
    nota: "L’intervallo riguarda la data del servizio, non quella dell’incasso o del rimborso. Gli incassi comprendono anche gli anticipi delle corse annullate.",
  },
];

export default function GuidaPage() {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6 md:px-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <header className="rounded-2xl bg-slate-900 p-5 text-white sm:p-7">
          <BookOpen size={25} className="mb-3 text-blue-300" aria-hidden="true" />
          <h1 className="text-2xl font-bold">Guida rapida ROMA R.T.A.</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">Apri una sezione per seguire i passaggi principali. I pulsanti portano direttamente agli strumenti del gestionale.</p>
        </header>
        {sezioni.map((sezione, index) => (
          <details key={sezione.titolo} open={index === 0} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <summary className="cursor-pointer text-base font-bold text-blue-950 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700">{index + 1}. {sezione.titolo}</summary>
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-slate-700">{sezione.passi.map((passo) => <li key={passo}>{passo}</li>)}</ol>
            <p className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm leading-relaxed text-blue-950">{sezione.nota}</p>
            <Link href={sezione.href} className="rta-primary-action mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold sm:w-auto">Vai alla sezione <ArrowRight size={16} aria-hidden="true" /></Link>
          </details>
        ))}
      </div>
    </div>
  );
}
