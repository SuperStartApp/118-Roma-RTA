BEGIN;

ALTER TABLE public.pazienti ADD COLUMN email text
  CHECK (email IS NULL OR (length(email) <= 254 AND email ~ '^[!-~]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' AND length(email) - length(replace(email, '@', '')) = 1));
ALTER TABLE public.prenotazioni ADD COLUMN email_alternativa text
  CHECK (email_alternativa IS NULL OR (length(email_alternativa) <= 254 AND email_alternativa ~ '^[!-~]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' AND length(email_alternativa) - length(replace(email_alternativa, '@', '')) = 1));

GRANT UPDATE (email_alternativa) ON public.prenotazioni TO authenticated;

CREATE FUNCTION public.roma_rta_crea_prenotazione_email(p_id uuid, p_dati jsonb, p_autisti uuid[], p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF public.roma_rta_operatore_abilitato() IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.prenotazioni WHERE id = p_id) THEN RETURN p_id; END IF;
  PERFORM public.roma_rta_crea_prenotazione(p_id, p_dati, p_autisti);
  UPDATE public.prenotazioni SET email_alternativa = p_email WHERE id = p_id;
  RETURN p_id;
END $$;
REVOKE ALL ON FUNCTION public.roma_rta_crea_prenotazione_email(uuid,jsonb,uuid[],text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.roma_rta_crea_prenotazione_email(uuid,jsonb,uuid[],text) TO authenticated;

CREATE FUNCTION public.roma_rta_salva_recapiti_email(p_id uuid, p_paziente text, p_alternativa text,
  p_paziente_precedente text, p_alternativa_precedente text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE r public.prenotazioni;
BEGIN
  IF public.roma_rta_operatore_abilitato() IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.prenotazioni WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR r.email_alternativa IS DISTINCT FROM p_alternativa_precedente THEN RETURN false; END IF;
  IF p_paziente IS DISTINCT FROM p_paziente_precedente THEN
    UPDATE public.pazienti SET email = p_paziente WHERE id = r.paziente_id
      AND email IS NOT DISTINCT FROM p_paziente_precedente;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  IF p_alternativa IS DISTINCT FROM p_alternativa_precedente THEN
    UPDATE public.prenotazioni SET email_alternativa = p_alternativa WHERE id = p_id;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.roma_rta_salva_recapiti_email(uuid,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.roma_rta_salva_recapiti_email(uuid,text,text,text,text) TO authenticated;

CREATE TABLE public.roma_rta_comunicazioni_email (
  id uuid PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN ('prenotazione','ricevuta','tessera')),
  riferimento uuid NOT NULL,
  versione text NOT NULL DEFAULT '',
  automatico boolean NOT NULL,
  prova boolean NOT NULL,
  destinatario text NOT NULL,
  operatore uuid NOT NULL,
  creato_il timestamptz NOT NULL DEFAULT now(),
  esito text NOT NULL DEFAULT 'in_corso' CHECK (esito IN ('in_corso','accettata','consegnata','ritardata','respinta','errore','incerto')),
  errore text,
  resend_id uuid UNIQUE,
  evento_il timestamptz,
  token_hash text UNIQUE,
  scade_il timestamptz,
  revocato_il timestamptz,
  CHECK ((token_hash IS NULL AND scade_il IS NULL) OR
    (token_hash IS NOT NULL AND token_hash ~ '^[0-9a-f]{64}$' AND scade_il IS NOT NULL
      AND tipo IN ('ricevuta','tessera') AND NOT prova))
);
CREATE UNIQUE INDEX roma_rta_email_auto_unica
  ON public.roma_rta_comunicazioni_email(tipo, riferimento, versione, prova) WHERE automatico;
CREATE INDEX roma_rta_email_storico
  ON public.roma_rta_comunicazioni_email(tipo, riferimento, creato_il DESC);
ALTER TABLE public.roma_rta_comunicazioni_email ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.roma_rta_comunicazioni_email FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.roma_rta_comunicazioni_email TO service_role;

CREATE FUNCTION public.roma_rta_leggi_ricevuta_email(p_hash text)
RETURNS SETOF public.roma_rta_ricevute LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.* FROM public.roma_rta_comunicazioni_email c
  JOIN public.roma_rta_ricevute r ON r.id = c.riferimento
  WHERE c.tipo = 'ricevuta' AND c.token_hash = p_hash AND c.revocato_il IS NULL
    AND c.scade_il > statement_timestamp();
$$;

CREATE FUNCTION public.roma_rta_leggi_tessera_email(p_hash text)
RETURNS TABLE(nome text, cognome text, numero text, anno integer, emissione date, scadenza date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.nome::text, p.cognome::text, p.numero_tessera::text, p.anno_tessera,
         p.data_tesseramento::date, make_date(p.anno_tessera,12,31)
  FROM public.roma_rta_comunicazioni_email c JOIN public.pazienti p ON p.id = c.riferimento
  WHERE c.tipo = 'tessera' AND c.token_hash = p_hash AND c.revocato_il IS NULL
    AND c.scade_il > statement_timestamp()
    AND c.versione = concat(p.anno_tessera, '/', p.numero_tessera)
    AND p.anno_tessera >= extract(year from timezone('Europe/Rome', statement_timestamp()));
$$;

REVOKE ALL ON FUNCTION public.roma_rta_leggi_ricevuta_email(text), public.roma_rta_leggi_tessera_email(text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.roma_rta_leggi_ricevuta_email(text), public.roma_rta_leggi_tessera_email(text)
  TO service_role;
COMMIT;
