import type { EconomiaServizio } from "@/app/lib/economia-servizio";
import { formattaImporto } from "@/app/lib/stato-prenotazione";
import type { IncassoRegistrato } from "@/app/lib/incassi";

export default function RiepilogoEconomicoServizio({ economia, conclusa, metodo, ricevuta, incasso, autista = false, preventivoDisponibile = true }: {
  economia: EconomiaServizio;
  conclusa: boolean;
  metodo?: string | null;
  ricevuta?: { importo: number; metodo_pagamento: string | null } | null;
  incasso?: IncassoRegistrato | null;
  autista?: boolean;
  preventivoDisponibile?: boolean;
}) {
  const registrato = economia.giaIncassato || Boolean(ricevuta || incasso);
  const mostraMaturato = (autista || conclusa) && preventivoDisponibile;
  const importo = ricevuta?.importo ?? incasso?.totale ?? (registrato ? economia.concordato : economia.totale);
  const metodoMostrato = ricevuta ? ricevuta.metodo_pagamento : incasso?.metodo ?? metodo;
  const residuo = conclusa && registrato && !incasso && economia.supplemento > 0 && economia.totale !== null && importo !== null
    ? Math.max(0, Math.round((economia.totale - importo) * 100) / 100)
    : 0;

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
      <h2 className="font-bold">{conclusa ? "Riepilogo a fine servizio" : "Condizioni economiche"}</h2>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div><dt>Importo concordato</dt><dd className="font-bold">{formattaImporto(economia.concordato)}</dd></div>
        {economia.tariffa !== null && (
          <div><dt>Tariffa per ora extra iniziata</dt><dd className="font-bold">{formattaImporto(economia.tariffa)}</dd></div>
        )}
        {economia.tolleranzaMinuti !== null && (
          <div>
            <dt>Tolleranza gratuita</dt>
            <dd className="font-bold">{economia.tolleranzaMinuti} min{economia.inTolleranza && " · In tolleranza"}</dd>
          </div>
        )}
        {!registrato && mostraMaturato && economia.tariffa !== null && (
          <div>
            <dt>Supplemento maturato</dt>
            <dd className="font-bold">
              {formattaImporto(economia.supplemento)}
              {economia.oreAddebitabili > 0 && ` · ${economia.oreAddebitabili} h a pagamento`}
            </dd>
          </div>
        )}
        {incasso && <div><dt>Supplemento incassato</dt><dd className="font-bold">{formattaImporto(incasso.supplemento)}</dd></div>}
        {(registrato || mostraMaturato) && <div>
          <dt>{ricevuta ? "Importo in ricevuta" : registrato ? "Incasso registrato" : conclusa ? "Totale calcolato a fine servizio" : "Totale maturato"}</dt>
          <dd className="font-bold">{formattaImporto(importo)}</dd>
        </div>}
        {metodoMostrato && <div><dt>{registrato ? "Metodo di pagamento" : "Metodo previsto"}</dt><dd className="font-bold">{metodoMostrato}</dd></div>}
      </dl>
      {incasso && !autista && (
        <p className="text-xs">
          Incasso registrato da {incasso.autisti ? [incasso.autisti.nome, incasso.autisti.cognome].filter(Boolean).join(" ")
            : incasso.autista_id ? "un autista" : "centrale"} il {new Date(incasso.incassato_il).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}.
        </p>
      )}
      {residuo > 0 && (
        <p className="font-semibold text-amber-900 text-xs">
          Supplemento da verificare in centrale: {formattaImporto(residuo)}.
        </p>
      )}
    </section>
  );
}
