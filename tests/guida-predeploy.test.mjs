import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

function transpile(source, context) {
  return vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { Date, URL, Response, console: { error: () => {} }, ...context });
}

function named(file, name, context = {}) {
  const root = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let value;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) value = node.getText(root);
    if (ts.isVariableDeclaration(node) && node.name.getText(root) === name) value = `const ${name} = ${node.initializer.getText(root)};`;
    ts.forEachChild(node, visit);
  }
  visit(root);
  assert.ok(value, name);
  return transpile(`${value}\n${name};`, { leggiConIncasso: (query) => query(true), ...context });
}

const noop = () => {};
const associazione = { denominazione: "ROMA R.T.A.", urlGestionale: "https://gestionale.romarta.it" };

test("A: Azzera filtri esegue una query senza le date precedenti", async () => {
  const conditions = [];
  const query = {
    select: () => query, order: () => query,
    gte: (...args) => { conditions.push(args); return query; },
    lte: (...args) => { conditions.push(args); return query; },
    then: (resolve) => Promise.resolve({ data: [], error: null }).then(resolve),
  };
  const fetchData = named("app/(centrale)/report/page.tsx", "fetchData", {
    startDate: "2026-11-01", endDate: "2026-11-08", supabase: { from: () => query },
    setLoading: noop, setErroreCaricamento: noop, setData: noop,
  });
  let pending;
  named("app/(centrale)/report/page.tsx", "resetFilters", {
    setStartDate: noop, setEndDate: noop, fetchData: (filters) => { pending = fetchData(filters); },
  })();
  await pending;
  assert.equal(conditions.length, 0);
});

test("B: fallisce la corsa, ma il tentativo successivo riutilizza il paziente creato", async () => {
  const file = "app/(centrale)/prenotazione/page.tsx";
  const initial = named(file, "initialFormState");
  const ref = { current: null };
  const ids = [];
  const idNuovaCorsa = { current: null };
  let patients = 0, bookings = 0;
  const supabase = { from: (table) => {
    assert.equal(table, "pazienti");
    return {
    insert: () => {
      patients++;
      return { select() { return this; }, single: async () => ({ data: { id: "paziente-creato" }, error: null }) };
    },
  }; }, rpc: async (nome, dati) => {
    assert.equal(nome, "roma_rta_crea_prenotazione");
    assert.equal(dati.p_id, "corsa-sintetica");
    ids.push(dati.p_dati.paziente_id);
    return { error: ++bookings === 1 ? { message: "Errore simulato corsa" } : null };
  } };
  const save = named(file, "handleSubmit", {
    formData: { ...initial, nome: "Mario", cognome: "Rossi", telefono: "3331111111" },
    initialFormState: initial, existingPazienteId: null, pazienteCreatoRef: ref, idNuovaCorsa, crypto: { randomUUID: () => "corsa-sintetica" }, supabase,
    loading: false, sceltaEmail: '', setSceltaEmail: noop, setEsitoEmail: noop, setPrenotazioneSalvata: noop,
    setLoading: noop, setStatusMessage: noop, setWhatsAppUrl: noop, setExistingPazienteId: noop, setPazienti: noop,
    idsAutisti: [], setAutistiExtra: noop, setFormData: noop, setTesseraSocioInfo: noop, router: { replace: noop },
    window: { open: noop, scrollTo: noop }, generaMessaggioWhatsApp: () => "https://example.test",
  });
  await save({ preventDefault: noop });
  assert.equal(ref.current, "paziente-creato");
  await save({ preventDefault: noop });
  assert.equal(patients, 1);
  assert.equal(bookings, 2);
  assert.deepEqual(ids, ["paziente-creato", "paziente-creato"]);
  assert.equal(ref.current, null);
});

