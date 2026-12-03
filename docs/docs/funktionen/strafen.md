---
id: strafen
title: Strafen
sidebar_label: Strafen
---

# Strafen

Das Strafensystem erfasst alle Vergehen während eines Kegelabends. Strafen können manuell, per Team oder automatisch durch Spielergebnisse entstehen.

## Strafe vergeben

### Einzelstrafe

1. Im Abend: Tippe auf **Strafen** → **Strafe hinzufügen**
2. Wähle den **Strafentyp** aus der Liste
3. Wähle einen oder **mehrere Spieler**
4. Passe optional den **Betrag** an
5. Tippe auf **Speichern**

### Teamstrafe

1. Wähle beim Hinzufügen **Team** statt einzelner Spieler
2. Wähle das Team
3. Die Strafe wird automatisch für **jeden Spieler des Teams** eingetragen

## Drehtrommel 🎡

Die Drehtrommel wählt zufällig einen Strafentyp aus:

1. Tippe auf das **Drehtrommel-Symbol**
2. Die Trommel dreht sich und landet auf einem Typ
3. Bestätige die Auswahl oder drehe erneut

## Strafen-Modi

| Modus | Beschreibung |
|-------|-------------|
| `euro` | Geldbetrag in Euro |
| `count` | Zählwert (z. B. Anzahl Runden) |

Der Betrag und Modus sind nach der Erfassung unabhängig voneinander editierbar.

:::info Retroaktive Sicherheit
Im `count`-Modus wird der Standardbetrag beim Erfassen eingefroren (`unit_amount`). Spätere Änderungen am Strafentyp verändern bestehende Einträge nicht.
:::

## Automatische Verliererstrafen

Wenn ein Spiel beendet wird und die Spielvorlage eine Verliererstrafe definiert, werden automatisch Strafeneinträge für alle Nicht-Gewinner angelegt.

Diese Strafen:
- sind im Protokoll mit dem **Spielnamen** als Kontext gekennzeichnet
- werden beim erneuten Bearbeiten des Spiels neu berechnet

## Abwesenheitsstrafen

Falls ein Stammspieler fehlt, können Abwesenheitsstrafen berechnet werden:

1. Tippe auf **Strafen** → **Abwesenheitsstrafen berechnen**
2. Wähle die fehlenden Stammspieler
3. Die konfigurierten Abwesenheitsstrafen werden eingetragen

Während der Berechnung zeigt der Knopf einen Ladezustand; danach meldet ein **Hinweis in der Island**,
wie viele Abwesende eingetragen wurden und wie hoch die Ø-Strafe ist — bzw. dass **niemand
gefehlt hat** und deshalb nichts eingetragen wurde. Das gilt auch beim *Neuberechnen*, wo sich
im Protokoll selbst oft nichts sichtbar ändert. Die Mitglieder- und Gästekonten werden
anschließend automatisch neu geladen.

Die Ø-Strafe wird auf **volle Cent kaufmännisch gerundet** (z. B. 2,01 € ÷ 2 Anwesende = 1,01 €).
Eingetragener Betrag, Push-Nachricht und Hinweis zeigen immer denselben Wert.

## Schnellerfassung am Tablet ⚡

:::tip Klassische Ansicht
Im Standard-Design ([neues Design](./neues-design)) erfasst du Person und Strafen in beliebiger
Reihenfolge, mehrere Strafen nacheinander und kannst direkt **Rückgängig** tippen. Der folgende
Abschnitt beschreibt die klassische Legacy-Ansicht.
:::

Die Schnellerfassung zeigt beim Buchen sofort, was passiert ist:

- **Klare Strafen-Knöpfe ohne Zahlen-Ballast**: Die Knöpfe zeigen nur Icon, Name und Einzelbetrag; wie oft eine Strafenart heute insgesamt vergeben wurde (`×3`), steht übersichtlich im **🔴 Live**-Reiter
- **Auswahl**: Mit dem Tipp auf eine Strafe ist die Auswahl aufgehoben, du kannst sofort die nächste Person
  antippen, auch bei langsamem Netz. Schlägt das Speichern fehl, nennt die Meldung Strafe und Personen; wähle
  sie dann neu
- **Aufleuchten**: Die Zeile des Spielers in der Übersicht (rechts) leuchtet kurz auf und zeigt den
  gebuchten Betrag, z. B. **+0,50 €** (bei Getränken **+🍺** / **+🥃**). So fällt eine Buchung beim
  falschen Spieler sofort auf
- **Balken pro Spieler**: Unter jedem Betrag zeigt ein Balken, wie viel der Spieler im Vergleich zum
  Spitzenreiter des Abends hat (voller Balken = höchste Summe)
- **Summe zählt hoch**: Die Gesamtsumme unten zählt bei jeder neuen Strafe zum neuen Wert hoch
- **Letzte Einträge löschen & abbrechen**: Unten in der Leiste „Letzte Einträge“ fragt ein erster Tipp auf einen Eintrag nach (`✕ löschen?`), ein zweiter Tipp löscht ihn; ein Tipp irgendwo anders bricht den Löschvorgang wieder ab

Die Animationen folgen der Systemeinstellung „Bewegung reduzieren“; Zahl und Betrag sind immer sichtbar.

## Strafe bearbeiten

1. Tippe auf das **⋮**-Menü der Strafe → **Bearbeiten**
2. Wähle den Reiter **Schnell** (Strafentyp aus der Liste) oder **Individuell** (eigenes **Icon** und **Name** frei editierbar — z. B. für Freitext-Strafen, die keinem Strafentyp entsprechen)
3. Ändere **Betrag**, **Modus** oder **Spieler**
4. Admins können zusätzlich das **Datum** ändern — die Uhrzeit wird in lokaler Zeit eingegeben und angezeigt
5. Speichern

