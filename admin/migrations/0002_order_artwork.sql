-- Separate from order/status queries. No runtime roles are granted here:
-- upload/download authorization and limits must be wired and tested first.
CREATE TABLE pressroom.order_artwork (
  order_id uuid NOT NULL,
  artwork_id uuid NOT NULL,
  original_name text NOT NULL CHECK (char_length(original_name) BETWEEN 1 AND 240),
  mime text NOT NULL CHECK (mime IN ('image/png','image/jpeg')),
  encoding text NOT NULL CHECK (encoding IN ('identity','gzip')),
  original_bytes integer NOT NULL CHECK (original_bytes BETWEEN 1 AND 10485760),
  body bytea NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 10485760),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_artwork_transport_size CHECK (
    (encoding = 'identity' AND octet_length(body) = original_bytes) OR
    (encoding = 'gzip' AND octet_length(body) < original_bytes)
  ),
  PRIMARY KEY (order_id, artwork_id)
);
REVOKE ALL ON TABLE pressroom.order_artwork FROM PUBLIC;
