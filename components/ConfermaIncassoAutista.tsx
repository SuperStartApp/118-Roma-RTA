"use client";

import { useRef, useState } from "react";
import { metodiIncasso, metodoIncassoValido } from "@/app/lib/incassi";
import { formattaImporto } from "@/app/lib/stato-prenotazione";

export default function ConfermaIncassoAutista({ id, totale, metodoPrevisto, aggiorna }: {
  id: string;
  totale: number;
  metodoPrevisto: string | null;
  aggiorna: () => Promise<void>;
}) {
  const [scelta, setScelta] = useState<"conferma" | "da_incassare" | null>(null);
  const [metodo, setMetodo] = useState(metodoIncassoValido(metodoPrevisto) ? metodoPrevisto : "");
  const [occupato, setOccupato] = useState(false);
  const [errore, setErrore] = useState("");
  const invio = useRef(false);

  async function conferma() {
    if (invio.current || !metodoIncassoValido(metodo)) return;
    invio.current = true;
    setOccupato(true);
    setErrore("");
    try {
      const risposta = await fetch("/api/autista/conferma-incasso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, metodo, totaleAtteso: totale }),
      });
      if (!risposta.ok) {
        const esito = await risposta.json().catch(() => null);
        throw new Error(esito?.errore || "Incasso non confermato.");
      }
      setScelta(null);
    } catch (error) {
      setErrore(error instanceof Error ? error.message : "Incasso non confermato.");
    } finally {
      await aggiorna();
      invio.current = false;
      setOccupato(false);
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
      {scelta === "da_incassare" && <p role="status">Da incassare. Puoi registrarlo più tardi da questa corsa.</p>}
      {errore && <p role="alert" className="text-rose-800">{errore}</p>}
      {scelta !== "conferma" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white" onClick={() => setScelta("conferma")}>
            {scelta === "da_incassare" ? "Registra incasso" : "Incassato"}
          </button>
          {scelta === null && <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 font-semibold" onClick={() => setScelta("da_incassare")}>Da incassare</button>}
        </div>
      ) : (
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void conferma(); }}>
          <p>Totale da confermare <strong>{formattaImporto(totale)}</strong></p>
          <label className="block">
            Metodo di pagamento
            <select className="mt-1 block w-full rounded-lg border border-slate-300 p-2" value={metodo}
              disabled={occupato} onChange={(event) => {
                const valore = event.target.value;
                setMetodo(metodoIncassoValido(valore) ? valore : "");
              }} required>
              <option value="">Seleziona metodo</option>
              {metodiIncasso.map((voce) => <option key={voce}>{voce}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white disabled:opacity-50" disabled={occupato || !metodo}>
              {occupato ? "Registrazione…" : "Conferma incasso"}
            </button>
            <button type="button" className="px-3 py-2" disabled={occupato} onClick={() => setScelta(null)}>Annulla</button>
          </div>
        </form>
      )}
    </div>
  );
}
