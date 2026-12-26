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

## Strafen einsprechen 🎤

Tippe beim Eintragen auf **Einsprechen** (in der Schnellerfassung auf das **Mikrofon** neben **Mehrere**) und sag,
wer was bekommt. Die App zeigt, was sie verstanden hat, und bucht erst, wenn du auf **Buchen** tippst.

| Du sagst | Gebucht wird |
|---|---|
| „Hansi zwei Pudel“ | 2 × Pudel für Hansi |
| „Bande für Hansi und Uschi“ | je 1 × Bande |
| „Hansi Pudel, Uschi Bande“ | Pudel für Hansi, Bande für Uschi |
| „alle außer Klaus eine Bande“ | Bande für alle anderen am Abend |

- Erkannt werden die Leute des Abends (Kegelname, Vor- und Nachname) und die Strafenarten des Vereins, auch wenn
  ein Wort leicht falsch verstanden wurde. „Ich“ meint dich selbst
- Passt ein Name auf zwei Leute, rät die App nicht: Er steht dann unter **Nicht zugeordnet**
- Einzelne Zeilen entfernst du mit **✕**; den verstandenen Text kannst du ändern oder ganz eintippen
- Nach dem Buchen lässt sich alles wie gewohnt zurücknehmen

:::info Browser und Datenschutz
Die Spracherkennung macht dein Browser, nicht Kegelkasse. Chrome schickt die Aufnahme dafür an Google, Safari nutzt
die Erkennung von Apple; meist ist Internet nötig. Kegelkasse erhält nur den Text und speichert keine Aufnahme.
Browser ohne Spracherkennung (z. B. Firefox) zeigen nur das Textfeld, dort hilft das Mikrofon deiner Tastatur.
:::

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

1. Öffne im Abend ⚙️ **Verwalten**
2. Tippe auf **Abwesenheitsstrafen berechnen**
3. Die konfigurierten Abwesenheitsstrafen werden eingetragen

Berechnet wird nur für Mitglieder. Wer am Abend noch nicht eingetreten war, zahlt nichts, auch wenn der Abend
später neu berechnet wird.

Während der Berechnung zeigt der Knopf einen Ladezustand; danach meldet ein **Hinweis in der Island**,
wie viele Abwesende eingetragen wurden und wie hoch die Ø-Strafe ist — bzw. dass **niemand
gefehlt hat** und deshalb nichts eingetragen wurde. Das gilt auch beim *Neuberechnen*, wo sich
im Protokoll selbst oft nichts sichtbar ändert. Die Mitglieder- und Gästekonten werden
anschließend automatisch neu geladen.

Die Ø-Strafe wird auf **volle Cent kaufmännisch gerundet** (z. B. 2,01 € ÷ 2 Anwesende = 1,01 €).
Eingetragener Betrag, Push-Nachricht und Hinweis zeigen immer denselben Wert.

## Schnellerfassung am Tablet ⚡

