-- Archives are stored in private R2 after payment; Neon holds only references.
-- No runtime roles are granted here. Wire and verify order ownership and
-- one-time paid upload intent before applying or granting database access.
CREATE TABLE pressroom.order_artwork (
  order_id uuid NOT NULL,
  artwork_id uuid NOT NULL,
  archive_key text NOT NULL UNIQUE CHECK (char_length(archive_key) BETWEEN 1 AND 240),
  archive_bytes integer NOT NULL CHECK (archive_bytes BETWEEN 1 AND 10485760),
  original_bytes integer NOT NULL CHECK (original_bytes BETWEEN 1 AND 10485760),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, artwork_id)
);
REVOKE ALL ON TABLE pressroom.order_artwork FROM PUBLIC;
