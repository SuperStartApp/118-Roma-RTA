type ValoreNumerico = number | string | null | undefined;

export interface TempiPrenotazione {
  ore_incluse?: ValoreNumerico;
  ora_inizio_effettiva?: string | null;
  ora_fine_effettiva?: string | null;
  annullata_il?: string | null;
}

export function valorePositivo(valore: ValoreNumerico) {
  const numero = Number(valore);
  return Number.isFinite(numero) && numero > 0;
}

export function tempiServizio(corsa: TempiPrenotazione, adesso: number | null) {
  const inclusi = valorePositivo(corsa.ore_incluse) ? Number(corsa.ore_incluse) * 3_600_000 : null;
  const inizio = corsa.ora_inizio_effettiva ? Date.parse(corsa.ora_inizio_effettiva) : NaN;
  const fine = corsa.ora_fine_effettiva ? Date.parse(corsa.ora_fine_effettiva) : adesso;
  const effettivi = Number.isFinite(inizio) && fine !== null && Number.isFinite(fine) && fine >= inizio
    ? fine - inizio
    : null;
  const extra = effettivi !== null && inclusi !== null ? Math.max(0, effettivi - inclusi) : null;
  return { inclusi, effettivi, extra };
}

export function formattaDurata(ms: number) {
  const minuti = Math.floor(ms / 60_000);
  return `${Math.floor(minuti / 60)} h ${minuti % 60} min`;
}
