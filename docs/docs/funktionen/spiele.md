---
id: spiele
title: Spiele
sidebar_label: Spiele
---

# Spiele

Spiele sind das Herzstück eines Kegelabends. Jedes Spiel hat einen Gewinner, optional Punktzahlen und kann automatisch Verliererstrafen vergeben.

## Spiel anlegen

1. Tippe auf **Spiele** im Abend
2. Tippe auf **Spiel hinzufügen**
3. Wähle eine **Vorlage** oder erstelle ein freies Spiel
4. Trage den **Gewinner** ein (Spieler oder Team)
5. Optional: **Punktzahlen** je Spieler/Team eintragen
6. Tippe auf **Speichern**

## Spielstatus

Jedes Spiel durchläuft drei Zustände:

```
Offen  →  Läuft  →  Beendet
```

| Status | Beschreibung |
|--------|-------------|
| **Offen** | Spiel angelegt, noch nicht gestartet |
| **Läuft** | Startzeit wird aufgezeichnet |
| **Beendet** | Ergebnis eingetragen, Verliererstrafen vergeben |

:::info Spielzeit
Die Dauer eines Spiels wird automatisch aus `started_at` und `finished_at` berechnet.
:::

## Eröffnungsspiel & König

Das **Eröffnungsspiel** (erkennbar am Kronensymbol 👑) bestimmt den **König** des Abends:

- Nur ein Spiel pro Abend kann als Eröffnungsspiel markiert sein
- Nur Einzelspiele können Eröffnungsspiel oder [PräsidentInnenspiel](praesidenten.md) sein — bei Teamspielen werden die beiden Optionen gar nicht erst angeboten
- Der Gewinner des Eröffnungsspiels erhält die Königsauszeichnung
- Die Königsmarkierung ist in der Spielerliste sichtbar
- Wird das Eröffnungsspiel gelöscht oder die Markierung entfernt, verliert sein Gewinner die Krone wieder. Gibt es noch ein weiteres beendetes Eröffnungsspiel, wird dessen Gewinner König

## 🎉 Feier-Effekte

Zwei Momente lösen einen kurzen Konfetti-Effekt inklusive Sound aus: die **Königskrönung** (Eröffnungsspiel mit Spieler-Sieger) und ein Wurf mit **Alle Neune** (alle neun Kegel auf einen Wurf) — egal ob in der normalen Spiele-Ansicht, der Tablet-Schnellerfassung oder am Kamera-Kiosk erfasst.

- Kann in **Profil → Einstellungen → 🎉 Feier-Effekte** komplett deaktiviert werden
- Respektiert die Systemeinstellung „Bewegung reduzieren" (`prefers-reduced-motion`) — dann bleibt nur der Ton, ohne Konfetti-Animation

