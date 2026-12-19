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
docker compose exec app python -m app.scripts.create_admin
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

1. Öffne das Profil und wähle im Menü oben **Betreiber** (klassisches Design: Profil → Einstellungen → Betreiber)
2. Unter **Vereine** werden alle Vereine aufgelistet
3. Mit **+ Neuer Verein** legst du einen an; Umbenennen und Löschen liegen im ⋮-Menü. Der Verein, in
   dem du gerade arbeitest, lässt sich nicht löschen

### Zwischen Vereinen wechseln

1. **Betreiber → Vereine** → Klicke bei einem Verein auf **Wechseln**
2. Der Kontext wechselt zu diesem Verein
3. Alle weiteren Aktionen (Abende, Einstellungen) beziehen sich nun auf diesen Verein

### Personen und Rollen (alle Vereine)

Unter **Betreiber → Personen & Rollen** sieht der Betreiber sämtliche Benutzerkonten **und gespeicherten Gäste** aller Vereine, **nach Verein gruppiert** (Vereine alphabetisch). Gäste sind mit „Gast“ gekennzeichnet und zeigen ihre hinterlegte E-Mail-Adresse; wer keine Adresse hat, zeigt „Keine E-Mail“. Die Suche findet Personen, Gäste, Adressen und Vereine. Bei Benutzerkonten kann der Betreiber per Klick beliebige Rollen zuweisen oder entziehen:

- **Betreiber** (Voller Systemzugriff, Backups, globale Roadmap)
- **IT-Admin** (Technische Einstellungen & Integrationen)
- **Vereins-Admin**, **Kassenwart**, **Kassenprüfer**, **Vergnügungsausschuss**, **Zeugwart**

*(Schutzregel: Der letzte aktive Betreiber des Systems kann sich die Rolle nicht selbst entziehen.)*

---

## Alle Admin- & IT-Admin-Funktionen

Der Betreiber hat automatisch auch Zugriff auf alle [Vereins-Admin-, IT-Admin- und Kassenwart-Funktionen](/rollen/admin) sowie auf die Datenbank-Backups (pgBackRest) unter **Betreiber → Backups**: Dort startest du ein
Backup; **Herunterladen** und **Löschen** liegen im ⋮-Menü der jeweiligen Zeile.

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

Mit `METRICS_PORT` (im `docker-compose.yml` standardmäßig `9464`, `0` = aus) startet die App einen zweiten, internen HTTP-Server mit Prometheus-Metriken unter `http://app:9464/metrics`: Anfragen pro Route und Statuscode (`http_requests_total`), Antwortzeiten (`http_request_duration_seconds`) sowie Prozesswerte wie Speicher und CPU. Routen erscheinen als Vorlage (z. B. `/api/v1/evening/{evening_id}`), nie mit IDs oder Query-Parametern.

Der Port ist nur im Docker-Netz erreichbar; Traefik leitet ausschließlich Port 8000 weiter. Ein Collector im selben Netz (z. B. Alloy mit `prometheus.scrape`) kann ihn abfragen.

### Automatische Migrationen

Beim Start des Containers werden Datenbankmigrationen automatisch ausgeführt. Kein manueller Eingriff nötig.
