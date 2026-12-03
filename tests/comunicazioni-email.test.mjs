import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
function carica(file, dipendenze = {}, globals = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  vm.runInNewContext(outputText, { exports, require: (id) => dipendenze[id] ?? require(id),
    Request, Response, Headers, AbortSignal, Buffer, URL, ...globals });
  return exports;
}
const lib = (nome, dipendenze, globals) => carica("app/lib/" + nome + ".ts", dipendenze, globals);
const datiEmail = lib("comunicazioni-email");
const associazione = lib("associazione");
const template = lib("template-email", { "./comunicazioni-email": datiEmail, "./associazione": associazione });
const firma = lib("firma-resend");
const idPaziente = lib("id-paziente");
const id = "10000000-0000-4000-8000-000000000001";
const tentativo = "10000000-0000-4000-8000-000000000002";
const resendId = "10000000-0000-4000-8000-000000000003";
const variabili = { RESEND_API_KEY: "chiave-sintetica", EMAIL_FROM: "mittente@example.test", EMAIL_REPLY_TO: "servizi@romarta.it" };
const opzioniServer = { "./associazione": associazione, "server-only": {}, "./comunicazioni-email": datiEmail,
  "./template-email": template, "./economia-servizio": { TOLLERANZA_EXTRA_MINUTI: 15 },
  "./stato-prenotazione": { formattaImporto: (n) => n + " EUR" } };

