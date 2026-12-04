import { sessioneAutista, noStore } from "@/app/lib/autista-sessione";
import { createSupabaseServerClient } from "@/app/lib/supabase-server";
import { economiaServizio } from "@/app/lib/economia-servizio";
import { leggiConIncasso, type IncassoRegistrato, type PreventivoIncasso } from "@/app/lib/incassi";
import type { TempiPrenotazione } from "@/app/lib/tempi-servizio";

type RigaCorsa = TempiPrenotazione & {
  costo: number | string | null;
  costo_ora_supplementare: number | string | null;
  pagato: boolean | null;
  metodo_pagamento: string | null;
  incasso?: IncassoRegistrato | null;
  roma_rta_preventivo?: PreventivoIncasso | null;
};

export async function GET() {
  const sessione = await sessioneAutista();
  if (!sessione) return Response.json({ errore: "Non autorizzato" }, { status: 401, headers: noStore });
  const db = createSupabaseServerClient();
  if (!db) return Response.json({ errore: "Servizio non disponibile" }, { status: 503, headers: noStore });

  const { data, error, incassiDisponibili } = await leggiConIncasso((includiIncasso) => db.from("prenotazioni")
    .select(`
      id, data_appuntamento, ora_appuntamento, ora_inizio_effettiva, ora_fine_effettiva, ore_incluse,
      costo, costo_ora_supplementare, pagato, metodo_pagamento,
      partenza_via, partenza_civico, partenza_citta, partenza_piano, partenza_interno, partenza_ascensore, partenza_dettagli_ospedale,
      arrivo_via, arrivo_civico, arrivo_citta, arrivo_piano, arrivo_interno, arrivo_ascensore, arrivo_dettagli_ospedale,
      serve_ossigeno, serve_medico, note, assegnazioni:roma_rta_prenotazioni_autisti!inner(),
      pazienti(nome,cognome,telefono,peso_approssimativo)
      ${includiIncasso ? ", incasso:roma_rta_incassi(supplemento,totale,metodo,incassato_il), roma_rta_preventivo" : ""}` as string)
    .eq("assegnazioni.autista_id", sessione.autista_id)
    .is("annullata_il", null)
    .order("data_appuntamento", { ascending: true })
    .order("ora_appuntamento", { ascending: true })
    .limit(300));
  if (error) return Response.json({ errore: "Impossibile caricare le corse" }, { status: 500, headers: noStore });
  const adesso = Date.now();
  const righe = (data ?? []) as unknown as RigaCorsa[];
  const corse = righe.map(({ costo, costo_ora_supplementare, pagato, metodo_pagamento, incasso, roma_rta_preventivo, ...corsa }) => ({
    ...corsa,
    incasso: incasso ?? null,
    economia: economiaServizio({ ...corsa, costo, costo_ora_supplementare, pagato }, adesso,
      corsa.ora_fine_effettiva ? roma_rta_preventivo : undefined),
    incassoConfermabile: Boolean(roma_rta_preventivo && roma_rta_preventivo.totale > 0),
    metodo_pagamento,
  }));
  const { nome, cognome, numero_tessera, anno_tessera } = sessione;
  return Response.json({ corse, incassiDisponibili, autista: { nome, cognome, numero_tessera, anno_tessera } }, { headers: noStore });
}
