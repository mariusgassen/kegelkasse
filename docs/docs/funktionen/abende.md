---
id: abende
title: Abende
sidebar_label: Abende
---

# Abende

Ein **Abend** ist der zentrale Container für einen Kegel-Spieltag. Alle Spiele, Strafen und Getränke eines Abends werden hier zusammengefasst.

## Abend anlegen

Abende werden immer über die **Termine-Seite** gestartet – kein Ad-hoc-Start mehr.

1. Erstelle zunächst einen Termin unter **Termine** → **+ Termin**
2. Starte den Abend am Abendtag mit **▶ Abend starten** — der Knopf erscheint erst an diesem Tag

:::note
Starten kann **jedes Mitglied**, damit der Abend nicht an einem fehlenden Admin hängt.
:::

## Live-Modus 🔴

Läuft ein Abend, öffnet die App direkt in den **Live-Modus** — den ersten Reiter (🔴 **Live**)
im Abend-Bereich. Er fasst das Geschehen des Abends auf einen Blick zusammen und wird über die
bestehende Echtzeit-Aktualisierung (SSE + Polling) automatisch frisch gehalten:

- **Schnellerfassung als Hauptansicht (⚡)**: Direkt im Live-Reiter als prominente Aktionskarte und im **Protokoll** erreichbar.
- **Glückwunsch-Banner & Geburtstagsrunde (🎂)**: Hat ein aktives Mitglied am Abendtag (oder seit dem letzten Abend) Geburtstag oder Vereinsjubiläum (und hat seinen Geburtstag nicht im Profil ausgeblendet), zeigt der Live-Modus oben ein Glückwunsch-Banner — inklusive **🎂 Geburtstagsrunde**-Knopf, mit dem sich direkt eine passende Bier- oder Schnapsrunde für die Anwesenden buchen lässt.
- **Warnung bei fehlendem Spiel & Team-Auswahl direkt zum Start**: Läuft noch kein Spiel, weist eine auffällige Warnkarte direkt auf den Spielstart hin. Zu Abendbeginn (beim Starten auf der **Termine**-Seite mit Vorlagen oder direkt oben im Live-Modus, solange noch Teams/Zuweisungen fehlen oder kein Spiel gestartet wurde) lassen sich Teams direkt per Vorlage, Zufalls-Mix oder Antippen je Spieler festlegen.
- **Anzeigetafel**: das gerade laufende Spiel sowie – nur bei eingeschalteter Wurf-Erfassung –
  wer am Zug ist, wer als Nächstes wirft, der letzte Wurf und der **Spielstand** als Balken pro
  Spieler bzw. Team (Holz).
- **Kennzahlen-Zeile**: Vier einheitliche Kennzahl-Kacheln (Straf-Summe des Abends, Bierrunden, Schnapsrunden, beendete Spiele) sowie darunter eine eigene Verlaufs-Kurve, wie die Straf-Summe über den Abend gewachsen ist.
- **Strafen heute & Häufigkeiten (`×N`)**: Rangliste der anwesenden Spieler nach ihren Strafen, mit Balken auf gemeinsamer Skala (Zeilen gleiten bei Platzwechseln an ihren neuen Platz), sowie eine kompakte Übersicht der heute gebuchten **Strafenarten mit Anzahl (`×N`)**.
- **Schnellaktionen** (daumengroß): **Strafe** / **Runde** öffnen die Schnellerfassung,
  **Highlight** springt zum Highlights-Reiter, **Spiele** zum Spiele-Reiter.
- **Vollständiger Verlauf-Ticker mit Spiel-Markern**: Alle Strafen, Getränkerunden, Highlights, **🎳 Alle Neune** sowie **farbige Spiel-Start- (`▶`) und Spiel-Ende-Trenner (`🏁`)** chronologisch (neueste zuerst) — Ereignisse während eines Spiels tragen links denselben farbigen Spiel-Streifen wie im Protokoll.

:::note
Im Ticker landen von den Würfen nur die **Alle Neune** — ein Abend erzeugt hunderte Würfe, der
volle Wurf-Strom würde Strafen, Getränke und Highlights binnen eines Spiels aus dem Verlauf
drängen. Der laufende Wurf-Stand steht in der Anzeigetafel. Ist die Wurf-Erfassung im Verein
abgeschaltet, erscheinen auch die Alle-Neune-Einträge nicht.
:::

Beim Beenden des Abends verschwindet der Live-Reiter wieder, und der Abend-Bereich zeigt wie
gewohnt zuerst das Protokoll.

### Live-Insel 🏝️ & Schnellerfassungs-Cockpit