test("Template HTML e testo, footer comune, link protetto ed escaping", () => {
  for (const tipo of Object.keys(datiEmail.tipiEmail)) {
    const link = tipo === "prenotazione" ? undefined : "https://gestionale.romarta.it/" + tipo + "#token";
    const risultato = template.componiEmail(tipo, [["Riepilogo", "<esempio>"]], link);
    assert.ok(risultato.subject.includes(datiEmail.tipiEmail[tipo]));
    assert.ok(risultato.html.includes(associazione.associazione.logoRta));
    assert.ok(risultato.html.includes("&lt;esempio&gt;"));
    assert.match(risultato.html, /href="mailto:servizi@romarta\.it" style="color:#fff1b8/);
    assert.match(risultato.html, /href="tel:\d+" style="color:#fff1b8/);
    assert.match(risultato.html, /font-size:16px;line-height:1\.5;background:#f1f5f9/);
    assert.match(risultato.html, /background:#102e51;color:#fff;font-size:14px/);
    for (const valore of ["servizi@romarta.it", associazione.associazione.codiceFiscale]) {
      assert.ok(risultato.html.includes(valore));
      assert.ok(risultato.text.includes(valore));
    }
    if (link) {
      const azione = tipo === "ricevuta" ? "Apri la ricevuta" : "Apri la tessera";
      assert.match(risultato.html, /bgcolor="#174d80"/);
      assert.ok(risultato.html.includes(`href="${link}"`));
      assert.ok(risultato.html.includes(`<span style="color:#ffffff">${azione}</span>`));
      assert.ok(risultato.text.includes(link));
      assert.equal(risultato.text.includes("entro la sua validità"), tipo === "tessera");
    }
  }
  for (const invalida of ["operatore@example.test\n", "a..b@example.test", "a@-example.test", "a@@example.test"])
    assert.equal(datiEmail.emailValida(invalida), false);
  assert.equal(datiEmail.emailValida("mario+test@example.test"), true);
});

test("Resend simulato: il test usa solo il recapito istituzionale e dati fittizi", async () => {
  const invii = [];
  const server = lib("email-server", opzioniServer, {
    process: { env: { ...variabili, ROMA_RTA_EMAIL_MODE: "test" } },
    fetch: async (url, richiesta) => {
      invii.push([url, richiesta]);
      return Response.json({ id: resendId });
    },
  });
  assert.equal(server.modoEmail(), "prova");
  await server.inviaTramiteResend(tentativo, "ricevuta", "destinatario@example.test", [["Numero", "RISERVATO"]],
    "https://gestionale.romarta.it/ricevuta-condivisa#RISERVATO", true);
  assert.equal(invii[0][0], "https://api.resend.com/emails");
  assert.equal(invii[0][1].headers["Idempotency-Key"], tentativo);
  const inviato = JSON.parse(invii[0][1].body);
  assert.deepEqual(inviato.to, ["servizi@romarta.it"]);
  assert.doesNotMatch(invii[0][1].body, /RISERVATO|destinatario@example/);
  const condizioni = server.condizioniEmail({ data_appuntamento: "2030-01-15", ora_appuntamento: "09:45:00",
    costo: 150, ore_incluse: 2, costo_ora_supplementare: 30, metodo_pagamento: "Bonifico istantaneo", patologia: "RISERVATO" });
  assert.match(JSON.stringify(condizioni), /15\/01\/2030.*09:45.*150.*30.*15 minuti.*Bonifico istantaneo/);
  assert.match(JSON.stringify(condizioni), /ogni ora extra iniziata, calcolata dalla fine della durata inclusa/);
  assert.doesNotMatch(JSON.stringify(condizioni), /RISERVATO/);
  const locale = lib("email-server", opzioniServer, { process: { env: { ...variabili, ROMA_RTA_EMAIL_MODE: "live", NODE_ENV: "production" } } });
  assert.equal(locale.modoEmail(), "sospeso");
});

function api({ ruolo = true, modo = "reale", automatici = "true" } = {}) {
  const tentativi = [], invii = [], aggiornamenti = [];
  const fonte = {
    email_alternativa: "alternativo@example.test", pazienti: { email: "anagrafica@example.test" },
    data_appuntamento: "2030-01-15", ora_appuntamento: "10:00", costo: 150, metodo_pagamento: "Contanti",
    email: "anagrafica@example.test", numero_tessera: 42, anno_tessera: new Date().getFullYear() + 1,
    numero: 12, anno: 2030, serie: "TEST",
  };
  const filtro = { eq: () => filtro, then: (risolvi) => risolvi({ error: null }) };
  const cliente = {
    auth: { getUser: async () => ({ data: { user: { id } } }) },
    rpc: async () => ({ data: ruolo }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: fonte }) }) }) }),
  };
  const route = carica("app/api/comunicazioni-email/route.ts", {
    "@supabase/supabase-js": { createClient: () => cliente },
    "@/app/lib/supabase-server": { createSupabaseServerClient: () => ({
      from: () => ({
        insert: async (riga) => {
          if (tentativi.some((precedente) => precedente.id === riga.id || precedente.automatico && riga.automatico))
            return { error: { code: "23505" } };
          tentativi.push(riga);
          return {};
        },
        update: (riga) => { aggiornamenti.push(riga); return filtro; },
      }),
    }) },
    "@/app/lib/comunicazioni-email": datiEmail,
    "@/app/lib/email-server": {
      modoEmail: () => modo, condizioniEmail: () => [],
      inviaTramiteResend: async (...args) => { invii.push(args); return { esito: "accettata", resend_id: resendId }; },
    },
    "@/app/lib/id-paziente": idPaziente, "@/app/lib/tessera-token": {},
    "@/app/lib/ricevute": { identificativoRicevuta: () => "TEST 12/2030" },
    "@/app/lib/formatta-numero": { formattaNumero: (valore) => valore },
  }, { process: { env: { NEXT_PUBLIC_SUPABASE_URL: "https://example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "sintetica",
    ROMA_RTA_EMAIL_AUTOMATIC: automatici } } });
  const post = (body = {}, auth = true) => route.POST(new Request("http://localhost/api/comunicazioni-email", {
    method: "POST", headers: auth ? { Authorization: "Bearer sintetico" } : {},
    body: JSON.stringify({ tipo: "prenotazione", id, azione: "invia", tentativo,
      automatico: true, destinatario: "alternativo", indirizzo: "alternativo@example.test", ...body }),
  }));
  return { post, tentativi, invii, aggiornamenti };
}

