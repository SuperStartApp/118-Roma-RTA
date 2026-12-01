export const metodiIncasso = ["Contanti", "Bancomat", "Carta", "Bonifico istantaneo"] as const;
export type MetodoIncasso = (typeof metodiIncasso)[number];

export function metodoIncassoValido(valore: unknown): valore is MetodoIncasso {
  return metodiIncasso.some((metodo) => metodo === valore);
}

export interface IncassoRegistrato {
  supplemento: number;
  totale: number;
  metodo: string;
  incassato_il: string;
  autista_id?: string | null;
  autisti?: { nome: string; cognome: string | null } | null;
}

export interface PreventivoIncasso {
  supplemento: number;
  totale: number;
}

export function messaggioIncasso(esito: unknown) {
  switch (esito) {
    case "gia_incassato": return "Incasso già registrato. Per eventuali supplementi contatta la centrale.";
    case "ricevuta_emessa": return "Ricevuta già emessa. Per eventuali supplementi contatta la centrale.";
    case "importo_cambiato": return "L’importo è cambiato. Aggiorna la corsa e verifica il totale.";
    case "metodo_non_valido": return "Seleziona un metodo di pagamento valido.";
    default: return "Incasso non registrabile per questa corsa.";
  }
}

export function relazioneIncassiAssente(errore: { code?: string; message?: string } | null) {
  return Boolean((errore?.code === "PGRST200" && errore.message?.includes("roma_rta_incassi"))
    || (errore?.code === "42703" && errore.message?.includes("roma_rta_preventivo")));
}

export async function leggiConIncasso<R extends { error: { code?: string; message?: string } | null }>(
  leggi: (includiIncasso: boolean) => PromiseLike<R>,
) {
  const risposta = await leggi(true);
  if (!relazioneIncassiAssente(risposta.error)) return { ...risposta, incassiDisponibili: !risposta.error };
  return { ...await leggi(false), incassiDisponibili: false };
}