test("C: tutti i campi anagrafici esistenti sono in sola lettura", () => {
  const file = "app/(centrale)/prenotazione/page.tsx";
  const root = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Set();
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node)) {
      const attrs = node.attributes.properties;
      const name = attrs.find((a) => a.name?.getText(root) === "name")?.initializer?.text;
      if (["nome", "cognome", "telefono", "codice_fiscale", "data_nascita", "luogo_nascita", "residenza", "patologia"].includes(name)) {
        assert.ok(attrs.some((a) => a.name?.getText(root) === "readOnly" && a.initializer.expression.getText(root) === "!!existingPazienteId"));
        found.add(name);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(root);
  assert.equal(found.size, 8);
});

test("D/E: la centrale condivide solo tessere con numero salvato", async () => {
  const condivise = [];
  const apri = named("app/(centrale)/pazienti/page.tsx", "apriWhatsApp", {
    condivisioneInCorso: false, setPazienteCondivisione: noop, setErroreCondivisione: noop,
    setWhatsappPronto: noop, setEsitoCondivisione: noop, setCondivisioneInCorso: noop,
    apriTesseraWhatsApp: async (id, telefono) => {
      condivise.push({ id, telefono });
      return { url: "https://example.test", aperto: true };
    },
  });
  await apri({ id: "sintetico", telefono: "3331111111" });
  assert.equal(condivise.length, 0);
  await apri({ id: "sintetico", telefono: "3331111111", numero_tessera: 501 });
  assert.equal(condivise.length, 1);
});

test("F: Link copiato appare solo dopo il successo della Clipboard API", async () => {
  for (const fail of [false, true]) {
    let copied = true, resolve, reject, alerted = false;
    const pending = new Promise((ok, bad) => { resolve = ok; reject = bad; });
    const copy = named("app/(centrale)/autisti/page.tsx", "copiaLinkTerminale", {
      navigator: { clipboard: { writeText: () => pending } }, getAutistaLoginUrl: () => "https://example.test/autista",
      setCopiedLink: (value) => { copied = value; }, setTimeout: noop, alert: () => { alerted = true; },
    });
    const action = copy();
    assert.equal(copied, false);
    if (fail) reject(new Error("Permesso simulato negato")); else resolve();
    await action;
    assert.equal(copied, !fail);
    assert.equal(alerted, fail);
  }
});

test("G/H: zero visualizzato e login autista tramite API", () => {
  assert.ok(fs.readFileSync("app/(centrale)/prenotazioni/[id]/page.tsx", "utf8").includes("{formattaImporto(corsa.costo)}"));
  const login = fs.readFileSync("app/(autista)/autista/page.tsx", "utf8");
  assert.ok(login.includes("/api/autista/login"));
  assert.ok(!login.includes("localStorage"));
  assert.ok(!login.includes(".from("));
  assert.ok(fs.readFileSync("app/(centrale)/autisti/page.tsx", "utf8").includes("6 cifre"));
});

test("I: letture fallite producono un errore distinto dall’elenco vuoto", async () => {
  for (const [file, method] of [["app/(centrale)/report/page.tsx", "fetchData"], ["app/(centrale)/prenotazioni/page.tsx", "fetchPrenotazioni"], ["app/(centrale)/agenda/page.tsx", "fetchCorseOggi"], ["app/(centrale)/autisti/page.tsx", "fetchAutisti"], ["app/(centrale)/pazienti/page.tsx", "fetchPazientiEStorico"]]) {
    let error, changed = false;
    const query = { select: () => query, eq: () => query, is: () => query, order: () => query, then: (resolve) => Promise.resolve({ data: null, error: { message: "Errore simulato" } }).then(resolve) };
    await named(file, method, {
      startDate: "", endDate: "", setLoading: noop, setErroreCaricamento: (value) => { error = value; },
      setData: () => { changed = true; }, setCorse: () => { changed = true; }, setAutisti: () => { changed = true; },
      setPazienti: () => { changed = true; }, setPrenotazioni: () => { changed = true; },
      caricaPazienti: async () => ({ data: null, error: { message: "Errore simulato" } }), supabase: { from: () => query },
    })("2026-11-08");
    assert.ok(error);
    assert.equal(changed, false);
  }
});