test("API isolata: autorizzazione, destinatario esplicito, interruttore e deduplica", async () => {
  const negata = api({ ruolo: false });
  assert.equal((await negata.post({}, false)).status, 401);
  assert.equal((await negata.post()).status, 403);
  const sospesa = api({ automatici: "false" });
  assert.equal((await sospesa.post()).status, 409);
  assert.equal(sospesa.invii.length, 0);
  const ambiente = api();
  assert.equal((await ambiente.post({ indirizzo: "altro@example.test" })).status, 409);
  const risposte = await Promise.all([ambiente.post(), ambiente.post({ tentativo: resendId })]);
  assert.deepEqual((await Promise.all(risposte.map((r) => r.json()))).map((r) => r.esito).sort(), ["accettata", "gia_registrata"]);
  assert.equal(ambiente.invii.length, 1);
  assert.equal(ambiente.aggiornamenti[0].esito, "accettata");
  assert.equal(ambiente.tentativi[0].destinatario, "alternativo@example.test");
});

test("Configurazione autenticata e tre invii di prova senza token documento", async () => {
  const ambiente = api({ modo: "prova" });
  const config = { azione: "configurazione", tipo: null, id: null };
  assert.equal((await ambiente.post(config, false)).status, 401);
  assert.equal((await api({ ruolo: false }).post(config)).status, 403);
  assert.deepEqual(await (await ambiente.post(config)).json(), { modo: "prova", automatici: false });
  for (const [indice, tipo] of Object.keys(datiEmail.tipiEmail).entries()) {
    const richiesta = { tipo, automatico: false, destinatario: "prova", indirizzo: "servizi@romarta.it",
      tentativo: "10000000-0000-4000-8000-00000000001" + indice };
    assert.equal((await ambiente.post({ ...richiesta, automatico: true })).status, 409);
    assert.equal((await ambiente.post({ ...richiesta, indirizzo: "anagrafica@example.test" })).status, 409);
    assert.equal((await ambiente.post(richiesta)).status, 200);
    assert.equal(ambiente.invii[indice][2], "servizi@romarta.it");
    assert.equal(ambiente.invii[indice][4], undefined);
    assert.equal(ambiente.invii[indice][5], true);
    assert.equal(ambiente.tentativi[indice].token_hash, null);
  }
});

test("Azioni, destinatario dimostrativo e stati leggibili nei tre pannelli", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const stati = ["accettata", "consegnata", "in_corso", "errore", "respinta"];
  function render(tipo, modo, pannello) {
    const config = { modo, automatici: false };
    const storico = stati.map((esito, indice) => ({
      id: String(indice), destinatario: "servizi@romarta.it", esito, creato_il: "2030-01-15T10:00:00Z",
    }));
    const statiReact = [pannello, { ...config, storico, email: { paziente: "anagrafica@example.test", alternativa: null } },
      false, "", "prova", "", ""];
    const { default: Comunicazioni } = carica("components/ComunicazioniEmail.tsx", {
      react: { ...React, useContext: () => config, useState: () => [statiReact.shift(), () => {}] },
      "@/app/lib/comunicazioni-email": datiEmail, "@/app/lib/email-client": {},
    });
    return renderToStaticMarkup(React.createElement(Comunicazioni, { tipo, id, whatsapp: React.createElement("button", null, "Invia WhatsApp") }));
  }
  for (const tipo of Object.keys(datiEmail.tipiEmail)) {
    const prova = render(tipo, "prova", "invio");
    const azione = tipo === "tessera" ? "Invia tessera email" : "Invia email";
    assert.ok(prova.indexOf("Invia WhatsApp") < prova.indexOf(azione));
    assert.match(prova, /Storico email.*Destinatario di prova.*servizi@romarta.it.*Invia prova/);
    assert.doesNotMatch(prova, /anagrafica@example.test/);
    const storico = render(tipo, "sospeso", "storico");
    assert.match(storico, /<button[^>]*disabled=""[^>]*>.*Invia.*email/);
    for (const stato of ["Accettata da Resend", "Consegnata", "In attesa", "Errore di invio", "Mancata consegna"])
      assert.ok(storico.includes(stato));
  }
});

