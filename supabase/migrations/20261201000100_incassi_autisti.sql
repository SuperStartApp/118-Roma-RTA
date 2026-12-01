BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.roma_rta_incassi (
  prenotazione_id uuid PRIMARY KEY REFERENCES public.prenotazioni(id),
  supplemento numeric(12,2) NOT NULL CHECK (supplemento BETWEEN 0 AND 9999999999.99),
  totale numeric(12,2) NOT NULL CHECK (totale BETWEEN supplemento AND 9999999999.99 AND totale > 0),
  metodo text NOT NULL CHECK (btrim(metodo) <> ''),
  autista_id uuid REFERENCES public.autisti(id),
  operatore_id uuid,
  incassato_il timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((autista_id IS NULL) <> (operatore_id IS NULL))
);
ALTER TABLE public.roma_rta_incassi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.roma_rta_incassi FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.roma_rta_incassi TO authenticated, service_role;
CREATE POLICY roma_rta_leggi_incassi ON public.roma_rta_incassi FOR SELECT TO authenticated
  USING ((SELECT roma_rta_private.operatore_abilitato()));

CREATE FUNCTION roma_rta_private.supplemento_incasso(p public.prenotazioni) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN p.ore_incluse > 0 AND p.ore_incluse::text NOT IN ('NaN', 'Infinity')
      AND p.costo_ora_supplementare > 0 AND p.costo_ora_supplementare::text NOT IN ('NaN', 'Infinity')
      AND extract(epoch FROM (p.ora_fine_effettiva - p.ora_inizio_effettiva))::numeric - p.ore_incluse::numeric * 3600 > 900
    THEN ceil((extract(epoch FROM (p.ora_fine_effettiva - p.ora_inizio_effettiva))::numeric - p.ore_incluse::numeric * 3600) / 3600)
      * round(p.costo_ora_supplementare::numeric, 2)
    ELSE 0::numeric
  END
$$;

CREATE FUNCTION public.roma_rta_preventivo(p public.prenotazioni) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p.ora_inizio_effettiva IS NOT NULL AND p.ora_fine_effettiva >= p.ora_inizio_effettiva
    AND isfinite(p.ora_inizio_effettiva) AND isfinite(p.ora_fine_effettiva)
    AND p.annullata_il IS NULL AND p.costo >= 0 AND p.costo::text NOT IN ('NaN', 'Infinity')
    THEN jsonb_build_object('supplemento', extra, 'totale', round(p.costo::numeric, 2) + extra)
    ELSE NULL END
  FROM (SELECT roma_rta_private.supplemento_incasso(p) AS extra) AS calcolo
$$;

CREATE FUNCTION roma_rta_private.registra_incasso(p_id uuid, p_autista uuid, p_operatore uuid, p_metodo text, p_atteso numeric)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.prenotazioni;
  supplemento numeric;
  totale numeric;
BEGIN
  SELECT * INTO r FROM public.prenotazioni WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'non_disponibile'; END IF;
  IF p_autista IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.roma_rta_prenotazioni_autisti aa JOIN public.autisti a ON a.id = aa.autista_id
    WHERE aa.prenotazione_id = p_id AND aa.autista_id = p_autista AND a.attivo IS TRUE
    FOR SHARE OF a
  ) THEN RETURN 'non_disponibile'; END IF;
  IF r.annullata_il IS NOT NULL OR r.rimborso_effettuato_il IS NOT NULL THEN RETURN 'non_disponibile'; END IF;
  IF EXISTS (SELECT 1 FROM public.roma_rta_ricevute WHERE prenotazione_id = p_id) THEN RETURN 'ricevuta_emessa'; END IF;
  IF r.pagato IS TRUE OR EXISTS (SELECT 1 FROM public.roma_rta_incassi WHERE prenotazione_id = p_id)
    THEN RETURN 'gia_incassato'; END IF;
  IF r.ora_inizio_effettiva IS NULL OR r.ora_fine_effettiva IS NULL OR r.ora_fine_effettiva < r.ora_inizio_effettiva
    OR NOT isfinite(r.ora_inizio_effettiva) OR NOT isfinite(r.ora_fine_effettiva)
    OR r.costo IS NULL OR r.costo < 0 OR r.costo::text IN ('NaN', 'Infinity')
    THEN RETURN 'non_disponibile'; END IF;
  IF p_metodo IS NULL OR p_metodo NOT IN ('Contanti', 'Bancomat', 'Carta', 'Bonifico istantaneo')
    THEN RETURN 'metodo_non_valido'; END IF;
  supplemento := roma_rta_private.supplemento_incasso(r);
  totale := round(r.costo::numeric, 2) + supplemento;
  IF totale <= 0 OR totale > 9999999999.99 THEN RETURN 'non_disponibile'; END IF;
  IF p_atteso IS DISTINCT FROM totale THEN RETURN 'importo_cambiato'; END IF;
  INSERT INTO public.roma_rta_incassi(prenotazione_id, supplemento, totale, metodo, autista_id, operatore_id)
    VALUES (p_id, supplemento, totale, p_metodo, p_autista, p_operatore);
  UPDATE public.prenotazioni SET pagato = true WHERE id = p_id;
  RETURN 'registrato';