test("Guida: collegamenti validi, comunicazioni email e informazioni sulle funzioni inattive", () => {
  const sections = named("app/(centrale)/guida/page.tsx", "sezioni");
  assert.equal(sections.length, 7);
  const email = sections.find((section) => section.titolo === "Comunicazioni email");
  assert.ok(email?.passi.some((passo) => passo.includes("Storico email")));
  assert.match(email?.nota ?? "", /servizi@romarta\.it.*automatici sono sospesi/);
  for (const section of sections) {
    assert.ok(fs.existsSync(`app/(centrale)${section.href}/page.tsx`));
    assert.ok(section.passi.length >= 2);
  }
  assert.ok(sections[4].nota.includes("NON è attiva"));
  assert.ok(sections[3].nota.includes("non trasferisce denaro"));
  assert.ok(fs.readFileSync("app/(centrale)/layout.tsx", "utf8").includes('href: "/guida"'));
});

test("Endpoint incasso: origine, sessione e parametri verificati; solo la RPC registra", async () => {
  const source = fs.readFileSync("app/api/autista/conferma-incasso/route.ts", "utf8");
  const exports = {};
  const id = "40000000-0000-4000-8000-000000000001";
  let sessione;
  const chiamate = [];
  transpile(source, { exports, require: (nome) => ({
    "@/app/lib/autista-sessione": {
      noStore: { "Cache-Control": "no-store" },
      origineValida: (req) => req.headers.get("origin") === "https://esempio.test",
      sessioneAutista: async () => sessione,
    },
    "@/app/lib/incassi": { metodoIncassoValido: (valore) => valore === "Carta", messaggioIncasso: String },
    "@/app/lib/supabase-server": {
      createSupabaseServerClient: () => ({ rpc: async (...args) => {
        chiamate.push(args);
        return { data: chiamate.length === 1 ? "registrato" : "gia_incassato" };
      } }),
    },
  })[nome] });
  const richiesta = (body, origin = "https://esempio.test") => new Request("https://esempio.test/api/autista/conferma-incasso", {
    method: "POST", headers: { origin }, body: JSON.stringify(body),
  });
  const body = { id, metodo: "Carta", totaleAtteso: 130, p_autista: "ignorato", costo: 1 };
  assert.equal((await exports.POST(richiesta(body, "https://estraneo.test"))).status, 403);
  assert.equal((await exports.POST(richiesta(body))).status, 401);
  sessione = { autista_id: "autista-dalla-sessione" };
  assert.equal((await exports.POST(richiesta({ ...body, metodo: "errato" }))).status, 400);
  assert.equal(chiamate.length, 0);
  const risposte = await Promise.all([exports.POST(richiesta(body)), exports.POST(richiesta(body))]);
  assert.deepEqual(risposte.map(({ status }) => status).sort(), [200, 409]);
  assert.deepEqual(JSON.parse(JSON.stringify(chiamate[0])), ["roma_rta_incassa_autista", {
    p_id: id, p_metodo: "Carta", p_atteso: 130, p_autista: sessione.autista_id,
  }]);
});

