import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

// Uso: node tests/nuove-funzioni-db.mjs <psql> <porta-cluster-locale-isolato>
const [psql, porta] = process.argv.slice(2);
if (!psql || !/^[1-9][0-9]{3,4}$/.test(porta ?? "")) throw new Error("Specificare psql e la porta del cluster isolato.");
const database = "roma_rta_test_" + randomUUID().replaceAll("-", "");

function sql(comandi, db = database) {
  return new Promise((resolve, reject) => {
    const child = spawn(psql, ["-X", "-w", "-h", "127.0.0.1", "-p", porta, "-U", "postgres", "-d", db, "-Aqt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"], {
      env: { ...process.env, PGCLIENTENCODING: "UTF8" },
    });
    let out = "", err = "";
    child.stdout.setEncoding("utf8").on("data", (parte) => { out += parte; });
    child.stderr.setEncoding("utf8").on("data", (parte) => { err += parte; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(out.replaceAll("\r\n", "\n").trim()) : reject(new Error(err)));
    child.stdin.on("error", reject);
    child.stdin.end(comandi);
  });
}

const operatore = "10000000-0000-4000-8000-000000000001";
const primo = "20000000-0000-4000-8000-000000000001";
const secondo = "20000000-0000-4000-8000-000000000002";
const estraneo = "20000000-0000-4000-8000-000000000003";
const paziente = "30000000-0000-4000-8000-000000000001";
const corsa = "40000000-0000-4000-8000-000000000001";
const altraCorsa = "40000000-0000-4000-8000-000000000002";
const nonPagata = "40000000-0000-4000-8000-000000000003";
const migrazioneIncassi = "20261201000100_incassi_autisti.sql";
const migrazioneEmail = "20261202000100_comunicazioni_email.sql";
const migrazioneCodiceFiscale = "20261203000100_codice_fiscale_tessera_condivisa.sql";
const chiamante = "SET ROLE authenticated; SET request.jwt.claim.sub = '" + operatore + "'; ";
const corse = "SET ROLE service_role; ";
const idAutisti = "ARRAY['" + primo + "', '" + secondo + "']::uuid[]";
const spunta = (id, autista, tipo) => "SELECT public.roma_rta_registra_ora('" + id + "', '" + autista + "', '" + tipo + "');";
const emetti = (id, nome = "Intestatario sintetico", importo = id === corsa ? 90 : 80) =>
  "SELECT public.roma_rta_emetti_ricevuta('" + id + "', '" + nome + "', NULL, NULL, 'Trasporto infermi', "
  + importo + ", 'Contanti', '2026-12-31', 'DIG', '{\"cap\":\"00133\",\"data_nascita\":\"1980-01-02\"}', (SELECT emittente FROM public.roma_rta_config_ricevute()));";
const emettiTessera = "INSERT INTO public.pazienti(nome, numero_tessera) VALUES ('Sintetico', 0) RETURNING numero_tessera;";
const assertSql = async (comandi, atteso) => assert.equal(await sql(comandi), atteso);
const concorrenza = (prefisso, a, b) => Promise.all([
  sql(prefisso + "BEGIN; " + a + " SELECT pg_sleep(0.15); COMMIT;"),
  sql(prefisso + b),
]);
const definizioniOrologio = new Map();

async function fermaOrologio(istante) {
  const funzioni = [
    ["roma_rta_private.numerazione_tessera()", "statement_timestamp()"],
    ["public.roma_rta_emetti_ricevuta(uuid,text,text,text,text,numeric,text,date,text,jsonb,jsonb)", "clock_timestamp()"],
  ];
  for (const [nome, orologio] of funzioni) {
    if (!definizioniOrologio.has(nome)) {
      definizioniOrologio.set(nome, await sql("SELECT pg_get_functiondef('" + nome + "'::regprocedure);"));
    }
    const definizione = definizioniOrologio.get(nome);
    await sql(definizione.replaceAll(orologio, "(TIMESTAMPTZ '" + istante + "')") + ";");
  }
}

await sql("CREATE DATABASE " + database + ";", "postgres");
try {
  const preinstallazione = "BEGIN READ ONLY;\n" +
    readFileSync("supabase/checks/preinstallazione_nuove_funzioni.sql", "utf8") + "\nROLLBACK;";
  assert.match(await sql(preinstallazione), /Prerequisiti\|public\.pazienti\|FAIL\|/);
  await sql(readFileSync("supabase/checks/fixture_nuove_funzioni.sql", "utf8"));
  const differite = [migrazioneIncassi, migrazioneEmail, migrazioneCodiceFiscale];
  const migrazioni = readdirSync("supabase/migrations").filter((nome) => nome.endsWith(".sql") && !differite.includes(nome)).sort();
  for (const nome of migrazioni) {
    if (nome.startsWith("20261123000100")) {
      await sql("INSERT INTO public.autisti(id, nome, pin) VALUES ('" + primo + "', 'Primo', '910001'), ('" + secondo + "', 'Secondo', '910002'), ('" + estraneo + "', 'Estraneo', '910003');");
    }
    if (nome.startsWith("20261124000100")) {
      await sql("INSERT INTO auth.users VALUES ('" + operatore + "'); INSERT INTO roma_rta_private.operatori_centrale(user_id, abilitato) VALUES ('" + operatore + "', true);"
        + "INSERT INTO public.pazienti(id, nome, anno_tessera, numero_tessera) VALUES ('" + paziente + "', 'Storico', 2026, 500);"
        + "INSERT INTO public.prenotazioni(id, paziente_id, autista_id, data_appuntamento, costo, metodo_pagamento, pagato) VALUES "
        + "('" + corsa + "', '" + paziente + "', '" + primo + "', '2026-12-31', 90, 'Contanti', true),"
        + "('" + altraCorsa + "', '" + paziente + "', '" + estraneo + "', '2026-12-31', 80, 'Contanti', true),"
        + "('" + nonPagata + "', '" + paziente + "', NULL, '2026-12-31', 80, 'Contanti', false);");
    }
    if (nome.startsWith("20261124000100")) {
      const esiti = await sql(preinstallazione);
      assert.doesNotMatch(esiti, /\|FAIL\|/);
      assert.match(esiti, /Tessere\|Numerazioni e duplicati\|WARNING\|.*0500 occupato nel 2026: 1/);
    }
    await sql(readFileSync("supabase/migrations/" + nome, "utf8"));
  }
  console.log("Applicate tutte le migrazioni al database sintetico.");

  const postinstallazione = "BEGIN READ ONLY;\n" +
    readFileSync("supabase/checks/postinstallazione_nuove_funzioni.sql", "utf8") + "\nROLLBACK;";
  const esiti = (await sql(postinstallazione)).split("\n");
  assert.equal(esiti.length, 7);
  assert.ok(esiti.every((riga) => riga.split("|")[1] === "PASS"));
  const postCondivisione = "BEGIN READ ONLY;\n" +
    readFileSync("supabase/checks/postinstallazione_condivisione_ricevute.sql", "utf8") + "\nROLLBACK;";
  const esitiCondivisione = (await sql(postCondivisione)).split("\n");
  assert.equal(esitiCondivisione.length, 8);
  assert.ok(esitiCondivisione.every((riga) => riga.split("|")[1] === "PASS"), esitiCondivisione.join("\n"));
  await fermaOrologio("2026-12-31 22:59:59+00");
  await assertSql("BEGIN; " + chiamante
    + "INSERT INTO public.pazienti (nome, numero_tessera, anno_tessera) VALUES ('Storica', 669, 2026), ('Occupata', 501, 2026); "
    + emettiTessera
    + " INSERT INTO public.pazienti (nome, numero_tessera, anno_tessera) VALUES ('Occupata dopo', 503, 2026); "
    + emettiTessera
    + " SELECT numero_tessera FROM public.pazienti WHERE nome = 'Storica'; ROLLBACK;", "502\n504\n669");
  await sql(chiamante + "INSERT INTO public.pazienti (nome, numero_tessera, anno_tessera) VALUES ('Legacy', 800, 2026);");
  await assert.rejects(sql(chiamante + "INSERT INTO public.pazienti (nome, numero_tessera, anno_tessera) VALUES ('Duplicata', 800, 2026);"), /occupato/);
  await sql("UPDATE roma_rta_private.tessere_config SET accetta_legacy = false;");
  assert.match(await sql(postinstallazione), /Compatibilità tessere prima della pubblicazione\|WARNING\|/);
  await assert.rejects(sql(chiamante + "INSERT INTO public.pazienti (nome, numero_tessera, anno_tessera) VALUES ('Legacy', 801, 2026);"), /automatica/);
  const tessere = await concorrenza(chiamante, emettiTessera, emettiTessera);
  assert.deepEqual(tessere.sort(), ["501", "502"]);
  await assertSql(chiamante + "SELECT numero_tessera FROM public.pazienti WHERE id = '" + paziente + "';", "500");
  await assert.rejects(sql(chiamante + "UPDATE public.pazienti SET numero_tessera = 0 WHERE id = '" + paziente + "';"), /tessera.*emessa/);
  await assert.rejects(sql("SET ROLE authenticated; " + emettiTessera), /42501/);

  await assertSql(chiamante + "SELECT count(*) FROM public.roma_rta_prenotazioni_autisti;", "2");
  await sql(corse + "UPDATE public.prenotazioni SET ora_inizio_effettiva = now() WHERE id = '" + nonPagata + "';");
  const token = "a".repeat(64), ip = "b".repeat(64);
  await assertSql(corse + "SELECT autista_id FROM public.roma_rta_autista_login('910001', '" + ip + "', '" + token + "');", primo);
  await assertSql(corse + "SELECT autista_id FROM public.roma_rta_autista_sessione('" + token + "');", primo);
  await sql(corse + "SELECT public.roma_rta_autista_logout('" + token + "');");
  await assertSql(corse + "SELECT count(*) FROM public.roma_rta_autista_sessione('" + token + "');", "0");
  await assertSql(corse + "SELECT count(*) FROM public.roma_rta_prenotazioni_autisti WHERE autista_id = '" + secondo + "';", "0");
  await sql(chiamante + "SELECT public.roma_rta_assegna_autisti('" + corsa + "', " + idAutisti + ");");
  for (const autista of [primo, secondo]) {
    await assertSql(corse + "SELECT p.id FROM public.prenotazioni p JOIN public.roma_rta_prenotazioni_autisti a ON a.prenotazione_id = p.id WHERE a.autista_id = '" + autista + "';", corsa);
  }
  await assertSql(corse + spunta(corsa, estraneo, "inizio") + spunta(corsa, primo, "fine"), "f\nf");
  assert.deepEqual((await concorrenza(corse, spunta(corsa, primo, "inizio"), spunta(corsa, secondo, "inizio"))).sort(), ["f", "t"]);
  const registrante = await sql("SELECT inizio_registrato_da FROM public.prenotazioni WHERE id = '" + corsa + "';");
  assert.ok([primo, secondo].includes(registrante));
  const registraFine = registrante === primo ? secondo : primo;
  await assertSql(corse + spunta(corsa, registraFine, "fine") + spunta(corsa, registrante, "fine"), "t\nf");
  await assertSql("SELECT fine_registrata_da FROM public.prenotazioni WHERE id = '" + corsa + "';", registraFine);
  await sql(chiamante + "SELECT public.roma_rta_assegna_autisti('" + corsa + "', ARRAY['" + primo + "']::uuid[]);");
  await assertSql(corse + "SELECT count(*) FROM public.roma_rta_prenotazioni_autisti WHERE autista_id = '" + secondo + "';", "0");
  await assertSql("SET ROLE authenticated; SELECT count(*) FROM public.roma_rta_prenotazioni_autisti;", "0");
  await assert.rejects(sql(chiamante + spunta(corsa, primo, "inizio")), /42501/);
  await assert.rejects(sql(chiamante + "UPDATE public.prenotazioni SET ora_fine_effettiva = now();"), /42501/);

  const idNuovo = randomUUID();
  const inserisci = "SELECT public.roma_rta_crea_prenotazione('" + idNuovo + "', '{\"paziente_id\":\"" + paziente + "\",\"data_appuntamento\":\"2027-01-01\"}', " + idAutisti + ");";
  const idRifiutato = randomUUID();
  await assert.rejects(sql(chiamante + inserisci.replace(idNuovo, idRifiutato).replace(secondo, randomUUID())), /Autista non disponibile/);
  await assertSql(chiamante + "SELECT count(*) FROM public.prenotazioni WHERE id = '" + idRifiutato + "';", "0");
  assert.deepEqual(await concorrenza(chiamante, inserisci, inserisci), [idNuovo, idNuovo]);
  await assertSql(chiamante + "SELECT count(*) FROM public.roma_rta_prenotazioni_autisti WHERE prenotazione_id = '" + idNuovo + "';", "2");
  await sql(chiamante + "UPDATE public.prenotazioni SET annullata_il = now() WHERE id = '" + idNuovo + "';");
  await assertSql(corse + spunta(idNuovo, primo, "inizio"), "f");
  console.log("Assegnazioni storiche e multiple, isolamento, idempotenza e concorrenza marcature verificati.");

  await assert.rejects(sql(chiamante + emetti(corsa)), /disabilitata/);
  await assertSql("SELECT count(*) FROM roma_rta_private.ricevute_progressivi;", "0");
  await sql("UPDATE roma_rta_private.ricevute_config SET emissione_attiva = true, serie = 'DIG';");
  assert.match(await sql(postinstallazione), /Numerazione ed emissione ricevute\|FAIL\|/);
  await assert.rejects(sql("SET ROLE authenticated; " + emetti(corsa)), /Accesso negato/);
  await assert.rejects(sql(chiamante + emetti(nonPagata)), /Incasso non emettibile/);
  await assert.rejects(sql(chiamante + emetti(corsa, "Bozza superata", 89)), /cambiati dopo/);
  const [emessa, ripetuta] = await concorrenza(chiamante, emetti(corsa), emetti(corsa));
  assert.equal(emessa, ripetuta);
  await assertSql(chiamante + "SELECT serie, anno, numero, intestatario, importo FROM public.roma_rta_ricevute;", "DIG|2026|500|Intestatario sintetico|90.00");
  await sql(chiamante + "UPDATE public.pazienti SET nome = 'Aggiornato' WHERE id = '" + paziente + "';");
  await assertSql(chiamante + emetti(corsa, "Nome diverso al retry"), emessa);
  await sql("UPDATE roma_rta_private.ricevute_config SET emittente = jsonb_set(emittente, '{telefono}', '\"0000000000\"');");
  await assertSql(chiamante + "SELECT intestatario, emittente->>'telefono', dettagli->>'cap' FROM public.roma_rta_ricevute;", "Intestatario sintetico|06 45776290|00133");
  await assertSql("SET ROLE authenticated; SELECT count(*) FROM public.roma_rta_ricevute;", "0");
  await assert.rejects(sql("SET ROLE anon; SELECT * FROM public.roma_rta_ricevute;"), /42501/);
  await assert.rejects(sql(chiamante + "UPDATE public.roma_rta_ricevute SET importo = 1;"), /42501/);

  await fermaOrologio("2026-12-31 23:00:00+00");
  await assertSql(chiamante + emettiTessera, "1");
  await sql(chiamante + "UPDATE public.prenotazioni SET pagato = true WHERE id = '" + nonPagata + "';");
  const nuoveRicevute = await concorrenza(chiamante, emetti(altraCorsa), emetti(nonPagata));
  assert.notEqual(nuoveRicevute[0], nuoveRicevute[1]);
  const hash = "c".repeat(64);
  const nuovoHash = "d".repeat(64);
  const hashAltra = "e".repeat(64);
  const condividi = (id, valore) => "SELECT public.roma_rta_condividi_ricevuta('" + id + "', '" + valore + "');";
  const leggi = (valore) => "SELECT id FROM public.roma_rta_leggi_ricevuta_condivisa('" + valore + "');";
  const revoca = "SELECT public.roma_rta_revoca_ricevuta('" + emessa + "');";
  await assert.rejects(sql("SET ROLE authenticated; " + condividi(emessa, hash)), /42501/);
  await assert.rejects(sql(chiamante + leggi(hash)), /42501/);
  await assert.rejects(sql("SET ROLE anon; " + leggi(hash)), /42501/);
  await assert.rejects(sql(chiamante + condividi(randomUUID(), hash)), /P0002/);
  const progressivi = await sql("SELECT serie, anno, prossimo FROM roma_rta_private.ricevute_progressivi ORDER BY anno, serie;");
  await sql(chiamante + condividi(emessa, hash) + condividi(nuoveRicevute[0], hashAltra));
  await assertSql(corse + leggi(hash), emessa);
  await assertSql(corse + leggi(hashAltra), nuoveRicevute[0]);
  await sql(chiamante + condividi(emessa, nuovoHash));
  await assertSql(corse + leggi(hash), "");
  await assertSql(corse + leggi(nuovoHash), emessa);
  await assertSql("SELECT (scade_il BETWEEN now() + interval '47 hours 59 minutes' AND now() + interval '48 hours') FROM roma_rta_private.ricevute_condivisioni WHERE token_hash = '" + nuovoHash + "';", "t");
  await sql("UPDATE roma_rta_private.ricevute_condivisioni SET scade_il = now() - interval '1 second' WHERE token_hash = '" + nuovoHash + "';");
  await assertSql(corse + leggi(nuovoHash), "");
  await sql(chiamante + condividi(emessa, nuovoHash) + revoca);
  await assertSql(corse + leggi(nuovoHash), "");
  await assertSql(corse + leggi(hashAltra), nuoveRicevute[0]);
  await assertSql("SELECT serie, anno, prossimo FROM roma_rta_private.ricevute_progressivi ORDER BY anno, serie;", progressivi);
  await assertSql(chiamante + "SELECT serie, anno, numero FROM public.roma_rta_ricevute ORDER BY anno, numero;", "DIG|2026|500\nDIG|2027|1\nDIG|2027|2");
  await assertSql("SELECT anno, prossimo FROM roma_rta_private.tessere_progressivi ORDER BY anno;", "2026|503\n2027|2");
  await assertSql("SET ROLE anon; SELECT id FROM public.drive_test_isolamento;", "1");
  console.log("Contatori indipendenti, occupazione, rollover Europe/Rome, ricevute immutabili e permessi verificati.");
  console.log("Condivisione ricevute: isolamento, autorizzazioni, scadenza, reinvio e revoca verificati.");

  const ricevutaStorica = await sql("SELECT to_jsonb(r) FROM public.roma_rta_ricevute r WHERE id = '" + emessa + "';");
  await sql(readFileSync("supabase/migrations/" + migrazioneIncassi, "utf8"));
  const checkIncassi = readFileSync("supabase/checks/postinstallazione_incassi_autisti.sql", "utf8");
  assert.doesNotMatch(await sql("BEGIN READ ONLY; " + checkIncassi + " ROLLBACK;"), /\|FAIL\|/);
  const creaCorsaConclusa = async (extraMinuti) => {
    const id = randomUUID();
    await sql(`INSERT INTO public.prenotazioni(id,paziente_id,costo,ore_incluse,costo_ora_supplementare,metodo_pagamento,pagato,
      data_appuntamento,ora_inizio_effettiva,ora_fine_effettiva)
      VALUES ('${id}','${paziente}',100,3,30,'Contanti',false,'2026-12-31','2026-12-31 08:00+00',
        TIMESTAMPTZ '2026-12-31 11:00+00' + make_interval(mins => ${extraMinuti}));`);
    await sql(chiamante + `SELECT public.roma_rta_assegna_autisti('${id}', ${idAutisti});`);
    return id;
  };
  const incassa = (id, autista, totale, metodo = "Carta") =>
    `SELECT public.roma_rta_incassa_autista('${id}', '${autista}', '${metodo}', ${totale});`;
  const incassaCentrale = (id, totale) => `SELECT public.roma_rta_incassa_centrale('${id}', 'Contanti', ${totale});`;
  for (const [minuti, supplemento] of [[15, 0], [16, 30], [60, 30], [61, 60]]) {
    const id = await creaCorsaConclusa(minuti);
    await assertSql(chiamante + `SELECT (public.roma_rta_preventivo(p)->>'totale')::numeric(12,2)
      FROM public.prenotazioni p WHERE p.id='${id}';`, `${100 + supplemento}.00`);
    await assertSql(corse + incassa(id, primo, 100 + supplemento), "registrato");
    await assertSql(`SELECT p.costo, p.pagato, i.supplemento, i.totale, i.metodo, i.autista_id, i.incassato_il IS NOT NULL
      FROM public.prenotazioni p JOIN public.roma_rta_incassi i ON i.prenotazione_id=p.id WHERE p.id='${id}';`,
      `100|t|${supplemento}.00|${100 + supplemento}.00|Carta|${primo}|t`);
  }
  const contesa = await creaCorsaConclusa(61);
  await assertSql(corse + incassa(contesa, estraneo, 160), "non_disponibile");
  await assertSql(corse + incassa(contesa, primo, 1), "importo_cambiato");
  await assert.rejects(sql(chiamante + incassa(contesa, primo, 160)), /42501/);
  await assert.rejects(sql("SET ROLE authenticated; " + incassaCentrale(contesa, 160)), /42501/);
  assert.deepEqual((await concorrenza(corse, incassa(contesa, primo, 160), incassa(contesa, secondo, 160))).sort(),
    ["gia_incassato", "registrato"]);
  const misto = await creaCorsaConclusa(16);
  const misti = await Promise.all([
    sql(chiamante + "BEGIN; " + incassaCentrale(misto, 130) + " SELECT pg_sleep(0.15); COMMIT;"),
    sql(corse + incassa(misto, secondo, 130)),
  ]);
  assert.deepEqual(misti.sort(), ["gia_incassato", "registrato"]);
  const legacy = await creaCorsaConclusa(16);
  const esitiLegacy = await Promise.all([
    sql(chiamante + `UPDATE public.prenotazioni SET pagato = true WHERE id='${legacy}' AND pagato IS FALSE RETURNING id;`),
    sql(corse + incassa(legacy, primo, 130)),
  ]);
  assert.ok(JSON.stringify(esitiLegacy) === JSON.stringify([legacy, "gia_incassato"])
    || JSON.stringify(esitiLegacy) === JSON.stringify(["", "registrato"]));
  await assert.rejects(sql(chiamante + `UPDATE public.prenotazioni SET pagato = false WHERE id='${contesa}';`), /23514/);
  await assert.rejects(sql(chiamante + `UPDATE public.prenotazioni SET costo = 1 WHERE id='${contesa}';`), /23514/);
  await assert.rejects(sql(chiamante + `UPDATE public.roma_rta_incassi SET totale = 1 WHERE prenotazione_id='${contesa}';`), /42501/);
  await assertSql("SET ROLE authenticated; SELECT count(*) FROM public.roma_rta_incassi;", "0");
  const nuovaEmissione = emetti(contesa, "Incasso autista", 160).replace("'Contanti'", "'Carta'");
  await assert.rejects(sql(chiamante + nuovaEmissione.replace("160,", "100,")), /cambiati dopo/);
  const nuovaRicevuta = await sql(chiamante + nuovaEmissione);
  await assertSql(chiamante + `SELECT importo,metodo_pagamento FROM public.roma_rta_ricevute WHERE id='${nuovaRicevuta}';`, "160.00|Carta");
  await assertSql(corse + incassa(corsa, primo, 90), "ricevuta_emessa");
  await assertSql(corse + incassa(contesa, primo, 160), "ricevuta_emessa");
  await assertSql("SELECT to_jsonb(r) FROM public.roma_rta_ricevute r WHERE id = '" + emessa + "';", ricevutaStorica);
  console.log("Incassi: soglie, due autisti, centrale concorrente anche legacy, permessi, ricevute nuove e storiche verificati.");

  const checkEmail = readFileSync("supabase/checks/postinstallazione_comunicazioni_email.sql", "utf8");
  assert.match(await sql(checkEmail), /\|FAIL\|/);
  await sql(readFileSync("supabase/migrations/" + migrazioneEmail, "utf8"));
  const esitiEmail = await sql("BEGIN READ ONLY; " + checkEmail + " ROLLBACK;");
  assert.doesNotMatch(esitiEmail, /\|FAIL\|/);
  assert.match(esitiEmail, /Resend e consegna\|WARNING\|/);
  const diagnosticaTessere = readFileSync("supabase/checks/diagnostica_stabilizzazione_tessere.sql", "utf8");
  assert.match(await sql(diagnosticaTessere), /Lettura email\|WARNING\|/);
  await sql(readFileSync("supabase/migrations/" + migrazioneCodiceFiscale, "utf8"));
  const esitiTessere = await sql(diagnosticaTessere);
  assert.doesNotMatch(esitiTessere, /\|FAIL\|/);
  assert.match(esitiTessere, /Prerequisiti SQL codice fiscale\|PASS\|/);
  assert.match(esitiTessere, /Lettura WhatsApp\|PASS\|/);
  assert.match(esitiTessere, /Lettura email\|PASS\|/);
  const corsaEmail = randomUUID();
  const creaEmail = (email) => "SELECT public.roma_rta_crea_prenotazione_email('" + corsaEmail
    + "', '" + JSON.stringify({ paziente_id: paziente, data_appuntamento: "2030-01-15", costo: 150, pagato: false })
    + "', ARRAY[]::uuid[], '" + email + "');";
  await assert.rejects(sql("SET ROLE authenticated; " + creaEmail("autorizzato@example.test")), /42501/);
  await assert.rejects(sql(chiamante + creaEmail("invalida")), /23514/);
  await assertSql("SELECT count(*) FROM public.prenotazioni WHERE id = '" + corsaEmail + "';", "0");
  await assertSql(chiamante + creaEmail("autorizzato@example.test"), corsaEmail);
  await assertSql(chiamante + creaEmail("altro@example.test"), corsaEmail);
  await assertSql(chiamante + "SELECT email_alternativa FROM public.prenotazioni WHERE id = '" + corsaEmail + "';", "autorizzato@example.test");
  const salva = (precedente) => "SELECT public.roma_rta_salva_recapiti_email('" + corsaEmail
    + "', 'anagrafica@example.test', NULL, NULL, '" + precedente + "');";
  await assertSql(chiamante + salva("obsoleto@example.test"), "f");
  await assertSql(chiamante + salva("autorizzato@example.test"), "t");
  await assertSql(chiamante + "SELECT concat_ws('|', p.email, coalesce(r.email_alternativa, 'vuota')) FROM public.pazienti p"
    + " JOIN public.prenotazioni r ON r.paziente_id=p.id WHERE r.id='" + corsaEmail + "';", "anagrafica@example.test|vuota");

  const tabellaEmail = "public.roma_rta_comunicazioni_email";
  const hashEmail = "1".repeat(64), hashTessera = "2".repeat(64), hashScaduto = "3".repeat(64);
  await sql(definizioniOrologio.get("roma_rta_private.numerazione_tessera()") + ";");
  const tesseraEmail = await sql(chiamante + "INSERT INTO public.pazienti(nome, numero_tessera) VALUES ('Email sintetica', 0) RETURNING id;");
  const versione = await sql("SELECT concat(anno_tessera, '/', numero_tessera) FROM public.pazienti WHERE id='" + tesseraEmail + "';");
  const codiceFiscale = "CF-SINTETICO";
  await sql(chiamante + "UPDATE public.pazienti SET codice_fiscale='" + codiceFiscale + "' WHERE id='" + tesseraEmail + "';");
  const tentativo = (tipo, riferimento, hash, version = "", automatico = true, durata = "7 days") =>
    "INSERT INTO " + tabellaEmail + " (id,tipo,riferimento,versione,automatico,prova,destinatario,operatore,token_hash,scade_il)"
    + " VALUES (gen_random_uuid(),'" + tipo + "','" + riferimento + "','" + version + "'," + automatico
    + ",false,'autorizzato@example.test','" + operatore + "','" + hash + "', now() + interval '" + durata + "');";
  await assert.rejects(sql(chiamante + tentativo("ricevuta", emessa, hashEmail)), /42501/);
  await sql(corse + tentativo("ricevuta", emessa, hashEmail));
  await assert.rejects(sql(corse + tentativo("ricevuta", emessa, "4".repeat(64))), /23505/);
  await sql(corse + tentativo("ricevuta", emessa, hashScaduto, "", false, "-1 second"));
  const leggiEmail = (valore) => "SELECT id FROM public.roma_rta_leggi_ricevuta_email('" + valore + "');";
  await assert.rejects(sql("SET ROLE anon; " + leggiEmail(hashEmail)), /42501/);
  await assert.rejects(sql(chiamante + "SELECT * FROM " + tabellaEmail + ";"), /42501/);
  await assertSql(corse + leggiEmail(hashScaduto), "");
  await assertSql(corse + leggiEmail(hashEmail), emessa);
  await sql(chiamante + condividi(emessa, nuovoHash));
  await sql(corse + "UPDATE " + tabellaEmail + " SET revocato_il=now() WHERE token_hash='" + hashEmail + "';");
  await assertSql(corse + leggiEmail(hashEmail), "");
  await assertSql(corse + leggi(nuovoHash), emessa);
  await sql(corse + tentativo("tessera", tesseraEmail, hashTessera, versione));
  const leggiTessera = "SELECT nome FROM public.roma_rta_leggi_tessera_email('" + hashTessera + "');";
  await assertSql(corse + leggiTessera, "Email sintetica");
  const hashWhatsApp = "5".repeat(64);
  await sql(chiamante + "SELECT public.roma_rta_condividi_tessera('" + tesseraEmail + "','" + hashWhatsApp + "');");
  for (const [rpc, hash] of [["roma_rta_leggi_tessera", hashWhatsApp], ["roma_rta_leggi_tessera_email", hashTessera]]) {
    const leggi = "SELECT codice_fiscale FROM public." + rpc + "('" + hash + "');";
    await assertSql(corse + leggi, codiceFiscale);
    await assertSql(corse + leggi, codiceFiscale);
    await assert.rejects(sql("SET ROLE anon; " + leggi), /42501/);
  }
  await assertSql("SELECT concat(anno_tessera, '/', numero_tessera) FROM public.pazienti WHERE id='" + tesseraEmail + "';", versione);
  const esistente = await sql(chiamante + "INSERT INTO public.pazienti(nome) VALUES ('Esistente sintetico') RETURNING id;");
  await assertSql(chiamante + "SELECT numero_tessera FROM public.pazienti WHERE id='" + esistente + "';", "");
  const assegnata = await sql(chiamante + "UPDATE public.pazienti SET numero_tessera=0 WHERE id='" + esistente + "' RETURNING numero_tessera, anno_tessera;");
  assert.match(assegnata, /^\d+\|\d{4}$/);
  await assertSql(chiamante + "UPDATE public.pazienti SET nome='Aggiornato sintetico' WHERE id='" + esistente + "' RETURNING numero_tessera, anno_tessera;", assegnata);
  await sql(corse + "UPDATE " + tabellaEmail + " SET scade_il=now() - interval '1 second' WHERE token_hash='" + hashTessera + "';");
  await assertSql(corse + leggiTessera, "");
  await sql(corse + "UPDATE " + tabellaEmail + " SET scade_il=now() + interval '1 day', revocato_il=now() WHERE token_hash='" + hashTessera + "';");
  await assertSql(corse + leggiTessera, "");
  await sql(corse + "UPDATE " + tabellaEmail + " SET revocato_il=NULL WHERE token_hash='" + hashTessera + "';");
  await sql(corse + "UPDATE " + tabellaEmail + " SET versione = 'diversa' WHERE token_hash='" + hashTessera + "';");
  await assertSql(corse + leggiTessera, "");
  await assertSql("SELECT to_jsonb(r) FROM public.roma_rta_ricevute r WHERE id = '" + emessa + "';", ricevutaStorica);
  await assertSql("SET ROLE anon; SELECT id FROM public.drive_test_isolamento;", "1");
  console.log("Email: recapiti atomici, permessi, deduplicazione, token email indipendenti, scadenza, revoca e integrità storica verificati.");
} finally {
  await sql("DROP DATABASE " + database + ";", "postgres");
}
