BEGIN;

DROP POLICY IF EXISTS customer_identity_access ON customer_identities;
CREATE POLICY customer_identity_access ON customer_identities
    USING (
        id = NULLIF(current_setting('app.customer_identity_id', true), '')::uuid
        OR current_setting('app.customer_auth', true) = 'true'
    )
    WITH CHECK (
        id = NULLIF(current_setting('app.customer_identity_id', true), '')::uuid
        OR current_setting('app.customer_auth', true) = 'true'
    );

COMMIT;
