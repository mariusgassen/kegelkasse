---
id: historie
title: Historie
sidebar_label: Historie
---

# Historie

Die **Historie** archiviert alle abgeschlossenen Abende. Sie ermöglicht einen Rückblick auf vergangene Spieltage und bietet Verwaltungsfunktionen für bereits archivierte Abende.

## Historienansicht

Navigiere zu **Termine** (📅) in der Navigation — die Historie ist dort der untere Abschnitt der
Seite, unterhalb der anstehenden Termine.

Die Liste zeigt alle **geschlossenen Abende** mit:
- Datum
- Spiellokal
- Anzahl der Spieler
- Gesamtsumme der Strafen

## Abend-Detailansicht

Tippe auf einen Abend, um ihn aufzuklappen. Standardmäßig kompakt gehalten, damit ein normaler
Abend nicht zu einer langen Scroll-Strecke wird:

- **Mein Abend** — deine eigenen Strafen und ihre Summe, ganz oben. Der Block fehlt, wenn du an dem
  Abend nicht dabei warst oder dein Konto mit keinem Mitglied verknüpft ist
- Summenzeile (Spieler, Spiele, Kasse)
- **📤 Abend teilen** — direkt sichtbar, siehe unten
- Alle **Spieler** des Abends
- Alle **Spiele** mit Ergebnissen
- **Strafen-Summe pro Spieler** (wer hat wie viel gezahlt); dein eigener Name ist mit **Ich** markiert.
  Für Gäste gilt der **Gäste-Deckel**, wie in der Kasse: Ihre Summe und die Gesamtsumme rechnen höchstens
  mit dem Deckel. Greift er bei dir, steht der Abzug als eigene Zeile unter „Mein Abend"
- **Getränke-Anzahl** als eine Zeile („12× Bier · 3× Schnaps")
- Die vorhandenen **Highlights**

Zwei zusätzliche, eingeklappte Abschnitte („📜 Vollständiger Verlauf" bei den Strafen, „📜 Alle
Runden" bei den Getränken) öffnen bei Bedarf die vollständige Detailansicht:

- Das vollständige **Strafenprotokoll** als chronologische Zeitleiste (neueste zuerst), inklusive
  **▶ Spiel gestartet** / **🏁 Spiel beendet**-Markierungen an der richtigen Stelle im Verlauf —
  genau wie im Protokoll-Tab des laufenden Abends
- **Spieler- und Spiel-Filter** über der Zeitleiste, um sie auf eine Person oder ein bestimmtes
  Spiel einzugrenzen (inkl. „✋ Manuell" für spielunabhängige Strafen)
- Alle **Getränkerunden** einzeln mit Uhrzeit

## Abend teilen 📤

In der Detailansicht eines abgeschlossenen Abends kann **jedes Mitglied** (nicht nur Admins) einen
Rückblick als Bild erzeugen und teilen:

1. Tippe auf den Abend, um ihn aufzuklappen
2. Tippe auf **📤 Abend teilen** direkt unter der Summenzeile
3. Auf dem Handy öffnet sich der System-Teilen-Dialog (z. B. direkt in die WhatsApp-Gruppe des
   Vereins); am Desktop wird das Bild stattdessen heruntergeladen

Die Karte zeigt Vereinslogo und -farben sowie **König**, **teuerste Einzelstrafe**,
**durstigsten Kegler**, die **Kassensumme** des Abends und die Anzahl **beendeter Spiele** — jeweils
nur, wenn dafür Daten vorliegen. Das Bild wird komplett im Browser gerendert, es gibt dafür keinen
Server-Aufruf.

## Strafen korrigieren {#strafen-korrigieren}

Fällt bei der Prüfung am nächsten Tag eine falsche oder fehlende Strafe auf, korrigieren **Admins und
Kassenwarte** sie direkt in der Detailansicht. Der Abend bleibt dabei beendet.

- **Nachtragen**: Tippe unter **Strafen** auf **Strafe nachtragen**. Der **Zeitpunkt** steht auf der letzten
  Minute des Abends und lässt sich ändern, so liegt die Strafe im Verlauf an der richtigen Stelle
- **Bearbeiten** oder **Löschen**: Öffne **Vollständiger Verlauf** und tippe an der Strafe auf **⋮**

Summen, **Mein Abend**, Salden, Kasse und Statistik rechnen sofort mit der Korrektur, und jede Änderung steht im
Änderungsprotokoll. Es spielt kein Ton. Die betroffene Person bekommt wie sonst auch eine Mitteilung über eine
nachgetragene Strafe mit Eurobetrag und über eine stornierte Strafe.

:::note Gut zu wissen
- Ist der Abend von der Kasse schon **[geprüft und gesperrt](kasse-fuehren#jahr-abschließen)**, lassen sich seine Strafen nicht mehr ändern
- Ändert sich dadurch der **Durchschnitt** des Abends, passen sich die **Abwesenheitsstrafen** automatisch an.
  Von Hand geänderte oder gelöschte Abwesenheitsstrafen bleiben, wie sie sind
- Eine geänderte **Spielstrafe** gilt, bis das Spiel selbst neu gewertet wird
- Zum Korrigieren brauchst du eine Internetverbindung
:::

## Abend wiedereröffnen

Für Korrekturen an **Spielen, Spielern oder Getränken**:

1. Tippe auf den Abend in der Historie
2. Tippe auf **⋮** → **Wiedereröffnen**
3. Der Abend ist wieder aktiv und bearbeitbar

Nach den Korrekturen kann er erneut geschlossen werden.

## Abend löschen

:::danger Achtung
Das Löschen ist **endgültig** und kann nicht rückgängig gemacht werden. Alle Spiele, Strafen und Getränke des Abends werden dauerhaft entfernt.
:::

1. Tippe auf den Abend → **Löschen**
2. Bestätige die Aktion
