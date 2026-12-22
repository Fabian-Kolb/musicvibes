# Übergabe-Log

Jeder Agent (Claude, Gemini, …) liest zu Beginn die obersten Einträge und fügt
am Ende einer Sitzung einen neuen Eintrag **ganz oben** ein (direkt unter der
Linie): was er geändert hat und was offen ist. **Neueste oben, älteste unten.**
Dauerhafte Regeln und Erkenntnisse gehören nach [`AGENTS.md`](AGENTS.md).

Format:

```
## JJJJ-MM-TT · Agent · Branch
**Geändert:** …
**Offen:** …
```

---

## 2026-12-22 (3) · Claude · `main`

**Geändert:** Techno-Energie (`claude/project-thread-ejh14r`) und schnelleres Glas
(`claude/project-thread-0jj5m0`) zusammengeführt, samt `feat/liquid-glass-ui`.
Konflikte nur in `package.json` (alle neuen Tests laufen jetzt in `npm test`) und hier.

Auf Fabians Wunsch („alles auf main“) direkt nach `main` gebracht, ohne PR.

**Offen:** Fabian testet Techno, Hip-Hop, LEDs und Glas auf seinem PC. Die offenen Punkte der beiden Einträge darunter gelten weiter.

## 2026-12-22 (2) · Claude · `claude/project-thread-ejh14r`

**Geändert:** Nach Fabians Hinweis: bei einem Aussetzer pulsierten Bild und LEDs weiter. Der erste Stand dieses Branches (`32dec32`) hatte das verschlimmert.
- Pulse kommen nur noch von gehörten Schlägen, die Takt-Uhr senkt nur die Schwelle (`audioEngine.js`, `beatTracker.js`, `lightSync.js`). 350 Aussetzer in 15 echten Techno-Tracks, falsche Pulse Bild/LED: vorher 346/0, `32dec32` 626/626, jetzt 0/0. Der erste Schlag danach sitzt in 319 von 350 Fällen (vorher 160).
- LEDs folgen der Energie des Songs (`E.intensity`, `E.presence`). Korrelation LED-Helligkeit zu Lautheit: Hip-Hop −0,08 → 0,68, Techno −0,07 → 0,49.
- Neu: `src/state/songProfile.js` merkt sich den Lautstärke-Verlauf pro Song.
- Einschlafen bleibt behoben: Bild steht 8,2 % → 0,6 %, LEDs 10,3 % → 2,0 % der lauten Zeit.
- Preis: Der Hintergrundpuls kommt ~16 ms nach dem Schlag statt kurz davor. Bild nach Kick: Glas 35 ms (vorher 31), Minimal/Flächen 24 ms (vorher 18), Grenze 45 ms.

**Offen:**
- Fabians Test mit seinen Songs und der echten LED-Kette, Techno und Hip-Hop.
- Wird das Fenster mitten im Song geschlossen, wird dessen Verlauf nicht gespeichert.
- Abspielposition aus Windows (SMTC Timeline) würde den Vergleich auch nach einem Sprung im Song erlauben; nicht gebaut.

## 2026-12-22 · Claude · `claude/project-thread-ejh14r` (von `feat/liquid-glass-ui`)

**Geändert:** Bild und LEDs schlafen in gleichbleibend lauten Techno-/Schranz-Parts nicht mehr ein.
- Ursache 1: Puls, Größe, Drive und Lichter hingen allein am Band 35–100 Hz. Ohne Tiefbass ging der Takt auf „gehalten“, alles stand. Jetzt trägt auch Percussion den Takt (`beatTracker.js`, `audioEngine.js`, `frame.js`, `lightSync.js`).
- Ursache 2: Flux pro FFT-Bin ging in verzerrtem Klang im Rauschen unter, der Takt rastete nicht ein. Jetzt Terzbänder (`analysis.js`), und die Onset-Stärke zählt nur, was über dem eigenen Mittel liegt.
- Gemessen an 10 echten Tracks (Techno/Schranz, je bis 4,5 min): Bild steht 8,2 % → 0,8 % der Zeit, LEDs 10,3 % → 0,7 %, Takt eingerastet 56 % → 92 %. Weitere 11 Aufnahmen als Gegenprobe, ohne neue Fehlpulse bei Ambient und Sprache. Latenz unverändert.
- Neuer Test `scripts/test-energy.mjs`.

