---
id: kasse-fuehren
title: Kasse führen
sidebar_label: Kasse führen
---

# Kasse führen

Diese Anleitung ist für den **Kassenwart** und die **Admins**. Beide dürfen in der Kasse dasselbe. Nur
PayPal und IBAN stellen allein die Admins ein. Was die einzelnen Ansichten zeigen, steht unter [Kasse](kasse).

Alles Nötige findest du unter **Kasse → Kassenwart**: gemeldete Zahlungen, den Kassenbestand mit Export, offene
Beträge, ausgetretene Mitglieder ohne Abrechnung, die letzte Kassenprüfung und die automatischen Erinnerungen.
Admins kommen von dort auch zu PayPal und IBAN.

Zum Buchen brauchst du eine Internetverbindung.

## Nach jedem Abend

1. **Abend prüfen.** Stimmen die Strafen? Du kannst sie auch nach dem Abend noch
   [korrigieren](historie). Die Strafen stehen von selbst auf den Konten, du buchst sie nicht.
2. **Zahlungen bestätigen.** Hat jemand eine Zahlung gemeldet, steht sie oben auf der Kassenwart-Seite. Schau
   zuerst in PayPal oder auf das Vereinskonto. Ist das Geld da, tippe auf **Zahlung bestätigen**, sonst auf
   **Ablehnen**.
3. **Ausgaben buchen**, zum Beispiel die Bahnmiete, am besten gleich mit Beleg.
4. **Kassenbestand vergleichen.** Er muss mit PayPal, Vereinskonto und Barkasse zusammen übereinstimmen.
5. **Schuldner erinnern**, wenn noch etwas offen ist.

:::caution Nicht doppelt buchen
Eine bestätigte Zahlung ist gebucht. Trage sie nicht zusätzlich über **+ Buchung** oder **Begleichen** ein.
:::

## Was buche ich wie?

Willst du erst nachsehen, tippe unter **Kassenwart** auf die Person. Ihr Konto öffnet sich mit allen Strafen und
Zahlungen, und du kannst auch dort **Begleichen** oder **Zahlung buchen**.

| Fall | So geht es |
|------|------------|
| Mitglied hat gezahlt und es gemeldet | **Zahlung bestätigen** |
| Mitglied hat gezahlt, aber nichts gemeldet | Unter **Kassenwart** bei der Person **⋮ → Begleichen**, Betrag prüfen, **Zahlung buchen** |
| Mitglied zahlt nur einen Teil | Genauso, mit dem kleineren Betrag. Der Rest bleibt offen |
| Mitglied zahlt mehr als nötig | Den ganzen Betrag buchen. Der Rest wird Guthaben und mit den nächsten Strafen verrechnet |
| Der Verein bezahlt etwas | **+ Buchung → Verein → Ausgabe** |
| Der Verein nimmt etwas ein (Zuschuss, Spende) | **+ Buchung → Verein → Einnahme** |
| Mitglied hat etwas für den Verein ausgelegt | **+ Buchung → Mitglied → Einzahlung**, dazu **Als Vereinsausgabe verbuchen** |
| Verein zahlt einem Mitglied Geld aus | **+ Buchung → Mitglied → Auszahlung** |
| Ein Mitglied übernimmt die Kosten eines Gastes | Unter **Kassenwart** beim Gast **⋮ → Übertragen** |

### Beispiel: Auslage

Hansi hat 60 € Bahnmiete bezahlt und schuldet der Kasse 15 €.

1. **+ Buchung → Hansi → Einzahlung**, 60 €, **Als Vereinsausgabe verbuchen**, Beschreibung „Bahnmiete“.
   Hansi hat jetzt 45 € Guthaben. Die Ausgabe von 60 € steht im Kassenbuch, der Kassenbestand ändert sich nicht.
2. Das Guthaben kann stehen bleiben und wird mit den nächsten Strafen verrechnet. Oder du überweist Hansi die
   45 € und buchst **+ Buchung → Hansi → Auszahlung**, 45 €. Das Konto steht wieder auf 0 €.

:::caution Auszahlung heißt: Geld verlässt die Kasse
Eine **Auszahlung** bei jemandem mit offenem Betrag macht die Schuld größer. Zahlt die Person ihre Schuld,
ist das eine **Einzahlung**.
:::

### Welches Datum gilt?

Es zählt der Tag, an dem gezahlt wurde. Bei einer bestätigten Zahlung ist das der Tag, an dem das Mitglied sie
gemeldet hat. **Begleichen** bucht auf heute. Bei **+ Buchung** kannst du ein anderes Datum wählen, wenn du
etwas nachträgst.

### Gäste

