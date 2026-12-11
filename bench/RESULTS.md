# Benchmark: Improve vs fix mode (2026-12-11)

Into Czech with gemma3:12b on Ollama, text cleaned exactly like the extension (SubLib.cleanText + unshout).
Reference: the official Czech subtitles from the same video file (condensed, so compared in 30 s windows with chrF; higher = closer).
Data and subtitles live in bench/data/ (not in git: the subtitles are copyrighted). bench/data/old/ holds a first run that sent {\an8} position tags to the model (the extension strips them); not comparable.

## Results

| | Off Campus S01E01 (300 lines, romance, college slang) | Rick and Morty S07E04 (409 lines, whole episode, absurd comedy) |
|---|---|---|
| Google alone | 46.8 | 56.3 |
| Improve (today: AI translates every line) | **48.5** | 54.7 (below Google) |
| Fix mode (AI sees Google's line, sends back only changes) | 48.4 | **56.2** |
| Improve time | 12.2 min | 19.3 min |
| Fix mode time | 9.2 min (25 % faster) | 19.6 min (no gain) |
| Lines fix mode changed | 144 of 300 (48 %) | 258 of 409 (63 %) |
| Windows closer to official Czech: Improve / fix / even | 13 / 9 / 5 | 14 / 28 / 2 |

## What the lines show (Claude's reading of samples)

- Improve uses the notes about who is who (gender, ty/vy) and writes more natural spoken Czech, but when it translates freely gemma3:12b also breaks grammar or meaning: "Závidím ti" for "I fucking hate you", "Dluhujeme tolik těstovin", "Je to špagety", "charades" left in English, "pěknou epilogu".
- Fix mode is never worse than Google by the numbers, keeps Google's line breaks and never moves words to another line; but it leaves some of Google's errors ("Výložník" for "Boom", "Předmět jedna" for "Subject one", broken word order).
- Fix mode only saves time when fewer lines need changing: each changed line is written twice (copy of the original + new line), so at 63 % changed it costs as much as Improve.
- Improve left JSON leftovers ("},") at the end of 6 of 300 Off Campus lines (song lines); the extension's cleanup in aiTranslate likely misses them too (not checked in the extension).

The first fix prompt changed only 7 of 30 lines (the model was too careful); telling it that machine translation of dialogue is usually wrong in many lines, with typical faults, raised that to 21 of 30.

## Fast fix mode (no copied original per change), added later the same day

| | Off Campus | Rick and Morty |
|---|---|---|
| Fix mode chrF (two runs on Off Campus) | 48.4 / 48.4 | 56.2 |
| Fast fix mode chrF (two runs on Off Campus) | 46.7 / 47.1 | 56.1 |
| Words written (tokens): fix vs fast | 7013-7079 vs 4475-4803 (about 35 % fewer) | 14131 vs 8238 (42 % fewer) |
| Time: fix vs fast | 9.2-10.0 vs 5.8-9.8 min | 19.6 vs 13.9 min |

- Run-to-run noise is small for the score (fix mode gave 48.4 twice), so fast mode's 1.3-1.7 lower score on Off Campus is real; on Rick and Morty they are even.
- Time depends on what else the Mac is doing (fast mode took 9.8 min once and 5.8 min the next time); the token count is the steadier measure of speed.
- Without the copy, a fix sometimes lands on the wrong line: in Rick and Morty a line got the text of the next lines ("Co tím myslíš? / Vysvětlím to cestou." for "What if I told you this would end the spaghetti trade forever?"), in Off Campus a name from the previous line ("Graham. Přinesl jsem ti pití."). A check that compares a fix with its own and its neighbours' Google lines flagged 5 + 3 lines, which included these; dropping flagged fixes (keeping Google's line) would cost little.
- Likely reason for the lower score: copying the original makes the model look at each line closely before rewriting it; fast mode skipped more fixes ("Nejste nad stereotypy?", "Ne dobré.") and once wrote "Mohl/a".

## Next ideas

- Fast fix mode with the neighbour check, as the default for long films; normal fix mode when quality matters more than time.
- Same test with another language pair and model.

## Run again

`TAG=full node bench/run.mjs bench/data/rick.en.srt 0 409` then `node bench/score.mjs bench/data/rick.full.result.json bench/data/rick.cs.srt`.
`MODES=fix` runs only fix mode; the notes are cached in bench/data/<name>.sheet.txt (delete to make new ones).

## In the extension (2026-12-11)

background.js now uses fix mode (FIX_PROMPT, aiFix) for every translation with a local model; Claude, Gemini and OpenAI keep translating every line. Each chunk first gets Google's translation; if Google fails, the model translates every line as before. bench/run.mjs reads FIX_PROMPT from background.js, so the two can't drift.
- With the extension's prompt, Off Campus fix mode scored 48.4, 48.4 and 48.1 in three runs.
- A version with two extra rules (no "/" between two forms, no transliteration) scored 47.8 and was dropped.
- Checked in headless Chrome with real Google and gemma3:12b: fix prompt used, one Google request per chunk, all lines filled; with Google blocked, the old Improve prompt took over.
