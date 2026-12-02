import { associazione as a } from "./associazione";
import { emailServizi, tipiEmail, type TipoEmail } from "./comunicazioni-email";

const escape = (value: string) => value.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const testi = {
  prenotazione: ["Prenotazione confermata", "La ringraziamo per aver scelto ROMA R.T.A. Le confermiamo la prenotazione. Qui trova il riepilogo del servizio e le condizioni concordate."],
  ricevuta: ["La sua ricevuta digitale", "Le mettiamo a disposizione la sua ricevuta ufficiale. Può consultarla tramite il pulsante di accesso protetto qui sotto."],
  tessera: ["La sua tessera associativa", "La ringraziamo per il suo sostegno a ROMA R.T.A. La sua tessera associativa è disponibile tramite il pulsante di accesso protetto qui sotto."],
} as const;

const linkFooter = (url: string, etichetta: string) =>
  `<a href="${escape(url)}" style="color:#fff1b8 !important;text-decoration:underline"><span style="color:#fff1b8">${escape(etichetta)}</span></a>`;

export function componiEmail(tipo: TipoEmail, righe: readonly (readonly [string, string])[], link?: string, prova = false) {
  const [titolo, intro] = testi[tipo];
  const subject = `${prova ? "[PROVA] " : ""}${a.denominazione} · ${tipiEmail[tipo]}`;
  const footer = [a.denominazioneCompleta, a.distaccamento, a.indirizzo,
    `Codice fiscale ${a.codiceFiscale}`, ...(a.partitaIva ? [`Partita IVA ${a.partitaIva}`] : []),
    ...a.iscrizioni];
  const telefoni = [a.telefono, a.cellulare];
  const email = [emailServizi, a.email];
  const scadenza = "Il collegamento è personale e dura fino a 7 giorni." +
    (tipo === "tessera" ? " La tessera resta accessibile entro la sua validità." : "");
  const testoIntro = prova ? "Messaggio di collaudo con dati dimostrativi." : intro;
  const azione = tipo === "ricevuta" ? "Apri la ricevuta" : "Apri la tessera";
  const text = [titolo, testoIntro, ...righe.map(([label, valore]) => `${label}: ${valore}`),
    ...(link ? [`${azione}: ${link}`, scadenza] : []), "", a.denominazione, ...footer,
    telefoni.join(" · "), email.join(" · ")].join("\n");
  const riepilogo = righe.map(([label, valore]) => `<tr><td style="padding:10px 12px;border-bottom:1px solid #dbe5ed;color:#475569">${escape(label)}</td><td style="padding:10px 12px;border-bottom:1px solid #dbe5ed;font-weight:bold">${escape(valore)}</td></tr>`).join("");
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;background:#edf2f7;font-family:Arial,sans-serif;color:#142b45">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:16px 8px">
<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff">
<tr><td style="padding:20px 24px;background:#102e51;color:#fff;border-bottom:4px solid #e6ba45">
<img src="${escape(a.urlGestionale + a.logoRta)}" width="64" alt="" style="vertical-align:middle;border:0;margin-right:12px"> <strong style="font-size:20px">${escape(a.denominazione)}</strong></td></tr>
<tr><td style="padding:24px;line-height:1.55"><h1 style="font-size:24px;line-height:1.2;margin:0 0 12px">${escape(titolo)}</h1>
<p>${escape(testoIntro)}</p><table width="100%" cellspacing="0" cellpadding="0" style="font-size:16px;line-height:1.5;background:#f1f5f9">${riepilogo}</table>
${link ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:24px"><tr>
<td align="center" bgcolor="#174d80" style="background:#174d80;border-radius:6px;mso-padding-alt:13px 20px">
<a href="${escape(link)}" style="display:inline-block;padding:13px 20px;mso-padding-alt:0;font-size:16px;line-height:22px;font-weight:bold;color:#ffffff !important;text-decoration:none"><span style="color:#ffffff">${azione}</span></a>
</td></tr></table><p style="font-size:15px;margin:12px 0 0">${escape(scadenza)}</p>` : ""}</td></tr>
<tr><td style="padding:18px 24px;background:#102e51;color:#fff;font-size:14px;line-height:1.65"><img src="${escape(a.urlGestionale + a.logoRta)}" width="36" alt="" style="display:block;border:0;margin-bottom:8px">${footer.map(escape).join("<br>")}
<br>${telefoni.map((telefono) => linkFooter("tel:" + telefono.replace(/\s/g, ""), telefono)).join(" · ")}
<br>${email.map((indirizzo) => linkFooter("mailto:" + indirizzo, indirizzo)).join(" · ")}</td></tr>
</table><!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  return { subject, html, text };
}
