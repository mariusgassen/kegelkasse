---
id: uebersicht
title: Benutzerrollen
sidebar_label: Übersicht
---

# Benutzerrollen

Alle Berechtigungen in Kegelkasse werden über **Benutzerrollen** (`User.roles`) gesteuert. Ein Mitglied kann **mehrere Rollen gleichzeitig** innehaben (z. B. Kassenwart und Vergnügungsausschuss).

## Rollenübersicht

| Funktion | Mitglied | Vergnügungs-ausschuss | Zeugwart | Kassenwart | Kassenprüfer | Admin | IT-Admin | Betreiber |
|----------|:--------:|:---------------------:|:--------:|:----------:|:------------:|:-----:|:--------:|:----------:|
| Abend starten, Spiele, Würfe & Strafen erfassen | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Termine planen, Gäste & Zu-/Absagen pflegen | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Protokolle & sonstige Dokumente hochladen | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Kasse, Berichte & KI-Rückblicke einsehen | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Kegelfahrten & Fahrtkosten verwalten** | 🔒 | ✅ | 🔒 | 🔒 | 🔒 | ✅ | 🔒 | ✅ |
| **Ankündigungen & Umfragen moderieren** | 🔒 | ✅ | 🔒 | 🔒 | 🔒 | ✅ | 🔒 | ✅ |
| **Vereinsmaterial & Bestandsbewegungen** | 🔒 | 🔒 | ✅ | 🔒 | 🔒 | ✅ | 🔒 | ✅ |
| **Zahlungen, Ausgaben & Export** | 🔒 | 🔒 | 🔒 | ✅ | 🔒 | ✅ | 🔒 | ✅ |
| **Jahresrückblick ab Dezember vorbereiten** | 🔒 | 🔒 | 🔒 | ✅ | 🔒 | 🔒* | 🔒 | ✅ |
| **Belege zu Ausgaben ansehen** | 🔒 | 🔒 | 🔒 | ✅ | ✅ | ✅ | 🔒 | ✅ |
| **Kassenprüfung anlegen** | 🔒 | 🔒 | 🔒 | ✅ | ✅ | ✅ | 🔒 | ✅ |
| **Kassenprüfung gegenzeichnen (Vier-Augen-Prinzip)** | 🔒 | 🔒 | 🔒 | 🔒 | ✅ | 🔒 | 🔒 | 🔒 |
| **Vereinseinstellungen, Regelkatalog & Rollenvergabe** | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | ✅ | 🔒 | ✅ |
| **Satzung & Geschäftsordnung hochladen** | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | ✅ | 🔒 | ✅ |
| **Technische Einstellungen (SMTP, Telegram, KI, Export/Import, Tokens)** | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | ✅ | ✅ |
| **Alle Vereine, globale Benutzerverwaltung & Backups** | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | ✅ |

*\* Der Rückblick soll für die anderen eine Überraschung bleiben. Nur wenn der Verein keinen Kassenwart hat, bereiten ihn die Admins vor.*

## Rollen im Detail

### 👤 Mitglied (`member`)

Die Standard-Rolle für alle registrierten Vereinsmitglieder. Mitglieder können den laufenden Spielbetrieb weitgehend selbstständig organisieren:

- Kegelabende starten, bearbeiten, schließen oder als ausgefallen markieren
- Spiele, Kamera-Würfe, Strafen, Abwesenheitsstrafen und Getränkerunden protokollieren
- Termine im Kalender anlegen, bearbeiten, Gäste eintragen, RSVPs pflegen und Erinnerungen senden
- Namen und Kegelnamen im Roster pflegen sowie KI-Spitznamensvorschläge und Rückblicke nutzen
- Protokolle und sonstige Vereinsdokumente hochladen

→ [Vollständige Mitglieder-Anleitung](/rollen/mitglied)

### 🎉 Vergnügungsausschuss (`committee`)

- Kegelfahrten und Fahrtkosten anlegen, bearbeiten und abrechnen
- Vereinsankündigungen und Umfragen moderieren

### 📦 Zeugwart (`zeugwart`)

- Vereinsinventar (Artikel, Zielbestand) pflegen und Bestandsbewegungen verbuchen

### 💰 Kassenwart (`treasurer`)

- Einzahlungen, Auszahlungen und Vereinsausgaben buchen
- Gemeldete Zahlungsanfragen bestätigen oder ablehnen und Schuldner erinnern
- Automatische Erinnerungen an Schulden und offene Zahlungsanfragen einstellen
- Berichte exportieren und Kassenprüfungen vorbereiten
- Konten ausgetretener Mitglieder abrechnen

Alles dafür liegt unter **Kasse → Kassenwart**. Admins können dort dasselbe.

→ [Anleitung: Kasse führen](/funktionen/kasse-fuehren)

### 🔍 Kassenprüfer (`auditor`)

- Eingefrorene Kassenprüfungen prüfen und nach dem Vier-Augen-Prinzip bestätigen oder beanstanden. Mit der Bestätigung ist der Zeitraum gesperrt (nicht automatisch in `admin` oder `superadmin` (Betreiber) enthalten)

### 🔑 Vereins-Admin (`admin`)

Verwaltet die fachlichen Vereinseinstellungen und Mitglieder:

- Allgemeine Vereinseinstellungen & Betrieb (Name, Spiellokal, Vereinsfarben, Logo, App-Icon, Strafgrenzen, PayPal.me, Bankverbindung)
- Regelkatalog (Strafentypen, Spielvorlagen, Vereinsteams, Vereinsnadeln)
- Mitglieder einladen, Konten mit Stammspielern verknüpfen und Vereinsrollen vergeben
- Offizielle Beschlussdokumente (Satzung, Geschäftsordnung) veröffentlichen

→ [Vollständige Admin-Anleitung](/rollen/admin)

### 🛠️ IT-Admin (`it_admin`)

Verantwortlich für alle technischen Integrationen des Vereins (unter **Verein → Verwaltung →
Einstellungen**):

- E-Mail-Versand (SMTP) und Telegram-Bot konfigurieren und testen
- KI-Modelle, Limits und Prompts verwalten
- Vereinskonfiguration als JSON exportieren/importieren sowie iCal- und TV-Scoreboard-Tokens erneuern

### ⚡ Betreiber (`superadmin`)

Systemweiter Plattform-Vollzugriff:

- Alle Vereine verwalten und zwischen Vereinen wechseln
- Vereinsübergreifende Benutzer- und Rollenverwaltung (inkl. Ernennung weiterer Betreiber und IT-Admins)
- Datenbank-Backups (pgBackRest) und globale Roadmap-Moderation

Diese Bereiche liegen unter **Profil → Betreiber** (im Auswahlmenü der Profilseite), getrennt von der
Vereinsverwaltung.

→ [Vollständige Betreiber-Anleitung](/rollen/superadmin)

## Rollen vergeben

Ein Vereins-Admin kann die Vereinsrollen (`Admin`, `IT-Admin`, `Kassenwart`, `Kassenprüfer`, `Vergnügungsausschuss`, `Zeugwart`) unter **Mitglieder → Aktionen → Rollen verwalten** frei kombinieren. Die Betreiber-Rolle kann ausschließlich von einem bestehenden Betreiber in der globalen Benutzerverwaltung vergeben werden.
