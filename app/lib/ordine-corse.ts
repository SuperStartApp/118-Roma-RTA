type Corsa = {
  data_appuntamento: string;
  ora_appuntamento: string | null;
  ora_inizio_effettiva?: string | null;
  ora_fine_effettiva?: string | null;
  annullata_il?: string | null;
};

const roma = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short",
});

export function oraRoma(data = new Date()) {
  return roma.format(data);
}

function priorita(c: Corsa) {
  return c.annullata_il || c.ora_fine_effettiva ? 2 : c.ora_inizio_effettiva ? 0 : 1;
}

export function ordinaCorse<T extends Corsa>(lista: T[]) {
  return [...lista].sort((a, b) => priorita(a) - priorita(b) ||
    (priorita(a) === 2 ? -1 : 1) * (a.data_appuntamento.localeCompare(b.data_appuntamento) ||
      (a.ora_appuntamento || "99").localeCompare(b.ora_appuntamento || "99")));
}

export function gruppo(c: Corsa, adesso: string) {
  if (priorita(c) === 2) return "Storico";
  const oggi = adesso.slice(0, 10);
  if (!oggi) return "";
  const d = new Date(oggi);
  d.setUTCDate(d.getUTCDate() + 1);
  const data = c.data_appuntamento;
  const giorno = data === oggi ? "Oggi" : data === d.toISOString().slice(0, 10)
    ? "Domani" : data.split("-").reverse().join("/");
  if (c.ora_inizio_effettiva) return "In corso · " + giorno + (data < oggi ? " · Da chiudere" : "");
  return data + " " + (c.ora_appuntamento || "23:59").slice(0, 5) < adesso
    ? "Da verificare · " + giorno : giorno;
}
