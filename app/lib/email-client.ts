import { supabase } from "./supabase";
import type { ConfigurazioneEmail, DestinatarioEmail, TipoEmail } from "./comunicazioni-email";

async function postEmail<T>(dati: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Accedi nuovamente alla centrale.");
  const risposta = await fetch("/api/comunicazioni-email", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(dati),
  });
  const risultato = await risposta.json();
  if (!risposta.ok || risultato.errore) throw new Error(risultato.errore || "Modulo email non disponibile.");
  return risultato;
}

export function leggiConfigurazioneEmail() {
  return postEmail<ConfigurazioneEmail>({ azione: "configurazione" });
}

export function richiestaEmail<T>(tipo: TipoEmail, id: string, dati: Record<string, unknown>) {
  return postEmail<T>({ tipo, id, ...dati });
}

export async function inviaEmail(tipo: TipoEmail, id: string, destinatario: DestinatarioEmail, indirizzo: string, automatico = false) {
  try {
    const { esito } = await richiestaEmail<{ esito: string }>(tipo, id, {
      azione: "invia", tentativo: crypto.randomUUID(), destinatario, indirizzo, automatico,
    });
    return esito === "gia_registrata" ? "Invio già registrato. Verifica lo storico." : "Email accettata da Resend. Consegna da verificare.";
  } catch (error) {
    return error instanceof Error ? error.message : "Esito email non disponibile. Controlla lo storico.";
  }
}
