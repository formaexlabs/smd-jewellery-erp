-- Three duration options in ONE full-access jewellery ERP licence.
-- Additive to the already-deployed erp_control schema.
-- Data rows and cloud business inventory tables are NOT altered.
BEGIN;

ALTER TABLE erp_control.licenses
    ADD COLUMN subscription_term text NOT NULL DEFAULT '12_MONTHS'
        CHECK (subscription_term IN ('6_MONTHS','12_MONTHS','PERMANENT'));
ALTER TABLE erp_control.licenses ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE erp_control.licenses ADD CONSTRAINT licenses_term_expiry_consistent
    CHECK (
        (subscription_term = 'PERMANENT' AND expires_at IS NULL)
        OR (subscription_term <> 'PERMANENT' AND expires_at IS NOT NULL)
    );

-- Legacy administrative receipts must also reject NaN, even if NULL amounts
-- remain permitted. PostgreSQL compares numeric NaN as greater than numbers.
ALTER TABLE erp_control.cash_renewals
    ADD CONSTRAINT legacy_cash_amount_finite
    CHECK (cash_amount_inr IS NULL OR
           (cash_amount_inr > 0 AND cash_amount_inr <> 'NaN'::numeric));

CREATE TABLE erp_control.subscription_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    jeweller_id uuid NOT NULL REFERENCES erp_control.jewellers(id) ON DELETE RESTRICT,
    receipt_reference text NOT NULL UNIQUE
        CHECK (length(btrim(receipt_reference)) BETWEEN 1 AND 100),
    selected_term text NOT NULL
        CHECK (selected_term IN ('6_MONTHS','12_MONTHS','PERMANENT')),
    prior_term text NOT NULL
        CHECK (prior_term IN ('6_MONTHS','12_MONTHS','PERMANENT')),
    prior_status text NOT NULL
        CHECK (prior_status IN ('PENDING','ACTIVE','SUSPENDED')),
    prior_expiry timestamptz,
    new_expiry timestamptz,
    amount_inr numeric(14,2)
        CHECK (amount_inr IS NULL OR
               (amount_inr > 0 AND amount_inr <> 'NaN'::numeric)),
    note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT subscription_events_term_consistency CHECK (
        (selected_term = 'PERMANENT' AND new_expiry IS NULL)
        OR (selected_term <> 'PERMANENT' AND new_expiry IS NOT NULL)
    )
);

CREATE TRIGGER subscription_events_immutable
BEFORE UPDATE OR DELETE ON erp_control.subscription_events
FOR EACH ROW EXECUTE FUNCTION erp_control.reject_renewal_history_rewrite();

CREATE OR REPLACE FUNCTION erp_control.admin_apply_subscription(
    p_email text,
    p_term text,
    p_receipt_reference text,
    p_cash_amount_inr numeric DEFAULT NULL,
    p_note text DEFAULT ''
)
RETURNS TABLE (
    jeweller_id uuid,
    selected_term text,
    previous_expiry timestamptz,
    renewed_until timestamptz
)
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
SET TimeZone = 'UTC' AS $$
DECLARE
    v_id uuid;
    v_prior_term text;
    v_prior_status text;
    v_prior_expiry timestamptz;
    v_term text := upper(btrim(p_term));
    v_receipt text := btrim(p_receipt_reference);
    v_new_expiry timestamptz;
BEGIN
    IF p_email IS NULL OR btrim(p_email) = '' THEN
        RAISE EXCEPTION 'Approved email is required';
    END IF;
    IF v_term IS NULL OR v_term NOT IN ('6_MONTHS','12_MONTHS','PERMANENT') THEN
        RAISE EXCEPTION 'Choose 6_MONTHS, 12_MONTHS, or PERMANENT';
    END IF;
    IF v_receipt IS NULL OR length(v_receipt) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Unique cash receipt reference is required';
    END IF;
    IF p_cash_amount_inr IS NOT NULL AND
       (p_cash_amount_inr <= 0 OR p_cash_amount_inr = 'NaN'::numeric) THEN
        RAISE EXCEPTION 'Cash amount must be a positive finite number';
    END IF;
    IF p_note IS NULL OR length(p_note) > 500 THEN
        RAISE EXCEPTION 'Note length must be 0-500 characters';
    END IF;

    SELECT j.id, l.subscription_term, l.status, l.expires_at
    INTO v_id, v_prior_term, v_prior_status, v_prior_expiry
    FROM erp_control.jewellers AS j
    JOIN erp_control.licenses AS l ON l.jeweller_id = j.id
    WHERE j.approved_email = lower(btrim(p_email))
      AND l.status <> 'SUSPENDED'
    FOR UPDATE OF l;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Email not whitelisted or licence suspended';
    END IF;

    IF v_prior_term = 'PERMANENT' AND v_prior_status = 'ACTIVE'
       AND v_term <> 'PERMANENT' THEN
        RAISE EXCEPTION 'Cannot silently downgrade permanent access';
    END IF;
    IF EXISTS (
        SELECT 1 FROM erp_control.cash_renewals
        WHERE receipt_reference = v_receipt
    ) THEN
        RAISE EXCEPTION 'Cash receipt reference already used';
    END IF;

    IF v_term = 'PERMANENT' THEN
        v_new_expiry := NULL;
    ELSE
        v_new_expiry := greatest(coalesce(v_prior_expiry, now()), now())
            + CASE v_term WHEN '6_MONTHS' THEN interval '6 months'
                          ELSE interval '12 months' END;
    END IF;

    -- New subscriptions and all extensions are recorded once, atomically.
    INSERT INTO erp_control.subscription_events (
        jeweller_id, receipt_reference, selected_term,
        prior_term, prior_status, prior_expiry, new_expiry,
        amount_inr, note
    ) VALUES (
        v_id, v_receipt, v_term, v_prior_term,
        v_prior_status, v_prior_expiry, v_new_expiry,
        p_cash_amount_inr, p_note
    );

    UPDATE erp_control.licenses
    SET subscription_term = v_term, expires_at = v_new_expiry,
        status = 'ACTIVE', last_renewed_at = now(), updated_at = now()
    WHERE erp_control.licenses.jeweller_id = v_id;

    RETURN QUERY SELECT v_id, v_term, v_prior_expiry, v_new_expiry;
END;
$$;

-- Preserve the old function signature for historic integrations, but route
-- future annual changes through the single event ledger with UTC arithmetic.
CREATE OR REPLACE FUNCTION erp_control.admin_renew_one_year(
    p_email text,
    p_receipt_reference text,
    p_cash_amount_inr numeric DEFAULT NULL,
    p_note text DEFAULT ''
)
RETURNS TABLE (
    jeweller_id uuid,
    previous_expiry timestamptz,
    renewed_until timestamptz
)
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
SET TimeZone = 'UTC' AS $$
BEGIN
    RETURN QUERY
    SELECT r.jeweller_id, r.previous_expiry, r.renewed_until
    FROM erp_control.admin_apply_subscription(
        p_email, '12_MONTHS', p_receipt_reference, p_cash_amount_inr, p_note
    ) AS r;
END;
$$;

ALTER TABLE erp_control.subscription_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE erp_control.subscription_events
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION erp_control.admin_apply_subscription(text,text,text,numeric,text)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION erp_control.admin_renew_one_year(text,text,numeric,text)
    FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
