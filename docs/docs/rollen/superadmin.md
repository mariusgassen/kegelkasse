---
id: superadmin
title: Betreiber
sidebar_label: Betreiber
---

# Rolle: Betreiber

Der **Betreiber** hat systemweiten Vollzugriff. Die Rolle (intern `superadmin`) ist für die Person gedacht, die diese Kegelkasse-Instanz betreibt — typischerweise die Person, die den Server administriert und die globale Roadmap moderiert.

:::info
Der erste Betreiber wird beim Serversetup angelegt. Weitere Betreiber (sowie vereinsübergreifende Rollen wie `IT-Admin` oder `Vereins-Admin`) können von einem Betreiber jederzeit in der App im [Betreiber-Bereich](#der-betreiber-bereich) unter **Rollen** ernannt werden — Vereins-Admins können sich selbst nicht zum Betreiber hochstufen.
:::

---

## Betreiber einrichten

Beim ersten Start wird automatisch ein Betreiber-Konto angelegt:

```bash
docker compose -f docker-compose.yml -f docker-compose.app.yml exec app python -m app.scripts.create_admin
```

Die Zugangsdaten werden über Umgebungsvariablen gesetzt:

```env
FIRST_SUPERADMIN_EMAIL=admin@example.com
FIRST_SUPERADMIN_PASSWORD=sicheres-passwort
```

---

## Der Betreiber-Bereich

Alles, was die ganze Installation betrifft, liegt getrennt von der Vereinsverwaltung: Tippe oben
rechts auf dein **Profilbild** und wähle im Auswahlmenü oben auf der Seite (dort, wo auch *Meine Saison*
und *Benachrichtigungen* stehen) den eigenen Punkt **Betreiber**. Dort gibt es die
Reiter **Vereine**, **Personen & Rollen** und **Backups**. Den Eintrag sehen nur Betreiber.

---

## Mehrere Vereine & alle Benutzer verwalten

Ein Betreiber kann mehrere Kegelvereine auf einer Instanz betreiben und alle Benutzerkonten vereinsübergreifend verwalten.

### Vereine einsehen & anlegen

1. Öffne das Profil und wähle im Menü oben **Betreiber**
2. Unter **Vereine** werden alle Vereine aufgelistet
3. Mit **+ Neuer Verein** legst du einen an; Umbenennen und Löschen liegen im ⋮-Menü. Der Verein, in
   dem du gerade arbeitest, lässt sich nicht löschen

### Zwischen Vereinen wechseln

1. **Betreiber → Vereine** → Klicke bei einem Verein auf **Wechseln**
2. Der Kontext wechselt zu diesem Verein
3. Alle weiteren Aktionen (Abende, Einstellungen) beziehen sich nun auf diesen Verein

### Personen und Rollen (alle Vereine)

Unter **Betreiber → Personen & Rollen** sieht der Betreiber sämtliche Benutzerkonten **und gespeicherten Gäste** aller Vereine, **nach Verein gruppiert** (Vereine alphabetisch). Gäste sind mit „Gast“ gekennzeichnet und zeigen ihre hinterlegte E-Mail-Adresse; wer keine Adresse hat, zeigt „Keine E-Mail“. Die Suche findet Personen, Gäste, Adressen und Vereine. Jedes Benutzerkonto zeigt seine Rollen als kleine Labels; **Mitglied** steht bei allen, die zu einem Verein gehören. Ein Tipp auf die Person öffnet ein Blatt, in dem der Betreiber die Rollen per Schalter zuweist oder entzieht:

- **Betreiber** (Voller Systemzugriff, Backups, globale Roadmap)
- **IT-Admin** (Technische Einstellungen & Integrationen)
- **Vereins-Admin**, **Kassenwart**, **Kassenprüfer**, **Vergnügungsausschuss**, **Zeugwart**

*(Schutzregel: Der letzte aktive Betreiber des Systems kann sich die Rolle nicht selbst entziehen.)*

---

## Alle Admin- & IT-Admin-Funktionen

Der Betreiber hat automatisch auch Zugriff auf alle [Vereins-Admin-, IT-Admin- und Kassenwart-Funktionen](/rollen/admin) sowie auf die Datenbank-Backups (pgBackRest) unter **Betreiber → Backups**: Dort startest du ein
Backup; **Löschen** liegt im ⋮-Menü der jeweiligen Zeile.

**Datenbank herunterladen** speichert den aktuellen Stand der ganzen Datenbank als `.dump`-Datei auf deinem Gerät,
egal wo die Backups liegen. Hochgeladene Bilder und Dokumente sind nicht enthalten.

:::warning Datei sicher aufbewahren
Die Datei ist nicht verschlüsselt und enthält alle Mitgliederdaten.
:::

So spielst du sie in eine neue, leere Datenbank ein, ohne die laufende anzufassen:

```bash
docker exec kegelkasse_db createdb -U kegelkasse kegelkasse_restore
docker exec -i kegelkasse_db pg_restore -U kegelkasse -d kegelkasse_restore --exit-on-error < kegelkasse-2026-12-22.dump
```

---

## Deployment & Server

Details zur Serverinstallation findest du in der [README](https://github.com/mariusgassen/kegelkasse) des Projekts.

### Umgebungsvariablen

| Variable | Beschreibung |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL-Verbindungsstring |
| `SECRET_KEY` | JWT-Signierschlüssel (zufällig, mind. 32 Byte, z. B. `openssl rand -hex 32`; ein kürzerer Schlüssel löst beim Start eine Warnung im Log aus) |
| `FIRST_SUPERADMIN_EMAIL` | E-Mail des ersten Betreibers |
| `FIRST_SUPERADMIN_PASSWORD` | Passwort des ersten Betreibers |

### Fehlerprotokollierung (Grafana Faro, optional)

Die App kann Fehler aus dem Browser (Abstürze, unbehandelte Fehler, `console.error`/`console.warn`) sowie Web Vitals an einen eigenen [Grafana Alloy](https://grafana.com/docs/alloy/latest/) melden. Ohne Konfiguration ist das abgeschaltet und die App lädt das Faro-SDK gar nicht erst.

| Variable | Beschreibung |
|----------|-------------|
| `FARO_COLLECTOR_URL` | Interne Adresse des Alloy-`faro.receiver`, z. B. `http://alloy:12347/collect`. Leer = aus |
| `FARO_API_KEY` | API-Key des Receivers (wird nur serverseitig als `x-api-key` mitgeschickt) |

Der Browser sendet an `/api/v1/telemetry/faro` der App selbst; der Server leitet an Alloy weiter (begrenzt auf 120 Anfragen pro Minute und IP, max. 512 KB je Anfrage). Alloy muss deshalb nur für den App-Container erreichbar sein, nicht öffentlich. Beispiel für die `config.alloy`:

```text
faro.receiver "kegelkasse" {
  server {
    listen_address = "0.0.0.0"
    listen_port    = 12347
    api_key        = "<FARO_API_KEY>"
  }
  sourcemaps {
    download_from_origins = ["https://kegelkasse.example.de"]
  }
  output {
    logs = [loki.write.default.receiver]
  }
}
```

Die App veröffentlicht Source Maps, damit Alloy Stacktraces auf den Quellcode zurückführen kann. In Grafana findest du die Einträge in Loki z. B. mit `| logfmt | app_name="kegelkasse" | kind="exception"`.

**Was übertragen wird:** Fehlermeldung mit Stacktrace, Browser und Betriebssystem, Seitenpfad (ohne Query-Parameter; der TV-Scoreboard-Token wird maskiert), eine zufällige Sitzungs-ID sowie die Benutzer-ID und Rolle. Namen, E-Mail-Adressen und IP-Adressen der Mitglieder werden nicht übertragen.

### Metriken (Prometheus, optional)

Mit `METRICS_PORT` (in `docker-compose.app.yml` standardmäßig `9464`, `0` = aus) startet die App einen zweiten, internen HTTP-Server mit Prometheus-Metriken unter `http://app:9464/metrics`: Anfragen pro Route und Statuscode (`http_requests_total`), Antwortzeiten (`http_request_duration_seconds`) sowie Prozesswerte wie Speicher und CPU. Routen erscheinen als Vorlage (z. B. `/api/v1/evening/{evening_id}`), nie mit IDs oder Query-Parametern.

Der Port ist nur im Docker-Netz erreichbar; Traefik leitet ausschließlich Port 8000 weiter. Ein Collector im selben Netz (z. B. Alloy mit `prometheus.scrape`) kann ihn abfragen.

### Automatische Migrationen

Beim Start des Containers werden Datenbankmigrationen automatisch ausgeführt. Kein manueller Eingriff nötig.

### Aufbewahrung der Backups

Nach jedem neuen Backup löscht pgBackRest die alten, die nicht mehr aufbewahrt werden sollen. Es gilt immer nur
**eine** der beiden Regeln:

| Variable | Bedeutung |
|----------|-----------|
| `BACKUP_RETAIN_DAYS` | **Tage**, z. B. `35` für fünf Wochen. Hat Vorrang. Mindestens ein Backup, das so alt oder älter ist, bleibt immer erhalten. |
| `BACKUP_RETAIN_FULL` | **Anzahl** der Backups (Standard: 7). Von Hand gestartete Backups zählen mit. Gilt, wenn `BACKUP_RETAIN_DAYS` fehlt oder `0` ist. |

Die Variablen gehören in die Umgebung des Deployments (z. B. Coolify → **Environment Variables**) und gelten nach dem
nächsten Deployment. Welche Regel gilt, steht unter **Betreiber → Backups → Konfiguration**. Ein kleinerer Wert löscht
beim nächsten Backup die überzähligen alten Backups; ein größerer holt bereits gelöschte nicht zurück.

`BACKUP_RETAIN_ARCHIVE` am besten weglassen: Dann reicht das WAL-Archiv bis zum ältesten Backup zurück, und du kannst
jeden Zeitpunkt seitdem wiederherstellen.

### Backups außer Haus (verschlüsselt)

Ohne weitere Einstellungen legt pgBackRest die Backups unverschlüsselt im Docker-Volume `pgbackrest_repo`
ab — also auf demselben Server wie die Datenbank. Fällt der Server aus, sind auch die Backups weg. Besser ist
ein **S3-Bucket bei einem anderen Anbieter**, in den pgBackRest **verschlüsselt** schreibt. Alles wird über
Umgebungsvariablen des `db`-Dienstes eingestellt (`docker-compose.yml` reicht sie durch); leere Variablen
werden ignoriert, ohne sie bleibt alles beim lokalen Volume.

| Variable | Beschreibung |
|----------|-------------|
| `PGBACKREST_REPO1_TYPE` | `s3` für einen Bucket (Standard: `posix` = lokales Volume) |
| `PGBACKREST_REPO1_PATH` | Ordner im Repository (Standard: `/pgbackrest`) |
| `PGBACKREST_REPO1_S3_BUCKET` | Name des Buckets |
| `PGBACKREST_REPO1_S3_ENDPOINT` | Endpunkt, bei AWS `s3.<region>.amazonaws.com` |
| `PGBACKREST_REPO1_S3_REGION` | Region, z. B. `eu-central-1` |
| `PGBACKREST_REPO1_S3_KEY` | Access-Key-ID des Zugangs |
| `PGBACKREST_REPO1_S3_KEY_SECRET` | Secret Access Key des Zugangs |
| `PGBACKREST_REPO1_S3_URI_STYLE` | `host` (Standard, für AWS) oder `path` (manche S3-kompatiblen Anbieter) |
| `PGBACKREST_REPO1_CIPHER_TYPE` | `aes-256-cbc` schaltet die Verschlüsselung ein (Standard: `none`) |
| `PGBACKREST_REPO1_CIPHER_PASS` | Passphrase für die Verschlüsselung |

Beispiel für AWS (Frankfurt):

```env
PGBACKREST_REPO1_TYPE=s3
PGBACKREST_REPO1_S3_BUCKET=kegelkasse-backups
PGBACKREST_REPO1_S3_ENDPOINT=s3.eu-central-1.amazonaws.com
PGBACKREST_REPO1_S3_REGION=eu-central-1
PGBACKREST_REPO1_S3_URI_STYLE=host
PGBACKREST_REPO1_S3_KEY=AKIA…
PGBACKREST_REPO1_S3_KEY_SECRET=…
PGBACKREST_REPO1_CIPHER_TYPE=aes-256-cbc
PGBACKREST_REPO1_CIPHER_PASS=…   # openssl rand -base64 48
```

:::danger Passphrase sicher aufbewahren
Ohne `PGBACKREST_REPO1_CIPHER_PASS` lässt sich **kein einziges Backup wiederherstellen** — auch nicht vom
Anbieter. Lege die Passphrase zusätzlich außerhalb des Servers ab (z. B. im Passwort-Manager) und ändere sie
nicht mehr, solange das Repository benutzt wird.
:::

:::warning Verschlüsselung nur für ein neues, leeres Repository
pgBackRest kann ein bestehendes Repository nicht nachträglich verschlüsseln. Nimm einen neuen, leeren Bucket
(oder einen neuen `PGBACKREST_REPO1_PATH`). Mit Verschlüsselung auf dem bisherigen Volume scheitern die Backups.
:::

**Einrichten:**

1. Bucket anlegen: privat, „Block Public Access“ an. Einen eigenen Zugang (IAM-Benutzer) anlegen, der nur
   diesen Bucket darf:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {"Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::kegelkasse-backups"},
       {"Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
        "Resource": "arn:aws:s3:::kegelkasse-backups/*"}
     ]
   }
   ```

2. Passphrase erzeugen (`openssl rand -base64 48`) und sicher ablegen.
3. Die Variablen beim `db`-Dienst setzen und neu deployen. Beim Start legt der Datenbank-Container das
   Repository im Bucket an; ab dann landet auch das laufende WAL-Archiv dort.
4. Unter **Betreiber → Backups** ein Backup starten. Die Konfiguration zeigt jetzt „S3“ und den Bucket.

**Prüfen**, per SSH auf dem Server (heißt der Datenbank-Container anders als `kegelkasse_db`, zeigt `docker ps` den Namen):

```bash
docker exec -u postgres kegelkasse_db pgbackrest --stanza=main info
docker exec -u postgres kegelkasse_db pgbackrest --stanza=main check
```

`info` muss `status: ok` und `cipher: aes-256-cbc` zeigen und das neue Backup auflisten; `check` prüft, dass
das WAL-Archiv im Bucket ankommt. Im Bucket selbst sind die Dateien nicht lesbar.

**Probe-Wiederherstellung** (danach in regelmäßigen Abständen wiederholen): Sie spielt das Backup in einen
Wegwerf-Ordner im Container ein, startet daraus eine zweite Datenbank auf Port 5433 und fragt sie ab. Die
laufende Datenbank bleibt unberührt, die Probe archiviert nichts in den Bucket.

```bash
docker exec -it -u postgres kegelkasse_db sh
# im Container:
rm -rf /tmp/restore-test && mkdir -m 700 /tmp/restore-test
pgbackrest --stanza=main --pg1-path=/tmp/restore-test --archive-mode=off restore
pg_ctl -D /tmp/restore-test -o "-p 5433" -w -t 600 start
psql -p 5433 -U kegelkasse -d kegelkasse -c 'select count(*) from "user";'
pg_ctl -D /tmp/restore-test -m fast stop
rm -rf /tmp/restore-test
```

Die Anzahl muss zu den Benutzern in der App passen.

**Altes Volume aufheben:** Das Volume `pgbackrest_repo` bleibt eingebunden, wird aber nicht mehr beschrieben.
Lösche es frühestens nach etwa **30 Tagen**, wenn der Bucket so weit zurückreicht und eine
Probe-Wiederherstellung geklappt hat. Bis dahin lässt sich ein alter Stand so ansehen:

```bash
docker exec -u postgres kegelkasse_db env PGBACKREST_REPO1_TYPE=posix PGBACKREST_REPO1_PATH=/pgbackrest \
  PGBACKREST_REPO1_CIPHER_TYPE=none pgbackrest --stanza=main info
```
