const db = require("./db");

async function hentBruger(brugernavn) {
  const resultat = await db.query(
    `SELECT id, brugernavn, password_hash, rolle, patient_id
     FROM public.users
     WHERE brugernavn = $1`,
    [brugernavn]
  );

  return resultat.rows[0] ?? null;
}

module.exports = { hentBruger };