import "server-only";
import { associazione } from "./associazione";
import { emailServizi, type TipoEmail } from "./comunicazioni-email";
import { componiEmail } from "./template-email";
import { formattaImporto } from "./stato-prenotazione";
import { TOLLERANZA_EXTRA_MINUTI } from "./economia-servizio";

export const modoEmail = () => {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM || !process.env.EMAIL_REPLY_TO) return "sospeso";
  if (process.env.ROMA_RTA_EMAIL_MODE === "test") return "prova";
  return process.env.NODE_ENV === "production" && process.env.VERCEL_ENV === "production" &&
    process.env.ROMA_RTA_EMAIL_MODE === "live" ? "reale" : "sospeso";
};

export function condizioniEmail(dati: Record<string, unknown>): [string, string][] {
  const quantita = (valore: unknown) => Number(valore) > 0;
  const data = typeof dati.data_appuntamento === "string" ? dati.data_appuntamento.split("-").reverse().join("/") : "Da concordare";
  const metodo = typeof dati.metodo_pagamento === "string" && /^(contanti|pos|bancomat|bonifico(?: istantaneo)?|carta)$/i.test(dati.metodo_pagamento)
    ? dati.metodo_pagamento : "Da concordare con la centrale";
  return [
    ["Servizio", "Trasporto prenotato"],
    ["Data e ora", data + (typeof dati.ora_appuntamento === "string" ? " · " + dati.ora_appuntamento.slice(0, 5) : "")],
    ["Importo concordato", quantita(dati.costo) ? formattaImporto(Number(dati.costo)) : "Da concordare"],
    ["Durata inclusa", quantita(dati.ore_incluse) ? Number(dati.ore_incluse).toLocaleString("it-IT") + " h" : "Da concordare"],
    ["Tariffa aggiuntiva", quantita(dati.costo_ora_supplementare) ? formattaImporto(Number(dati.costo_ora_supplementare)) + " / ora" : "Da concordare"],
    ["Tolleranza gratuita", TOLLERANZA_EXTRA_MINUTI + " minuti oltre la durata inclusa. " +
      "Superata la tolleranza, si applica la tariffa prevista per ogni ora extra iniziata, calcolata dalla fine della durata inclusa."],
    ["Pagamento previsto", metodo],
  ];
}

const esempi = {
  prenotazione: condizioniEmail({ data_appuntamento: "2030-01-15", ora_appuntamento: "10:00", costo: 100,
    ore_incluse: 2, costo_ora_supplementare: 40, metodo_pagamento: "Bonifico" }),
  ricevuta: [["Documento", "Ricevuta dimostrativa"]],
  tessera: [["Documento", "Tessera dimostrativa"]],
} satisfies Record<TipoEmail, [string, string][]>;

export function linkDocumentoEmail(tipo: "ricevuta" | "tessera", token: string) {
  return new URL((tipo === "ricevuta" ? "/ricevuta-condivisa#" : "/tessera-pubblica#") + token, associazione.urlGestionale).href;
}

export async function inviaTramiteResend(id: string, tipo: TipoEmail, destinatario: string,
  righe: [string, string][], link: string | undefined, prova: boolean) {
  const contenuto = componiEmail(tipo, prova ? esempi[tipo] : righe, prova ? undefined : link, prova);
  try {
    const risposta = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": id },
      body: JSON.stringify({ ...contenuto, from: process.env.EMAIL_FROM, reply_to: process.env.EMAIL_REPLY_TO,
        to: [prova ? emailServizi : destinatario], tags: [{ name: 'roma_rta_email', value: id }] }),
      signal: AbortSignal.timeout(8000),
    });
    if (!risposta.ok) return { esito: risposta.status >= 500 ? "incerto" : "errore", errore: "Resend HTTP " + risposta.status };
    const { id: resendId } = await risposta.json();
    if (typeof resendId !== "string" || !/^[0-9a-f-]{36}$/i.test(resendId)) throw new Error();
    return { esito: "accettata", resend_id: resendId as string };
  } catch {
    return { esito: "incerto", errore: "Esito Resend non verificato." };
  }
}