Du erfasst Person und Strafen in beliebiger Reihenfolge und mehrere Strafen nacheinander, jeder Tipp
auf eine Strafe speichert sofort. Wie Auswahl, Sammlung und **Mehrere** funktionieren, steht unter
[Strafen erfassen](./neues-design#strafen-erfassen-schnellerfassung-und-handy).

- **Sofort sichtbar**: An der Person erscheint kurz, was gerade gebucht wurde. So fällt eine Buchung
  bei der falschen Person gleich auf
- **Rückgängig**: Nach einer kurzen Pause zeigt die Live-Insel die **Summe** der letzten Buchungen und
  nimmt sie auf Wunsch zurück
- **Letzte Einträge**: Ein Tipp löscht einen Eintrag der letzten Minute, ältere fragen erst **Löschen?**
- **Häufigkeiten**: Wie oft eine Strafenart heute insgesamt vergeben wurde (`×3`), steht im
  **🔴 Live**-Reiter

### Bildschirm bleibt an {#bildschirm-bleibt-an}

Solange die Schnellerfassung offen ist, geht der Bildschirm nicht von selbst aus, und das Tablet
sperrt sich nicht. Nach einem Wechsel in eine andere App gilt das wieder, sobald du zurück bist. Mit
**✕** gelten die normalen Geräteeinstellungen.

Nach einem Neuladen öffnet sich die Schnellerfassung beim selben laufenden Abend von selbst wieder,
außer du hast sie vorher geschlossen oder die Seite gewechselt.

:::note Der Bildschirm geht trotzdem aus?
Das Gerät entscheidet mit: Im **Energiesparmodus** oder bei sehr niedrigem Akku kann der Browser das
Anlassen ablehnen, am besten hängt das Tablet am Ladegerät. Auf iPad und iPhone braucht die
installierte App mindestens **iOS/iPadOS 18.4**; nach einem Neuladen kann dort ein Tipp auf den
Bildschirm nötig sein. Die Ein-/Aus-Taste sperrt das Gerät immer.
:::

Die Animationen folgen der Systemeinstellung „Bewegung reduzieren“; Zahl und Betrag sind immer sichtbar.

## Strafe bearbeiten

1. Tippe auf das **⋮**-Menü der Strafe → **Bearbeiten**
2. Wähle den Reiter **Schnell** (Strafentyp aus der Liste) oder **Individuell** (eigenes **Icon** und **Name** frei editierbar — z. B. für Freitext-Strafen, die keinem Strafentyp entsprechen)
3. Ändere **Betrag**, **Modus** oder **Spieler**
4. Ändere bei Bedarf den **Zeitpunkt** — die Uhrzeit wird in lokaler Zeit eingegeben und angezeigt
5. Speichern

Bei einer Strafe im Anzahl-Modus kommt mit einem anderen Strafentyp auch dessen Betrag pro Stück. Unter
**Individuell** gibst du ihn selbst ein.

Nach dem Ende des Abends ändern, löschen und ergänzen nur noch **Admins und Kassenwarte** Strafen, und zwar
[direkt in der Historie](./historie#strafen-korrigieren).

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

## Nachtrag oder Korrektur

Übertragt ihr Strafen als Summe von Papier in die App oder gleicht ihr beides ab, legt dafür eine eigene
Strafenart an und schaltet dort **Nachtrag oder Korrektur** ein. Diese Strafen zählen nicht als höchste oder
häufigste Strafe im Abend- und Jahresrückblick und nicht bei den Vereinsrekorden. Das gilt auch für bereits
gebuchte Einträge mit diesem Namen. Eine Strafenart namens „Nachtrag“ ist schon markiert.

### Nachträge zuordnen

Wofür jede dieser Buchungen steht, legt der Kassenwart fest: in **Rückblick vorbereiten → Zahlen → Nachträge
zuordnen** (ab dem 1. Dezember). Die App ordnet nichts selbst zu.

| Art | Bedeutung | Zählt in Summen, Rängen und Abwesenheitsbeiträgen | Zählt in offenen Beträgen |
|---|---|---|---|
| **Übertrag** | alte Schulden vom Anfangsstand | nein | ja |
| **Papier-Nachtrag** | Strafen eines Abends, der auf Papier lief | ja, an diesem Abend | ja |
| **Korrektur** | gleicht App und Papier an | ja, an diesem Abend | ja |
| *Nicht zugeordnet* | noch unklar | ja | ja |

Papier-Nachträge und Korrekturen lassen sich auf den Abend verschieben, zu dem sie gehören. Zur Auswahl stehen
die Abende desselben Jahres, an denen die Person dabei war. Der Betrag bleibt gleich. Bei Gästen kann sich durch
das Verschieben ändern, was sie zahlen, weil der Gästedeckel pro Abend gilt.

**Abwesenheitsbeiträge** ändern sich durch das Zuordnen nicht von selbst. Ergibt sich für einen Abend ein neuer
Schnitt, zeigt die App für jede Person den bisherigen und den neuen Beitrag. Gebucht wird erst mit **Beiträge
anpassen**. Von Hand geänderte Beiträge bleiben, wie sie sind. Rechnest du die Abwesenheitsstrafen eines Abends
komplett neu oder bearbeitest du eines seiner Spiele, gilt sofort der neue Schnitt.

**Altgeld in der Kasse:** Darunter stehen Einnahmen, die von vor dem Jahr stammen könnten. Setz in dem Fall in der
[Kasse](kasse) das Datum der Buchung auf den 31.12. des Vorjahres, dann zählt sie zum Anfangsbestand.

Nach dem Jahresabschluss ist die Zuordnung gesperrt, bis die Saison wieder geöffnet wird.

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
