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
