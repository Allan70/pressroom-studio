-- Operational projection only. The commerce Worker still owns orders and payments.
CREATE SCHEMA pressroom;
REVOKE ALL ON SCHEMA pressroom FROM PUBLIC;
CREATE ROLE pressroom_print_runtime NOLOGIN;
GRANT USAGE ON SCHEMA pressroom TO pressroom_print_runtime;

CREATE TABLE pressroom.print_events (
  order_id uuid NOT NULL,
  stage smallint NOT NULL CHECK (stage BETWEEN 1 AND 6),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, stage)
);
CREATE TABLE pressroom.print_jobs (
  order_id uuid PRIMARY KEY,
  stage smallint NOT NULL CHECK (stage BETWEEN 1 AND 6),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Queue deliveries can be duplicated or out of order. Insert an immutable
-- receipt for each stage, then advance the job only if the stage is newer.
CREATE FUNCTION pressroom.project_print_event(p_order_id uuid, p_stage smallint)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  WITH incoming AS (
    INSERT INTO pressroom.print_events(order_id, stage)
    VALUES (p_order_id, p_stage)
    ON CONFLICT DO NOTHING RETURNING order_id, stage
  ), advanced AS (
    INSERT INTO pressroom.print_jobs AS job(order_id, stage)
    SELECT order_id, stage FROM incoming
    ON CONFLICT (order_id) DO UPDATE
      SET stage = EXCLUDED.stage, updated_at = now()
      WHERE EXCLUDED.stage > job.stage
    RETURNING order_id
  )
  SELECT EXISTS (SELECT 1 FROM advanced)
$function$;
REVOKE ALL ON FUNCTION pressroom.project_print_event(uuid, smallint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pressroom.project_print_event(uuid, smallint) TO pressroom_print_runtime;
