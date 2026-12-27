---
id: admin
title: Admin
sidebar_label: Admin
---

# Rollen: Vereins-Admin, IT-Admin & Kassenwart

Die Vereinsverwaltung ist in Kegelkasse klar nach Verantwortlichkeiten aufgeteilt, wobei eine Person auch mehrere Rollen gleichzeitig tragen kann:

- **🔑 Vereins-Admin (`admin`)**: Fachliche Vereinseinstellungen, Regelkatalog (Strafentypen, Spielvorlagen, Teams, Nadeln), Mitgliederverwaltung, Rollenvergabe sowie offizielle Beschlussdokumente (Satzung & Geschäftsordnung).
- **🛠️ IT-Admin (`it_admin`)**: Technische Einstellungen und Integrationen (SMTP/E-Mail, Telegram-Bot, KI-Konfiguration, JSON-Konfigurations-Export/Import sowie Erneuerung von iCal- und TV-Scoreboard-Tokens).
- **💰 Kassenwart (`treasurer`)**: Buchungen (Ein-/Auszahlungen, Vereinsausgaben), Zahlungsanfragen, Zahlungserinnerungen, Jahre sperren, Berichtsexport und Einfrieren von Kassenprüfungen. *(Solange im Verein noch kein Kassenwart ernannt ist, übernimmt der Vereins-Admin diese Aufgaben kommissarisch.)*

---

## Vereinseinstellungen

Die Einstellungen unter **Verein → Einstellungen** sind nach Rolle gegliedert:

- **Allgemein & Betrieb (Vereins-Admin)**:
  - **Vereinsname** und **Spiellokal** (Standardveranstaltungsort) festlegen
  - **Vereinsfarben** (Primär-, Sekundär- und Hintergrundfarbe) sowie **Vereinslogo** anpassen
  - **Vereinslogo als App-Icon** für alle Mitglieder einschalten ([App-Icon](../funktionen/app-icon))
  - **Sonderstrafen & Limits** (Gästestrafen-Limit, Nicht-Absage-Strafe, Nadelstrafe), **Wurf-Erfassung**, **Audio-Ansagen**, **öffentliche Termine**, **PayPal.me-Link** und **Bankverbindung** konfigurieren
- **Benachrichtigungen & Integrationen (IT-Admin)**:
  - **E-Mail (SMTP)** und **Telegram-Bot** einrichten und per Testnachricht prüfen
  - **KI-Assistent** (Modelle, Limits, eigene Prompts für Rückblicke) konfigurieren
  - **Konfiguration exportieren/importieren** sowie geheime **iCal- und TV-Scoreboard-Tokens** rotieren

---

## Konfiguration exportieren / importieren (IT-Admin)

Unter **Verein → Einstellungen → Benachrichtigungen & Integrationen → Konfiguration exportieren/importieren** kann der **IT-Admin** die Grundeinrichtung
des Vereins als JSON-Datei sichern oder in einen anderen Verein übernehmen — praktisch, um z. B. einen
Test- oder Staging-Verein mit derselben Einrichtung wie der Live-Verein zu starten.

**Enthalten:** Strafenarten, Spielvorlagen, Vereinsteams, Vereinsnadeln sowie die Grundeinstellungen
(Spiellokal, Vereinsfarben, Gästestrafen-Limit, Sonderstrafen, Standard-Startzeit, Wurf-Erfassung,
Audio-Ansagen).

**Nicht enthalten:** Mitglieder, Kegelabende, Zahlungen, das hochgeladene Logo, der PayPal.me-Handle, die Bankverbindung
sowie die geheimen iCal-/TV-Scoreboard-Links — diese sind persönliche bzw. vereinsspezifische Geheimnisse
und werden nie mit exportiert.

:::danger
Ein **Import ersetzt** die aktuellen Strafenarten, Spielvorlagen, Teams und Nadeln des Zielvereins
vollständig durch die importierte Konfiguration. Mitglieder, Kegelabende und Zahlungen bleiben davon
unberührt. Vor dem Import erscheint ein Bestätigungs-Dialog mit der Anzahl der enthaltenen Einträge.
:::

---

## Mitglieder einladen & Rollen verwalten (Vereins-Admin)

### Einladungslink erstellen

1. Gehe zu **Mitglieder**
2. Tippe beim gewünschten Stammspieler auf **Einladungslink erstellen**
3. Teile den einmaligen Registrierungslink oder QR-Code mit dem Mitglied

