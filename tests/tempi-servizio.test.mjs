import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function carica(file, dipendenze = {}, globals = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: (nome) => dipendenze[nome], ...globals });
  return exports;
}

test("Corsa da 3 ore: soglia, extra in agenda e a bordo, ricaricamento e fine condivisa", () => {
  const inizio = Date.parse("2026-12-01T08:00:00+01:00");
  const corsa = { ore_incluse: 3, ora_inizio_effettiva: new Date(inizio).toISOString(), ora_fine_effettiva: null };
  const istante = (minuti) => inizio + minuti * 60_000;
  let adesso = istante(179);
  const tempi = carica("app/lib/tempi-servizio.ts");

  function vista(soloExtra = false) {
    let stato = null;
    let effetto;
    let attiva;
    let timer;
    let pulizia;
    const { default: TempiServizio } = carica("components/TempiServizio.tsx", {
      "react/jsx-runtime": jsxRuntime,
      "@/app/lib/tempi-servizio": tempi,
      react: {
        useState: () => [stato, (valore) => { stato = valore; }],
        useEffect: (callback, [dipendenza]) => {
          if (dipendenza !== attiva) {
            attiva = dipendenza;
            effetto = callback;
          }
        },
      },
    }, {
      Date: { now: () => adesso },
      window: {
        setInterval: (callback) => { timer = callback; return 1; },
        clearInterval: () => { timer = undefined; },
      },
    });
    function render() {
      let jsx = TempiServizio({ corsa: { ...corsa }, soloExtra });
      if (effetto) {
        pulizia?.();
        pulizia = effetto();
        effetto = undefined;
        jsx = TempiServizio({ corsa: { ...corsa }, soloExtra });
      }
      return renderToStaticMarkup(jsx);
    }
    return { render, aggiorna: () => timer?.(), timerAttivo: () => Boolean(timer), smonta: () => pulizia?.() };
  }

  let primo = vista();
  const secondo = vista();
  const agenda = vista(true);
  assert.match(primo.render(), /Tempo trascorso<\/dt><dd[^>]*>2 h 59 min/);
  assert.doesNotMatch(secondo.render(), /Durata inclusa superata/);
  assert.equal(agenda.render(), "");

  adesso = istante(180);
  for (const scheda of [primo, secondo, agenda]) scheda.aggiorna();
  assert.match(primo.render(), /Tempo trascorso<\/dt><dd[^>]*>3 h 0 min/);
  assert.equal(tempi.tempiServizio(corsa, adesso).extra, 0);
  assert.equal(agenda.render(), "");

  adesso = istante(215);
  for (const scheda of [primo, secondo, agenda]) scheda.aggiorna();
  const primaDelRicaricamento = primo.render();
  assert.match(primaDelRicaricamento, /Durata inclusa superata<\/dt><dd[^>]*>0 h 35 min/);
  assert.equal(secondo.render(), primaDelRicaricamento);
  assert.match(agenda.render(), /In extra · 0 h 35 min/);

  primo.smonta();
  primo = vista();
  assert.equal(primo.render(), primaDelRicaricamento);
  corsa.ora_fine_effettiva = new Date(adesso).toISOString();
  const riepilogo = primo.render();
  assert.match(riepilogo, /Durata effettiva<\/dt><dd[^>]*>3 h 35 min/);
  assert.match(riepilogo, /Tempo extra<\/dt><dd[^>]*>0 h 35 min/);
  assert.equal(secondo.render(), riepilogo);
  assert.equal(agenda.render(), "");
  adesso = istante(240);
  for (const scheda of [primo, secondo, agenda]) assert.equal(scheda.timerAttivo(), false);
  assert.equal(primo.render(), riepilogo);
  assert.equal(vista().render(), riepilogo);
});