**Offen:**
- Fabians Test mit seinen Songs und der echten LED-Kette.
- Bei extrem plattgepresstem Schranz kann das Tempo als 2/3 (z. B. 109 statt 164 BPM) oder halb erkannt werden; das Bild bleibt trotzdem in Bewegung.

## 2026-12-22 · Claude · `claude/project-thread-0jj5m0` (von `feat/liquid-glass-ui`)

**Anlass:** Fabian: „Liquid Glass Performance nicht gut“. Er hat „gleicher Look,
neue Technik“ gewählt.

**Geändert:**
- Lichtbrechung der Oberfläche im Visualizer statt per `backdrop-filter`
  (Details in `AGENTS.md` → UI-Redesign). Look im Bildvergleich praktisch gleich.
- Vorschaubilder: außerhalb des sichtbaren Bereichs pausiert, Thumbnails mit 15
  statt 30 Bildern pro Sekunde. `App` rendert nicht mehr 10× pro Sekunde neu.
- Qualität „Auto“ macht das Bild nicht mehr unscharf, wenn nur die Oberfläche
  bremst; Schlieren bleiben beim Wechsel der Auflösung erhalten.
- Neu: `scripts/test-quality.mjs` (in `npm test`), `scripts/measure-ui.cjs`.

**Gemessen** (Cloud ohne Grafikkarte, 1080p, Zeit pro Bild): Zusammensetzen mit
Leiste 4,2 → 2,9 ms, mit offenem Panel 11,2 → 5,3 ms; samt Visualizer (40 %
Auflösung) mit Panel 86 → 77 ms.

**Gemessen auf Fabians Laptop** (RTX 3060 Laptop + Intel UHD, 1080p, 144 Hz,
Fenster, Qualität „medium“, nvidia-smi Last × Takt): mit sichtbarer Oberfläche
Minimal 24–34 % und Glas 14–22 % weniger Grafiklast. FPS alt 137–144, neu
143–144. Starkes Ruckeln war auch mit der alten Version nicht nachstellbar.
Die Prozentangabe von `measure-ui.cjs` allein reicht nicht, weil die Karte ihren
Takt anpasst; das Messfenster darf nicht minimiert werden (Skript wartet sonst).

**Offen:** Sichtprüfung durch Fabian. In welcher Lage ruckelt es bei ihm
(Vollbild, Akku, zweiter Bildschirm, Intel-Grafik statt RTX)?

## 2026-11-23 · Gemini (Antigravity Swarm) · main + feat/liquid-glass-ui

**Geändert (`main`, Commit `7bef3e5`):** `origin/claude/project-thread-y9iola` (`82defae`, Takt-Uhr & Takt-Ansicht) per Fast-Forward in `main` gemergt; gemeinsamen Agenten-Kontext (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `HANDOFF.md`, `.agent/rules/agents-md.md`), Skill `.agent/skills/govee-lights/SKILL.md`, `design/liquid-glass/` und `.gitignore` (`/skills`) committet und nach `origin/main` gepusht.

**Geändert (`feat/liquid-glass-ui`):** Vollständiger Apple-Liquid-Glass-Umbau + 5-Tab-Einstellungen umgesetzt:
- `src/components/LiquidGlass.jsx`: Verallgemeinerte Rounded-Rect-SDF-Lichtbrechung mit 3-Kanal-RGB-Split (`backdrop-filter: url()`), 2×-HiDPI-Spekularrand und LRU-Cache, ohne `mix-blend-mode`.
- `src/components/controls.jsx`: Gleitende Glastropfen (`Segmented` inkl. Tabs), `Range` mit Peek-Modus & kompakten inline Bandmetern, `Toggle`, `Select`, `ColorField`, `Meter`, `BeatView` & `BeatPanel` in Liquid Glass.
- `src/components/LivePreviews.jsx`: Live-Canvas-Thumbnails (`SceneThumb`, `StyleThumb`, `SymmetryThumb`), Regler-Livevorschauen (`SettingPreview`) und 24-LED-Vorschau (`LedStripPreview`) mit pausierendem Sammel-RAF.
- `src/components/SettingsPanel.jsx`, `src/App.jsx`, `src/components/NowPlaying.jsx`, `src/styles.css`: 100 % der Einstellungen in 5 Tabs (Bild, Reaktion, Effekte, Licht, System) + persistente Szenenleiste, Fachregler unter „Mehr“, natives `<dialog>`-StartWarning, Paletten-Synchronisation (`--pal-1`/`--pal-2`) ohne blaues `#4cc3ff`.
- Verifiziert: `npm run lint`, `npm run build`, Kern-/Takt-/Analyse-/Systemaudio-/Windows-Media-Tests grün, Latenz unverändert (`<= 31 ms`), 3-stufige Live-QA in Chromium 146 bestanden.

