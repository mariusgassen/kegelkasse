---
id: termine
title: Spieltermine & RSVP
sidebar_label: Spieltermine
---

# Spieltermine & RSVP

Der **Termine**-Bereich ermöglicht es, zukünftige Spielabende vorab zu planen und die Zu- oder Absagen der Mitglieder zu erfassen.

Navigiere zu **Termine** (📅) in der Navigation.

## Termin anlegen *(Admin)*

1. Tippe auf **+ Termin**
2. Fülle das Formular aus:

| Feld | Beschreibung |
|------|-------------|
| **Datum** | Datum des geplanten Abends |
| **Spiellokal** | Optional: Abweichendes Spiellokal |
| **Notiz** | Markdown-Hinweis mit Vorschau (z. B. `**Vereinsausflug**`) |

3. Tippe auf **Speichern**

## Regelmäßige Abende als Serie

Schalte im Formular für einen neuen Termin **Als Serie wiederholen** ein:

- **Wiederholung:** jede Woche, alle 2 oder 4 Wochen, oder monatlich passend zum gewählten Datum (z. B. *Jeden 2. Freitag im Monat* oder *Jeden letzten Freitag im Monat*)
- **Bis (optional):** Ohne Enddatum läuft die Serie weiter, bis sie jemand beendet. Du musst sie nicht jedes Jahr neu anlegen.

