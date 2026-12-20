-- Esquema para embeddings faciales sin conservar las fotos originales.
-- Ejecutar después de eliminar manualmente las tablas del esquema anterior.

BEGIN;

CREATE TABLE personas (
    dni VARCHAR(8) PRIMARY KEY CHECK (dni ~ '^[0-9]{8}$'),
    nombre TEXT NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE muestras_faciales (
    id BIGSERIAL PRIMARY KEY,
    persona_dni VARCHAR(8) NOT NULL REFERENCES personas(dni) ON DELETE CASCADE,
    modelo TEXT NOT NULL,
    embedding BYTEA NOT NULL CHECK (octet_length(embedding) = 512),
    sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    hash_perceptual TEXT NOT NULL CHECK (hash_perceptual ~ '^[0-9a-f]{16}$'),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX muestras_faciales_persona_modelo_idx
    ON muestras_faciales (persona_dni, modelo);

CREATE UNIQUE INDEX muestras_faciales_sha256_uq
    ON muestras_faciales (sha256);

COMMIT;
