import { formattaImporto } from "./stato-prenotazione";
import { valorePositivo } from "./tempi-servizio";
import { TOLLERANZA_EXTRA_MINUTI } from "./economia-servizio";

export function condizioniWhatsApp(corsa: {
  costo?: number | string | null;
  ore_incluse?: number | string | null;
  costo_ora_supplementare?: number | string | null;
  metodo_pagamento?: string | null;
}) {
  const righe: string[] = [];
  if (valorePositivo(corsa.costo) && corsa.costo != null) {
    righe.push(`💶 *Importo concordato:* ${formattaImporto(corsa.costo)}`);
  }
  if (valorePositivo(corsa.ore_incluse)) {
    const ore = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 20 }).format(Number(corsa.ore_incluse));
    righe.push(`*Durata inclusa:* ${ore} h`);
  }
  if (valorePositivo(corsa.ore_incluse) && valorePositivo(corsa.costo_ora_supplementare) && corsa.costo_ora_supplementare != null) {
    righe.push(`*Costo per ogni ora aggiuntiva:* ${formattaImporto(corsa.costo_ora_supplementare)}`);
    righe.push(`I primi ${TOLLERANZA_EXTRA_MINUTI} minuti oltre la durata inclusa sono gratuiti. Superata la tolleranza, si addebita per intero ogni ora extra iniziata, inclusa la prima.`);
  }
  const metodo = corsa.metodo_pagamento?.trim();
  if (metodo) righe.push(`Modalità di pagamento concordata: ${metodo}`);
  return righe.join("\n");
}