:::info
Der Link ist ein Einmaltoken. Nach der Registrierung ist er ungültig.
:::

### E-Mail-Adressen ansehen und bearbeiten

Unter **Verein → Mitglieder** zeigt der Bearbeiten-Dialog jedes Eintrags (Mitglieder **und** Gäste) das Feld **E-Mail** — nur für Vereins-Admins sichtbar. Es gibt **genau eine Adresse pro Person** — für Mitglieder wie für Gäste, mit oder ohne Konto. Sie wird für Benachrichtigungen, Passwort-Zurücksetzen und die [Gäste-Erinnerung](../funktionen/termine#gastanfragen) genutzt und ist dieselbe, die die Person in ihrem Profil sieht und dort ebenfalls ändern kann. Eine Adresse, die schon ein anderes Konto nutzt, wird abgelehnt; leer lassen löscht sie. Die Anmeldung läuft primär über den **Benutzernamen**, die E-Mail-Adresse ist dafür nur eine Alternative. Wer noch keine Adresse hat, hat einfach keine (es werden keine Ersatzadressen mehr erzeugt).

### Mitglied mit Stammspieler verknüpfen

Wenn ein Benutzeraccount zu einem bestehenden Stammspieler gehört:

1. Gehe zu **Mitglieder**
2. Tippe auf das Mitglied
3. Wähle **Mit Roster verknüpfen** und wähle den passenden Eintrag

Das ermöglicht korrekte Statistiken über alle Abende.

### Vereinsrollen verwalten

1. Tippe unter **Mitglieder** auf ein aktives Mitglied mit Benutzerkonto
2. Wähle **Rollen verwalten**
3. Aktiviere oder deaktiviere die gewünschten Vereinsrollen (**Admin**, **IT-Admin**, **Kassenwart**, **Kassenprüfer**, **Vergnügungsausschuss**, **Zeugwart**)

### App-Zugang sperren, Austritt und Rückkehr

- **App-Zugang sperren**: sperrt nur die Anmeldung und entzieht die Vereinsrollen. Die Person bleibt Mitglied, Strafen laufen weiter. Gesperrte Konten blendest du über das Menü neben der Suche ein und gibst sie dort mit **Entsperren** wieder frei
- **Austritt …**: beendet die Mitgliedschaft ab dem angegebenen Tag, auch rückwirkend. Statistiken bleiben erhalten. Ist das Konto nicht ausgeglichen, wählst du:
  - **Später abrechnen**: Strafen und Kontostand bleiben sichtbar. In der Liste steht „Ausgetreten seit …, noch nicht abgerechnet“, und im Menü der Person findest du **Konto abrechnen** und **Austritt zurücknehmen**. Abrechnen kann dann auch der Kassenwart
  - **Jetzt abrechnen**: Guthaben wird ausgezahlt, Offenes abgeschrieben. Die Person steht danach unter **Bekannte Gäste**
- Ist das Konto beim Austritt schon ausgeglichen, entfällt die Frage und die Person steht gleich unter **Bekannte Gäste**
- **Gast als Mitglied aufnehmen**: Beim Aufnehmen legst du den Einstand und **„Mitglied seit“** fest (Standard: heute). Der Einstand wird als Schuld des Mitglieds und zugleich als Einnahme des Vereins gebucht; beide Buchungen sind verknüpft und werden zusammen geändert oder storniert. Abende davor zählen weiter als Gastabende — mit Gäste-Deckel und ohne Abwesenheitsstrafen. Das Datum lässt sich später beim Bearbeiten des Mitglieds ändern. Kommt ein ehemaliges Mitglied zurück, gibst du den Tag des Wiedereintritts an: Die früheren Mitgliedsabende bleiben ungedeckelt, die Abende dazwischen zählen als Gastabende.
- **Mitgliedszeiten**: Eine Mitgliedszeit beginnt mit **Zu Mitglied machen** oder **Wieder eingetreten** und endet mit **Austritt …**, jeweils mit Datum, auch rückwirkend. Beim Bearbeiten korrigierst du die eingetragenen Tage oder löschst eine falsche Zeit. **„Mitglied seit“** darf leer bleiben, wenn die Person schon vor der App Mitglied war. Ehemalige Mitglieder stehen unter **Bekannte Gäste** mit ihren Zeiten. Änderungen wirken auf Gästedeckel und Abwesenheitsstrafen, also auch auf den Kontostand
- **Frühere Pause nachtragen**: Über **Austritt …** den damaligen Austrittstag eintragen, danach **Wieder eingetreten** mit dem Tag der Rückkehr wählen und den Eintrittsbeitrag leeren. Vereinsrollen musst du danach neu vergeben

---

## Admin-Audit-Log (Revisionssicheres Änderungsprotokoll)

Unter **Verein → Audit-Log** (nur für **Vereins-Admins** sichtbar) protokolliert Kegelkasse automatisch und unveränderlich (append-only), **wer wann welche Buchung, Strafe, Vereinseinstellung oder Mitgliederänderung vorgenommen hat**:

- **Erfasste Bereiche:**
  - **Kasse:** Ein-/Auszahlungen, Vereinsausgaben (inkl. Kegelfahrt-Ausgaben), Belege (angehängt, ausgetauscht, entfernt; ohne Inhalt und Dateiname), Kassenprüfungen (erstellen, signieren, löschen), Zahlungsanfragen (bestätigen/ablehnen), Gastkosten-Überträge sowie Saisonabschlüsse und Wiedereröffnungen.
  - **Strafen:** Angelegte, geänderte und stornierte Strafen (inkl. Spielstrafen, Abwesenheitsstrafen, Bereinigung seit Deaktivierung und Offline-Sync) sowie Änderungen/Löschungen an Abenden.
  - **Einstellungen:** Vereinseinstellungen, Strafentypen, Spielvorlagen, Vereinsteams, Vereinsnadeln, Erinnerungs-, E-Mail- und Telegram-Einstellungen, Token-Rotationen sowie Konfigurations-Importe *(Passwörter, Bot-Tokens, SMTP-Zugangsdaten und geheime Links werden dabei niemals im Klartext protokolliert)*.
  - **Mitglieder:** Rollenänderungen (inkl. Kassenprüfer), Einladungslinks, Anlegen/Bearbeiten, Sperren/Entsperren des App-Zugangs, Austritt und Zusammenführen von Mitgliedern.
- **Vorher-/Nachher-Snapshot:** Jeder Eintrag speichert den handelnden Akteur, den Zeitstempel sowie die geänderten Felder im Vorher-/Nachher-Vergleich.
- **Filter & CSV-Export:** Einträge lassen sich nach Kategorie, Akteur, Zeitraum oder Suchbegriff filtern und als CSV-Datei exportieren.

---

## Stammspieler verwalten

Stammspieler sind die **dauerhafte Spielerliste** des Vereins — unabhängig davon, ob ein Benutzeraccount existiert.

### Stammspieler anlegen

1. **Verein → Stammspieler** → **Hinzufügen**
2. Gib **Name** und optional einen **Spitznamen** ein
3. Speichern

### Stammspieler zusammenführen

Falls zwei Einträge dieselbe Person sind:

1. Tippe auf einen Stammspieler → **Zusammenführen**
2. Wähle den Eintrag, der erhalten bleiben soll
3. Alle verknüpften Daten werden auf den verbleibenden Eintrag übertragen

Übertragen werden gespielte Abende, geplante Gäste-Einträge, Kassen- und Strafeneinträge, Termin-Antworten (RSVPs), Pins sowie die Verknüpfung zum App-Nutzer. Der aufgegebene Eintrag wird danach nur deaktiviert und bleibt so in der Historie sichtbar.

Das funktioniert genauso für **Gäste**: Tippe in der Liste „Bekannte Gäste" auf einen Gast → **Zusammenführen**. Angeboten werden die anderen bekannten Gäste — z. B. um eine per Formular angemeldete und eine manuell angelegte Version derselben Person zusammenzulegen. Bereits gespielte Gäste lassen sich nicht löschen, aber auf diese Weise zusammenführen.

---

## Strafentypen verwalten

Strafentypen sind die verfügbaren Strafenkategorien (z. B. „Handy klingelt", „Zu spät").

### Strafentyp anlegen

1. **Verein → Strafentypen** → **Hinzufügen**
2. Fülle aus:
   - **Icon** (Emoji)
   - **Name**
   - **Standardbetrag** (in € oder Anzahl)
   - **Modus**: `euro` (Geldbetrag) oder `count` (Zähler)
   - **Reihenfolge** (Sortiernummer)
3. Speichern

:::tip
Im `count`-Modus wird der Standardbetrag bei Erfassung eingefroren — rückwirkende Änderungen des Standardbetrags verändern bestehende Einträge nicht.
:::

### Strafentyp bearbeiten / löschen

- Tippe auf den Typ → **Bearbeiten** oder **Löschen**
- Gelöschte Typen sind weich gelöscht (Soft-Delete) und bleiben in bestehenden Strafenprotokollen erhalten

---

## Spielvorlagen verwalten

Spielvorlagen beschleunigen die Erfassung von Standardspielen.

### Vorlage anlegen

1. **Verein → Spielvorlagen** → **Hinzufügen**
2. Fülle aus:
   - **Name** (z. B. „Klassiker")
   - **Beschreibung**
   - **Gewinner-Typ**: `team`, `individual` oder `either`
   - **Eröffnungsspiel**: Markiert dieses Spiel als Eröffnungsspiel (König) — nur bei Einzelspielen
   - **Standard-Verliererstrafe**: Welche Strafe erhalten Verlierer automatisch?
3. Speichern

Die Vorlagen stehen überall – in der Verwaltung, beim Anlegen eines Spiels und in der Schnellerfassung – alphabetisch nach Name sortiert. Bearbeiten ändert die Reihenfolge nicht.

---

## Teams verwalten

Vereins-Teams können als Vorlage für Abenteams genutzt werden.

1. **Verein → Teams** → **Hinzufügen**
2. Gib einen **Teamnamen** und eine **Farbe** ein
3. Speichern

Beim Erstellen eines Abends können diese Teams als Startvorlage geladen werden.

---

## Mitgliedskonten & Zahlungen

Die Kasse führt der **Kassenwart**. Solange keiner ernannt ist, übernehmen das die Admins. Wie du Zahlungen
buchst, korrigierst und Mitglieder erinnerst, steht unter [Kasse führen](../funktionen/kasse-fuehren).

Gibt es einen Kassenwart, siehst du unter **Kasse → Kassenwart** weiterhin alles, auch gemeldete Zahlungen.
Bestätigen und buchen kann nur er. Bei dir bleiben zwei Fälle: der Eintrittsbeitrag bei **Zu Mitglied machen** und
**Jetzt abrechnen** beim Austritt.

---

## PayPal.me konfigurieren

Mitglieder können Schulden direkt per PayPal begleichen, wenn ein PayPal.me-Handle hinterlegt ist.

1. **Verein → Verwaltung → Einstellungen → Zahlungen** → **PayPal.me Handle**
2. Gib deinen PayPal.me-Benutzernamen ein (z. B. `meinverein`)
3. Speichern

Mitglieder sehen dann im Profil unter **Mein Konto** einen direkten PayPal-Link.

---

## Bankverbindung für den GiroCode hinterlegen

Mit einer Bankverbindung bekommen Mitglieder mit offenem Betrag einen **GiroCode**: einen QR-Code, der
in der Banking-App Empfänger, IBAN, den exakten Betrag und den Verwendungszweck ausfüllt. Das geht
neben PayPal oder ganz ohne.

1. **Verein → Verwaltung → Einstellungen → Zahlungen** (Bereich mit dem PayPal.me Handle)
2. **Kontoinhaber** genau so eintragen, wie das Konto bei der Bank geführt wird. Banken gleichen den
   Namen beim Überweisen ab und warnen bei Abweichungen
3. **IBAN** eintragen. Tippfehler erkennt die App an der Prüfziffer
4. Speichern

Zum Entfernen beide Felder leeren und speichern.

- **Ändern** kann die Bankverbindung nur der Vereins-Admin. Jede Änderung steht mit altem und neuem
  Wert im [Audit-Log](#admin-audit-log)
- **Sehen** können sie alle angemeldeten Mitglieder des Vereins, weil sie dorthin überweisen
- Möglich sind Konten aus dem Europäischen Wirtschaftsraum (EU, Island, Liechtenstein, Norwegen)

Der **Verwendungszweck** ist immer gleich aufgebaut: `Kegelkasse M12 Hansi`. `M12` ist die feste Nummer
des Mitglieds in der App und bleibt auch nach einer Umbenennung gleich. So lässt sich eine Überweisung
auf dem Kontoauszug eindeutig zuordnen.

---

## Zahlungsanfragen bestätigen

Meldet ein Mitglied eine Zahlung, erscheint sie unter **Kasse → Kassenwart**. Der Kassenwart bestätigt sie, sobald
das Geld da ist, oder lehnt sie ab. Ohne Kassenwart machen das die Admins.
