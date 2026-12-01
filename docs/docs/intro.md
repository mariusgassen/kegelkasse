---
id: intro
title: Kegelkasse — Überblick
sidebar_label: Übersicht
slug: /
---

# 🎳 Kegelkasse

**Kegelkasse** ist eine Progressive Web App (PWA) zur vollständigen Verwaltung eines Kegelclubs — von der Abendplanung über Spiele und Strafen bis zur Vereinskasse.

## Was kann Kegelkasse?

| Bereich | Beschreibung |
|---------|-------------|
| **Abende** | Abende anlegen, Spieler einladen, Teams bilden |
| **Termine** | Zukünftige Spieltermine planen, RSVP erfassen, Abend direkt starten |
| **Spiele** | Spiele erfassen, Ergebnisse eintragen, Verliererstrafen automatisch vergeben |
| **Strafen** | Individuell oder per Team strafen, Drehtrommel für zufällige Auswahl |
| **Getränke** | Bier- und Schnappsrunden protokollieren |
| **Kasse** | Finanzübersicht mit Ranking, Mitgliedskonten und Bezahllink |
| **Historie** | Abgeschlossene Abende einsehen und Statistiken auswerten |
| **Statistiken** | Jahresranking mit Strafen, Siegen, Abenden und Getränken |
| **Präsident** | Jährliches Präsidentenspiel und Präsidentenhistorie |
| **Vereinsnadeln** | Nadeln vergeben, Träger verwalten, Strafen per Knopfdruck |
| **Push** | Web-Push-Benachrichtigungen für Strafen, Abende und Zahlungen |

## Rollen auf einen Blick

Rechte werden über **mehrere kombinierbare Rollen** vergeben, nicht über drei feste Stufen: Neben `Mitglied`, Vereins-`Admin` und dem `Betreiber` (Operator) gibt es zum Beispiel `Kassenwart`, `Kassenprüfer`, `IT-Admin`, `Vergnügungsausschuss` und `Zeugwart`. Ein Mitglied kann mehrere dieser Rollen gleichzeitig haben.

Die wichtigsten Grundrollen:

| Rolle | Was sie können |
|-------|----------------|
| **👤 Mitglied** | An Abenden teilnehmen, Strafen einsehen, das eigene Profil verwalten und den Spielbetrieb weitgehend selbst organisieren |
| **🔑 Vereins-Admin** | Zusätzlich Vereinseinstellungen, Strafentypen, Spielvorlagen und Mitglieder verwalten |
| **⚡ Betreiber** | Vollzugriff auf alle Vereine und Systemfunktionen (tieferliegende Bereiche unter **Profil → Einstellungen → Betreiber**) |

Detaillierte Beschreibungen und die vollständige Rechte-Matrix findest du unter [Benutzerrollen](/rollen/uebersicht).

## Technische Highlights

- **Offline-fähig** — Die App läuft auch ohne Internetverbindung (PWA mit Service Worker)
- **Echtzeit** — Änderungen anderer Nutzer kommen per Server-Sent Events (SSE) an; ein langsames Polling fängt nur noch Randfälle ab. Offline erfasste Buchungen bleiben erhalten und werden nach Wiederherstellung der Verbindung nachgespielt.
- **Zweisprachig** — Deutsch und Englisch, pro Benutzer einstellbar
- **Installierbar** — Kann auf dem Handy wie eine native App installiert werden

## Nächste Schritte

import DocCardList from '@theme/DocCardList';

<DocCardList />
