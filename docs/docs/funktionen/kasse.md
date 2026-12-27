---
id: kasse
title: Kasse
sidebar_label: Kasse
---

# Kasse

Die **Kasse** gibt einen vollständigen Überblick über Strafen, Mitgliedskonten und Buchungen — mit Ranking, Gesamtsumme und Exportfunktion. Beträge werden zentgenau berechnet (z. B. 0,10 € + 0,20 € = 0,30 €); dieselbe Berechnungslogik verwenden auch Berichte, Erinnerungen und Kassenprüfung. Ältere Einträge mit Bruchteilen eines Cents (z. B. aus früheren Abwesenheitsstrafen wie 10 € ÷ 3) wurden bei der Umstellung einmalig auf volle Cent gerundet; Kontostände können sich dadurch um wenige Cent verschieben.

Navigiere zu **Kasse** (💰) in der Navigation.

Du bist Kassenwart oder Admin? Wie du Zahlungen bestätigst, buchst und Fehler korrigierst, steht unter [Kasse führen](kasse-fuehren). Was auf dieser Seite der Kassenwart tun kann, können auch die Admins.

## Tabs

Die Kasse ist in Reiter unterteilt — **Übersicht** ist die Blick-Ebene (drei Kernfragen, sonst nichts), unter **Mehr** liegen die Auswertungen, die man bewusst betritt:

| Tab | Inhalt |
|-----|--------|
| **Übersicht** | Mein Konto, Vereinsvermögen und Kassenbestand (gesamt oder pro Jahr), wer schuldet noch |
| **Kassenwart** | Nur für Kassenwart und Admins: gemeldete Zahlungen, Kassenbestand, offene Beträge und die letzte Kassenprüfung ([Anleitung](kasse-fuehren)) |
| **Konten** | Mitgliedssalden — wer hat noch Schulden? |
| **Kassenbuch** | Alle Buchungen (Einzahlungen, Auszahlungen, Vereinsausgaben) |
| **Mehr → Analyse** | Spieler-Filter & Austritts-Simulation, Geldfluss im Detail, Saldo-Verlauf, Stichtag & Monatsstände |
| **Mehr → Insights** | Entwicklung und Bilanz pro Jahr und Monat, Schulden-Treemap, Strafen pro Abend, Geldfluss-Sankey, Bezahlt-gegen-offen-Donut |
| **Mehr → Prüfung** | Kassenprüfung |

---

## Übersicht

Die Übersicht beantwortet auf einen Blick drei Fragen: *Was schulde ich?*, *Was ist in der Kasse?* und *Wer schuldet noch?* Alles, was diese Zahlen auswertet, sitzt im Reiter **Mehr → Analyse**, damit die Übersicht kurz bleibt.

Die Übersicht zeigt dabei **immer die echten Vereinszahlen** — der Spieler-Filter der Analyse wirkt sich nie auf sie aus.

Oben stehen für Kassenwart und Admins offene Zahlungsanfragen. Für Mitglieder folgt zuerst das **eigene Konto**, dann das Vereinsvermögen und wer noch schuldet; bei Kassenwart und Admins steht das eigene Konto unter dem Vereinsvermögen.

### Mein Konto

Die Zeile **Mein Konto** zeigt deinen Kontostand (rot = offen, grün = Guthaben) mit den Summen
**Strafen** und **Bezahlt**. Ein Tipp klappt sie auf:

- Ein **Fortschrittsbalken** zeigt, welcher Anteil deiner Strafen bereits bezahlt ist
- Eine kleine **Verlaufslinie** zeigt, wie sich dein Kontostand entwickelt hat (Einzahlungen nach oben, Strafen nach unten). Sie erscheint, sobald es ein paar Buchungen gibt
- Darunter liegt deine **Buchungshistorie**

