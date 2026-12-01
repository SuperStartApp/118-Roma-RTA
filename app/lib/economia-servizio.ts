import { tempiServizio, valorePositivo, type TempiPrenotazione } from "./tempi-servizio";
import type { PreventivoIncasso } from "./incassi";

export const TOLLERANZA_EXTRA_MINUTI = 15;

type CondizioniServizio = TempiPrenotazione & {
  costo?: number | string | null;
  costo_ora_supplementare?: number | string | null;
  pagato?: boolean | null;
};

function centesimi(valore: number | string | null | undefined) {
  if (valore == null || String(valore).trim() === "") return null;
  const numero = Number(valore);
  const importo = Math.round(numero * 100);
  return numero >= 0 && Number.isSafeInteger(importo) ? importo : null;
}

export function economiaServizio(corsa: CondizioniServizio, adesso: number | null, preventivo?: PreventivoIncasso | null) {
  const concordato = centesimi(corsa.costo);
  const tariffa = centesimi(corsa.costo_ora_supplementare);
  const applicabile = !corsa.annullata_il && valorePositivo(corsa.ore_incluse) && tariffa !== null && tariffa > 0;
  const { extra } = tempiServizio(corsa, adesso);
  const oreAddebitabili = applicabile && extra !== null
    ? preventivo === undefined
      ? extra > TOLLERANZA_EXTRA_MINUTI * 60_000 ? Math.ceil(extra / 3_600_000) : 0
      : Math.round((centesimi(preventivo?.supplemento) ?? 0) / tariffa)
    : 0;
  const supplemento = preventivo === undefined
    ? (tariffa ?? 0) * oreAddebitabili / 100
    : preventivo?.supplemento ?? 0;

  return {
    concordato: concordato === null ? null : concordato / 100,
    tariffa: applicabile ? tariffa / 100 : null,
    tolleranzaMinuti: applicabile ? TOLLERANZA_EXTRA_MINUTI : null,
    inTolleranza: applicabile && extra !== null && extra > 0 && oreAddebitabili === 0,
    oreAddebitabili,
    supplemento,
    totale: preventivo?.totale ?? (concordato === null ? null : (concordato + (centesimi(supplemento) ?? 0)) / 100),
    giaIncassato: corsa.pagato === true,
  };
}

export type EconomiaServizio = ReturnType<typeof economiaServizio>;
