"use client";

import { useEffect, useState } from "react";
import { formattaDurata, tempiServizio, type TempiPrenotazione } from "@/app/lib/tempi-servizio";

export default function TempiServizio({ corsa, soloExtra = false }: { corsa: TempiPrenotazione; soloExtra?: boolean }) {
  const attiva = Boolean(corsa.ora_inizio_effettiva && !corsa.ora_fine_effettiva && !corsa.annullata_il);
  const [adesso, setAdesso] = useState<number | null>(null);

  useEffect(() => {
    if (!attiva) return;
    const aggiorna = () => setAdesso(Date.now());
    aggiorna();
    const timer = window.setInterval(aggiorna, 1000);
    return () => window.clearInterval(timer);
  }, [attiva]);

  const { inclusi, effettivi, extra } = tempiServizio(corsa, attiva ? adesso : null);
  const superata = extra !== null && extra > 0;
  const testoExtra = extra !== null && extra > 0 && extra < 60_000 ? "meno di 1 min" : formattaDurata(extra ?? 0);

  if (soloExtra) {
    return attiva && superata
      ? <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-800">In extra · {testoExtra}</span>
      : null;
  }
  if (inclusi === null && effettivi === null) return null;

  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
      {inclusi !== null && <div><dt>Durata inclusa</dt><dd className="font-bold">{formattaDurata(inclusi)}</dd></div>}
      {effettivi !== null && <div><dt>{attiva ? "Tempo trascorso" : "Durata effettiva"}</dt><dd className="font-bold">{formattaDurata(effettivi)}</dd></div>}
      {extra !== null && (superata || !attiva) && (
        <div className={superata ? "font-bold text-rose-800" : ""}>
          <dt>{superata && attiva ? "Durata inclusa superata" : "Tempo extra"}</dt>
          <dd className="font-bold">{testoExtra}</dd>
        </div>
      )}
    </dl>
  );
}