test("Un incasso esistente e una ricevuta emessa mantengono l’importo registrato", () => {
  const stato = carica("app/lib/stato-prenotazione.ts");
  const tempi = carica("app/lib/tempi-servizio.ts");
  const { economiaServizio } = carica("app/lib/economia-servizio.ts", { "./tempi-servizio": tempi });
  const { default: Riepilogo } = carica("components/RiepilogoEconomicoServizio.tsx", {
    "react/jsx-runtime": jsxRuntime, "@/app/lib/stato-prenotazione": stato,
  });
  const corsa = { costo: 120, costo_ora_supplementare: 30, ore_incluse: 3,
    ora_inizio_effettiva: "2026-12-01T08:00:00Z", ora_fine_effettiva: "2026-12-01T12:01:00Z" };
  const preventivo = economiaServizio(corsa, null);
  assert.equal(preventivo.totale, 180);
  const giaPagata = renderToStaticMarkup(Riepilogo({
    economia: economiaServizio({ ...corsa, pagato: true }, null), conclusa: true, autista: true,
  }));
  assert.match(giaPagata, /Incasso registrato<\/dt><dd[^>]*>120,00/);
  assert.doesNotMatch(giaPagata, /180,00|Supplemento maturato/);

  const giaEmessa = renderToStaticMarkup(Riepilogo({
    economia: preventivo, conclusa: true, metodo: "Contanti",
    ricevuta: { importo: 110, metodo_pagamento: "Carta" },
  }));
  assert.match(giaEmessa, /Importo in ricevuta<\/dt><dd[^>]*>110,00/);
  assert.match(giaEmessa, />Carta</);
  assert.doesNotMatch(giaEmessa, /180,00|Supplemento maturato|Contanti/);
});

test("L’autista può differire l’incasso e deve confermare esplicitamente importo e metodo", async () => {
  const stato = carica("app/lib/stato-prenotazione.ts");
  const incassi = carica("app/lib/incassi.ts");
  const stati = [];
  let posizione = 0;
  const invii = [];
  let aggiornamenti = 0;
  const { default: Conferma } = carica("components/ConfermaIncassoAutista.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "@/app/lib/incassi": incassi,
    "@/app/lib/stato-prenotazione": stato,
    react: {
      useState: (iniziale) => {
        const indice = posizione++;
        if (!(indice in stati)) stati[indice] = iniziale;
        return [stati[indice], (valore) => { stati[indice] = valore; }];
      },
      useRef: () => ({ current: false }),
    },
  }, {
    fetch: async (url, richiesta) => {
      invii.push([url, JSON.parse(richiesta.body)]);
      return { ok: true };
    },
  });
  const vista = () => {
    posizione = 0;
    return Conferma({ id: "corsa-demo", totale: 160, metodoPrevisto: "Contanti",
      aggiorna: async () => { aggiornamenti++; } });
  };
  function trova(nodo, criterio) {
    if (Array.isArray(nodo)) return nodo.map((figlio) => trova(figlio, criterio)).find(Boolean);
    if (!nodo?.props) return undefined;
    return criterio(nodo) ? nodo : trova(nodo.props.children, criterio);
  }
  const pulsante = (testo) => trova(vista(), (nodo) => nodo.type === "button" && nodo.props.children === testo);
  assert.ok(pulsante("Incassato"));
  pulsante("Da incassare").props.onClick();
  assert.match(renderToStaticMarkup(vista()), /Da incassare.*più tardi/);
  assert.equal(invii.length, 0);
  pulsante("Registra incasso").props.onClick();
  const forma = vista();
  assert.match(renderToStaticMarkup(forma), /160,00/);
  assert.equal(invii.length, 0);
  trova(forma, (nodo) => nodo.type === "select").props.onChange({ target: { value: "Carta" } });
  trova(vista(), (nodo) => nodo.type === "form").props.onSubmit({ preventDefault() {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(invii, [["/api/autista/conferma-incasso", { id: "corsa-demo", metodo: "Carta", totaleAtteso: 160 }]]);
  assert.equal(aggiornamenti, 1);
});
