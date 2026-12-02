import { createSupabaseServerClient } from "@/app/lib/supabase-server";
import { firmaResendValida } from "@/app/lib/firma-resend";
import { idPazienteValido } from "@/app/lib/id-paziente";

const stati = {
  "email.delivered": "consegnata",
  "email.delivery_delayed": "ritardata",
  "email.bounced": "respinta",
  "email.failed": "respinta",
  "email.suppressed": "respinta",
} as const;

export async function POST(request: Request) {
  const rispondi = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  const segreto = process.env.RESEND_WEBHOOK_SECRET;
  if (!segreto) return rispondi(503);
  if (Number(request.headers.get("content-length")) > 16_384) return rispondi(413);
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > 16_384 || !firmaResendValida(raw, request.headers, segreto)) return rispondi(400);
  let evento;
  try { evento = JSON.parse(raw); } catch { return rispondi(400); }
  if (!evento || !Object.hasOwn(stati, evento.type)) return rispondi(204);
  const riferimento = evento.data?.tags?.roma_rta_email;
  const resendId = evento.data?.email_id;
  if (!idPazienteValido(resendId) || !idPazienteValido(riferimento)) return rispondi(204);
  const data = Date.parse(evento.created_at);
  if (!Number.isFinite(data)) return rispondi(400);
  const orario = new Date(data).toISOString();
  const esito = stati[evento.type as keyof typeof stati];
  const admin = createSupabaseServerClient();
  if (!admin) return rispondi(503);
  try {
    const { error } = await admin.from("roma_rta_comunicazioni_email").update({
      resend_id: resendId, esito, evento_il: orario,
      errore: esito === "respinta" ? "Resend ha segnalato una mancata consegna." : null,
    }).eq("id", riferimento)
      .or(`resend_id.is.null,resend_id.eq.${resendId}`)
      .or(`evento_il.is.null,evento_il.lt.${orario}`)
      .not("esito", "in", esito === "ritardata" ? "(consegnata,respinta)" : "(respinta)");
    return rispondi(error ? 503 : 204);
  } catch {
    return rispondi(503);
  }
}
