
require("dotenv").config();
const { hentPatienter } = require("./repositories/patients");
const { gemMaaling, hentMaalinger } = require("./repositories/maalinger");
const express = require("express");
const session = require("express-session");
const pgSession = require("connect-pg-simple")(session);
const db = require("./repositories/db");
const bcrypt = require("bcryptjs");
const { hentBruger } = require("./repositories/users");

const app = express();

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

app.use(express.json());
// SESSION
app.use(session({
  store: new pgSession({
    pool: db,
    tableName: "session",
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: false,
    sameSite: "lax",
    maxAge: 1000 * 60 * 60
  }
}));

// ADGANGSKONTROL TIL HTML-SIDER

app.use((req, res, next) => {
  const patientSider = [
    "/2-registrering-af-hjemmemaaling.html",
    "/3-patientens-maaleoversigt.html"
  ];

  const personaleSider = [
    "/4-sundhedspersonalets-patientoversigt.html",
    "/5-patientdetaljer.html"
  ];

  let sti;

try {
  sti = require("path").posix.normalize(
    decodeURIComponent(req.path).replace(/\\/g, "/")
  ).toLowerCase();
} catch {
  return res.status(400).send("Ugyldig URL");
}
  const bruger = req.session.bruger;

  if (patientSider.includes(sti)) {
    if (!bruger || bruger.rolle !== "patient") {
      return res.redirect("/");
    }
  }

  if (personaleSider.includes(sti)) {
    if (!bruger || bruger.rolle !== "personale") {
      return res.redirect("/");
    }
  }

  next();
});

app.use(express.static(require("path").join(__dirname, "public")));




// LOGIN

app.post("/api/login", async (req, res) => {
  const { brugernavn, password } = req.body ?? {};

  if (
    typeof brugernavn !== "string" ||
    typeof password !== "string" ||
    !brugernavn.trim() ||
    !password
  ) {
    return res.status(400).json({
      error: "Indtast brugernavn og adgangskode"
    });
  }

  try {
    const bruger = await hentBruger(
      brugernavn.trim().toLowerCase()
    );

    if (
      !bruger ||
      !(await bcrypt.compare(password, bruger.password_hash))
    ) {
      return res.status(401).json({
        error: "Forkert brugernavn eller adgangskode"
      });
    }

    req.session.regenerate((fejl) => {
      if (fejl) {
        return res.status(500).json({
          error: "Session kunne ikke oprettes"
        });
      }

      req.session.bruger = {
        id: bruger.id,
        brugernavn: bruger.brugernavn,
        rolle: bruger.rolle,
        patient_id: bruger.patient_id
      };

      req.session.save((fejl) => {
        if (fejl) {
          return res.status(500).json({
            error: "Session kunne ikke gemmes"
          });
        }

        res.status(200).json({
          besked: "Login gennemført",
          brugernavn: bruger.brugernavn,
          rolle: bruger.rolle,
          patient_id: bruger.patient_id
        });
      });
    });

  } catch (fejl) {
    console.error("Fejl ved login:", fejl.message);

    return res.status(500).json({
      error: "Der opstod en fejl ved login"
    });
  }
});
// LOGOUT

app.post("/api/logout", (req, res) => {
  req.session.destroy((fejl) => {
    if (fejl) {
      return res.status(500).json({
        error: "Logout mislykkedes"
      });
    }

    res.clearCookie("connect.sid");

    res.json({
      besked: "Du er nu logget ud"
    });
  });
});
// ADGANGSKONTROL

function kraevLogin(req, res, next) {
  if (!req.session.bruger) {
    return res.status(401).json({
      error: "Du skal være logget ind"
    });
  }

  next();
}
// LOGINSTATUS

app.get("/api/me", kraevLogin, (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  res.status(200).json({
    id: req.session.bruger.id,
    brugernavn: req.session.bruger.brugernavn,
    rolle: req.session.bruger.rolle,
    patient_id: req.session.bruger.patient_id
  });
});


function kraevPersonale(req, res, next) {
  if (req.session.bruger?.rolle !== "personale") {
    return res.status(403).json({
      error: "Du har ikke adgang"
    });
  }

  next();
}
// HENT PATIENTER

app.get("/api/patients", kraevLogin, kraevPersonale, async (req, res) => {
  try {
    const patienter = await hentPatienter();
    res.json(patienter);
  } catch (fejl) {
    console.error("Databasefejl:", fejl.message);
    res.status(500).json({ error: "Patientlisten kunne ikke hentes" });
  }
});


// GEM MÅLINGER

app.post("/api/maalinger", kraevLogin, async (req, res) => {
  const maaling = req.body ?? {};
  const { patient_id, dato, systolisk, diastolisk, puls } = maaling;
  const heltal = [patient_id, systolisk, diastolisk, puls];
    if (
    req.session.bruger.rolle !== "patient" ||
    req.session.bruger.patient_id !== patient_id
  ) {
    return res.status(403).json({
      error: "Du må kun registrere dine egne målinger"
    });
  }

  if (
    !heltal.every((tal) => Number.isInteger(tal) && tal > 0) ||
    typeof dato !== "string" ||
    !dato.trim()
  ) {
    return res.status(400).json({
      error: "Udfyld patient-ID, dato, blodtryk og puls",
    });
  }
  if (!["god", "okay", "daarlig"].includes(maaling.tilstand)) {
    return res.status(400).json({
      error: "Vælg en gyldig tilstand: God, Okay eller Dårlig",
    });
  }

  try {
    const gemtMaaling = await gemMaaling(maaling);
    res.status(201).json(gemtMaaling);
  } catch (fejl) {
    if (fejl.code === "23503") {
      return res.status(400).json({ error: "Patienten findes ikke" });
    }

    if (["22007", "22008", "22003"].includes(fejl.code)) {
      return res.status(400).json({ error: "Dato eller talværdi er ugyldig" });
    }

    res.status(500).json({ error: "Målingen kunne ikke gemmes" });
  }
});


// HENT PATIENTENS MÅLINGER

app.get("/api/patients/:patientId/maalinger", kraevLogin, async (req, res) => {
  const patientId = Number(req.params.patientId);
    if (
    req.session.bruger.rolle !== "personale" &&
    (
      req.session.bruger.rolle !== "patient" ||
      req.session.bruger.patient_id !== patientId
    )
  ) {
    return res.status(403).json({
      error: "Du har ikke adgang til denne patients målinger"
    });
  }

  if (!Number.isInteger(patientId) || patientId < 1 || patientId > 2147483647) {
    return res.status(400).json({ error: "Patient-ID er ugyldigt" });
  }

  try {
    const maalinger = await hentMaalinger(patientId);
    res.json(maalinger);
  } catch {
    res.status(500).json({ error: "Målingerne kunne ikke hentes" });
  }
});


// HÅNDTERING AF UKENDTE ENDPOINTS

app.use((req, res) => {
  res.status(404).json({ error: "not found" });
});


// START SERVEREN

if (require.main === module) {
  const port = process.env.PORT || 3000;

  app.listen(port, () => {
    console.log(`Serveren kører på http://localhost:${port}`);
  });
}

module.exports = app;
