-- Oprettelse af brugertabel til D3
-- Tabellen patients skal eksistere først.
-- Brugere og adgangskoder oprettes separat.

CREATE TABLE IF NOT EXISTS public.users (
    id SERIAL PRIMARY KEY,
    brugernavn VARCHAR NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    rolle VARCHAR NOT NULL,
    patient_id INTEGER REFERENCES public.patients(id),

    CONSTRAINT users_rolle_check
        CHECK (rolle IN ('patient', 'personale')),

    CONSTRAINT users_check
        CHECK (
            (rolle = 'patient' AND patient_id IS NOT NULL)
            OR
            (rolle = 'personale' AND patient_id IS NULL)
        )
);