Ein Wurf mit 0 Kegeln löst keinen eigenen Ton mehr aus — stattdessen wird der 🚨-Buzzer (oder ein
anderer Sound) einem passenden Strafentyp zugewiesen und spielt automatisch beim Eintragen dieser
Strafe. Siehe [Strafen → Audio-Ansagen](strafen.md#audio-ansagen-).

## Ergebnisse eintragen

Beim Beenden trägst du die Ergebnisse je Person oder Team ein. Im [neuen Design](./neues-design)
erscheint dafür ein eigenes Zahlenfeld statt der Systemtastatur; **Nächster** springt zur nächsten
Zeile, und die gerade bearbeitete Zeile rückt bei vielen Spielern automatisch ins Bild. Bei Spielen
mit manuellen Strafen stehen **Punkte** und **Strafe** nebeneinander in derselben Liste, mit nur
einem Zahlenfeld: **Nächster** springt von den Punkten einer Person zu ihrer Strafe und dann zur
nächsten Person; ein Feld antippen springt direkt dorthin. Noch leere Strafen zeigen „–“, damit ein
vergessener Betrag nicht wie 0 aussieht. Oben im Dialog stehen die **Beschreibung
der Spielvorlage** und die **Notiz des Spiels** — dort steht z. B., wer welche Strafe bekommt.

## Gewinner aus den Punkten vorauswählen

In der **Spielvorlage** wählt **„Gewinner aus den Punkten vorauswählen"** beim Eintragen der Punkte
automatisch den Gewinner vor: das beste Ergebnis, mit **„Weniger Punkte gewinnen"** das niedrigste.
Ein Hinweis zeigt, dass der Gewinner vorausgewählt ist; ein Tipp auf einen anderen Spieler bzw. ein
anderes Team ändert ihn. Bei Gleichstand wählst du den Gewinner selbst. Für Spiele ohne echte Punkte
bleibt der Schalter aus — dann wählst du den Gewinner wie gewohnt von Hand.

## Strafen manuell festlegen

In der **Spielvorlage** (Verein → Spielvorlagen) schaltet **„Strafen manuell festlegen"** die automatische Berechnung ab: Der Gewinner (Team oder Einzelspieler) bleibt, aber im Beenden-Dialog trägst du den Strafbetrag (€) selbst ein, statt Verlierer- und Punktestrafe berechnen zu lassen: bei Einzelspielen **pro Spieler**, bei Teamspielen **pro Team** — den Betrag eines Teams zahlt dann jedes Teammitglied, wie bei einer Teamstrafe. Beenden lässt sich das Spiel erst, wenn in **jedem** Feld ein Betrag steht — wer nichts zahlt, bekommt eine **0**. So kann kein Feld vergessen werden. Die Beträge werden als Spielstrafen gebucht; beim erneuten Bearbeiten ersetzen die neuen Beträge die alten. Das gilt im normalen Beenden-Dialog ebenso wie in der Tablet-Schnellerfassung. Wird ein solches Spiel über die Kamera-Erfassung beendet, wird zunächst keine Strafe gebucht — die Beträge trägst du danach über **✏️ Ergebnis bearbeiten** ein.

## Verliererstrafen

Wenn eine Vorlage eine **Standard-Verliererstrafe** hat, werden beim Beenden des Spiels automatisch Strafeneinträge für alle Nicht-Gewinner erstellt.

- Die Strafen sind im Strafenprotokoll mit dem **Spielkontext** gekennzeichnet
- Beim nachträglichen Bearbeiten des Spiels werden alte Strafen gelöscht und neu erstellt — der Zeitstempel der neuen Strafen bleibt dabei der **Spielende-Zeitpunkt** (`finished_at`), nicht der Zeitpunkt der Bearbeitung
- Sobald beim Beenden ein Gewinner ausgewählt ist, zeigt eine **Vorschau** direkt im Beenden-Dialog, welche Strafe jeder Verlierer bekommt — unabhängig davon, ob die Vorlage eine punktebasierte Zusatzstrafe hat oder nur eine feste Verliererstrafe. Verfügbar sowohl in der normalen Spiele-Ansicht als auch in der Tablet-Schnellerfassung.

## Spiel bearbeiten

Tippe bei einem beendeten Spiel auf **✏️ Ergebnis bearbeiten**:

- Gewinner ändern
- Punktzahlen anpassen
- Verliererstrafen werden automatisch neu berechnet
- Mit **„Strafen manuell festlegen"** stellst du ein Spiel nachträglich auf manuelle Strafen um (oder wieder zurück) — z. B. wenn es mit dem falschen Modus abgeschlossen wurde. Die bisher gebuchten Spielstrafen sind dabei vorausgefüllt und werden beim Speichern ersetzt.

## Start-/Endzeit nachträglich korrigieren

Falls beim Kegeln vergessen wurde, ein Spiel zu starten oder zu beenden, können Admins die Zeiten nachträglich eintragen oder korrigieren:

1. Tippe bei einem **laufenden** oder **beendeten** Spiel auf 🕐
2. Trage **Startzeit** (und bei beendeten Spielen zusätzlich **Endzeit**) ein
3. Tippe auf **Speichern**

:::info Nur für Admins
Diese Funktion ist Vereinsadmins vorbehalten, da sie den offiziellen Zeitverlauf des Abends nachträglich verändert. Die Endzeit darf nicht vor der Startzeit liegen.
:::

Wird bei einem bereits beendeten Spiel nur die **Endzeit korrigiert** (ohne die Strafhöhe zu ändern), verschieben sich die bereits erstellten Verliererstrafen automatisch mit auf den neuen Zeitstempel — die Einträge im Strafenprotokoll bleiben dieselben, nur ihre Uhrzeit wird angepasst.

## Spiel löschen

Tippe auf das **⋮**-Menü des Spiels → **Löschen** (rot) und bestätige im Sicherheits-Dialog.

Im selben **⋮**-Menü liegen auch **Bearbeiten** (Name, Vorlagen-Einstellungen) und — für Admins —
**Start-/Endzeit bearbeiten**. Die Start-/Beenden-Aktion bleibt als beschrifteter Knopf auf der
Karte.

Gelöschte Spiele sind **weich gelöscht** (Soft-Delete) — die zugehörigen Verliererstrafen werden ebenfalls entfernt, aber alle Daten bleiben in der Datenbank erhalten. Ein gelöschtes Eröffnungsspiel nimmt die Krone wieder weg, ein gelöschtes PräsidentInnenspiel gibt den PräsidentInnen-Pin zurück (siehe [PräsidentInnen](praesidenten.md)).

## Gewinner-Typen

| Typ | Beschreibung |
|-----|-------------|
| `individual` | Ein einzelner Spieler gewinnt |
| `team` | Ein Team gewinnt |
| `either` | Entweder ein Spieler oder ein Team kann gewinnen |

## Kamera-Wurf-Erkennung (optional pro Verein)

Die kamerabasierte Live-Wurf-Erfassung (Kegel, Punkte, „Alle Neune") ist eine **optionale**
Funktion. Vereine, deren Kegelbahn keine Wurfdaten liefert, können sie unter
**Verein → Einstellungen → Wurf-Erfassung** ausschalten (Standard: aktiviert).

Ist die Erfassung deaktiviert, werden alle wurfbezogenen Ansichten und Statistiken ausgeblendet:
der Kamera-Knopf (📷) im Spiele-Tab, die Spieler-Reihenfolge (aktuelle Spielerin, Warteschlange,
Team-Wechsel/Weiter-Taste) und die Live-Wurf-Leiste in der Tablet-Schnellerfassung, die
Wurf-Anzeige in der Live-Ansicht, die Wurf-Performance-Karten (Profil, Jahresranking), die
Wurf-Kennzahl auf dem Start-Dashboard, die Wurf-Statistiken in Abend-/Jahres-Auswertungen sowie
die „Schwächster Wurf-Schnitt"-Auszeichnung der Halle der Schande. Strafen, Getränke, Spiele und
Sieger-Auswahl bleiben unverändert nutzbar — die Spieler-Reihenfolge steuert ausschließlich, wen die
Kamera als nächstes werfend erwartet, und ist ohne aktive Wurf-Erfassung ohne Zweck.
