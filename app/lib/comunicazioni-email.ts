export const emailServizi = "servizi@romarta.it";

export const tipiEmail = {
  prenotazione: "Conferma prenotazione",
  ricevuta: "Ricevuta digitale",
  tessera: "Tessera associativa",
} as const;

export type TipoEmail = keyof typeof tipiEmail;
export type DestinatarioEmail = "paziente" | "alternativo" | "prova";
export type ConfigurazioneEmail = { modo: "sospeso" | "prova" | "reale"; automatici: boolean };

export function emailValida(valore: unknown): valore is string {
  return typeof valore === "string" && valore.length <= 254 &&
    /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(valore) &&
    valore.indexOf("@") <= 64;
}