END;
$$;

CREATE FUNCTION public.roma_rta_incassa_autista(p_id uuid, p_autista uuid, p_metodo text, p_atteso numeric)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_autista IS NOT NULL
    THEN roma_rta_private.registra_incasso(p_id, p_autista, NULL, p_metodo, p_atteso)
    ELSE 'non_disponibile' END
$$;

CREATE FUNCTION public.roma_rta_incassa_centrale(p_id uuid, p_metodo text, p_atteso numeric)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF roma_rta_private.operatore_abilitato() IS NOT TRUE OR auth.uid() IS NULL
    THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  RETURN roma_rta_private.registra_incasso(p_id, NULL, auth.uid(), p_metodo, p_atteso);
END;
$$;

-- Protegge anche le richieste della versione pubblicata durante la transizione.
CREATE FUNCTION roma_rta_private.proteggi_incasso() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.costo IS DISTINCT FROM OLD.costo AND (
    EXISTS (SELECT 1 FROM public.roma_rta_incassi WHERE prenotazione_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.roma_rta_ricevute WHERE prenotazione_id = OLD.id)
  ) THEN RAISE EXCEPTION 'Importo concordato protetto da incasso o ricevuta' USING ERRCODE = '23514'; END IF;
  IF OLD.pagato IS TRUE AND NEW.pagato IS DISTINCT FROM TRUE AND (
    OLD.ora_fine_effettiva IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.roma_rta_incassi WHERE prenotazione_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.roma_rta_ricevute WHERE prenotazione_id = OLD.id)
  ) THEN RAISE EXCEPTION 'Incasso concluso o documentato: storno non consentito' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER roma_rta_proteggi_incasso BEFORE UPDATE OF pagato, costo ON public.prenotazioni
  FOR EACH ROW EXECUTE FUNCTION roma_rta_private.proteggi_incasso();