## Strafe löschen

Tippe auf das **⋮**-Menü der Strafe → **Löschen** (rot) und bestätige im Sicherheits-Dialog.

Strafen werden **weich gelöscht** (Soft-Delete) — der Eintrag bleibt in der Datenbank, wird aber aus der Ansicht entfernt. Dies ermöglicht ein Rückgängigmachen.

Die betroffene Person erhält eine Mitteilung **„Strafe storniert“**. Ausnahme: Wird eine Buchung im
Anzahl-Modus (z. B. aus der Schnellerfassung) **innerhalb einer Minute** wieder gelöscht, bleibt es
still — auch über die Buchung wurde nichts verschickt.

## Audio-Ansagen 🔊

Jedem Strafentyp kann in der Vereinsverwaltung optional ein **Sound** zugeordnet werden — beim
Eintragen dieser Strafe wird der Ton auf dem erfassenden Gerät abgespielt. Zur Auswahl stehen
**30 Presets**, gruppiert nach Klangfamilie, sodass für jede Strafe eines Vereins ein eigener,
unverwechselbarer Ton übrig bleibt:

| Familie | Presets |
|---|---|
| **Alarme & Signale** | ⚽ Schiedsrichterpfiff · 🚨 Buzzer · 📣 Drucklufthorn · ⏰ Wecker · 📱 Handyklingeln |
| **Glocken & Klänge** | 🔔 Glocke · 🚲 Fahrradklingel · 🎺 Fanfare · ⌨️ Schreibmaschine |
| **Geld** | 💰 Kasse · 🪙 Münze fällt |
| **Komik** | 📉 Pleiten-Fanfare · 🪀 Boing · 🐌 Abwärts-Pfeife · 😩 Gestöhne · 👏 Applaus · 🐔 Huhn · 💿 Plattenkratzer · 🧮 Kreidequietschen |
| **Schläge & Brüche** | 🥁 Trommelschlag · 👊 Schlag · 🎱 Kugelklacken · 🥂 Glasbruch · 💩 Platsch |
| **Maschinen** | 🚧 Presslufthammer · 🔥 Feuerzeug · 🔫 Laser |
| **Wasser** | 💦 Wassertropfen · 🚽 Plätschern · 🚾 Klospülung |

- Sound-Auswahl beim Anlegen/Bearbeiten eines Strafentyps, mit Anhör-Vorschau je Option
- **Am Abend: Strafe gedrückt halten** — in der Schnellauswahl (Protokoll und Tablet-Schnell&shy;erfassung)
  spielt ein langer Druck auf eine Strafe deren Ton ab, **ohne** sie einzutragen. Ein kurzer Tipp
  wählt sie wie gewohnt aus. Strafen ohne Sound (oder bei abgeschalteten Audio-Ansagen) verhalten
  sich unverändert
- Club-weit ein-/ausschaltbar unter **Verein → Einstellungen → Audio-Ansagen** (Standard: an)
- Zusätzlich vom persönlichen **🎉 Feier-Effekte**-Schalter im Profil abhängig — die Vorschau per
  langem Druck folgt denselben zwei Schaltern, damit man auf Halten genau das hört, was beim
  Eintragen auch im Raum zu hören sein wird
- Es gibt keinen separaten, fest verdrahteten 0-Kegel-Ton mehr — wer einen Ton für einen Nuller
  möchte, weist den 🚨-Buzzer dem entsprechenden Strafentyp zu; der spielt dann automatisch beim
  Eintragen dieser Strafe (auch die 0-Kegel-Situation ist ja immer schon konfigurationsgesteuert)
- Alle Töne werden live per Web Audio synthetisiert (keine Audio-Dateien, kein Download) und laufen
  über einen gemeinsamen Bus mit Kompressor und kurzem Hall, damit sie bei **einer** Lautstärke-
  Einstellung des Tablets alle brauchbar laut sind

## Reihenfolge der Strafenarten

Strafenarten sind überall nach **Betrag aufsteigend** und bei gleichem Betrag **alphabetisch**
sortiert — in der Schnellauswahl, in der Verwaltung und im Konfigurations-Export. Es gibt kein
manuelles Sortierfeld mehr: Der Preis ist das, wonach am Kegelabend gesucht wird, und der Name
entscheidet Gleichstände eindeutig.

## Strafenprotokoll filtern

Im Strafenprotokoll können Einträge nach **Spieler** und/oder **Spiel** gefiltert werden:

- Tippe auf einen **Spieler-Chip** bzw. **Spiel-Chip** in der Filterliste
- Nur passende Strafen werden angezeigt
- Die Zahl in der Überschrift „⚠️ Strafen (N)" zeigt die Anzahl der **gefilterten** Einträge
- Sobald ein Filter aktiv ist, erscheint zusätzlich eine **Summen-Vorschau** („Summe (Filter): …") mit dem Gesamtbetrag der gerade sichtbaren Strafen (inkl. Gäste-Deckel)


### Farbige Spiel-Bänder

Jedes Spiel des Abends bekommt im Protokoll eine eigene Farbe: Start- und Ende-Trenner tragen sie,
und jede Strafe, die während dieses Spiels gebucht wurde, hat links einen Streifen in derselben
Farbe. So sieht man beim Scrollen sofort, welche Strafen zu welchem Spiel gehören.
