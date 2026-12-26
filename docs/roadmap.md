# Community-Driven Roadmap

Kegelkasse wird gemeinsam mit den Mitgliedern und Vereinen gestaltet. Statt einer statischen Liste lebt die Roadmap jetzt interaktiv direkt in der App unter **`/roadmap`** (erreichbar über *Profil → Einstellungen → 🗺️ Roadmap*).

## Interaktive Community-Roadmap in der App

Unter **`/roadmap`** können Mitglieder und Admins:
1. **Alle Features und Ideen einsehen:** Filterbar nach Status (*Geplant*, *In Arbeit*, *Ideenpool*, *Abgeschlossen*, *Verworfen*, *Duplikat*) sowie nach Kategorien, Tags und Zielversion.
   - **Standardsortierung je Tab:** Angepinnte Einträge stehen immer oben. *Ideenpool*, *Geplant* und *In Arbeit* werden nach Stimmen sortiert (bei Gleichstand neuere zuerst), *Abgeschlossen* nach Abschlussdatum (*zuletzt erledigt*), *Verworfen* und *Duplikat* nach Erstellungsdatum (neueste zuerst) und *Alle* nach Status-Priorität (aktive Arbeit zuerst, dann Abgeschlossen, dann Verworfen/Duplikat).
   - **Eigene Sortierung:** Im Filter-Menü lässt sich die Sortierung für den aktuellen Tab umstellen (*Meiste Stimmen*, *Neueste zuerst*, und bei *Abgeschlossen*/*Alle* auch *Zuletzt erledigt*).
2. **Mit einem Klick abstimmen (Upvote):** Jedes Mitglied kann für seine Lieblingsfeatures voten.
3. **Kommentieren & Diskutieren:** Direkt neben dem Upvote-Button können Mitglieder und Admins Ideen diskutieren, Fragen stellen und Feedback austauschen (mit Bildern, Antworten und Reaktionen).
4. **Eigene Ideen einreichen:** Über den Button *„Idee vorschlagen"* direkt aus der App mit Titel, Beschreibung, Kategorie und Tags. Vorschläge starten im Ideenpool und können sofort von der Community hochgevotet werden.
5. **Admin- und Produktmanager-Moderation:** 
   - Status verschieben (*In Arbeit*, *Geplant*, *Abgeschlossen*, *Verworfen*, *Duplikat*) — beim Verwerfen ist eine Begründung über die Moderationsnotiz (`admin_notes`) erforderlich; beim Abschließen wird automatisch der Erledigt-Zeitpunkt (`completed_at`) gespeichert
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

Die interaktive Roadmap in der App ist maßgeblich; die Tabelle hier zeigt nur die wichtigsten Meilensteine und ihren Stand. Jedes Roadmap-Item trägt eine aufsteigende `#`-Nummer (z. B. `#3` bzw. `R57` in dieser Übersicht) zur eindeutigen Referenzierung, keine GitHub-Issues oder Pull Requests.

| Meilenstein | Phase | Notiz |
|---|---|---|
| In-App Community-Roadmap & Feedback | Abgeschlossen | Live unter `/roadmap` mit Upvoting, Kommentaren & Tagging (R1, ab 1.74) |
| Desktop-Master-Detail | Geplant | Zweispaltige Ansicht für große Bildschirme (R2) |
| Onboarding, App-Shortcuts, Sprach-Schnellerfassung | In Arbeit | Geführter Einstieg und Schnellerfassung (R3) |
| Fehler: Erinnerungen mit stornierten Zahlungen/gelöschten Terminen | Abgeschlossen | In derselben Treasury-Logik für Salden und Termin-Filter (R57) |
| Kassenansicht für Mitglieder vereinfachen | Abgeschlossen | Eigenes Konto zuerst, Analyse und Kassenwart-Werkzeuge dahinter (R70) |
| Zentraler Treasury-Service & exakte Dezimalbeträge | Abgeschlossen | `services/treasury.py`, `Numeric(10, 2)` statt Float (R71) |
| Große Kernmodule aufteilen | Abgeschlossen | `club.py` → Mitglieder-/Kassen-Router, Kasse in geteilte Komponenten (R72) |
| E2E-Tests für Abend- und Kassen-Abläufe | Abgeschlossen | Playwright-Kernflows statt nur Push-Spec (R73) |
| Dokumentation auf aktuellem Stand | Abgeschlossen | Rollenmodell, SSE, Kassenansicht und Roadmap-Status (R74) |
| Königs-Tippspiel | Abgeschlossen | Vor dem Eröffnungsspiel auf den König tippen, mit Jahres-Rangliste (R4, ab 1.87) |
| Geburtstage und Jubiläen | Abgeschlossen | Erinnerung, Banner, optionale Geburtstagsrunde (R5, ab 1.87) |
| Admin-Audit-Log | Abgeschlossen | Revisionssicheres Änderungsprotokoll mit CSV-Export, kommt mit der nächsten Version nach 1.87 (R6) |
| Bank-Import (CSV/CAMT) | Ideenpool | Kontoauszüge einlesen (R7) |
| GiroCode & Vereins-IBAN zum Bezahlen | Abgeschlossen | Offene Beträge per QR-Code überweisen (R58, ab 1.88) |
| Serientermine & Datums-Umfragen | Abgeschlossen | Fortlaufende Serien, Umfrage-Ergebnis wird Termin oder Kegelfahrt (R61, ab 1.88) |
| Klassisches Design entfernen | Abgeschlossen | Es gibt nur noch eine Ansicht; die Auswahl im Profil entfällt (R68) |
| Schnellerfassung als Standard-Startansicht | Ideenpool | Optional direkt in die Schnellerfassung öffnen (z. B. gemerkter Modus pro Gerät) (R65) |
| Team-Schnellauswahl & einklappbares Spiel-Cockpit | Abgeschlossen | Ein-Tipp-Buttons pro Team, „Am Zug“-Chip und kompakte 1-Zeilen-Ansicht auf kleinen Bildschirmen (R67, ab 1.86) |
| Fehler: „Rückgängig“ lässt einen schon gespeicherten Eintrag stehen | Abgeschlossen | Nach einem Verbindungsabbruch entfernt „Rückgängig“ nicht mehr nur die Vormerkung (R46, ab 1.84.1) |
| Sonderstrafe direkt in der Schnellerfassung | Abgeschlossen | Inline-Freitext-/Betragsfeld für einmalige Strafen ohne Verlassen der Schnellerfassung (R66, ab 1.86) |
| Sticker-Wand | Abgeschlossen | Vereins-Sticker auf der Weltkarte (R8) |
| Zeugwart-Inventar | Abgeschlossen | Materialverwaltung mit Zu- und Abgängen (R9) |
| KI-Suche & Schnellsuche | Abgeschlossen | Natürlichsprachige Fragen und Volltextsuche (R10) |
