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

### Automatische Migrationen

Beim Start des Containers werden Datenbankmigrationen automatisch ausgeführt. Kein manueller Eingriff nötig.