test("Modifica paziente: il peso numerico non blocca l'emissione della tessera", async () => {
  const file = "app/(centrale)/pazienti/page.tsx";
  let formPaziente;
  const paziente = { id: "paziente-demo", nome: "Mario", cognome: "Rossi", codice_fiscale: "RSSMRO80A01H5L1U", peso_approssimativo: 95 };
  named(file, "apriModifica", {
    setPosta: noop, setChat: noop, setErroreSalvataggio: noop, setIsNuovoPaziente: noop,
    setFormPaziente: (form) => { formPaziente = form; }, setModalAperto: noop,
  })(paziente);
  assert.equal(formPaziente.peso_approssimativo, "95");
  formPaziente.numero_tessera = "auto";

  const stati = [];
  const richieste = [];
  let esito, aggiornati, errore;
  const supabase = createClient("https://collaudo.example.test", "chiave-sintetica", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      richieste.push({ url: new URL(url), method: init.method, body: JSON.parse(init.body) });
      return Response.json({ ...paziente, numero_tessera: 700, anno_tessera: 2026 });
    } },
  });
  for (const [isNuovoPaziente, numero_tessera] of [[false, "auto"], [true, "auto"], [false, ""]]) {
    stati.length = 0;
    formPaziente.numero_tessera = numero_tessera;
    await named(file, "handleSalvaPaziente", {
      AbortController, setTimeout, clearTimeout, formPaziente, salvataggioInCorso: false,
      posta: false, chat: false, setUltimo: noop, window: { confirm: () => true }, isNuovoPaziente, formattaNumero: String, supabase,
      setSalvataggioInCorso: (value) => stati.push(value), setErroreSalvataggio: (value) => { errore = value; },
      setEsitoEmail: noop, setEsitoSalvataggio: (value) => { esito = value; }, setModalAperto: noop,
      setPazienti: (update) => { aggiornati = update([{ ...paziente, totaleCorse: 3 }]); },
    })({ preventDefault: noop });
    assert.deepEqual(stati, [true, false]);
    assert.equal(errore, "");
    if (numero_tessera === "auto") assert.match(esito, /700.*2026/);
    assert.equal(aggiornati[0].numero_tessera, 700);
    assert.equal(aggiornati[0].totaleCorse, 3);

    const { url, method, body } = richieste.at(-1);
    const payload = isNuovoPaziente ? body[0] : body;
    assert.equal(url.pathname, "/rest/v1/pazienti");
    assert.equal(url.searchParams.get("select"), "*");
    assert.equal(method, isNuovoPaziente ? "POST" : "PATCH");
    assert.equal(url.searchParams.get("id"), isNuovoPaziente ? null : "eq.paziente-demo");
    assert.equal(payload.numero_tessera, numero_tessera === "auto" ? 0 : undefined);
    assert.equal(Object.hasOwn(payload, "anno_tessera"), false);
    assert.equal(payload.peso_approssimativo, "95");
  }
  assert.equal(richieste.length, 3);
});

test("Scheda paziente: emissione e invio esplicito con i soli campi dello schema attuale", async () => {
  const formPaziente = {
    id: "paziente-demo", nome: "Mario", cognome: "Rossi", numero_tessera: "auto",
    email: "demo@example.test", telefono: "3330000000", codice_fiscale: "RSSMRO80A01H5L1U",
    residenza: "", luogo_nascita: "", data_nascita: "", peso_approssimativo: "", patologia: "",
  };
  const eventi = [];
  const supabase = createClient("https://collaudo.example.test", "chiave-sintetica", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      eventi.push([new URL(url).searchParams.get("select"), JSON.parse(init.body).numero_tessera]);
      return Response.json({ ...formPaziente, numero_tessera: 700, anno_tessera: 2026 });
    } },
  });
  let esito;
  const salva = named("app/(centrale)/pazienti/page.tsx", "handleSalvaPaziente", {
    AbortController, setTimeout, clearTimeout, formPaziente, salvataggioInCorso: false, supabase,
    isNuovoPaziente: false, annoCorrente: 2026, posta: true, chat: true,
    window: { confirm: () => true, open: () => null }, emailValida: () => true, numeroWhatsApp: () => true,
    setSalvataggioInCorso: noop, setErroreSalvataggio: noop, setUltimo: noop, setModalAperto: noop,
    setPazienti: noop, formattaNumero: String, setEsitoSalvataggio: value => { esito = value; },
    leggiConfigurazioneEmail: async () => ({ modo: "reale", automatici: false }),
    apriWhatsApp: async p => eventi.push([p.telefono, p.numero_tessera]),
    inviaEmail: async (...args) => { eventi.push(args); throw new Error("offline"); },
  });
  await salva({ preventDefault: noop });
  assert.deepEqual(eventi, [["*", 0], ["3330000000", 700], ["tessera", "paziente-demo", "paziente", "demo@example.test", false]]);
  assert.match(esito, /salvate.*non disponibile/);
});