Eingetragen ist immer das **nächste Jahr**, auch im [Kalender-Abo](#ical-kalender-abonnieren); weitere Termine kommen jede Nacht automatisch dazu. Tage, an denen schon ein Termin steht, werden ausgelassen. Der Verein bekommt beim Anlegen **eine** Benachrichtigung für die ganze Serie, das spätere Auffüllen läuft still.

Unter den kommenden Terminen steht jede laufende **Serie** mit ihrem Rhythmus und ob sie ohne Ende weiterläuft. Tippe darauf, um sie zu bearbeiten oder zu beenden.

Im Kalender-Abo folgt nach dem letzten eingetragenen Termin ein **wiederkehrender Eintrag** ohne Ende (oder bis zum Enddatum). So siehst du die Abende auch in den Jahren danach. Zu- und absagen kannst du, sobald ein Termin in der App eingetragen ist.

**Vorhandene Termine übernehmen:** Gibt es schon kommende Einzeltermine im Rhythmus der Serie, fragt die App nach dem Anlegen, welche davon dazugehören sollen, auch wenn sie vor dem ersten Serientermin liegen. Später geht das jederzeit: Tippe unter den kommenden Terminen auf die Serie und dann auf **Vorhandene Termine übernehmen?**. Passende Termine sind vorausgewählt, andere kannst du dazunehmen. Uhrzeit, Lokal, Zusagen und Gäste bleiben erhalten.

Beim **Bearbeiten** und **Löschen** eines Serientermins fragt die App, was gemeint ist:

| | Nur diesen Termin | Ganze Serie |
|---|---|---|
| **Bearbeiten** | Ändert oder verschiebt nur diesen Abend, die Serie läuft unverändert weiter | Ändert Uhrzeit, Lokal, Notiz, Gastanfragen und Enddatum aller kommenden Termine. Einzeln geänderte Termine behalten ihre Änderung |
| **Löschen** | Nur dieser Abend entfällt und wird nicht wieder angelegt | Die Serie endet, alle kommenden Termine entfallen, auch verschobene. Der Verein wird benachrichtigt |

**Vergangene, bereits gestartete und abgeschlossene Abende werden dabei nie verändert.**

Der Rhythmus einer laufenden Serie lässt sich nicht ändern: Beende die Serie und lege sie neu an.

:::tip
Steht das Datum noch nicht fest? Mit einer [Datums-Umfrage](vergnuegungsausschuss.md#datums-umfragen) stimmt der Verein ab, und das Ergebnis wird direkt zum Termin.
:::

## RSVP — Zu- oder Absage

Jedes Mitglied kann seine Teilnahme direkt am Termin angeben:

| Status | Bedeutung |
|--------|-----------|
| ✅ Zusage | Ich bin dabei |
| ❌ Absage | Ich kann nicht |
| *(keine Angabe)* | Zählt als dabei, bis du absagst |

Wähle deinen Status direkt am Termin mit dem Umschalter **Dabei** / **Absagen**.

Auf jedem kommenden Termin (und auf der Startseite beim nächsten) steht, wie viele **insgesamt**
kommen, wie viele Mitglieder **dabei** sind, wie viele **Gäste** mitkommen und wie viele
**abgesagt** haben. Wer die Gäste sind, steht unter **Gäste**.

### RSVP für andere Mitglieder setzen *(Admin)*

Admins können den RSVP-Status auch für reguläre Mitglieder setzen — z. B. wenn jemand telefonisch Bescheid gegeben hat.

## Erinnerungen versenden *(Admin)*

Tippe bei einem Termin auf **Erinnerung senden**. Alle Mitglieder ohne RSVP-Status erhalten eine Push-Benachrichtigung.

:::info
Erinnerungen werden nur versendet, wenn Push-Benachrichtigungen konfiguriert sind und das jeweilige Mitglied Push abonniert hat.
:::

## Gäste eintragen *(Admin)*

Bekannte Gäste (aus der Stammspieler-Liste als Gast markiert) können dem Termin vorab zugeordnet werden:

1. Tippe auf **+ Gast**
2. Wähle den Gast aus der Liste oder gib einen Namen ein

Ein neu eingetragener Gast wird **sofort** als bekannter Gast gespeichert (Verein → „Bekannte Gäste") und steht damit auch für alle folgenden Termine zur Auswahl — nicht erst wenn der Abend gestartet wird. Existiert dort bereits ein Gast mit **exakt demselben vollständigen Namen** (Groß-/Kleinschreibung egal), wird automatisch der bestehende Eintrag verknüpft statt ein Duplikat anzulegen; tippe den vollen Namen einfach ein, der passende Gast wird dir vorgeschlagen.

## Abend aus Termin starten

Am Spieltag erscheint auf dem Termin der Knopf **▶ Abend starten**; jedes Mitglied kann ihn nutzen.
Vorher ist auf der Karte kein Startknopf zu sehen. Läuft gerade noch ein anderer Abend, steht dort
stattdessen der Hinweis, dass dieser erst beendet werden muss.

1. Tippe auf **Abend starten**
2. Wähle, ob alle **Zusagen** automatisch als Spieler importiert werden sollen
3. Der neue Abend wird angelegt und ist sofort aktiv

:::tip
Mit **Zusagen importieren** entfällt das manuelle Hinzufügen der Spieler — alle, die zugesagt haben, sind automatisch dabei.
:::

## iCal-Kalender abonnieren

Alle geplanten Termine können als **iCal-Feed** in externe Kalender-Apps importiert werden (Apple Kalender, Google Calendar, Outlook). Der Feed ist **persönlich**: Jeder Termin zeigt deine eigene Zu- oder Absage.

1. Tippe unter den kommenden Terminen auf **Kalender abonnieren**
2. Wähle deine Kalender-App: **In Apple Kalender oder App öffnen**, **Zu Google Kalender hinzufügen** oder **Zu Outlook hinzufügen** — oder kopiere den Link und füge ihn manuell als neuen Kalender ein

| Deine Antwort | Im Kalender |
|---|---|
| Zugesagt | Termin normal sichtbar, Status „bestätigt" |
| Noch keine Antwort | Termin sichtbar, Status „vorläufig" |
| Abgesagt | Termin wird in deinem Kalender **abgesagt** und ausgeblendet |

Zusätzlich steht in der **Beschreibung** jedes Termins direkt im Kalender:

- **Deine Antwort** (Zugesagt / Abgesagt / Noch keine Antwort)
- die **Notiz** zum Termin, falls es eine gibt
- eine **Übersicht, wer kommt**: *Dabei*, *Abgesagt* und *Gäste* mit Namen und Anzahl (wie in der App gilt: wer nicht abgesagt hat, ist dabei)
- ein **Direktlink zum Termin in der App**; in Kalender-Apps, die das unterstützen, ist der Termin außerdem selbst mit der App verlinkt
- ein Link **„Zu-/Absagen"** (nur bei kommenden Terminen): er öffnet die App direkt auf dem Zu-/Absage-Fenster. Du musst dafür im Browser bzw. in der App angemeldet sein — der Link enthält bewusst keinen Zugangsschlüssel. Erst dein Tipp ändert die Antwort

**Kegelfahrten** aus dem Vergnügungsausschuss erscheinen als ganztägige Termine (mehrtägig, wenn die Fahrt ein Enddatum hat), mit deiner Antwort, Notiz und Link zur Fahrt in der App. Für deine Zu- oder Absage gilt dieselbe Tabelle wie oben.

Sagst du später doch zu, erscheint der Termin wieder. Die Namensübersicht und der Link sind nur in deinem persönlichen Link enthalten, nicht in älteren Vereins-Links. Kalender-Apps holen den Feed in eigenen Abständen ab (Google oft nur alle paar Stunden) — eine geänderte Antwort erscheint deshalb nicht sofort.

:::info
Der Link gehört nur dir (er enthält einen geheimen Token) — teile ihn nicht. Ist ein Mitglied deaktiviert, hört sein Link auf zu funktionieren. Bereits abonnierte Vereins-Links aus früheren Versionen funktionieren weiter, zeigen aber keine Zu-/Absagen.
:::

Ist dein Link in falsche Hände geraten, tippe im Abo-Fenster auf **Neuen Link erzeugen**. Der bisherige Link wird sofort ungültig (nur deiner — die Links der anderen Mitglieder bleiben unberührt). Abonniere den Kalender danach mit dem neuen Link erneut und lösche den alten Kalender in deiner App.

:::tip
Admins können die Standard-Uhrzeit für Termine in den Einstellungen festlegen. Termine ohne individuelle Uhrzeit verwenden diese als Startzeit im Kalender.
:::

## Öffentliche Termine (z. B. für die Vereins-Homepage) *(Admin)*

Unter **Verein → Einstellungen → Öffentliche Termine** kann ein Admin die kommenden Termine ohne Login abrufbar machen. Die Einstellung ist standardmäßig **aus**. Ist sie aktiv, zeigt die Karte die Adresse an:

```
https://<deine-instanz>/api/v1/public/clubs/<vereins-kürzel>/schedule
```

Die Antwort ist JSON mit den kommenden, nicht abgesagten Terminen (`?limit=` 1–100, Standard 20):

```json
{"club": "KC Beispiel", "evenings": [{
  "id": 42, "scheduled_at": "2026-11-14T19:00:00Z",
  "venue": "Altes Schalthaus", "note": "Weihnachtskegeln",
  "attendees": {"members": 9, "guests": 2, "total": 11}
}]}
```

`scheduled_at` ist der echte Zeitpunkt in UTC (eingegeben 20:00 Uhr deutscher Zeit → `19:00:00Z` im Winter). `attendees` zählt wie die App: alle aktiven Mitglieder, die nicht abgesagt haben, plus geplante Gäste.

:::info
Öffentlich sind **Datum, Uhrzeit, Ort, Notiz und die Anzahl der Anmeldungen** — Namen und einzelne Zu-/Absagen bleiben privat. Notizen eines Termins sind damit für alle sichtbar. Solange die Einstellung aus ist, antwortet die Adresse genauso wie für einen unbekannten Verein (404). Die Antwort darf von jeder Website direkt im Browser abgerufen werden (CORS) und wird 5 Minuten gecacht.
:::

## Gastanfragen

Interessierte können über die Vereins-Homepage anfragen, ob sie als **Gastkegler** zu einem Termin kommen dürfen. Jeder Termin hat dort einen Link „Gastkegeln anfragen“, der auf eine eigene Seite pro Termin führt (z. B. `https://www.kc-eichhorn.de/gastkegeln/36` — gut als Link für Instagram geeignet). Der Gast gibt **Vorname, Nachname, E-Mail und optional eine Nachricht** an (die App bekommt Vor- und Nachname als einen Namen). Bei einem neu angelegten Gast wird der **Vorname als Kegelname** eingetragen.

- **Benachrichtigung:** Für jede neue Anfrage bekommen alle Mitglieder eine Benachrichtigung mit Link zur Übersicht. Die Kategorie „Gastanfragen“ ist standardmäßig **per E-Mail** aktiv und lässt sich im Profil wie jede andere Benachrichtigung umstellen oder abschalten. E-Mails gehen nur raus, wenn der Verein einen [E-Mail-Server](push.md#e-mail-server-admin-pro-verein) eingerichtet hat.
- **Übersicht:** Oben auf der Seite 📅 **Termine** erscheint der Bereich 🙋 **Gastanfragen**, sobald es Anfragen gibt — offene mit Name, Termin, E-Mail und Nachricht. Erledigte sowie abgelaufene Anfragen (Termin liegt in der Vergangenheit, nicht mehr annehmbar) stehen nur als schlichte Zeile „+ N erledigt“ darunter (wie „+ N ausgeglichen“ in den Konten), die sich aufklappen lässt.
- **Entscheiden:** **Jedes Mitglied** kann eine Anfrage annehmen oder ablehnen (mit Bestätigung). **Annehmen** trägt den Gast automatisch als Gast beim Termin ein und speichert ihn sofort als bekannten Gast — auch hier wird bei gleichem vollständigen Namen der bestehende Eintrag verknüpft. In beiden Fällen bekommt der Gast eine E-Mail. Konnte sie nicht verschickt werden (kein Mailserver eingerichtet), sagt die App das — dann bitte direkt an die angezeigte Adresse schreiben.
- **Erinnerung vor dem Termin *(Admin)*:** Gäste auf der Terminliste können vor dem Kegeln automatisch per E-Mail erinnert werden (Einstellungen → Automatische Erinnerungen → „Erinnerung für Gäste“; Standard: 1 Tag vorher, 0 = am Tag selbst, um 09:00 Uhr). Voraussetzung ist eine **hinterlegte E-Mail-Adresse**: Bei angenommenen Anfragen wird die Adresse aus dem Formular automatisch am Gast gespeichert, bei von Hand angelegten Gästen trägt der Vereins-Admin sie unter **Verein → Mitglieder** beim Gast ein (✏️ Bearbeiten → E-Mail). Jeder Gast bekommt die Erinnerung pro Termin nur einmal; abgesagte Termine lösen keine Mail aus. Ohne eingerichteten E-Mail-Server oder ohne Adresse wird nichts verschickt.
- **Pro Termin abschaltbar *(Admin)*:** Im Termin-Formular „Gastanfragen erlauben“ ausschalten, dann verschwindet der Link auf der Homepage.

:::info
Gastanfragen setzen voraus, dass die [öffentlichen Termine](#öffentliche-termine-z-b-für-die-vereins-homepage-admin) freigeschaltet sind. Gegen Spam ist das Formular durch ein unsichtbares Fangfeld, eine Begrenzung pro Absender und E-Mail-Adresse und eine Duplikat-Erkennung geschützt. An die eingegebene Adresse geht erst nach einer Entscheidung eine Mail.
:::

**So funktioniert die Gästeregel:** Wer als Gast angenommen wird, steht danach als „Bekannter Gast“ im Verein und steht beim Termin auf der Gästeliste. Gäste zahlen wie Mitglieder Strafen, aber pro Abend höchstens den **Gästedeckel** (Admin: Verein → Einstellungen → Sonderstrafen). Beispiel bei 15 € Deckel: Hat ein Gast an einem Abend 22 € Strafen gesammelt, werden ihm nur 15 € berechnet. Der Deckel gilt für jeden Abend einzeln und steht in der öffentlichen Termin-Antwort als `guest_penalty_cap`, damit die Homepage ihn erklären kann; in Statistiken zählt weiter der volle Betrag. Abwesenheitsstrafen zählen bei Gästen nicht mit. Ist kein Deckel eingestellt, zahlen Gäste ohne Obergrenze.

## Geburtstage & Vereinsjubiläen

Bei Stammspielern lassen sich **Geburtsdatum** und Eintrittsdatum (**Mitglied seit**) hinterlegen. Daraus erkennt die App automatisch anstehende **Geburtstage** sowie jährliche **Vereinsjubiläen** (ohne das Geburtsjahr oder Alter gegenüber anderen Mitgliedern anzuzeigen).

- **Selbstpflege & Datenschutz (Opt-out):** Jedes verknüpfte Mitglied kann sein Geburtsdatum im **Profil → Konto** selbst eintragen, ändern oder löschen sowie über **Geburtstag im Verein ausblenden** seinen Geburtstag aus Erinnerungen, Glückwunsch-Bannern und dem Kalender-Feed ausschließen (Vereinsjubiläen aus der Vereinszugehörigkeit bleiben weiterhin sichtbar). Vereins-Admins können die Angaben zusätzlich unter **Verein → Mitglieder** pflegen. Das volle Geburtsdatum ist nur für das Mitglied selbst und Vereins-Admins sichtbar.
- **Hinweis zu „Mitglied seit“:** Das Eintrittsdatum dient zugleich der Kassenabrechnung (Abende *vor* diesem Datum zählen als Gastabende mit Gästedeckel und ohne Abwesenheitsstrafen). Setze das Datum bei bestehenden Mitgliedern daher nur auf den tatsächlichen Vereinseintritt vor ihren regulären Spielabenden.
- **Erinnerung im nächsten Termin & iCal:** Geburtstage und Jubiläen, die seit dem letzten Abend bzw. bis zum Termin anstehen, erscheinen direkt als Hinweis auf der Terminkarte (in **Termine** sowie auf dem Start-Dashboard) und werden im persönlichen **iCal-Kalender** vermerkt (nicht in älteren, nicht-persönlichen Vereins-Links; beachte, dass Namen im persönlichen Feed an den abonnierten externen Kalenderdienst übertragen werden, sofern kein Opt-out aktiv ist).
- **Automatische Benachrichtigung *(Admin)*:** Unter **Verein → Einstellungen → Automatische Erinnerungen** lässt sich **Geburtstage & Jubiläen vor Termin** aktivieren (Standard: 1 Tag vorher, 0 = am Tag selbst), um Mitglieder rechtzeitig per Push/E-Mail/Telegram zu erinnern.

## Termin bearbeiten & löschen *(Admin)*

Tippe auf das Bearbeiten-Symbol neben einem Termin, um Datum, Lokal oder Notiz zu ändern, oder lösche den Termin endgültig.