Bei offenem Betrag (und hinterlegtem PayPal-Handle oder Bankkonto) kannst du direkt per PayPal oder [GiroCode](#überweisen-mit-girocode) bezahlen und die Zahlung melden

### Kassenbestand und Vereinsvermögen

Zwei Zahlen sagen, wie es um die Kasse steht:

- **Kassenbestand**: das Geld, das wirklich da ist. Dieser Betrag muss auf dem Vereinskonto und in der Barkasse liegen.
- **Vereinsvermögen**: was dem Verein gehört. Das ist der Kassenbestand plus offene Forderungen minus Guthaben der Mitglieder. Es ist die große Zahl oben.

Darunter steht Zeile für Zeile, wie beide zustande kommen. Jede Zeile hat einen Balken, der dort beginnt, wo der vorige aufhört: Grün kommt dazu, Rot geht ab, die dunklen Balken sind die Stände. Ein Tipp auf das **ⓘ** neben einem Begriff erklärt ihn.

| Zeile | Bedeutung |
|-------|-----------|
| **Anfangsbestand** | Nur bei einem einzelnen Jahr: der Kassenbestand zu Jahresbeginn |
| **Einzahlungen** | Was Mitglieder und Gäste eingezahlt haben, abzüglich Auszahlungen an sie |
| **Sonstige Einnahmen** | Nur sichtbar, wenn vorhanden: Einnahmen des Vereins, z. B. Sponsoring, Zuschuss oder Eintrittsbeiträge |
| **Ausgaben** | Vereinsausgaben (Bahnmiete, Vereinsfahrt, …) |
| **= Kassenbestand** | Das Geld, das wirklich da ist |
| **Offene Forderungen** | Nur sichtbar, wenn vorhanden: was Mitglieder und Gäste noch schulden |
| **Guthaben der Mitglieder** | Nur sichtbar, wenn vorhanden: was der Verein seinen Mitgliedern schuldet, weil sie mehr bezahlt haben als nötig |
| **= Vereinsvermögen** | Was dem Verein gehört |

**Pro Jahr:** Über den Zeilen wählst du **Gesamt** oder ein einzelnes Jahr. Ein Jahr beginnt mit seinem Anfangsbestand und endet mit den Ständen am 31.12., das laufende Jahr mit den Ständen von heute. Die große Zahl oben zeigt immer den Stand von heute.

Wer wie viel eingezahlt hat und welche einzelnen Posten die Summen ergeben, steht unter **Einzelne Posten ansehen** (**Mehr → Analyse**).

### Offen, Guthaben und Gäste

Darunter stehen drei Listen mit Anzahl und Summe in der Überschrift: **Offen**, **Guthaben** und **Gäste**. Jede Zeile zeigt **Strafen**, **Bezahlt** und den Saldo. Kassenwarte begleichen ein offenes Konto mit einem Tipp auf die Zeile und erinnern alle auf einmal; bei Gästen stehen **Begleichen** und **Übertragen** im ⋮-Menü.

Mitglieder mit exakt ausgeglichenem Saldo stehen gesammelt hinter der Zeile **„+ N ausgeglichen"**, die sich aufklappen lässt.

---

## Analyse

**Analyse** (unter **Mehr**) ist die Auswertungs-Ebene der Kasse. Er ändert nichts an den Daten und wirkt sich nicht auf die Übersicht aus — was hier gefiltert oder simuliert wird, bleibt hier.

### Nach Spielern filtern

Ganz oben im Analyse-Reiter steht **🔍 Nach Spielern filtern** — direkt geöffnet, nicht mehr eingeklappt:

1. Wähle über die Mitglieder-Pillen ein oder mehrere Mitglieder aus (eigenes Konto zuerst, **Ich**-Badge)
2. Sobald mindestens ein Mitglied ausgewählt ist, erscheinen die Filter-Optionen:
   - **Nur Auswahl anzeigen**: reine Ansichts-Einschränkung — die Zahlen darunter beziehen sich ausschließlich auf die ausgewählten Mitglieder
   - Andernfalls simuliert der Filter, dass die Auswahl den Verein verlässt. Die Optionen dafür stehen eingeklappt hinter **Erweitert** — dort steht auch **Nur Auswahl anzeigen**; erst nach dem Aufklappen sind die Häkchen sichtbar:
     - Die offenen Strafen der Auswahl werden dabei immer abgeschrieben (bereits Bezahltes bleibt); optional sind nur:
     - **Einzahlungen abziehen**: das eingezahlte Geld der Auswahl wird zurückgezahlt, auch ihr Guthaben (senkt „Einzahlungen" und den Kassenbestand)
     - **Anteil verrechnen**: anteiliger Ausgleich von 1/n der sonstigen Einnahmen minus 1/n der Ausgaben je ausgewähltem Mitglied (n = Anzahl der Mitgliedskonten) — erscheint als eigene Zeile **Anteil Auswahl** im Geldfluss


Ein Zähl-Badge neben dem Titel zeigt an, wie viele Mitglieder ausgewählt sind; ein **Zurücksetzen**-Knopf leert die Auswahl und stellt die Standard-Optionen wieder her.

Der Filter steht bewusst **vor** allem, was er beeinflusst: die Geldfluss-Karte darunter (Einzahlungen bis Vereinsvermögen) und — im 🏛️ Kasse-Modus — die Linie **Kassenbestand** im Verlauf-Graph. **Außerhalb des Analyse-Reiters wirkt er nicht**: Übersicht, Konten und Kassenbuch zeigen immer die vollständigen Vereinszahlen. Gäste sind nie Teil der Auswahl. Die offenen Forderungen in der Linie **Vereinsvermögen** bleiben immer clubweit. Mit **Nur Auswahl anzeigen** blendet die Linie **Kassenbestand** zusätzlich die nicht mitgliedsgebundenen Vereinsausgaben/-einnahmen aus — sie zeigt dann nur die Zahlungen der ausgewählten Mitglieder.

### Geldfluss im Detail

Darunter steht derselbe Geldfluss wie auf der Übersicht — hier aber **aufklappbar**: Jede Zeile lässt sich antippen und zeigt die zugrunde liegenden Einzelbuchungen (Mitglied bzw. Ausgaben-Beschreibung mit Datum und Betrag), ohne in den Kassenbuch-Tab wechseln zu müssen. Die große Zahl oben ist das Vereinsvermögen, das die Zeilen ergeben

---

## Insights

**Insights** (unter **Mehr**) zeigt die Kasse als Bilder. Jedes Diagramm lässt sich antippen und zeigt dann den genauen Betrag.

- **Entwicklung der Kasse:** Oben steht das Vereinsvermögen und wie stark es im gewählten Jahr gewachsen oder gesunken ist. Darunter zeigen zwei Linien Kassenbestand und Vereinsvermögen Monat für Monat, die Säulen alle Ein- und Ausgänge. Danach folgt die Bilanz vom Anfangsbestand bis zum Vereinsvermögen. Tippe auf einen Monat (im Diagramm oder in der Leiste), um die Bilanz dieses Monats zu sehen. Unter **Alle** siehst du die ganze Zeit; reicht sie über mehr als zwei Jahre, wird Jahr für Jahr gezeigt. Dieselbe Ansicht steht unter [Statistiken → Jahr](statistiken.md#entwicklung-der-kasse).
- **Wer schuldet wie viel?** Eine Treemap: je größer die Kachel, desto höher die offene Schuld. Dein eigenes Konto ist umrandet.
- **Strafen pro Kegelabend:** Säulen für jeden Abend des gewählten Jahres, damit Ausreißer auffallen.
- **Geldfluss:** Ein Sankey-Diagramm von Einzahlungen, sonstigen Einnahmen und offenen Forderungen zu Ausgaben, Guthaben der Mitglieder und dem Vereinsvermögen.
- **Bezahlt gegen offen:** Ein Donut mit dem Anteil aller Strafen, der schon bezahlt ist.

**Antippen führt weiter:** Eine Kachel der Treemap öffnet das Konto des Mitglieds, ein Balken bei „Strafen pro Kegelabend“ den Abend, Sankey-Knoten für Einzahlungen und Ausgaben den Buchungen-Tab, offene Beträge und der Donut den Konten-Tab.

**Zeitraum:** Die Chips oben (jedes Jahr mit Buchungen und „Alle“) gelten für die Entwicklung der Kasse und die Abende. Die Diagramme unter **Stand heute** zeigen immer den aktuellen Stand.

Die Diagramme nutzen Recharts und werden erst geladen, wenn der Reiter geöffnet wird. Diagramme und Balken bauen sich beim Öffnen kurz auf. Wer das nicht mag, schaltet es mit **🎉 Feier-Effekte** im Profil oder der Systemeinstellung „Bewegung reduzieren“ ab.

## Kassenbericht (Excel / PDF)

Kassenwart und Admins können einen vollständigen Kassenbericht herunterladen, auf der Übersicht und auf der Kassenwart-Seite — als **Excel-Datei (.xlsx)** oder **PDF**. Das PDF wird direkt in deinem Browser erzeugt; beim ersten Mal kann das einen Moment dauern. Alle PDFs der App (Kassenbericht, Einstellungs-Export, Vereinsdokumente) öffnen sich in einer App-Ansicht; von dort kannst du sie **teilen** (als echte PDF-Datei, z. B. in Mail oder Zwischenablage) oder **herunterladen**. Das PDF trägt dein Vereinslogo und die Vereinsfarbe, zeigt Beträge mit Vorzeichen vor dem Betrag (grün = Guthaben/Einnahme, rot = Schuld/Ausgabe) und wendet den Gäste-Deckel pro Abend überall gleich an. Deaktivierte Mitglieder erscheinen mit ihrem Konto, zählen aber nicht als aktive Mitglieder. Offene Strafen stehen als rote Spalte „Offen“ in den Konten und zusätzlich in einer eigenen Liste „Offene Strafen“ (größte zuerst, mit Summe). **Kassenbestand** und **Vereinsvermögen** im Bericht über den gesamten Zeitraum sind dieselben wie in der Kasse. Im Bericht für ein einzelnes Jahr stehen sie als **Veränderung** in diesem Jahr. Abschreibungen zählen nicht mit, da dabei kein Geld fließt. Bei den Buchungen unterscheidet der Typ zwischen Einzahlung, Auszahlung, Einnahme, Ausgabe und Abschreibung. Der Gäste-Deckel gilt für ausgetretene Mitglieder erst **ab ihrem Austritt** und für ehemalige Gäste bis zu ihrem **Beitrittsdatum** („Mitglied seit“). Die Buchungen haben je Monat eine Zwischenzeile, und „Strafen nach Person“ ist eine Matrix aus Person und Strafenart im Querformat (Höchstwert je Strafenart rot, niedrigster grün). Excel und PDF zeigen außerdem die **Konten pro Monat** wie die Konto-Übersicht: je Konto Einzahlung, Schulden und Saldo (kumuliert am Monatsende) mit den Monaten als Spalten — in Excel als Blatt „Konten pro Monat“ (zusätzlich Monatssalden als Spalten in „Mitglieder-Konten“), im PDF als eigene Querformat-Seite.

### Inhalte des Berichts

| Blatt / Abschnitt | Inhalt |
|---|---|
| **Übersicht** | Vereinsname, Zeitraum, Strafen, Einzahlungen, sonstige Einnahmen, Ausgaben, Kassenbestand, offene Forderungen, Guthaben der Mitglieder, Vereinsvermögen, Abend- und Mitgliederanzahl |
| **Mitglieder-Konten** | Pro Mitglied: Strafen, Einzahlungen, Saldo |
| **Buchungen** | Alle Zahlungen und Ausgaben chronologisch, Ausgaben mit Kategorie |
| **Ausgaben nach Kategorie** | Anzahl und Summe je Kategorie; Ausgaben ohne Kategorie und sonstige Einnahmen stehen getrennt |
| **Strafen nach Person** | Pro Mitglied: Aufschlüsselung nach Strafen-Typ (Anzahl + Betrag) |
| **Strafen nach Abend** | Jede Strafe mit Datum, Abend, Mitglied und Typ |
| **Abende** | Pro Abend: Datum, Ort, Spielerzahl, Spiele, Strafen-Summe, König |

### Bericht herunterladen

1. Öffne **Kasse → Kassenwart**
2. Tippe beim Kassenbestand auf **Export**
3. Wähle den **Zeitraum** (ein Jahr oder gesamter Zeitraum). Die Jahresauswahl zeigt nur Jahre, in denen tatsächlich Buchungen (Zahlungen oder Ausgaben) existieren
4. Wähle das **Format** (Excel oder PDF)
5. Tippe auf **Herunterladen**

### Automatischer Bericht vor dem Abend

In **Verein → Einstellungen → Automatische Erinnerungen** kann konfiguriert werden, dass Admins X Tage vor dem nächsten Kegeltermin automatisch eine Push-Benachrichtigung erhalten — als Erinnerung, den Kassenbericht herunterzuladen.

---

## Stichtag & Monatsstände

Unter dem Verlauf-Graph zeigt die Karte **🗓️ Stichtag & Monatsstände** nicht nur Ein- und Auszahlungen, sondern deren Wirkung auf den Stand: Mit dem Datumsfeld **Stand zum Stichtag** siehst du Vereinsvermögen und Kassenbestand an einem beliebigen Tag. Darunter steht pro Kalendermonat (auch ruhige Monate ohne Buchungen) Anfangsbestand, Eingänge, Ausgänge, Endbestand und das Vereinsvermögen. Bestände sind hier das echte Geld, wie im Kassenbuch. Jeder Monat ist aufklappbar, der neueste ist offen; angezeigt werden die letzten 6 Monate, ältere erscheinen über „Ältere Monate anzeigen“. Über der Liste zeigt ein **Diagramm** die letzten 12 Monate: Kassenbestand und Vereinsvermögen als Linien, darunter Eingänge als grüne Säule nach oben und Ausgänge als rote Säule nach unten. Der Umschalter des Verlaufs (Kasse / Mitglied) gilt auch hier — im Mitglied-Modus siehst du dieselben Monatsstände für ein einzelnes Konto.

Im **Kassenbuch** trennt eine Zeile pro Monat die Buchungen und zeigt, was hereinkam und hinausging, und den Kassenbestand am Monatsende.

## Verlauf (Saldo-Graph)

Unter **Mehr → Analyse** zeigt der Abschnitt **📈 Verlauf** den Saldo-Verlauf als Linien-Diagramm:

- **🏛️ Kasse / 👤 Mitglied** — Umschalter zwischen dem gesamten Vereinssaldo und dem persönlichen Konto eines beliebigen Mitglieds. Bei „Mitglied" erscheint eine Pille-Liste aller Mitglieder (eigenes Konto ganz oben, mit **Ich**-Badge).
- **Monat / Jahr / Alle** — drei Zeit-Ansichten. Bei Monat/Jahr blättern Pfeile (‹ ›) zum vorherigen/nächsten Zeitraum (deaktiviert am Rand der verfügbaren Daten). Bei „Alle" ist das Diagramm horizontal scrollbar, die Y-Achse bleibt fixiert. Bei Monat/Jahr zeigt die Y-Achse jetzt ebenfalls €-Beschriftungen (vorher nur bei „Alle" sichtbar).
- **X-Achse geclustert statt zeitproportional:** In der Monats-Ansicht werden Punkte auf den jeweiligen Kalendertag (= Kegelabend) gruppiert und die aktiven Tage gleichmäßig über die Breite verteilt, statt proportional zur verstrichenen Zeit im Monat — bei wenigen Buchungen in einem Monat verteilten sich Punkte vorher stark ungleichmäßig (großer Leerraum um vereinzelte Ereignisse). In der Jahres-Ansicht wird analog auf den Kalendermonat geclustert (bis zu 12 gleichmäßige Stützpunkte); die X-Achsen-Beschriftung zeigt dort den Kurznamen des Monats statt des Tagesdatums. **Auch die „Alle"-Ansicht clustert jetzt pro Kalendertag** (gleichmäßig verteilte, horizontal scrollbare Spalten) statt zeitproportional — vorher stapelte eine kontinuierliche Zeitachse alle Buchungen mit gleichem Zeitstempel (z. B. mehrere Ausgleichsbuchungen) auf eine einzige X-Position („ein Bucket").
- Beim **Kasse**-Modus laufen zwei Linien parallel, beim **Mitglied**-Modus drei:
  - **Kasse:** **Kassenbestand** (durchgezogen) — das echte Geld; **Vereinsvermögen** (gestrichelt) — zusätzlich mit den zum jeweiligen Zeitpunkt offenen Forderungen und ohne das Guthaben der Mitglieder.
  - **Mitglied:** drei Linien — „Einzahlungen" (die Summe der geleisteten Zahlungen, steigend), „Strafen" (die kumuliert verbuchten Strafen, steigend) und „Saldo" (= Einzahlungen − Strafen, der hervorgehobene Kontostand). Der Abstand zwischen Einzahlungs- und Strafen-Linie ist der Saldo; laufen sie zusammen, ist alles bezahlt. **Bei Gästen** berücksichtigen Strafen- und Saldo-Linie den **Gäste-Deckel pro Abend**: die Strafen eines Gastes an einem Abend überschreiten den konfigurierten Höchstbetrag nie, und Abwesenheitsstrafen zählen bei Gästen nicht mit — die Linie stimmt damit exakt mit dem tatsächlichen Gäste-Saldo überein statt die ungedeckelte Rohsumme zu zeigen.
- Die kumulative Kurve ist durchgehend: Blättern zwischen Monaten/Jahren setzt den Saldo nie auf Null zurück.
- **Punkte antippen** zeigt Datum, Art (💰 Zahlung, 💸 Ausgabe, ⚠️ Strafe, 📉 Offene Forderungen, Guthaben) und Betrag der zugrunde liegenden Buchung, sowie darunter den daraus resultierenden Saldo (im Mitglied-Modus alle drei Werte). **Auch die Punkte der Linie Vereinsvermögen sind antippbar**: Sie zeigen, wie sich offene Forderungen oder Guthaben geändert haben. **Im Kasse-Modus sind diese Schulden-Punkte jetzt dem Mitglied zugeordnet, dessen offener Betrag sich geändert hat** (der Name steht in der Detailzeile), sodass sich die clubweite Schulden-Linie punktgenau einem Spieler zuschreiben lässt. Alle Punkte haben eine großzügige, unsichtbare Tap-Fläche, sodass sich die kleinen Kreise leicht treffen lassen.
- **X-Achsen-Beschriftung pro Bucket:** In der Monats-/Jahres-Ansicht bekommt jeder Bucket (Tag bzw. Monat) eine eigene Datums-Beschriftung; bei sehr vielen Buckets wird gleichmäßig ausgedünnt. Vorher wurden Beschriftungen rein nach Punkt-Index gesetzt und konnten deshalb bei mehreren Buchungen im selben Bucket ganze Spalten ohne Datum lassen.
- **Geclusterte Punkte:** Fallen mehrere Buchungen auf denselben Zeitbucket (z. B. zwei Zahlungen am selben Kegelabend in der Monats-Ansicht), verschmelzen sie zu **einem** Punkt (mit „×N"-Markierung) statt sich als übereinanderliegende, gegenseitig blockierende Kreise darzustellen, von denen vorher nur der oberste antippbar war. Antippen zeigt alle zugrunde liegenden Buchungen des Buckets untereinander in der Detailansicht; bei sehr vielen Einträgen in einem Bucket wird die Detailliste scrollbar, statt die Seite zu sprengen.

---

## Gäste & Kostenübertragung

Gäste werden in der **Übersicht** unter „👤 Gäste ausstehend" separat geführt. Neben dem üblichen **Begleichen**-Knopf finden Admins dort die Aktion **↪️ Übertragen**:

1. Tippe bei einem Gast-Eintrag auf **↪️ Übertragen**
2. Wähle das **Mitglied**, das die Kosten übernimmt
3. Der Betrag ist mit dem offenen Saldo des Gastes vorbelegt — bei Bedarf anpassen (z. B. für eine teilweise Übernahme)
4. Optional eine Notiz hinzufügen (z. B. „übernimmt Bier-Runde")
5. **Übertragen** bestätigen

Damit werden zwei verknüpfte Buchungen erstellt: dem Gast wird der Betrag gutgeschrieben (Konto auf 0), das Mitglied wird in derselben Höhe belastet. Beide Buchungen tragen Notizen, die aufeinander verweisen, und bleiben verknüpft: Änderst du Betrag oder Datum der einen oder löschst sie, geht die andere mit. **Statistiken und Strafenlog bleiben unverändert** — nur die Kasse wird umgebucht.

---

## Konten

Der **Konten**-Tab zeigt den aktuellen Saldo jedes Mitglieds.

- **Grün (Guthaben)**: Das Mitglied hat mehr eingezahlt als Strafen angehäuft
- **Rot (Schulden)**: Das Mitglied hat noch ausstehende Beträge
- Das eigene Konto erscheint immer ganz oben

Kassenwart und Admins können hier Zahlungen erfassen, siehe [Kasse führen](kasse-fuehren#was-buche-ich-wie).

Auch unter **Mein Konto** in der Übersicht lässt sich die eigene Buchungshistorie aufklappen, ohne in den Konten-Tab zu wechseln.

### Buchungshistorie eines Kontos

Ein Antippen der Zeile klappt die **Buchungshistorie** des Kontos auf — alle Beträge, die das Konto bewegt haben, neueste zuerst:

- **Einzahlungen und Auszahlungen** einzeln, mit Notiz und Datum (der Kassenwart kann sie dort bearbeiten oder löschen)
- **Strafen pro Kegelabend** als eine Zeile mit der **Summe** der Strafen dieses Abends und deren Anzahl (🎳 Kegelabend · 4 Strafen) — nicht jede Strafe einzeln. Abende, an denen nur eine Abwesenheitsstrafe angefallen ist, erscheinen als 🚪 Abwesenheit. Ein kleiner Balken neben der Summe zeigt, wie teuer der Abend im Vergleich zum teuersten Abend des Kontos war.

Im Kassenbuch und in der Konten-Historie sind die Monate einklappbar: Nur der neueste Monat ist offen, ältere öffnest du per Tipp auf die Monatszeile (bei aktiver Suche sind alle offen). Wie im Kassenbuch trennt pro Monat eine Zeile die Einträge: eingezahlt, Strafen und der **Saldo am Monatsende** des Kontos, darunter zwei dünne Balken (eingezahlt / Strafen) auf demselben Maßstab für alle Monate.

Bei Gästen zählt pro Abend der gedeckelte Betrag, der tatsächlich im Saldo landet.

:::info Guthaben zählt nicht zum Vereinsvermögen
Hat ein Mitglied Guthaben (mehr eingezahlt als Strafen), liegt dieses Geld auf dem Vereinskonto und steckt damit im **Kassenbestand**. Es gehört aber noch dem Mitglied und zählt **nicht** zum **Vereinsvermögen**. Es wird automatisch mit künftigen Strafen verrechnet (und gehört erst dadurch dem Verein) bzw. bei Austritt ausgezahlt.
:::

### Übersicht & Anteil pro Spieler

Oben im Konten-Tab zeigen zwei Kacheln die Summen über alle Konten: **Offen gesamt** (Summe aller Schulden) und **Bezahlt gesamt** (Summe aller Einzahlungen); ist darin Guthaben enthalten, weist ein Hinweis darauf hin, dass dieser Anteil der Kasse geschuldet ist. Ein Balken darunter zeigt beide Summen im Verhältnis.

Darunter lässt sich **📊 Anteil pro Spieler** aufklappen: ein Balkendiagramm zeigt für jedes Mitglied den bezahlten (grün) und offenen (rot) Anteil seiner Strafen, im Verhältnis zum Mitglied mit den höchsten Strafen — so ist auf einen Blick erkennbar, wer am meisten zur offenen Summe beiträgt.

### Suche

Tippe in das **Suchfeld** um Mitglieder schnell zu finden.

---

## Kassenbuch (Buchungen)

Der **Kassenbuch**-Tab listet alle Buchungen chronologisch:

- Einzahlungen und Auszahlungen von Mitgliedern
- Vereinsausgaben und sonstige Einnahmen (z. B. Bahnmiete, Vereinsfahrt)

Mit dem **Suchfeld** lassen sich Buchungen nach Name, Notiz oder Beschreibung filtern.

Jede Monatszeile zeigt Einzahlungen, Auszahlungen und den Stand am Monatsende, dazu zwei dünne Balken (grün rein, rot raus) auf demselben Maßstab für alle Monate. So fallen besonders volle Monate sofort auf.

Der Kassenwart erfasst neue Posten über **+ Buchung**: Ziel wählen (🏛️ Verein oder ein Mitglied), Richtung (Einnahme/Ausgabe bzw. Einzahlung/Auszahlung), Betrag, Notiz und ein Datum (zum Nachtragen vergangener Buchungen).

### Mitten im Betrieb anfangen (Anfangsstand)

Startet ihr mit einer laufenden Kasse, bucht mit dem Datum **31.12. des Vorjahres**:

1. für jedes Mitglied mit Guthaben eine **Einzahlung**, für jedes mit alten Schulden eine **Auszahlung**
2. für den Verein eine **Einnahme** in Höhe des **Vereinsvermögens**: Geld in der Kasse minus Guthaben plus Schulden

Beispiel: In der Kasse liegen 500 €. Ein Mitglied hat 20 € Guthaben, ein anderes schuldet 50 €. Bucht 20 €
Einzahlung, 50 € Auszahlung und 530 € Einnahme (500 − 20 + 50). Danach zeigt die App 500 € Kassenbestand und
530 € Vereinsvermögen.

 Kassenprüfung und Jahresrückblick zählen sie dann
zum Anfangsbestand und nicht zu den Einnahmen des neuen Jahres. Die Kontostände der Mitglieder bleiben gleich.
Der Kassenbericht für ein einzelnes Jahr zeigt nur, was sich in diesem Jahr geändert hat. Den vollen Stand
zeigt der Bericht über den **gesamten Zeitraum**.

### Auslage für den Verein (verknüpfte Buchung)

Hat ein Mitglied etwas für den Verein bezahlt (z. B. die Bahn), wähle bei **+ Buchung** das Mitglied, Richtung **Einzahlung** und aktiviere **Als Vereinsausgabe verbuchen** (Beschreibung ist dann Pflicht). Es entstehen zwei **verknüpfte** Buchungen: die Gutschrift auf dem Mitgliedskonto und eine gleich hohe Vereinsausgabe — der Kassenbestand bleibt dadurch korrekt. Normale Einzahlungen (Schulden begleichen) bleiben unberührt, solange die Option aus ist. Änderst du Betrag oder Datum der einen Buchung oder löschst sie, geht die andere mit. Auch nachträglich lässt sich die Option im Bearbeiten-Dialog einer Einzahlung an- oder abschalten. Über dem Kassenbuch stehen Vereinsvermögen und Kassenbestand; Abschreibungen stehen dort grau, da dabei kein Geld fließt.

### Kategorie und Beleg

Zu jeder Vereinsausgabe kannst du eine **Kategorie** wählen (Bahnmiete, Kegelfahrt, Bewirtung, Material, Sonstiges) und einen **Beleg** anhängen. Beides ist freiwillig, ältere Ausgaben bleiben ohne. Sonstige Einnahmen haben keine Kategorie, ein Beleg geht auch dort.

1. **+ Buchung** öffnen und **Foto oder PDF anhängen** antippen. Am Handy kannst du direkt fotografieren. Möglich sind Fotos (JPEG, PNG, WebP, HEIC vom iPhone) und PDF bis 15 MB.
2. Ist die KI im Verein aktiv, liest sie den Beleg und **schlägt** Betrag, Datum, Beschreibung und Kategorie vor. Was sie nicht sicher lesen kann, bleibt leer. Was du schon eingetragen hast, bleibt stehen; steht auf dem Beleg etwas anderes, kannst du es mit **Übernehmen** einsetzen.
3. Prüfen und **Speichern**. Erst dann wird gebucht und der Beleg abgelegt.

Ohne KI oder ohne Netz füllst du das Formular wie gewohnt von Hand aus; zum Speichern brauchst du eine Verbindung.

Im Kassenbuch steht die Kategorie unter der Ausgabe, und 📎 zeigt, dass es einen Beleg gibt. Die Suche findet auch Kategorien. Über **⋮ → Bearbeiten** lässt sich ein Beleg nachträglich anhängen, ersetzen oder entfernen.

- **Ansehen** können Belege nur **Kassenwart, Admin und Kassenprüfer**, denn darauf können private Angaben stehen. Alle anderen sehen nur, dass es einen gibt.
- **Anhängen und ändern** kann, wer die Ausgabe verwalten darf: Kassenwart und Admins, bei Ausgaben einer Kegelfahrt auch der Vergnügungsausschuss.
- **Nichts verschwindet:** Ein ersetzter oder entfernter Beleg wird als abgelöst markiert (wer, wann) und bleibt unter **Beleg ansehen → Alle Belege dieser Ausgabe** erhalten.
- Bei Fotos werden Ort und andere Kameradaten vor dem Speichern entfernt.

### Buchung bearbeiten oder löschen

Kassenwart und Admins können jede Buchung über **⋮** nachträglich korrigieren oder entfernen, solange ihr Zeitraum nicht [geprüft und gesperrt](kasse-fuehren#jahr-abschließen) ist:

- **✏️ Bearbeiten** öffnet ein Sheet mit den aktuellen Werten: Richtung, Betrag, Notiz/Beschreibung und Datum lassen sich ändern — sowohl bei Vereinsbuchungen als auch bei Mitglieder-Zahlungen. Bearbeitete Buchungen tragen im Kassenbuch den Zusatz **Bearbeitet**; das betroffene Mitglied erhält bei einer Betragsänderung eine Push-Benachrichtigung.
- **🗑️ Löschen** entfernt die Buchung (Soft-Delete mit optionalem Grund) — sie bleibt für die Nachvollziehbarkeit in der Datenbank erhalten, zählt aber nicht mehr zu Salden, Kassenbestand und Vereinsvermögen.

Bearbeiten ist auch in der Zahlungs-Historie eines Mitgliedskontos (Tab **Konten**, Zeile aufklappen) möglich.

---

## Kassenprüfung (🔍 Prüfung)

Im Tab **Prüfung** prüfen die Kassenprüfer die Kasse und zeichnen sie ab.

1. Ein Admin benennt unter **Kassenprüfer festlegen** ein oder mehrere Mitglieder als Kassenprüfer (Gäste nicht).
2. Der Kassenwart, ein Admin oder ein Kassenprüfer legt eine **Neue Prüfung** für einen Zeitraum an. Eine Vorschau zeigt vorab Anfangs- und Endbestand.
3. Beim Anlegen werden die Zahlen **eingefroren**: Anfangsbestand, Einzahlungen, Auszahlungen, Ausgaben, sonstige Einnahmen, Endbestand, alle Buchungen des Zeitraums, nachträglich bearbeitete und stornierte Buchungen sowie die Kontostände. Spätere Änderungen an Buchungen ändern die Prüfung nicht — unterschrieben ist, was geprüft wurde. Die übrigen Kassenprüfer bekommen eine Benachrichtigung.
4. Jeder Kassenprüfer **bestätigt** die Kasse oder meldet einen **Einwand** (mit Pflicht-Begründung). Die Admins werden benachrichtigt. Eine Unterschrift lässt sich zurückziehen, z. B. nachdem eine Frage geklärt wurde.
5. Status: **Offen** (noch keine Unterschrift), **Bestätigt** (nur Bestätigungen), **Einwand** (mindestens ein Einwand).

**Bestätigt heißt gesperrt:** Abende, Strafen und Buchungen des Zeitraums lassen sich dann nicht mehr ändern. Bei einer Prüfung im laufenden Jahr reicht die Sperre bis zum Tag vor dem Anlegen; das Datum steht in der Prüfung. Zieht der Kassenprüfer seine Unterschrift zurück oder meldet ein anderer einen Einwand, ist der Zeitraum wieder offen.

Wurden seit dem Anlegen Buchungen geändert, lässt sich die Prüfung nicht mehr bestätigen. Legt dann eine neue an. So schließt ihr auch [das Jahr ab](kasse-fuehren#jahr-abschließen).

Zu jeder Ausgabe zeigt die Prüfung die Kategorie und den **Beleg, der beim Anlegen galt**; Kassenprüfer können ihn direkt öffnen. Wird danach ein Beleg hinzugefügt, ausgetauscht oder entfernt, steht das unter **Geänderte Belege**. Geschah es **nach einer Unterschrift**, ist es rot hervorgehoben, auch in der Liste der Prüfungen.

Alle Mitglieder können die Prüfungen einsehen. Löschen kann ein Admin eine Prüfung nur, solange noch niemand unterschrieben hat.

---

## Bezahllink (PayPal)

Falls der Vereinsadmin einen PayPal.me-Link hinterlegt hat, können Mitglieder direkt aus dem **Profil** ihre Schulden per PayPal begleichen:

1. Öffne das Profil (Avatar oben rechts)
2. Unter **Mein Konto** siehst du deinen Saldo
3. Tippe auf **Jetzt per PayPal überweisen**
4. Tippe anschließend auf **Zahlung gemeldet**. Hast du einen anderen Betrag gezahlt, trage ihn dabei ein

Der Kassenwart bestätigt die Zahlung, sobald das Geld da ist. Erst dann ändert sich dein Saldo. Bis dahin steht sie auf **Ausstehend**, und du kannst keine weitere melden.

:::tip
Den PayPal.me-Handle konfiguriert der Admin unter **Verein → Einstellungen**.
:::

## Überweisen mit GiroCode

Hat der Vereinsadmin eine [Bankverbindung hinterlegt](../rollen/admin#bankverbindung-für-den-girocode-hinterlegen), steht bei offenem Betrag in **Mein Konto** (Kasse und Profil) der Knopf **Per Überweisung bezahlen**. Er öffnet einen GiroCode (EPC-QR-Code) für die Banking-App mit

- Empfänger und IBAN des Vereins,
- dem **exakten offenen Betrag** und
- dem Verwendungszweck `Kegelkasse M12 Hansi` (feste Mitgliedsnummer und Name).

Die Angaben stehen auch als Text zum Kopieren darunter. Der Code entsteht direkt auf dem Gerät, es werden keine Daten an einen QR-Dienst geschickt.

Eine Überweisung bucht sich nicht von selbst: Auch hier meldet das Mitglied die Zahlung, und der Kassenwart bestätigt sie, sobald das Geld da ist.

## Austritt: Abschreibung statt Einzahlung

Admins tragen den Austritt ein und können das Konto dabei gleich abrechnen (**Verein → Mitglieder → Austritt …**). Später abrechnen (**Konto abrechnen**) kann auch der Kassenwart. Dabei wird nur die **noch offene** Schuld abgeschrieben. Die Abschreibung steht im Kassenbuch als 🧾 *Abschreibung*: sie gleicht das Konto auf null aus, zählt aber **nicht** als Einzahlung — weder in „Einzahlungen“ noch im Kassenbestand, im Verlauf-Graph oder in der Kassenprüfung, denn es ist kein Geld geflossen. Eine Auszahlung wird nur für echtes Guthaben vorgeschlagen (mehr eingezahlt als Strafen); Eingezahltes, das durch Strafen aufgebraucht wurde, wird nicht zurückgezahlt.
