# Community-Driven Roadmap

Kegelkasse wird gemeinsam mit den Mitgliedern und Vereinen gestaltet. Statt einer statischen Liste lebt die Roadmap jetzt interaktiv direkt in der App unter **`/roadmap`** (erreichbar über *Profil → Einstellungen → 🗺️ Roadmap*).

## Interaktive Community-Roadmap in der App

Unter **`/roadmap`** können Mitglieder und Admins:
1. **Alle Features und Ideen einsehen:** Filterbar nach Status (*Geplant*, *In Arbeit*, *Ideenpool*, *Abgeschlossen*, *Duplikat*) sowie nach Kategorien und Tags.
2. **Mit einem Klick abstimmen (Upvote):** Jedes Mitglied kann für seine Lieblingsfeatures voten.
3. **Kommentieren & Diskutieren:** Direkt neben dem Upvote-Button können Mitglieder und Admins Ideen diskutieren, Fragen stellen und Feedback austauschen (mit Bildern, Antworten und Reaktionen).
4. **Eigene Ideen einreichen:** Über den Button *„Idee vorschlagen"* direkt aus der App mit Titel, Beschreibung, Kategorie und Tags. Vorschläge starten im Ideenpool und können sofort von der Community hochgevotet werden.
5. **Admin- und Produktmanager-Moderation:** 
   - Status verschieben (*In Arbeit*, *Geplant*, *Abgeschlossen*, *Duplikat*, *Verworfen*)
   - Ideen mit Tags versehen und Kategorien verwalten
   - Wichtige Meilensteine oben anpinnen (`is_pinned`)
   - Duplikate verknüpfen (`duplicate_of_id`) mit Verweis auf das Hauptfeature
   - Entwicklungs- und Admin-Notizen für die Community hinterlegen
6. **Rollenmanagement:** Superadmins können direkt über die Roadmap oder die Vereinsverwaltung neue Produktmanager (`product_manager`) oder weitere Superadmins ernennen.

## Regeln

- **Sichtbarkeit:** Die Roadmap ist vereinsübergreifend global: alle Mitglieder sehen und unterstützen alle Ideen, damit Wünsche nicht doppelt gestellt werden. Moderation bleibt beim eigenen Verein (siehe unten).
- **Moderation:** Status, Pin, Duplikat, Notizen und Zielversion ändern Produktmanager, Superadmins und Admins des eigenen Vereins (bei dessen Ideen). Offizielle Einträge nur Produktmanager und Superadmins.
- **Eigene Ideen** bearbeitet der Einreicher, solange sie im Ideenpool stehen. Danach nur noch die Moderation.
- **Abstimmen** geht nicht bei verworfenen Ideen und Duplikaten (die Stimme zurücknehmen schon). Stimmen von Duplikaten zählen für das Hauptfeature, jede Person nur einmal.
- **Grenzen:** Titel 200, Beschreibung 4000 Zeichen, bis zu 8 Tags (je 30 Zeichen), höchstens 10 neue Ideen pro Stunde und Person.
- **Rückmeldung:** Ändert sich Status oder Notiz einer Idee, bekommt der Einreicher eine Benachrichtigung (Profil → Einstellungen → „Meine Roadmap-Ideen").
- Beim Löschen einer Idee verschwinden auch ihre Kommentare.

## Aktuelle Kern-Meilensteine

Die interaktive Roadmap in der App ist maßgeblich; die Tabelle hier zeigt nur die wichtigsten Meilensteine und ihren Stand.

| Meilenstein | Phase | Notiz |
|---|---|---|
| In-App Community-Roadmap & Feedback | Abgeschlossen | Live unter `/roadmap` mit Upvoting, Kommentaren & Tagging (#1, ab 1.74) |
| Desktop-Master-Detail | Geplant | Zweispaltige Ansicht für große Bildschirme (#2) |
| Onboarding, App-Shortcuts, Sprach-Schnellerfassung | Geplant | Geführter Einstieg und Schnellerfassung (#3) |
| Fehler: Erinnerungen mit stornierten Zahlungen/gelöschten Terminen | In Arbeit | In derselben Treasury-Logik für Salden und Termin-Filter (#57) |
| Kassenansicht für Mitglieder vereinfachen | In Arbeit | Eigenes Konto zuerst, Analyse und Kassenwart-Werkzeuge dahinter (#70) |
| Zentraler Treasury-Service & exakte Dezimalbeträge | In Arbeit | `services/treasury.py`, `Numeric(10, 2)` statt Float (#71) |
| Große Kernmodule aufteilen | In Arbeit | `club.py` → Mitglieder-/Kassen-Router, Kasse in geteilte Komponenten (#72) |
| E2E-Tests für Abend- und Kassen-Abläufe | In Arbeit | Playwright-Kernflows statt nur Push-Spec (#73) |
| Dokumentation auf aktuellem Stand | In Arbeit | Rollenmodell, SSE, Kassenansicht und Roadmap-Status (#74) |
| Königs-Tippspiel | Ideenpool | Vor dem Eröffnungsspiel auf den König tippen (#4) |
| Geburtstage und Jubiläen | Ideenpool | Erinnerung, Banner, optionale Geburtstagsrunde (#5) |
| Admin-Audit-Log | Ideenpool | Revisionssicheres Änderungsprotokoll für Kassenwarte (#6) |
| Bank-Import (CSV/CAMT) | Ideenpool | Kontoauszüge einlesen (#7) |
| Klassisches Design entfernen | Ideenpool | Erst nach der Live-Erprobung des neuen Designs angehen (#69) |
| Schnellerfassung als Standard-Startansicht | Ideenpool | Optional direkt in die Schnellerfassung öffnen (z. B. gemerkter Modus pro Gerät) (#65) |
| Team-Schnellauswahl & einklappbares Spiel-Cockpit | Ideenpool | Ein-Tipp-Buttons pro Team, „Am Zug“-Chip und kompakte 1-Zeilen-Ansicht auf kleinen Bildschirmen (#67) |
| Sofort-Rückgängig-Toast in der Schnellerfassung | Geplant | Kurzes „Rückgängig“-Banner nach jeder Strafen-/Getränkebuchung (#46) |
| Sonderstrafe direkt in der Schnellerfassung | Ideenpool | Inline-Freitext-/Betragsfeld für einmalige Strafen ohne Verlassen der Schnellerfassung (#66) |
| Sticker-Wand | Abgeschlossen | Vereins-Sticker auf der Weltkarte (#8) |
| Zeugwart-Inventar | Abgeschlossen | Materialverwaltung mit Zu- und Abgängen (#9) |
| KI-Suche & Schnellsuche | Abgeschlossen | Natürlichsprachige Fragen und Volltextsuche (#10) |