**Offen:**
- Fabians Praxistest & visuelles Feedback auf `feat/liquid-glass-ui` in Electron (`Start.bat`).
- Takt & Latenz: Feedback mit echten Songs steht weiter aus (`AGENTS.md` → Latenz).
- Optional: Windows-Kompatibilität für 2 vorbestehende Linux-Tests nachrüsten (`scripts/test-lights.mjs` Timer-Auflösung & `scripts/test-media.mjs` POSIX-Shebangs; CI läuft auf `ubuntu-latest`).
- Später: eigenes Szenen-System (anlegen, speichern, bearbeiten) ausbauen.

## 2026-11-23 · Claude · Arbeitsordner auf `claude/project-thread-y9iola`, nicht committet

**Geändert:** Gemeinsamen Agenten-Kontext angelegt: `AGENTS.md` (Regeln,
Aufbau, Entscheidungen, Latenz, UI-Redesign), `CLAUDE.md` (importiert
`AGENTS.md`), `GEMINI.md` und `.agent/rules/agents-md.md` (verweisen auf
`AGENTS.md`), dieses Log im Repo-Root. Die Liquid-Glass-Mockups liegen jetzt
in `design/liquid-glass/`.

**Als Nächstes: Liquid-Glass-Oberfläche (Fabian will das jetzt mit Antigravity weitermachen)**

Das war das erste, was Fabian noch machen wollte; es ist bisher nur als
Mockup da, im App-Code ist nichts umgesetzt. Details in `AGENTS.md` →
„UI-Redesign (Liquid Glass)“.

- Stand: Fabian hat genau **einen Glas-Button** abgenommen
  (`design/liquid-glass/glass-button.html` in Chrome/Edge öffnen). Die
  Lichtbrechung fand er „extrem gut“: eigene Displacement-Map pro Element
  (Kapsel-SDF, Randabfall, leichte Vergrößerung, RGB-Split) über
  `backdrop-filter: url(#…)`, weicher Lichtrand statt 1-px-Linie.
- Das erste Panel-Mockup (`vibsync-liquid-glass.html`) zeigt die geplante
  Struktur der Einstellungen (5 Tabs, Szenenkarten, Livevorschau, Peek, A/B,
  Bandmeter). Dessen Glas gefiel ihm nicht, nur die Struktur ist Vorschlag.
- Nächster sinnvoller Schritt: den Button-Stil in die App übernehmen
  (`src/styles.css`, Leiste und Knöpfe in `src/components/`), erst klein,
  dann Fabian zeigen. Vor dem Umbau des Einstellungs-Panels die offenen Fragen
  aus `AGENTS.md` mit ihm klären.
- Stolperfallen: `mix-blend-mode` an einem Geschwister-Element schaltet den
  `url()`-Backdrop-Filter ab; auf weichen Farbwolken sieht man die Brechung
  kaum, sie braucht Kanten/Details dahinter. Farbige Elemente (Paletten)
  bleiben farbig, Auswahl als Glastropfen statt blauem Akzent.
- Branch: von `claude/project-thread-y9iola` abzweigen (neuester Stand) und
  UI-Änderungen auf `src/components/` und `src/styles.css` beschränken.

**Sonst offen:**
- Fabian entscheidet, auf welchem Branch diese Dateien committet werden.
- Takt und Latenz: Feedback mit echten Songs steht aus (`AGENTS.md` → Latenz).
- Der lokale Ordner ist einen Commit hinter `origin/claude/project-thread-y9iola`
  (82defae, „Beat clock holds the song's tempo“): `git pull`.
