---
id: ki
title: KI-Funktionen (Claude)
sidebar_label: KI-Funktionen ✨
---

# KI-Funktionen mit Claude

Die Kegelkasse kann optional die Claude-API von Anthropic nutzen. Alle KI-Knöpfe (✨) erscheinen
**nur**, wenn der Server einen API-Schlüssel hat (Ausnahme: [eigenes Abo des Betreibers](#eigenes-claude-abo-für-den-betreiber-optional)). Ohne Schlüssel bleibt alles wie gewohnt.

## Einrichtung (Admin/Betreiber)

Den Schlüssel als Umgebungsvariable setzen und den Container neu starten:

```
ANTHROPIC_API_KEY=sk-ant-...
```

`ANTHROPIC_MODEL` legt das Standardmodell fest (Standard: `claude-opus-5-6`).

Claude Opus 5.6 setzt voraus, dass Anthropic Anfragen 30 Tage speichern darf. Wer für sein
Anthropic-Konto „Zero Data Retention“ vereinbart hat, setzt `ANTHROPIC_MODEL` auf
`claude-sonnet-5-6` und wählt im Verein Sonnet oder Haiku.

### Eigenes Claude-Abo für den Betreiber (optional)

Der Betreiber kann seine **eigenen** KI-Anfragen über sein persönliches Claude-Abo laufen lassen. Dafür
auf dem eigenen Rechner `claude setup-token` ausführen, beide Variablen setzen und neu starten:

```
CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat...
CLAUDE_CODE_USERNAME=dein-benutzername
```

- Das Abo gilt nur für das Konto mit diesem **Benutzernamen** (der Login-Name in der App). Alle anderen
  Mitglieder nutzen den API-Schlüssel: Anthropic
  [erlaubt nicht](https://code.claude.com/docs/en/legal-and-compliance), Anfragen anderer Personen über
  ein persönliches Abo zu leiten.
- Klappt es über das Abo nicht (Limit erreicht, Token abgelaufen, keine Antwort nach 90 Sekunden),
  übernimmt der API-Schlüssel. Der Grund steht im Server-Log.
- Ohne API-Schlüssel sieht nur der Betreiber die KI-Knöpfe.
- Der Token gilt ein Jahr. Es gelten die Datenschutz-Einstellungen deines Claude-Kontos, nicht die der
  API. Prüfe dort, ob deine Daten zum Training verwendet werden dürfen.

## Einstellungen im Verein

Unter **Verein → Einstellungen → ✨ KI-Funktionen** stellen Admins ein:

- **KI-Suche**, **Rückblicke** und **Vorschläge** einzeln an oder aus. Zu den Vorschlägen zählt auch das Ausfüllen beim Hochladen von [Dokumenten](dokumente). Ausgeschaltete Funktionen verschwinden
  für alle Mitglieder.
- **KI-Erklärungen im Buchungs-Check** an oder aus. Die regelbasierte Prüfung läuft immer.
- **Belege auslesen** an oder aus. Ohne lassen sich Belege weiter anhängen, nur ohne Vorschläge.
- das **Modell** (Claude Opus, Sonnet oder Haiku). Opus schreibt am besten, Haiku ist am günstigsten.
- das **Modell für die Suche** getrennt davon (Standard: Haiku – die Suche beantwortet kurze Fragen aus einem fertigen Auszug, dafür genügt das günstigste Modell).
- den **Basis-Prompt** für den Abendrückblick. Das ist die Anweisung an die KI (Stil,
  Länge, Schwerpunkte); „Standard“ stellt den mitgelieferten Text wieder her. Zusätzliche Hinweise beim
  Erstellen kommen darauf noch obendrauf. Bei einem eigenen Prompt sollte der Hinweis „nur Fakten aus den
  Daten“ drinbleiben, sonst kann die KI Dinge erfinden.
- die **maximale Anzahl KI-Anfragen pro Stunde** für den ganzen Verein (Standard 30, höchstens 200),
  damit die Kosten im Rahmen bleiben.

Der API-Schlüssel selbst steht nur in der Umgebungsvariable. Er wird nie in der Datenbank gespeichert
und in der App nicht angezeigt. Die Karte zeigt nur, ob er gesetzt ist.

## ✨ KI-Suche: Fragen an die Kegelkasse

In der Suche (🔍 oben oder Strg/Cmd+K) kannst du eine Frage eintippen, z. B. *„Wann ist der nächste
Termin?“*, *„Was kostet ein Pudel?“* oder *„Wie aktiviere ich Benachrichtigungen?“*. Mit **Enter** oder
dem Knopf **✨ KI fragen** antwortet Claude kurz.

- Fragen zum **Verein** beantwortet sie aus den Daten, die du in der App ohnehin sehen kannst: kommende
  Termine (mit deiner Zu-/Absage), die letzten Abende mit König und Spielsiegern, Strafenkatalog,
  Spielvorlagen, Neuigkeiten, Kegelfahrten, Abstimmungen und die Mitgliederliste (nach Kegelname).
- Fragen zur **Bedienung** beantwortet sie aus dieser Dokumentation. Unter der Antwort stehen die
  passenden Doku-Abschnitte zum Nachlesen.
- **Anweisungen sind anklickbar:** „Geh zu **Kasse → Konten**“ ist ein Knopf, der dich direkt dorthin
  bringt (auch zu einem bestimmten Termin, einer Ankündigung oder ins Profil). Doku-Verweise öffnen die
  Dokumentation in einem neuen Tab. Admin-Seiten werden nur Admins angeboten.
- Fragen zur **Kasse** beantwortet sie aus den Monatsständen, Buchungen und Konten, die jedes Mitglied
  in der [Kasse](kasse) sieht, z. B. *„Warum sind im November nur 40 € mehr in der Kasse?“*, *„Wofür haben wir
  dieses Jahr am meisten ausgegeben?“* oder *„Wer hat im Oktober eingezahlt?“*. Sie kennt Kassenbestand und
  Vereinsvermögen am Ende jedes Monats und die einzelnen Buchungen des Zeitraums, nach dem du fragst.

Die Antwort stammt von einer KI und kann Fehler enthalten. Die Dokumentation erreichst du außerdem
jederzeit über den Link unten in der Suche und im Profil.

Suchbegriff und Antwort bleiben erhalten, auch wenn du einem Link folgst: Öffnest du die Suche erneut, steht dort noch alles, sodass du bei einer mehrstufigen Anleitung Schritt für Schritt zurückkehren kannst (bis zum Neuladen der App).

## ✨ KI-Rückblick

- **Abend:** In der Historie (📅 Termine → aufgeklappter Abend) schreibt „KI-Rückblick“ einen
  lustigen Stammtisch-Bericht über König, Spielsieger, Strafen, Getränke und Highlights.
  Die KI kennt die Teams des Abends (Team-Siege werden mit den Mitgliedern genannt) und die
  Vereinshistorie: Nummer des Abends im Jahr, Vergleich zum Schnitt und Strafen-Rekord, Königstitel
  und Anwesenheitsserien sowie fehlende Stammmitglieder. Gäste (auch ausgetretene Mitglieder) sind
  als solche markiert und werden nicht als Mitglieder behandelt. Auch bekannt sind Erstbesuche,
  Rückkehrer nach längerer Pause (ab 3 verpassten Abenden) und das Präsidentenspiel. Was nicht erfasst wurde (z. B. kein
  Highlight), erwähnt sie nicht und erfindet nichts dazu.
- **Jahresrückblick vorstellen:** Ab Dezember arbeitet der Kassenwart im Gespräch mit der KI ein
  [Manuskript](statistiken#rückblick-vorbereiten-kassenwart) für das erste Kegeln des neuen Jahres aus.
- **Zusätzliche Hinweise:** Vor dem Schreiben kannst du beim Abendrückblick optional einen
  Wunsch eingeben (z. B. „Karls Geburtstag erwähnen“). Er gilt nur für diesen Rückblick und ergänzt
  die Vorgaben der KI.

Der Text erscheint in einem Fenster, in dem du ihn anpassen, kopieren oder neu schreiben lassen
kannst. Mitglieder des Vergnügungsausschusses und Admins können ihn direkt als **Neuigkeit** posten.
Nichts wird ohne deinen Klick veröffentlicht. Der Text wird als Vorschau mit Formatierung (Fett, Kursiv, Listen,
Überschriften) angezeigt; über „Bearbeiten“ änderst du den Markdown-Rohtext. Neuigkeiten rendern denselben Markdown.

## ✨ Vorschläge

- **Strafenarten** (Verein → Strafen): Claude schaut, welche Strafen ihr oft von Hand eintragt, und
  schlägt fehlende Katalog-Einträge mit Betrag vor. Ein Tipp übernimmt den Vorschlag ins Formular,
  gespeichert wird erst mit „Hinzufügen“.
- **Kegelname** (Mitglied bearbeiten): drei Spitznamen-Ideen aus Statistik und Vorname. Ein Tipp
  trägt den Namen ins Feld ein.

## 🔍 Buchungs-Check (Kassenprüfung)

Im Tab **🔍 Prüfung** der Kasse (für Admins und Kassenprüfer) prüft der Buchungs-Check einen
Zeitraum vor der Kassenprüfung auf. Im Detail einer Prüfung ist der Zeitraum schon vorbelegt:

- mögliche **Doppelbuchungen** (gleiche Person, gleicher Betrag, höchstens 3 Tage auseinander;
  bewusst verknüpfte Buchungspaare zählen nicht),
- **ungewöhnliche Beträge** (mindestens 4× der übliche Betrag und mindestens 50 €),
- **Auszahlungen ohne Notiz**, Buchungen mit **Datum in der Zukunft** und **nachträglich bearbeitete**
  Buchungen.

Diese Regeln laufen auch **ohne** KI. Mit Schlüssel ergänzt Claude zu jedem Treffer eine kurze
Einschätzung, was die Prüfer nachfragen sollten, und eine Zusammenfassung.

## 📎 Belege auslesen

Hängst du beim Buchen einer Ausgabe ein Foto oder PDF an, liest Claude den Beleg und schlägt Betrag,
Datum, Beschreibung und [Kategorie](kasse#kategorie-und-beleg) vor. Gebucht wird erst, wenn du geprüft
und gespeichert hast. Unlesbares und Beträge in fremder Währung bleiben leer, eigene Eingaben werden
nicht überschrieben. Klappt das Auslesen nicht, füllst du das Formular von Hand aus.

## Datenschutz

An Claude geht nur, was die jeweilige Funktion braucht:

- Mitglieder erscheinen mit **Kegelname**, sonst nur mit **Vorname**; Gäste nur mit Vorname. Beim Abendrückblick geht bei Mitgliedern mit Kegelname zusätzlich der **Vorname** mit, damit die KI richtig gendern kann (z. B. Königin); sie nennt ihn nicht im Text.
- Keine E-Mail-Adressen. Kontostände einzelner Personen nur bei Fragen zur Kasse.
- Beim Vorbereiten des Jahresrückblicks gehen die Rohdaten des Jahres raus: Teilnehmer, Strafen und
  Getränke je Abend, Spiele, Königstipps, Umfrageergebnisse, Ein- und Austritte sowie die Vereinskasse mit
  Summen und den größten Ausgaben samt Beschreibung.
- Bei der KI-Suche gehen nur Daten raus, die das fragende Mitglied selbst sehen kann. **Buchungen und
  Kontostände** sind nur dabei, wenn die Frage die Kasse betrifft: die Summen aller Monate, die Buchungen des
  gefragten Zeitraums und die aktuellen Konten. Echte Namen von Mitgliedern und Gästen werden auch in Notizen und
  Beschreibungen durch Kegelname oder Vorname ersetzt, E-Mail-Adressen und IBANs entfernt. Namen von Leuten, die
  nicht in der App stehen, erkennt die Kegelkasse in Notizen nicht.
- Beim Buchungs-Check gehen **nur die auffälligen Buchungen** raus (Kegelname/Beschreibung, Betrag,
  Datum, Notiz) plus die Mediane des Zeitraums, nicht das ganze Kassenbuch.
- Beim Auslesen eines Belegs geht **das Foto oder PDF selbst** an Claude, mit allem, was darauf steht.
  Wer das nicht möchte, schaltet **Belege auslesen** in den Einstellungen aus.
