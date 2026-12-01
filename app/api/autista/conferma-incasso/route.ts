import { noStore, origineValida, sessioneAutista } from "@/app/lib/autista-sessione";
import { messaggioIncasso, metodoIncassoValido } from "@/app/lib/incassi";
import { createSupabaseServerClient } from "@/app/lib/supabase-server";

export async function POST(req: Request) {
  if (!origineValida(req)) return Response.json({ errore: "Origine non valida" }, { status: 403, headers: noStore });
  const sessione = await sessioneAutista();
  if (!sessione) return Response.json({ errore: "Non autorizzato" }, { status: 401, headers: noStore });

  const body = await req.json().catch(() => null);
  const id = body?.id;
  const metodo = body?.metodo;
  const totale = body?.totaleAtteso;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
    || !metodoIncassoValido(metodo) || typeof totale !== "number" || !Number.isFinite(totale) || totale <= 0 || totale > 9999999999.99) {
    return Response.json({ errore: "Dati di conferma non validi" }, { status: 400, headers: noStore });
  }

  const db = createSupabaseServerClient();
  if (!db) return Response.json({ errore: "Incasso temporaneamente non disponibile" }, { status: 503, headers: noStore });
  const { data, error } = await db.rpc("roma_rta_incassa_autista", {
    p_id: id, p_autista: sessione.autista_id, p_metodo: metodo, p_atteso: totale,
  });
  if (error) return Response.json({ errore: "Incasso temporaneamente non disponibile" }, { status: 503, headers: noStore });
  if (data !== "registrato") return Response.json({ errore: messaggioIncasso(data) }, { status: 409, headers: noStore });
  return Response.json({ ok: true }, { headers: noStore });
}