:::tip Wo finde ich was?
Die Schnellerfassung startest du aus dem Live-Reiter oder dem Protokoll, **Abend beenden** liegt
unter ⚙️ **Verwalten**. Nach einer Buchung bietet die Insel zusätzlich **Rückgängig** an.
:::

Am oberen Bildschirmrand sitzt durchgehend eine **Live-Insel** (auch über der Schnellerfassung sichtbar):

- **Laufender Abend & Spiel-Timer**: zeigt die laufende Spielzeit (`m:ss`), solange ein Spiel läuft; läuft bei geöffnetem Abend gerade **kein Spiel**, zeigt die Insel kompakt ein ruhiges, gelb abgesetztes **„Pause“** (mit abgedunkeltem Kegel-Symbol, statt rotem Alarm) damit sofort auffällt, dass noch kein Spiel läuft, ohne die Header-Buttons zu berühren. Langes Drücken klappt Lokal, aktuelles Spiel / Spieler am Zug sowie Kasse, Bier- und Schnapsrunden auf – bzw. direkt den Knopf zum Spielstart; Antippen springt direkt zum Abend.
- **Im Ruhezustand (kein aktiver Abend)**: sobald der **nächste geplante Termin** im konfigurierten Vereins-Erinnerungsfenster (`upcoming_evening.days_before`, Standard 5 Tage) liegt, zeigt die Insel ihn kompakt mit Datum/Uhrzeit (farbig nach deinem RSVP-Status) sowie aufgeklappt mit Teilnehmerzahl, Lokal und **1-Tipp-Zu-/Absage**. Liegt kein Termin in diesem Fenster, bleibt die Insel ruhig und eingeklappt (ohne dauerhaften Kontostand). Über horizontales Wegwischen an der kompakten Pill oder das **✕**-Symbol in der aufgeklappten Ansicht lässt sich ein angezeigter Termin ausblenden (und im Profil unter *Konto und Darstellung → Live-Insel im Ruhezustand* wieder einschalten); ein **Wisch über die leere Insel** holt ihn jederzeit zurück; jedes andere Insel-Ereignis oder ein neu ins Fenster rückender Termin weckt die Anzeige automatisch wieder auf.
- **Schnellerfassungs-Ereignisse**: beim Buchen von Strafen und Getränkerunden, beim Stornieren sowie beim Starten/Beenden eines Spiels zeigt die Insel sofort eine kurze Live-Quittung (z. B. Strafe, Spieler und Betrag).
- **König & Alle Neune**: kurze Feier-Einblendung direkt in der Insel.
- **Foto-Uploads & Offline-Warteschlange**: zeigt laufende Datei-Uploads sowie ausstehende Offline-Buchungen (mit **Jetzt synchronisieren**-Knopf, sobald wieder Verbindung besteht).
- **Zahlungsanfragen**: Kassenwart und Admins sehen offene Zahlungsanfragen (nicht die Benachrichtigung, sondern die tatsächlich noch ausstehende Bestätigung) direkt in der aufgeklappten Insel und können sie bestätigen oder ablehnen.
- **Am Tablet direkt loslegen**: Startest du den Abend auf einem breiten Bildschirm (ab 1024 px, z. B. Tablet quer), öffnet sich sofort die Schnellerfassung, am Handy wie gewohnt der Live-Reiter. Hat der Abend noch keine Spieler, bleibt es beim Live-Reiter; ein ohne Empfang gestarteter Abend wechselt in die Schnellerfassung, sobald er übertragen ist.
- **Bildschirm bleibt an & Neuladen**: Solange die Schnellerfassung offen ist, geht der Bildschirm nicht von selbst aus, und nach einem Neuladen öffnet sie sich beim selben laufenden Abend wieder (Details: [Bildschirm bleibt an](./strafen#bildschirm-bleibt-an)).
- **Kopfzeile der Schnellerfassung**: Oben hält eine Zeile die Mitte für die Live-Insel frei (links **✕** Schließen, rechts Strafensumme und Schnitt). Darunter steht das Spiel in einer Zeile: Name und – falls noch Teams fehlen oder Spieler ohne Team sind – ein kurzer roter Hinweis, rechts die eine passende Aktion (**Starten**, **Spiel beenden** oder ohne Spiel **Neues Spiel**). Bei eingeschalteter Wurf-Erfassung folgen **Dran** mit den nächsten Werfern, **Weiter** und im Block-Modus der Knopf zum nächsten Team, darunter die Würfe wie auf der Anzeigetafel: Kegel groß, Werfer darunter, der neueste zuerst. Einen Wurf antippen öffnet ein Blatt zum **Korrigieren** (Admins) oder **Widerrufen**; das Kegelbild (Heatmap) öffnet sich über das Zielscheiben-Symbol. Am Tablet quer steht alles in einer Zeile; auf dem Smartphone lässt sich das Spiel-Cockpit bei eingeschalteter Wurf-Erfassung auf eine kompakte Zeile einklappen (Spielname, Werfer und **Weiter**- bzw. **Starten**-Knopf bleiben direkt erreichbar, in gleicher Schriftgröße). Ohne Wurf-Erfassung ist die Spielleiste ohnehin nur eine Zeile und hat keinen Klapp-Pfeil. Neues Spiel und Spiel beenden öffnen ein Blatt von unten, die Erfassung darunter bleibt sichtbar. Unter **Neues Spiel** wählst du zuerst die Vorlage; bei Einzelspielen lässt sich das Spiel dort noch zum **Eröffnungsspiel** oder **PräsidentInnenspiel** machen, bevor **Starten** es beginnt.
- **Vergessener Spielstart**: Solange kein Spiel läuft, ist die Spielleiste farbig hervorgehoben („Kein Spiel läuft“ bzw. „Noch nicht gestartet“). Wird in dieser Zeit eine Strafe gebucht, fragt die Schnellerfassung direkt danach **„Es läuft kein Spiel“**: Mit **Starten** (bzw. **Neues Spiel**) beginnt das Spiel rückwirkend mit dieser Strafe, sie zählt also schon zum Spiel. **Ohne Spiel weiter** schaltet die Frage bis zum nächsten Spiel ab; Schließen fragt bei der nächsten Strafe erneut. Abwesenheitsstrafen und Buchungen von vor dem Öffnen der Schnellerfassung lösen die Frage nicht aus.
- **Smartphone-Layout & Team-Schnellauswahl**: auf dem Smartphone (`< lg`) zeigt die Schnellerfassung einen Umschalter **Buchen** / **Stand**; über dem Spieler-Raster stehen Ein-Tipp-Chips für ganze **Teams** sowie die **Am-Zug**-Person, um komplette Teams oder den aktuellen Werfer mit einem Tipp auszuwählen. Darunter sitzen die Getränke- und Strafen-Buttons.
- **Sonderstrafen direkt in der Schnellerfassung**: Über **Eigene oder Betrag** lassen sich auf Tablet und Smartphone einmalige Freitext- oder Betragsstrafen direkt in der Schnellerfassung eintragen, ohne ins Protokoll zu wechseln.

### Wenn der Empfang schlecht ist

Was nicht sofort ankommt, merkt sich die App und überträgt es später.

- Eine Strafe, Getränkerunde oder ein Spiel wird auch dann **nur einmal** gezählt, wenn die App sie ein
  zweites Mal schicken muss, weil die Antwort verloren ging
- Antwortet der Server beim Übertragen 30 Sekunden lang nicht auf eine solche Buchung, bricht die App ab
  und behält alles für den nächsten Versuch. Dasselbe gilt, wenn der Server gerade neu startet oder du
  erst wieder angemeldet sein musst
- Neue Buchungen während einer Übertragung gehen nicht verloren
- Eine unterbrochene Übertragung versucht es nach 30 Sekunden von selbst noch einmal
- Wurde eine Buchung gesendet, aber noch nicht beantwortet, lässt sie sich erst nach der nächsten
  Synchronisierung löschen — die App sagt das, statt sie nur scheinbar zu entfernen

## Highlights erfassen

Unter dem Spieler-/Team-Bereich gibt es einen **✨ Highlights**-Abschnitt:

- Trage denkwürdige Momente des Abends als Markdown-Text ein (`Shift+Enter` für Zeilenumbrüche, z. B. *„**Schuh** geworfen"*, *„Kugel gegen die Heizung"*)
- Highlights werden mit dem Abend gespeichert und erscheinen formatiert beim nächsten Öffnen
- Jeder Spieler des Abends kann Highlights eintragen und über das **⋮**-Menü der Highlight-Karte löschen

## Spieler verwalten

### Spieler hinzufügen

- Aus der **Stammspieler-Liste**: Wähle einen bekannten Spieler für automatische Statistikverknüpfung
- Als **Gast**: Gib einen beliebigen Namen ein

### Spieler entfernen

Tippe auf einen Spieler → **Entfernen**

:::caution
Das Entfernen eines Spielers löscht alle zugehörigen Strafen und Spielzuweisungen für diesen Abend.
:::

## Teams bilden

### Team erstellen

1. Tippe auf **Teams** → **Team hinzufügen**
2. Gib einen Namen ein
3. Weise Spieler zu

### Teams aus Vorlagen laden

Falls Vereins-Teams hinterlegt sind:

1. Tippe auf **Teams** → **Aus Vorlagen**
2. Wähle die gewünschten Vereinsteams
3. Die Teams werden mit Namen angelegt

### Team auflösen

Tippe auf ein Team → **Löschen**

## Königs-Tippspiel 👑

Das Tippspiel ist eine **Vereinseinstellung** und anfangs **aus**. Ein Vereins-Admin schaltet es unter **Verein → Einstellungen →
Königs-Tippspiel** ein. Ist es aus, siehst du in der App nichts davon: keine Tipps, keine Rangliste, keine Auszeichnungen und nichts
im Jahresrückblick. Schon abgegebene Tipps bleiben gespeichert und erscheinen wieder, sobald es eingeschaltet wird.

Bereits vorab auf der Termin-Karte (**Termine**) sowie am laufenden Abend im **Live**-Cockpit und im Reiter **Spiele** können Mitglieder bis zum Start des Eröffnungsspiels tippen, wer der nächste Kegelkönig wird:

- Bis zum Start des Eröffnungsspiels sieht man nur seinen eigenen Tipp und die Anzahl der abgegebenen Tipps.
- Sobald das Eröffnungsspiel startet (oder abgeschlossen ist), sind Tipps gesperrt und alle Tipps werden enthüllt.
- Jeder richtige Tipp bringt **+3 Extrapunkte** im **Jahresrückblick (Wrapped)**, zählt in der Saison-Rangliste (**Statistiken → Jahr**) und schaltet die Auszeichnungen **Hellseher** und **Königs-Orakel** frei.

## Abend schließen & archivieren

Wenn der Abend beendet ist:

1. Tippe auf das **Menü** des Abends
2. Wähle **Abend schließen**

Der Abend wird in die **Historie** verschoben und bleibt beendet. Strafen korrigieren Admins und Kassenwarte danach
[direkt in der Historie](./historie#strafen-korrigieren), für alles andere lässt er sich wiedereröffnen. Beides geht nicht mehr, sobald der Tag
[geprüft und gesperrt](kasse-fuehren#jahr-abschließen) ist.

Beim Beenden kannst du den **Endzeitpunkt** direkt setzen — vorausgefüllt mit dem zuletzt gespeicherten Endzeitpunkt (bzw. jetzt, falls noch keiner existiert), **in deiner lokalen Uhrzeit**. Das ist z. B. hilfreich, wenn du das Beenden am eigentlichen Kegelabend vergessen hast und den korrekten Zeitpunkt nachträglich einträgst. Alle automatisch berechneten **Abwesenheitsstrafen** verwenden diesen Endzeitpunkt statt des Bearbeitungszeitpunkts, damit sie im Strafenprotokoll chronologisch korrekt einsortiert sind.

### Abend wiedereröffnen

In der **Historie**:

1. Wähle den Abend
2. Tippe auf **Wiedereröffnen**

Der gespeicherte Endzeitpunkt bleibt beim Wiedereröffnen erhalten — beim erneuten Beenden ist er vorausgefüllt und kann unverändert übernommen oder auf einen neuen Zeitpunkt gesetzt werden.

## Echtzeit-Updates

Geöffnete Abende erhalten Änderungen anderer Benutzer per Server-Sent Events direkt in die App; ein langsamer Polling-Zyklus fängt zusätzlich Randfälle wie Start und Ende eines Abends ab. Ein manueller Reload ist nicht nötig.

## Abend löschen

Ein Abend kann unter **Historie → Abend → Löschen** dauerhaft gelöscht werden.

:::danger
Das Löschen eines Abends ist endgültig und entfernt alle Spiele, Strafen und Getränke dieses Abends.
:::

## Live-Insel

Solange ein Abend läuft, zeigt die App oben eine kleine „Dynamic Island“: kompakt 🎳 und die laufende Spielzeit bzw. „Pause“ (falls noch kein Spiel gestartet wurde). Gedrückt halten klappt sie auf (Lokal, laufendes Spiel — bei aktiver Wurferfassung auch mit dem Spieler am Zug —, Strafensumme sowie Bier- und Schnapsrunden, oder einen direkten Spiel-Start-Knopf, falls noch kein Spiel läuft); ein kurzer Tipp öffnet den Abend. Außerhalb eines Abends zeigt sie den nächsten geplanten Termin im Erinnerungsfenster (mit 1-Tipp-Zu-/Absage im aufgeklappten Zustand) und bleibt sonst ruhig im Hintergrund — und lässt sich per Wischgeste oder **✕** ausblenden (erwacht bei jedem anderen Ereignis wieder); auch App-Updates und Hinweise auf neue Versionen erscheinen dort. Sie ist nur innerhalb der App sichtbar, solange diese geöffnet ist.
