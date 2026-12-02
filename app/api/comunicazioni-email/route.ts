import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/app/lib/supabase-server";
import { emailServizi, emailValida, tipiEmail, type TipoEmail } from "@/app/lib/comunicazioni-email";
import { condizioniEmail, inviaTramiteResend, linkDocumentoEmail, modoEmail } from "@/app/lib/email-server";
import { idPazienteValido } from "@/app/lib/id-paziente";
import { hashToken, nuovoToken } from "@/app/lib/tessera-token";
import { identificativoRicevuta } from "@/app/lib/ricevute";
import { formattaNumero } from "@/app/lib/formatta-numero";

const tabella = "roma_rta_comunicazioni_email";
const campiStorico = "id,tipo,destinatario,creato_il,esito,errore,scade_il,revocato_il,prova";
const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const errore = (testo: string, status: number) => json({ errore: testo }, status);
const indisponibile = () => errore("Modulo email non disponibile. Riprova dopo aver verificato la configurazione.", 503);

export async function POST(request: Request) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) return errore("Accesso richiesto.", 401);
  if (Number(request.headers.get("content-length")) > 2048) return errore("Richiesta non valida.", 400);
  const raw = await request.text().catch(() => "");
  let body;
  try { body = raw.length <= 2048 ? JSON.parse(raw) : null; } catch { body = null; }
  if (!body || (body.azione !== "configurazione" &&
      (typeof body.tipo !== "string" || !Object.hasOwn(tipiEmail, body.tipo) || !idPazienteValido(body.id)))) {
    return errore("Richiesta non valida.", 400);
  }
  const tipo = body.tipo as TipoEmail;
  const riferimento = body.id as string;

  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return indisponibile();
    const client = createClient(url, key, {
      global: { headers: { Authorization: bearer } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: sessione, error: erroreSessione } = await client.auth.getUser(bearer.slice(7));
    if (erroreSessione && (!erroreSessione.status || erroreSessione.status >= 500)) return indisponibile();
    if (!sessione.user) return errore("Accedi nuovamente alla centrale.", 401);
    const { data: abilitato, error: erroreRuolo } = await client.rpc("roma_rta_operatore_abilitato");
    if (erroreRuolo) return indisponibile();
    if (abilitato !== true) return errore("Operatore non abilitato.", 403);

    const admin = createSupabaseServerClient();
    if (!admin) return indisponibile();
    const modo = modoEmail();
    const automatici = modo === "reale" && process.env.ROMA_RTA_EMAIL_AUTOMATIC === "true";
    if (body.azione === "configurazione") return json({ modo, automatici });
    const fonte = tipo === "ricevuta" ? "roma_rta_ricevute" : tipo === "tessera" ? "pazienti" : "prenotazioni";
    const colonne = tipo === "ricevuta"
      ? "id,anno,numero,serie,prenotazioni(email_alternativa,pazienti(email))"
      : tipo === "tessera" ? "email,numero_tessera,anno_tessera"
      : "email_alternativa,pazienti(email),data_appuntamento,ora_appuntamento,costo,ore_incluse,costo_ora_supplementare,metodo_pagamento,annullata_il";
    const { data, error: erroreFonte } = await client.from(fonte).select(colonne).eq("id", riferimento)
      .maybeSingle<Record<string, unknown>>();
    if (erroreFonte) return indisponibile();
    if (!data) return errore("Scheda non disponibile.", 404);

    const prenotazione = (tipo === "ricevuta" ? data.prenotazioni : data) as
      { email_alternativa?: string; pazienti?: { email?: string } } | null;
    const email = {
      paziente: ((tipo === "tessera" ? data.email : prenotazione?.pazienti?.email) as string | undefined) ?? null,
      alternativa: tipo === "tessera" ? null : prenotazione?.email_alternativa ?? null,
    };
    if (body.azione === "contatti" && tipo === "prenotazione") {
      const precedenteValido = (valore: unknown) => valore === null || typeof valore === "string";
      if (!(body.paziente === "" || emailValida(body.paziente)) || !(body.alternativa === "" || emailValida(body.alternativa)) ||
          !precedenteValido(body.pazientePrecedente) || !precedenteValido(body.alternativaPrecedente)) {
        return errore("Indirizzo email non valido.", 400);
      }
      const { data: salvato, error } = await client.rpc("roma_rta_salva_recapiti_email", {
        p_id: riferimento, p_paziente: body.paziente || null, p_alternativa: body.alternativa || null,
        p_paziente_precedente: body.pazientePrecedente, p_alternativa_precedente: body.alternativaPrecedente,
      });
      if (error) return indisponibile();
      return salvato ? json({ esito: "salvato" }) : errore("Recapiti aggiornati da un altro operatore. Ricarica lo storico.", 409);
    }
    if (body.azione === "storico") {
      const { data: storico, error } = await admin.from(tabella).select(campiStorico)
        .eq("tipo", tipo).eq("riferimento", riferimento).order("creato_il", { ascending: false }).limit(50);
      return error ? indisponibile() : json({ storico, modo, automatici, email });
    }

    if (body.azione === "revoca" && idPazienteValido(body.tentativo)) {
      const { error } = await admin.from(tabella).update({ revocato_il: new Date().toISOString() })
        .eq("tipo", tipo).eq("riferimento", riferimento).eq("id", body.tentativo)
        .not("token_hash", "is", null).is("revocato_il", null);
      return error ? indisponibile() : json({ esito: "revocato" });
    }

    if (body.azione !== "invia" || !idPazienteValido(body.tentativo) || typeof body.automatico !== "boolean") {
      return errore("Richiesta non valida.", 400);
    }
    const prova = modo === "prova";
    if (modo === "sospeso" || (body.automatico && !automatici)) return errore("Invio email sospeso.", 409);
    const destinatario = prova && body.destinatario === "prova" ? emailServizi
      : modo === "reale" && body.destinatario === "paziente" ? email.paziente
      : modo === "reale" && body.destinatario === "alternativo" ? email.alternativa : null;
    if (!emailValida(destinatario) || body.indirizzo !== destinatario) {
      return errore("Destinatario assente o modificato. Aggiorna la scheda prima di confermare.", 409);
    }

    let versione = "";
    let righe: [string, string][];
    if (tipo === "prenotazione") {
      if (data.annullata_il) return errore("Prenotazione annullata.", 409);
      righe = condizioniEmail(data);
    } else if (tipo === "ricevuta") {
      righe = [["Numero ricevuta", identificativoRicevuta({
        serie: String(data.serie ?? ""), anno: Number(data.anno), numero: Number(data.numero),
      })]];
    } else {
      const annoCorrente = Number(new Intl.DateTimeFormat("it-IT", { year: "numeric", timeZone: "Europe/Rome" }).format(new Date()));
      if (!data.numero_tessera || !Number.isInteger(data.anno_tessera) || Number(data.anno_tessera) < annoCorrente) {
        return errore("Tessera non emessa o scaduta.", 409);
      }
      versione = data.anno_tessera + "/" + data.numero_tessera;
      righe = [["Numero tessera", formattaNumero(String(data.numero_tessera)) + "/" + data.anno_tessera]];
    }

    const token = tipo === "prenotazione" || prova ? undefined : nuovoToken();
    const id = body.tentativo as string;
    const { error } = await admin.from(tabella).insert({
      id, tipo, riferimento, versione, prova, automatico: body.automatico, destinatario, operatore: sessione.user.id,
      token_hash: token ? hashToken(token) : null,
      scade_il: token ? new Date(Date.now() + 7 * 86400_000).toISOString() : null,
    });
    if (error?.code === "23505") return json({ esito: "gia_registrata" });
    if (error) return indisponibile();
    const link = token && tipo !== "prenotazione" ? linkDocumentoEmail(tipo, token) : undefined;
    const risultato = await inviaTramiteResend(id, tipo, destinatario, righe, link, prova);
    const { error: erroreEsito } = await admin.from(tabella).update({
      ...risultato, ...(token && risultato.esito === "errore" ? { revocato_il: new Date().toISOString() } : {}),
    }).eq("id", id).eq("esito", "in_corso");
    if (erroreEsito) return errore("Invio avviato. Aggiorna lo storico prima di riprovare.", 503);
    return json(risultato.esito === "accettata" ? { esito: "accettata" } : risultato);
  } catch {
    return indisponibile();
  }
}