Für Gäste buchst du nur, wenn nach dem Abend etwas offen geblieben ist. Andere Kosten entstehen bei Gästen
nicht. Beide Wege stehen unter **Kassenwart** beim Gast hinter **⋮**: **Begleichen**, wenn der Gast selbst
zahlt, oder **Übertragen**, wenn ein Mitglied die Kosten übernimmt.

## Schuldner erinnern

**Schuldner erinnern** schickt sofort eine Mitteilung an alle Mitglieder mit offenem Betrag. Es gibt keine
Rückfrage und keine Auswahl. Gäste bekommen keine Mitteilung.

Automatische Erinnerungen sind anfangs aus. Unter **Kassenwart → Automatische Erinnerungen** schaltest du sie ein:

- **Wöchentliche Schulden-Erinnerung** an einem Wochentag deiner Wahl, ab einem Mindestbetrag
- **Schulden am Kegeltag**
- **Ausstehende Zahlungsanfragen** für Kassenwart und Admins, wenn eine Anfrage zu lange offen ist

Alle übrigen Erinnerungen stellt ein Admin unter **Verein → Verwaltung → Einstellungen** ein.

## Fehler korrigieren

Im **Kassenbuch** steht hinter jeder Buchung **⋮** mit **Bearbeiten** und **Löschen**. Gelöschte Buchungen
zählen nicht mehr mit, bleiben aber für die Kassenprüfung nachvollziehbar.

Manche Buchungen gehören zusammen. Änderst oder löschst du eine davon, geht die andere mit:

- bei einer **Auslage** die Gutschrift und die Vereinsausgabe
- bei einer **Übertragung** die Buchung des Gastes und die des Mitglieds

| Fehler | Lösung |
|--------|--------|
| Falscher Betrag oder falsches Datum | **Bearbeiten** |
| Falsche Person | **Löschen** und neu buchen |
| Zahlung doppelt gebucht | Eine der beiden löschen |
| Einzahlung statt Auszahlung gewählt | **Bearbeiten** und die Richtung ändern. Bei einer Übertragung: löschen und neu anlegen |
| Zahlung bestätigt, aber das Geld kam nicht | Die Buchung im Kassenbuch löschen |

### Der Kassenbestand stimmt nicht

Meist fehlt eine Buchung oder eine ist doppelt. Geh das Kassenbuch und die Umsätze bei PayPal und Bank Monat
für Monat durch: Jede Monatszeile zeigt den Stand am Monatsende. Vergleiche immer den **Kassenbestand**, nicht das
Vereinsvermögen. Im Vereinsvermögen steckt auch Geld, das noch niemand bezahlt hat.

## Wenn jemand austritt

Den Austritt trägt ein **Admin** unter **Verein → Mitglieder** ein. Entweder rechnet der Admin gleich ab, oder das
Konto bleibt offen. Offene Konten stehen auf der Kassenwart-Seite unter **Ausgetreten, noch nicht abgerechnet**.
Ein Tipp auf die Person zeigt ihr Konto, **⋮ → Konto abrechnen** schließt es ab:

- Ein **offener Betrag** wird abgeschrieben. Der Kassenbestand ändert sich dadurch nicht.
- Ein **Guthaben** wird als Auszahlung gebucht. Überweisen musst du es selbst.

Danach steht die Person unter **Bekannte Gäste**. Zahlt sie ihre Schulden noch, buche die Zahlung **vor** dem
Abrechnen.

## Jahr abschließen

Ein Jahr schließt ihr mit der [Kassenprüfung](kasse#kassenprüfung--prüfung) ab. Einen eigenen Jahresabschluss
gibt es nicht mehr.

1. Buche alles, was zum alten Jahr gehört, und vergleiche den Kassenbestand mit PayPal, Bank und Barkasse.
2. Lege unter **Kasse → Mehr → Prüfung** eine **Neue Prüfung** an. Bis Ende Juni ist das Vorjahr schon eingestellt.
3. Die Kassenprüfer sehen sie durch und bestätigen sie.

Mit der Bestätigung ist der Zeitraum **gesperrt**: Seine Abende, Strafen, Buchungen, Belege und Fahrtkosten
lassen sich nicht mehr ändern. Gebucht wird dabei nichts, offene Beträge und Guthaben laufen einfach weiter.

### Doch noch etwas ändern

1. Der Kassenprüfer zieht seine Unterschrift zurück. Haben mehrere bestätigt, müssen es alle tun.
2. Du korrigierst die Buchung.
3. Du legst eine neue Prüfung an. Die alte lässt sich nicht mehr bestätigen, weil ihre Zahlen nicht mehr stimmen.