REVOKE ALL ON FUNCTION roma_rta_private.supplemento_incasso(public.prenotazioni),
  roma_rta_private.registra_incasso(uuid,uuid,uuid,text,numeric), roma_rta_private.proteggi_incasso(),
  public.roma_rta_incassa_autista(uuid,uuid,text,numeric), public.roma_rta_incassa_centrale(uuid,text,numeric),
  public.roma_rta_preventivo(public.prenotazioni)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.roma_rta_incassa_autista(uuid,uuid,text,numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.roma_rta_incassa_centrale(uuid,text,numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.roma_rta_preventivo(public.prenotazioni) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.roma_rta_emetti_ricevuta(
  p_id uuid, p_intestatario text, p_cf text, p_indirizzo text, p_causale text,
  p_importo numeric, p_metodo text, p_data_servizio date, p_serie text, p_dettagli jsonb, p_emittente jsonb
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c roma_rta_private.ricevute_config;
  r public.prenotazioni;
  istante timestamptz;
  a integer;
  n integer;
  ricevuta_id uuid;
  incasso public.roma_rta_incassi;
  totale numeric;
  metodo text;
BEGIN
  IF roma_rta_private.operatore_abilitato() IS NOT TRUE THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.prenotazioni WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Prenotazione non disponibile'; END IF;
  SELECT id INTO ricevuta_id FROM public.roma_rta_ricevute WHERE prenotazione_id = p_id;
  IF FOUND THEN RETURN ricevuta_id; END IF;
  SELECT * INTO incasso FROM public.roma_rta_incassi WHERE prenotazione_id = p_id;
  totale := coalesce(incasso.totale, r.costo::numeric);
  metodo := coalesce(incasso.metodo, r.metodo_pagamento::text);
  SELECT * INTO STRICT c FROM roma_rta_private.ricevute_config FOR SHARE;
  IF NOT c.emissione_attiva THEN RAISE EXCEPTION 'Emissione definitiva disabilitata'; END IF;
  IF r.pagato IS NOT TRUE OR totale IS NULL OR totale <= 0 OR totale::text IN ('NaN', 'Infinity') OR r.annullata_il IS NOT NULL OR r.rimborso_effettuato_il IS NOT NULL THEN
    RAISE EXCEPTION 'Incasso non emettibile';
  END IF;
  IF (totale, metodo, r.data_appuntamento::date, c.serie)
     IS DISTINCT FROM (p_importo, p_metodo, p_data_servizio, p_serie) OR c.emittente IS DISTINCT FROM p_emittente THEN
    RAISE EXCEPTION 'Dati della ricevuta cambiati dopo l''anteprima';
  END IF;
  IF coalesce(length(btrim(p_intestatario)), 0) NOT BETWEEN 1 AND 180 OR coalesce(length(btrim(p_causale)), 0) NOT BETWEEN 1 AND 350
    OR coalesce(length(p_cf), 0) > 24 OR coalesce(length(p_indirizzo), 0) > 220 THEN
    RAISE EXCEPTION 'Dati ricevuta non validi';
  END IF;
  IF p_causale IS NULL OR p_causale NOT IN (
    'Manifestazione sociale', 'Trasporto infermi', 'Donazione', 'Assistenza domiciliare',
    'Trasporto dializzati - disabili', 'Altro'
  ) OR jsonb_typeof(p_dettagli) IS DISTINCT FROM 'object'
    OR length(coalesce(p_dettagli->>'luogo_nascita', '')) > 120
    OR length(coalesce(p_dettagli->>'citta', '')) > 120
    OR coalesce(p_dettagli->>'cap', '') !~ '^([0-9]{5})?$'
    OR length(coalesce(p_dettagli->>'descrizione', '')) > 350
    OR (p_causale = 'Altro' AND nullif(btrim(p_dettagli->>'descrizione'), '') IS NULL)
  THEN RAISE EXCEPTION 'Dati ricevuta non validi'; END IF;
  p_dettagli := jsonb_build_object(
    'data_nascita', nullif(p_dettagli->>'data_nascita', '')::date,
    'luogo_nascita', nullif(btrim(p_dettagli->>'luogo_nascita'), ''),
    'citta', nullif(btrim(p_dettagli->>'citta'), ''),
    'cap', nullif(p_dettagli->>'cap', ''),
    'descrizione', CASE WHEN p_causale = 'Altro' THEN btrim(p_dettagli->>'descrizione') END
  );
  istante := clock_timestamp();
  a := extract(year FROM istante AT TIME ZONE 'Europe/Rome');
  INSERT INTO roma_rta_private.ricevute_progressivi (serie, anno, prossimo)
    VALUES (c.serie, a, CASE WHEN a = 2026 THEN c.iniziale_2026 ELSE c.iniziale_annuale END)
    ON CONFLICT (serie, anno) DO NOTHING;
  SELECT prossimo INTO STRICT n FROM roma_rta_private.ricevute_progressivi
    WHERE serie = c.serie AND anno = a FOR UPDATE;
  WHILE EXISTS (SELECT 1 FROM public.roma_rta_ricevute WHERE serie = c.serie AND anno = a AND numero = n) LOOP
    n := n + 1;
  END LOOP;
  IF n > 99999 THEN RAISE EXCEPTION 'Numerazione ricevute esaurita'; END IF;
  INSERT INTO public.roma_rta_ricevute (
    prenotazione_id, serie, anno, numero, emessa_il, emessa_da, importo, metodo_pagamento,
    data_servizio, intestatario, codice_fiscale, indirizzo, causale, dettagli, emittente
  ) VALUES (
    p_id, c.serie, a, n, istante, auth.uid(), totale, metodo,
    r.data_appuntamento, btrim(p_intestatario), nullif(upper(btrim(p_cf)), ''), nullif(btrim(p_indirizzo), ''), btrim(p_causale),
    p_dettagli, c.emittente
  ) RETURNING id INTO ricevuta_id;
  UPDATE roma_rta_private.ricevute_progressivi SET prossimo = n + 1 WHERE serie = c.serie AND anno = a;
  RETURN ricevuta_id;
END;
$$;
NOTIFY pgrst, 'reload schema';
COMMIT;
