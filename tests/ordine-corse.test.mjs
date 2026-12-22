import test from "node:test";
import assert from "node:assert/strict";
import { gruppo, oraRoma, ordinaCorse } from "../app/lib/ordine-corse.ts";

test("Cambio giorno a Roma, ora legale e fine anno", () => {
  assert.equal(oraRoma(new Date("2026-06-30T22:15Z")), "2026-07-01 00:15");
  const ora = oraRoma(new Date("2026-12-30T23:15Z"));
  assert.equal(ora, "2026-12-31 00:15");
  assert.equal(gruppo({ data_appuntamento: "2027-01-01" }, ora), "Domani");
});

test("In corso, arretrate, programmate per orario e storico", () => {
  const oggi = { data_appuntamento: "2026-12-22", ora_appuntamento: "12:30" };
  const aperta = { ...oggi, data_appuntamento: "2026-12-21" };
  const iniziata = { ...oggi, ora_inizio_effettiva: "10:00" };
  const fine = { ...iniziata, ora_fine_effettiva: "11:30" };
  const prima = { ...oggi, ora_appuntamento: "10:20" };
  const elenco = ordinaCorse([fine, oggi, iniziata, aperta, prima]);
  assert.deepEqual(elenco, [iniziata, aperta, prima, oggi, fine]);
  assert.deepEqual(elenco.map(c => gruppo(c, "2026-12-22 11:45")),
    ["In corso · Oggi", "Da verificare · 21/12/2026", "Da verificare · Oggi", "Oggi", "Storico"]);
});