test("Link email sintetici: le API aprono solo il documento restituito per hash", async () => {
  const token = "A".repeat(43);
  const hash = "1".repeat(64);
  for (const [percorso, funzione, documento] of [
    ["ricevuta-condivisa", "roma_rta_leggi_ricevuta_email", { numero: 12 }],
    ["tessera-pubblica", "roma_rta_leggi_tessera_email", { nome: "Sintetico", numero: 42, codice_fiscale: "CF-SINTETICO", patologia: "RISERVATO" }],
  ]) {
    const chiamate = [];
    let attivo = true;
    const route = carica("app/api/" + percorso + "/route.ts", {
      "@/app/lib/tessera-token": { tokenValido: (valore) => valore === token, hashToken: () => hash },
      "@/app/lib/supabase-server": { createSupabaseServerClient: () => ({
        rpc: async (rpc, parametri) => {
          chiamate.push([rpc, parametri.p_hash]);
          return { data: attivo && rpc === funzione ? [documento] : [] };
        },
      }) },
      "@/app/lib/ricevute": { creaPdfRicevuta: async (dati) => "%PDF-fixture-" + dati.numero },
      "node:fs/promises": { readFile: async () => Buffer.alloc(0) },
    }, { process });
    const post = (valore) => route.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ token: valore }) }));
    assert.equal((await post("invalido")).status, 404);
    assert.equal(chiamate.length, 0);
    const valido = await post(token);
    assert.equal(valido.status, 200);
    assert.match(valido.headers.get("cache-control"), /no-store/);
    const corpo = await valido.text();
    assert.doesNotMatch(corpo, /RISERVATO/);
    if (percorso === "tessera-pubblica") assert.equal(JSON.parse(corpo).tessera.codiceFiscale, "CF-SINTETICO");
    assert.deepEqual(chiamate.at(-1), [funzione, hash]);
    attivo = false;
    assert.equal((await post(token)).status, 404);
  }
});

test("Webhook isolato: solo la firma valida registra una consegna", async () => {
  const chiave = Buffer.alloc(32, 7);
  const segreto = "whsec_" + chiave.toString("base64");
  const raw = JSON.stringify({ type: "email.delivered", created_at: new Date().toISOString(),
    data: { email_id: resendId, tags: { roma_rta_email: tentativo } } });
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const hmac = (ts) => "v1," + createHmac("sha256", chiave).update("msg_test." + ts + "." + raw).digest("base64");
  const scritture = [];
  const query = { eq: () => query, or: () => query, not: async () => ({ error: null }) };
  const webhook = carica("app/api/comunicazioni-email/eventi/route.ts", {
    "@/app/lib/id-paziente": idPaziente, "@/app/lib/firma-resend": firma,
    "@/app/lib/supabase-server": { createSupabaseServerClient: () => ({ from: () => ({
      update: (dati) => { scritture.push(dati); return query; },
    }) }) },
  }, { process: { env: { RESEND_WEBHOOK_SECRET: segreto } } });
  const post = (body, ts) => webhook.POST(new Request("http://localhost/api/comunicazioni-email/eventi", {
    method: "POST", body, headers: { "svix-id": "msg_test", "svix-timestamp": ts, "svix-signature": hmac(ts) },
  }));
  assert.equal((await post(raw + " ", timestamp)).status, 400);
  assert.equal((await post(raw, String(Number(timestamp) - 301))).status, 400);
  assert.equal((await post(raw, timestamp)).status, 204);
  assert.equal(scritture.length, 1);
  assert.equal(scritture[0].esito, "consegnata");
});
