# Chrome Web Store: what to fill in

Everything below in English is ready to copy into the Chrome Web Store form. The Czech notes explain each step.

## Postup pro 1.4.4: opravy z feedbacku (příprava 30. 12. 2026)

**Stav:** větev `release/1.4.4` spojuje tři větve (audio, reports, sites). Verze v `manifest.json`, karta Co je nového, popisy a balíček zatím nejsou. Vydat až po 1.4.3.

**Co je nového proti 1.4.3:**
- Model řeči po 3 minutách nečinnosti uvolní paměť a při dalším použití se zase načte.
- Živé vysílání: okno rozšíření řekne, že titulky ze zvuku tam zatím nefungují, místo nabídky.
- Hlášení problému obsahuje vybraný překladač (u AI známý název modelu), kód poslední chyby a u YouTube automatické titulky.
- bilibili.tv: další epizoda dostane svoje titulky. DeepLearning.AI: správné jazyky souborů. Kshow123: karta "video nemá titulky".
- Ztlumené video dostane titulky samo, jen když je na stránce jediné, delší než 5 minut a zabírá aspoň třetinu stránky.
- Reddit: tlačítko CC vypíná a zapíná naše titulky, titulky Redditu se pod nimi schovají a každé video ve feedu má svoje. Bez zvuku se zapnou na stránce příspěvku samy, ve feedu po kliknutí do videa nebo na CC.
- Karta nad videem: šipka u každého jazyka ho přímo tam změní (naposledy použité, nebo všechny s hledáním). Výběr se uloží i do okna rozšíření; jazyk druhých titulků se s hlavním prohodí. Celý řádek dál titulky zapíná a vypíná.
- Jazyk rozhraní: hledání, navrhované jazyky nahoře a vlajky.
- Další video na téže stránce: titulky webu zůstanou schované pod našimi i v přehrávačích složených z vnořených částí (všechny weby).

**Před odesláním, v tomto pořadí:**
1. Server `~/extension-feedback`: sloučit větev `report-translator`, spustit migraci 0006, pak nasadit z čisté kopie (v hlavní složce jsou rozdělané úpravy pro meet-stage).
2. Zásady soukromí na cleedek.com (EN + CS) podle `store/privacy-policy.html`, sjednotit datum.
3. Rozhodnout o rozdělané opravě pro developer.apple.com (v hlavní složce, necommitnutá, v `content.js` se kříží s opravou webů).
4. Ručně zkusit: skutečné živé vysílání, přepnutí epizody na Prima+, jedno hlášení na skutečném YouTube, Windows.
5. Verze, karta, popisy, balíček, Dashboard.

## Postup pro 1.4.3: ukázka 30 sekund a odložený start (příprava 26. 12. 2026)

**Stav 29. 12.:** 1.4.2 je v obchodě. Balíček `dist/subtitle-overlay-1.4.3.zip` je z commitu 130de1d (173 souborů) a je v konceptu v Dashboardu. Zásady soukromí jsou na cleedek.com (EN + CS, 29. 12.). Novinky jsou v 51 popisech (30 sekund ne v am, gu, ml, te: tam přepis zvuku není), nová videa z prosince v angličtině a češtině. Screenshoty beze změny. **30. 12.:** balíček sestaven znovu z commitu be0786c (173 souborů), navíc klávesa C zapíná a vypíná titulky na všech webech. **Zbývá Submit for review (Filip, plán 1. až 2. 1. 2027).** **30. 12. podruhé:** balíček sestaven z commitu b995dd8 (173 souborů): text o lokální AI už neslibuje, že nic neopustí počítač, protože řádky nejdřív překládá Google. **Nahráno do konceptu 30. 12.** a porovnáno: balíček stažený z konceptu, 51 popisů a texty Host permission, offscreen a power sedí se soubory. **30. 12. potřetí:** balíček sestaven z commitu 8880ecd (173 souborů): tlačítko "Show English" místo "Use as overlay", průběh stahování titulků nad videem, jedno sdílené stažení (Apple má 615 kousků), ztlumené hlavní video, nalezené titulky v jedné kartě s ikonkami, "Checking…" už nevisí. Nahráno do konceptu, balíček stažený z konceptu sedí; popisy beze změny. **30. 12. počtvrté:** balíček sestaven z commitu 86ec3b1 (173 souborů): titulky webu zůstanou schované i u dalšího videa na téže stránce. Nahráno do konceptu, balíček stažený z konceptu sedí. **30. 12. popáté:** balíček sestaven z commitu 8743dc7 (173 souborů): reklama vložená přímo do streamu už titulky neposune napřed. Nahráno do konceptu, balíček stažený z konceptu sedí. **31. 12.:** balíček sestaven z commitu b2d5342 (173 souborů): přepínač velikosti modelu vypadá jako jeden přepínač a texty jsou na střed, čísla kroků na uvítací stránce sedí uprostřed. Nahráno do konceptu, balíček stažený z konceptu sedí. **31. 12. podruhé:** balíček sestaven z commitu 859ca0c (173 souborů): Gemma 4 12B je Nejpřesnější model a lidem s Gemmou 3 12B ji nabídne karta ke konci videa (nový model se nejdřív vyzkouší, starý se smaže až potom). Vyzkoušeno se skutečným modelem. Zásady soukromí na webu doplněné 31. 12. Nahráno do konceptu, balíček stažený z konceptu sedí. **31. 12. potřetí:** balíček sestaven z commitu df0af20 (173 souborů): srbština z lokální AI už nemíchá latinku do cyrilice. Nahráno do konceptu, balíček stažený z konceptu sedí. Odeslání je naplánované na 1. 1. 2027 ve 23:00. Starší `-built-*.zip` nenahrávat. Kratší texty novinek, než je návrh níž: jsou přidané jako vlastní řádky, původní odrážky zůstaly. **31. 12. (poslední):** balíček sestaven z commitu 5e2650e (173 souborů): ukázka na uvítací stránce začíná pro angličtinu japonskou větou, takže i tam je vidět překlad. Nahráno do konceptu a porovnáno.

**1. 1. 2027 v noci (platí tohle):** balíček z commitu dfe456b (sha256 d6152a98…), pod kartou s poděkováním za recenzi už není čára. Nahráno do konceptu, staženo a porovnáno, 173 souborů. Odešle ho úloha 1. 1. 2027 ve 23:00.

**31. 12. ve 23:00 (dřívější balíček):** balíček z commitu 675bc78 (sha256 274c6401…), dvě opravy: titulky, které zůstaly nepřeložené kvůli zkratce jazyka v adrese souboru, a popisek formátů zpátky na svém místě. Nahráno do konceptu, staženo a porovnáno, 173 souborů. Odešle ho úloha 1. 1. 2027 ve 23:00.

**31. 12. večer (dřívější balíček):** balíček z commitu b904995 (sha256 e288c4f0…), Gemma 4 E2B jako Nejmenší v dalších 20 jazycích. Nahráno do konceptu, staženo a porovnáno, 173 souborů. Odešle ho úloha 1. 1. 2027 ve 23:00.

**Co je nového proti 1.4.2:**
- Karta "This video has no subtitles" nabízí **Try 30 seconds**: ukázka ze zvuku přímo nad videem, pak celé video. Bez otevírání rozšíření. Když přehrávač zvuk nedá, karta pošle do okna rozšíření jako dřív.
- Fronta: **Start later** (za pár hodin nebo v určený čas), počítač mezitím neusne, upozornění na zavřené víko, tlačítko "Move to the top".
- TED: už žádné falešné "No video found", když přehrávač video při startu na chvíli schová.
- Hlavní a druhé titulky nemůžou být ve stejném jazyce: hlavní jazyk je v druhém seznamu zašedlý, změna hlavního na ten druhý je prohodí (i na uvítací stránce).
- Ovládání: vypínač **Ruční opravy řádků** (výchozí zapnuto) schová tlačítko Opravit na videu.
- Větší mezery v sekci Vlastní titulky.
- Klávesa **C** skryje a ukáže titulky i mimo YouTube, pokud ji web nepoužívá na něco jiného. Jde změnit nebo vypnout ve zkratkách.
- Méně zbytečných kroků: okno rozšíření ukazuje nedokončenou frontu, na její stránce jsou nedokončené soubory nahoře, rozepsaná oprava titulku se neztratí, když se video rozběhne, a e-mail se kontroluje hned po opuštění pole.

- Lokální AI: Nejmenší je teď **Gemma 4 E2B** i v dalších 20 jazycích (bulharština má dál Gemmu 3 4B). E2B už nedostává poznámky k filmu, se kterými nic neopravovala.
- Lokální AI: Nejpřesnější je teď **Gemma 4 12B**. Kdo má Gemmu 3 12B, dostane ke konci videa kartu s nabídkou výměny.

**Hotovo:** verze v `manifest.json`, karta Co je nového, všechny nové texty v 58 jazycích.

**Zatím nevyzkoušené v balíčku 1.4.3 (odložený start s Googlem ověřen 29. 12.):** dlouhé video (aspoň 20 min) přepisované v záložce na pozadí; přepis spuštěný z okna rozšíření (jeho kód se kvůli ukázce měnil); Netflix; odložený start přes skutečné hodiny a s lokální AI.


Návrh řádků do popisů (pak do všech 51 jazyků):
- EN, první odrážka v SUBTITLES FROM THE AUDIO: • NEW: no subtitles at all? Click "Try 30 seconds" on the card over the video, see if the result is good enough, then let it do the whole video. A free speech model (Whisper) on your own computer writes down what's said
- CS: • NOVÉ: video nemá žádné titulky? Na kartě nad videem klikni na "Zkusit 30 sekund", podívej se, jestli ti výsledek stačí, a pak nech udělat celé video. Řeč zapisuje bezplatný model (Whisper) přímo ve tvém počítači
- EN, TRANSLATION QUEUE: • NEW: "Start later" starts the queue at the time you pick, for example overnight. Keep the queue tab open and the laptop lid up
- CS: • NOVÉ: "Odložený start" spustí frontu v čase, který si vybereš, třeba přes noc. Nech záložku s frontou otevřenou a nezavírej víko notebooku

Zásady soukromí (`store/privacy-policy.html` i cleedek.com, EN + CS; musí být venku před odesláním). Dnešní text zná jen zvuk z okna rozšíření. Za větu o tab capture doplnit:
- EN: If you click "Try 30 seconds" on the card over a video without subtitles, the extension instead reads the sound of that video directly on the page: 30 seconds, or the whole video if you then click "Do the whole video" (its tab is muted meanwhile). It is turned into text in the same way, on your own computer, and the sound is neither saved nor sent anywhere.
- CS: Když na kartě nad videem bez titulků klikneš na "Zkusit 30 sekund", rozšíření místo toho čte zvuk toho videa přímo na stránce: 30 sekund, nebo celé video, pokud pak klikneš na "Udělat celé video" (záložka je mezitím ztlumená). Na text ho převádí stejně, ve tvém počítači, a zvuk se nikam neukládá ani neposílá.
- K větě o tom, že počítač neusne, doplnit i odložený start fronty.

**Privacy practices v Dashboardu** (nová oprávnění nejsou, mění se tři texty, limit 1 000 znaků):

- **Host permission (1.4.3, 997 znaků):** Videos with subtitles can be on any website, so it must run on any page, hide the site's own subtitles while showing its own, and read subtitle files the page loaded. It first checks whether the site offers subtitles in the user's language and uses those: YouTube's caption address with only the language changed, the list Netflix's or Prime Video's player receives, or the HLS/DASH manifest. On netflix.com it adds the user's language to the player's subtitle list request. On youtube.com, on a click on "Translate subtitles", it loads that one video's page in a hidden frame without playing it and reads its subtitles. If a video has no subtitles and the user clicks "Try 30 seconds", its sound is turned into text on the device and never sent. Subtitle text goes only to the translator the user picked. To find subtitles others improved, 5 characters of a one-way fingerprint and the language go to subs.cleedek.com (developer's server); improved ones go there only if the user agrees to share.
- **offscreen:** The speech model needs a page with Web Audio, WebGPU and WebAssembly, which the service worker does not have. An offscreen document (reason USER_MEDIA) receives the captured tab audio, or the sound of the one video the user clicked "Try 30 seconds" on, cuts it into pieces at pauses with a bundled speech detector (Silero VAD) and runs the Whisper model on the device. It is created only when the user starts making subtitles from the audio.
- **power:** Used in two cases, both started by the user. 1) While subtitles are being made from a video's audio (a whole film can take an hour or more), so the video keeps playing and the transcription is not cut off. 2) When the user sets a later start time for the translation queue ("Start later"), so the computer does not fall asleep before the queue starts and finishes. In both cases the extension calls requestKeepAwake 'system' (the screen may still turn off) and releases it as soon as the work ends, is stopped, or the queue tab is closed.

## Postup pro 1.4.2: menu na YouTube + dalších osm jazyků (příprava 22. 12. 2026)

Urdština, barmština, nepálština, khmérština, uzbečtina, kazaština, ázerbájdžánština, bosenština. Celkem **59 jazyků** včetně angličtiny. Store tyto jazyky pro stránky rozšíření nenabízí, takže nemají vlastní popis ani screenshoty.

- Hotovo: ve všech 51 popisech a krátkých popisech je 59 a v seznamu jazyků osm nových názvů.
- Hotovo: screenshoty 1 a 3 ve všech 51 sadách (102 obrázků) a bannery EN + CS: 51 -> 59. Do Dashboardu zatím nenahráno (v konceptu 1.4.1 je správně 51). Skript na banner: `promo-video/screens/marquee.cjs`.
- Hotovo: ve všech 51 popisech je za řádkem o CC na YouTube nový řádek o tlačítku "Translate subtitles" (název tlačítka je v každém jazyce stejný jako v rozšíření).
- Hotovo: `store/privacy-policy.html` má bod o skryté stránce videa (datum 22. 12.). Od 23. 12. má i větu o zapamatovaném ID videa. Web: stejný text EN + CS je v repu cleedek-portfolio na místní větvi `subtitle-overlay-1.4.2`, nenasazeno. Nasadit před odesláním 1.4.2.
- Hotovo: balíček `dist/subtitle-overlay-1.4.2.zip`. Přestavěn 23. 12.: když je před videem reklama, rozšíření si klik zapamatuje (`whenOpened`) a přeloží po otevření, i s vypnutým automatickým režimem. 172 souborů (163 z 1.4.1 + 8 jazyků + youtube-menu.js), stejné jako testovací kopie. Ověřeno v čistém Chromu: karta Co je nového (en, cs), tlačítko, zařazení a překlad videa NASA. **Reklamy:** nepřihlášený test bez Premium: 6 ze 7 videí se nezařadilo (4 Veritasium, 2 z hledání); u jednoho Veritasia ověřeno, že za to mohla reklama, u ostatních jen předpoklad. Rozšíření pak nabídne otevření videa. Proto to popisy říkají. Recenzent bez Premium to může potkat.
- Hotovo 23. 12.: nová karta "Nalezené titulky" (jedno tlačítko, pak jen pilulka, další jazyky sbalené). Ve všech 51 popisech kvůli ní zkrácený řádek o kartě (název filmu už neukazuje) a v zásadách je i skrytí téhle karty. Stejná úprava zásad EN + CS je na místní větvi `subtitle-overlay-1.4.2` v cleedek-portfolio, nenasazeno.
- **Balíček znovu sestaven 23. 12. s novou kartou** (`git archive` z větve `release/1.4.2`, stejných 172 souborů). Starší `dist/subtitle-overlay-1.4.2-built-*.zip` nenahrávat. Obsahuje i ochranu před poškozenými soubory titulků, přísnější kontrolu sdílených překladů (d13ae6c) a větší mezery na uvítací stránce (65a8b52). Netflix s touhle verzí ještě vyzkoušet. Kartu ještě vyzkoušet na YouTube a na jednom streamovacím webu.

**Privacy practices v Dashboardu:** nahradit jen Host permission (limit 1 000 znaků, má 976). Ostatní beze změny, nová oprávnění nejsou.

- **Host permission (1.4.2):** Videos with subtitles can be on any website, so the overlay must run on any page, hide the site's own subtitles while showing its own, and read subtitle files the page loaded. Before translating, it checks whether the site offers subtitles in the user's language and uses those: YouTube's caption address with only the language changed, the list Netflix's or Prime Video's player receives, or the HLS/DASH manifest. On netflix.com it adds the user's language to the player's subtitle list request; video data is never read. On youtube.com it adds "Translate subtitles" to a video's menu: only on that click, it loads that one video's page in a hidden frame, without playing it, reads its subtitles and removes the frame. Subtitle text goes only to the translator the user picked. To find subtitles others improved, 5 characters of a one-way fingerprint and the language go to subs.cleedek.com (developer's server); improved subtitles go there only if the user agrees to share.

1.4.1 je odeslaná a čeká na kontrolu (potvrdil Filip 23. 12.; v obchodě je zatím 1.4.0). Plán pro 1.4.2: konec týdne.

**Stav 26. 12.:** v obchodě je 1.4.1. Balíček 1.4.2 v konceptu je nově z commitu 49f1ca7 (173 souborů, navíc opravy YouTube: tlačítko CC, dvojité titulky i po aktualizaci, Shorts, ztlumená videa); starší `-built-*.zip` nenahrávat. Porovnáno se soubory: balíček, 51 popisů, screenshoty, Host permission. "Start later" ve frontě v něm není, jde do 1.4.3. Zásady soukromí jsou od 26. 12. na cleedek.com (EN + CS). Zbývá Submit (Filip).

**Zbývá, až bude 1.4.1 schválená:**
1. Nasadit zásady ochrany soukromí na cleedek.com (větev výše, případně upravit datum).
2. Dashboard: balíček 1.4.2, 51 popisů, screenshoty 1 a 3 v 51 sadách, banner, Host permission. Pak Submit (Filip).
3. Push na GitHub; changelog a počet jazyků na cleedek.com.

**Nová ikona (23. 12., vybral Filip: tichý fialový přechod, stejná ve všech rozšířeních):** `icons/` už ji má, zdroj a skript jsou ve `store/icon/`. **`dist/subtitle-overlay-1.4.2.zip` má ještě starou ikonu, před nahráním ho znovu sestavit.** Store icon v konceptu v Dashboardu už je nová (u Edge Trimu taky). Snap Translate čeká na schválení: Store icon tam vyměnit až potom. Portfolio: ikony vyměněné lokálně, nenasazeno.

## Postup pro 1.4.1: osm nových jazyků (příprava 22. 12. 2026, necommitnuto)

Telugština, tamilština, maráthština, svahilština, malajálamština, kannadština, gudžarátština, amharština (kód v commitu 909aa0a, větev `eight-languages`). Celkem **51 jazyků** včetně angličtiny.

**Připraveno na disku:**
- `store/descriptions/`: 8 nových popisů (te, ta, mr, sw, ml, kn, gu, am), ve zbylých 43 je už číslo 51.
- `store/images/<jazyk>/`: 5 screenshotů pro každý z 8 nových jazyků (40 obrázků).
- Screenshoty 1 a 3 ve všech 43 starších sadách (86 obrázků) a bannery EN + CS: 43 -> 51.
- Screenshot 2 v he, sr, ca, sl, lt, lv, et: video teď ukazuje řádek vylepšený AI, ne řádek od Googlu.

**Co se v nových jazycích liší:**
- kn, ml, sw, am: žádný lokální model nepřekládá dost dobře, takže popis, krátký popis i screenshoty slibují jen AI s vlastním klíčem (Gemini, Claude, OpenAI).
- te, gu, ml, am: titulky ze zvuku tam nejsou, takže o nich popis nemluví a screenshot 4 ukazuje frontu překladů.
- mr, gu, ta, te: lokální AI jen gemma3:12b (asi 8 GB, 16 GB RAM).

**Balíček 1.4.1** (sestaven 22. 12. z pracovní složky, `dist/subtitle-overlay-1.4.1.zip`, 163 souborů: stejných 147 jako 1.4.0 + 16 za nové jazyky):
- Co je nového 1.4.1: jeden bod "The interface and translation now come in **Telugu**" atd., vidí ho jen lidé s daným jazykem. Ostatním se karta neukáže (dřív by byla prázdná). Kdo přechází ze starší verze, uvidí novinky 1.4.0.
- Obsahuje i dosud necommitnutou opravu `lib/goodbye.js`: stránka po odinstalaci se otevře v jazyce prohlížeče, ne anglicky.
- Ověřeno v headless Chrome ze zipu: karta ve všech 8 jazycích, en, cs, ja z 1.4.0 (žádná karta), en a te z 1.3.2; bez chyb.

**Dashboard (22. 12.):** koncept je celý vyplněný: balíček 1.4.1 (51 jazyků), 51 popisů, 51 sad screenshotů a banner. Po obnovení stránky porovnáno se soubory: všechny texty i všech 256 obrázků sedí přesně.

**Zbývá:**
1. **Submit for review** (Filip).
2. Až vyjde: changelog a počet jazyků na cleedek.com.

**Neověřeno:** texty psal Claude, rodilí mluvčí je nekontrolovali.

## Postup pro 1.4.0 (příprava 14. 12., doplněno 17. 12. 2026)

V obchodě je pořád 1.3.2 (ověřeno 17. 12. na stránce obchodu). Balíček 1.4.0 ze 14. 12. nikdy nevyšel, takže 1.4.0 obsahuje i práci z 15. až 17. 12. Starý balíček je přejmenovaný na `dist/subtitle-overlay-1.4.0-built-2410ce4.zip`.

**Co je nového proti 1.3.2:**
- Oprava řádku ručně nad videem: při pauze má každý přeložený řádek tlačítko **Opravit** (be74992). Texty byly jen v EN + CS, teď ve všech 42 jazycích.
- Popup: když se po 10 s přehrávání nenajdou titulky, karta nejdřív poradí CC v přehrávači, pak nabídne titulky ze zvuku, s rozbalovacím "Jak to funguje" (6f10049).
- Pauza při tvorbě titulků ze zvuku je bezpečná a nad videem to stojí (96de78c). Pauza ve frontě zastaví i opravu přepisu hned.
- Lokální AI opravuje překlad Googlu místo překladu od nuly (012950e); bez vymyšlených jmen mluvčích (2d84bfb).
- Gemma 4 E2B jako Nejmenší pro vi, ar, es, it, pt, id, ms, fa (b2ba19c).
- Nápověda nad videem: pár otázek před nahlášením (df9deac).
- Karta nad videem, když video nemá titulky: nejdřív CC tam, kde je, jinak **Vytvořit je ze zvuku**; dá se přetáhnout, "Tady neukazovat" se vrací v Ovládání (c95e36d).
- **Zapínat titulky za mě** (dřív "Zapínat titulky na YouTube za mě"): načte stopu, kterou stream jen nabízí, a stiskne CC ve videích z YouTube vložených na jiné weby, i youtube-nocookie.com (64637ed). Nová shoda obsahového skriptu nepřidává varování o oprávnění, `<all_urls>` už rozšíření má.
- Změna jazyka přeloží titulky ve videu hned, bez obnovení stránky (4fc1157).
- Drobnosti: odhad času ve frontě místo popisku Překládám (9440b48), odkazy na cleedek.com nesou pevný utm_source (08e13c6).
- Karta Co je nového 1.4.0, varianta A (Filip vybral 17. 12.): 6 bodů pro všechny + Gemma bod jen pro 8 jazyků + "drobná vylepšení", ve všech 42 jazycích. Ověřeno v headless Chrome ze zipu (aktualizace z 1.3.2): en, cs, ar, vi, ja, de.

**Co je nového (anglicky, pro changelog):**
1. Pause the video and **Fix** any translated line by hand
2. No subtitles? A card over the video points to the player's CC button, or offers **Make them from the audio**
3. **Turn on subtitles for me** now finds subtitles the player didn't load, and works in YouTube videos on other websites
4. Change the language and the subtitles on the video retranslate at once, no reload
5. Making subtitles from the audio: **pause** any time and carry on, nothing is lost
6. Local AI now improves Google's translation line by line instead of starting over
7. (vi, ar, es, it, pt, id, ms, fa) Local AI: a faster **Smallest** model for your language
8. Plus lots of smaller improvements and bug fixes

**Co se nemění:** oprávnění (manifest má novou verzi a obsahový skript i pro youtube-nocookie.com, bez nového varování), popisy, screenshoty, videa, Privacy practices v Dashboardu (nic nového se neposílá jinam).

**Zásady ochrany soukromí** (store/privacy-policy.html, datum 14. 12.): přibyly weby, kde jsi zavřel kartu "Zatím žádné titulky", ručně opravené řádky (uložené v prohlížeči) a věta, že oprava ve sdílených titulcích se při zapnutém sdílení nahraje znovu. Na cleedek.com je potřeba nasadit taky (17. 12. tam ještě nebylo; připraveno v cleedek-portfolio).

**Nahrání:** Dashboard, **Package > Upload new package**, soubor `dist/subtitle-overlay-1.4.0.zip` (sestaven 17. 12., stejných 147 souborů jako 1.3.2; kdyby Dashboard 1.4.0 odmítl, protože už tam leží dřívější nahraný 1.4.0, zvednout na 1.4.1), pak **Submit for review** (Filip).

**Neověřeno:** Opravit na Netflixu, karta bez titulků v Arcu na skutečném webu, Zapínat titulky za mě na skutečném vloženém YouTube videu. Překlady nových textů psal Claude, rodilí mluvčí nekontrolovali.

## Postup pro 1.3.2 (příprava 10. 12. 2026)

**Proč:** 1.3.1 je v obchodě od 9. 12. (balíček `dist/subtitle-overlay-1.3.1.zip`). 10. 12. přišlo varování **Blue Argon** (lhůta 30 dní): "remotely hosted code" v `lib/vendor/transformers/transformers.min.js`, záložní adresa na cdn.jsdelivr.net pro ONNX Runtime, kterou rozšíření nikdy nepoužilo (offscreen.js nastavuje vlastní cestu). Opraveno: záložní adresa míří do složky knihovny v balíčku (`new URL("./", import.meta.url)`).

**Co je nového proti 1.3.1:**
- Lokální AI funguje i s dalšími servery ve stylu OpenAI (llama.cpp, vLLM, Jan) a má nepovinné pole **API klíč** (5aa7db3).
- Klikání a najetí myší na jazykovou kartu, když se video přehrává přes celou obrazovku samo (2b2659c).
- Kdo klikl na podporu, už kartu s prosbou o podporu nedostane, jen tu s hodnocením (f8b70b7).
- Karta Co je nového 1.3.2: bod o Lokální AI a dalších serverech + "drobná vylepšení", ve všech 42 jazycích.

**Co se nemění:** oprávnění, popisy, screenshoty, videa.

**Zásady ochrany soukromí:** přibyl API klíč lokálního serveru (uložená data + věta, že jde jen na zadanou adresu), datum 10. 12. Na cleedek.com nasazeno 10. 12. (cleedek-portfolio 31927b5), v store/privacy-policy.html taky. Nepovinné: Dashboard > Privacy practices > zdůvodnění "storage" doplnit "local model address and API key".

**Nahrání:** Dashboard, **Package > Upload new package**, soubor `dist/subtitle-overlay-1.3.2.zip`, pak **Submit for review** (Filip).

**Ověřeno (headless Chrome, obsah zipu):** engine běží z balíčku, nula požadavků mimo rozšíření, popup bez chyb, pole API klíč v popupu, karta Co je nového 1.3.2 po aktualizaci z 1.3.1 (EN i CS).

**Changelog:** na cleedek.com už 10. 12. s datem 11. 12. (Filip chtěl). Pokud schválení potrvá déle, datum opravit.

## Postup pro 1.3.1 (příprava 8. 12. 2026)

**Proč:** v obchodě je 1.3.0 (nahraná 7. 12., ověřeno stažením balíčku z obchodu: shoduje se s `dist/subtitle-overlay-1.3.0.zip`). Anglické promo video ukazuje pro angličtinu velikost modelu "Balanced", která v 1.3.0 není. Tahle verze to srovná.

**Co je nového proti 1.3.0 (jen to, co člověk uvidí):**
- Lokální AI s angličtinou jako cílovým jazykem nabízí i velikost "Balanced" (Gemma 4 E4B, 6,6 GB, 12 GB RAM). "Smallest" pro angličtinu není: gemma3:4b obracela význam vět (dcfe0f4).
- Uvítací stránka: po připnutí ikony nabídne šest barev rozhraní (nepovinné, fialová zůstává výchozí). Nová věta ve všech jazycích (1c671f0).
- Popup: srdíčko u "Support the creator" je v barvě rozhraní místo emoji 💜.

**Co se nemění:** oprávnění, zásady ochrany soukromí (už popisují Gemma 3 i Gemma 4), popisy, screenshoty. Karta Co je nového nemá vlastní bod pro 1.3.1.

**Nahrání:** Dashboard, **Package > Upload new package**, soubor `dist/subtitle-overlay-1.3.1.zip`, pak **Submit for review** (ty). Pokud je zrovna něco v kontrole, nejdřív **Cancel review**.

**Před nahráním:** rozbalit zip a načíst v Chromu nebo Arcu (Load unpacked), pak projít: popup se otevře, srdíčko má barvu rozhraní; Translate to English + Local ukáže Most accurate a Balanced; uvítací stránka po připnutí ukáže barvy.

**Stav 8. 12.:** v konceptu je balíček 1.3.1 a nová videa (Neveřejné): globální EN https://www.youtube.com/watch?v=KG9ld7jOMMc, české https://www.youtube.com/watch?v=hiBeixvZOs0 (dřív IRPy8FXXZvA a YPVksrMpqFo, ta zůstávají na kanálu veřejná). Koncept uložený, Submit for review je na Filipovi.

**Po schválení:** changelog na cleedek.com (skill project-changelog).

## Postup pro 1.3.0 (stav 6. 12. 2026)

**Stav:** v obchodě je 1.2.1. V gitu je verze 1.3.0 (a3fcc50, 462e37f) a v pracovní složce jsou ještě necommitnuté změny jiné session (popup, content.js, background.js). Rozhodnuto s Filipem 4. 12.: mongolština celá (rozhraní i překlad), Bilibili jen do changelogu, kotoplay nikde nejmenovat, screenshot 3 ukáže oba režimy druhých titulků.

**Hotovo:**
- Mongolské rozhraní: lib/locales/mn.json, 810 textů (Claude, kontrola zpětným překladem Googlu, 22 oprav). Rodilý mluvčí to nečetl; k ověření hlavně "Синхрон", "Товчлол", "Хүрээ зураас", "Гоёлын", "үзэгдэл" (scéna).
- Chrome mongolštinu jako jazyk rozšíření nepodporuje (není v seznamu developer.chrome.com, i18n), takže v obchodě nebude mongolská stránka ani mongolské screenshoty. Rozšíření proto zapne mongolštinu samo, když ji má člověk v Chromu na prvním místě v jazycích pro weby (lib/i18n.js, mongolianFirst), jinak jde vybrat v popupu.
- Karta Co je nového 1.3.0 ve všech 42 jazycích + mongolštině (bod o mongolštině vidí jen ti, kdo ji mají mezi jazyky).
- Popisy v obchodě: všech 43 se "43", mongolštinou v obou seznamech, režimem "Pro učení", větou o CAPITALS a velikostí modelu (3 až 8 GB, 8 až 16 GB RAM). Ověřeno: popup ukazuje velikost stažení i RAM podle vybrané velikosti modelu (popup.js renderSetupPick).

**Screenshoty: zastaralé jsou 1, 3, 4 a 5 (porovnáno 6. 12. se snímky z aktuální pracovní verze):**
- 1: "42 languages" -> 43 (jen text).
- 3: starý přepínač druhých titulků. Nový návrh: dva filmy nad sebou, "Together" (EN nahoře, překlad dole, s panelem jazyků) a "For learning" (EN hned nad překladem, menší), vlevo výřez popupu s Off / For learning / Together. capture.mjs už snímá obojí (film-two.png, film-stacked.png, FILM_H = 310); šablonu v build.mjs je ještě potřeba přepsat a do copy/en.json a cs.json doplnit s3.
- 4: popup má třetí kartu "Controls" místo "Behaviour", tlačítko na soubor je jinde; fronta má nově pruh rozdělený na kroky a Pause u nadpisu.
- 5: karta Style: "Behaviour" -> "Controls" v liště, "Scale with player" a "Max line width" jsou teď schované pod "Scale with player, line width".
- 2: snímek karty s modelem (card-gemma.png) se v aktuální verzi neukázal, jen panel jazyků. Nevím, jestli se karta změnila, nebo jen snímací skript neumí nový průběh; před přegenerováním ověřit.
- EN a CS screenshoty 4 a 5 jsou ručně dělané HTML (promo-video/screens/screenshot-4.html, -5.html), ty se musí upravit ručně; 3 pro EN/CS půjde nově z kitu.
- Přegenerovat až ve chvíli, kdy se popup přestane měnit, jinak se to bude dělat dvakrát (43 sad po 5 obrázcích). Pak OCR kontrola, že nikde nezůstalo "42" ani "Behaviour".

**Před nahráním (připomínky):**
- Gemma 4 (Balanced) vyzkoušet, hlavně s Ollamou z Homebrew (bez structured output); Filip to chce ještě doladit.
- Bilibili vyzkouší Filip sám (bilibili.com s přihlášením).
- Pro učení vyzkoušet v arabštině, hebrejštině, perštině, na celé obrazovce a na malém videu (celá obrazovka v headless Chromu nejde, nutně ručně).
- store/dashboard/__pycache__ je v gitu, do balíčku nepatří.

**Po schválení:**
- Feedback #98 (nápad na titulky nad sebou) nechal e-mail: napsat, že je to venku (koncept, posílá Filip).
- Mongolština: žádost z odinstalační stránky (28. 11., s e-mailem). Po vydání označit mongolštinu v administraci feedback.cleedek.com jako vydanou, tím jde automaticky jeden e-mail "už je tady". Odinstalační stránka sama mongolsky není (extension-feedback, src/bye-strings.js).
- Kotoplay: oba lidé (#109, #110) nenechali e-mail, není komu psát.
- Bilibili: 4 hlášení a odinstalace #178 s e-mailem ptá se na titulky z hlasu, které už existují (Make subtitles from the audio); stojí za odpověď.
- Changelog na webu (Bilibili jen tam), README.

## Postup pro 1.2.1 (příprava 26. 11. 2026, necommitnuto)

Nové jazyky rozhraní i překladu: ruština a bulharština (commit 10fe19a) a nově hebrejština (zprava doleva), srbština (cyrilice), katalánština, slovinština, litevština, lotyština a estonština. Celkem 42 jazyků.

- **Rozhraní:** lib/locales/{he,sr,ca,sl,lt,lv,et}.json, všech 741 textů. Karta "Co je nového 1.2.1": každý nový jazyk má svůj bod, který vidí jen jeho čtenáři (a česky).
- **Obchod:** 7 nových složek v _locales (název + krátký popis) a 7 nových dlouhých popisů v store/descriptions, ve všech 36 starých číslo 35 změněno na 42 a doplněné nové jazyky v obou seznamech. V Dashboardu tedy 43 popisů.
- **Screenshoty (hotové 26. 11.):** 5 obrázků pro každý ze 7 nových jazyků v store/images/<kód>/ (titulky i rozhraní v tom jazyce, druhý jazyk angličtina). Screenshoty 1 a 3 přegenerované s "42" ve všech jazycích; EN/CS screenshot 3 a banner (marquee, i store/marquee-promo-1400x560.png) přepsané stejně jako minule. OCR kontrola: žádné "35" kromě "35 %" (průhlednost stínu) na screenshotu 5.

### Rizika

- Všechny překlady psal Claude, rodilí mluvčí je nečetli. U hebrejštiny je navíc riziko v míchání textu zprava doleva s anglickými slovy a příponami (.srt), kde jsou vložené neviditelné značky směru.
- Hebrejština používá oslovení v množném čísle (neutrální vůči rodu), autor o sobě mluví v mužském rodě.

## Postup pro 1.2.0 (příprava 23. 11. 2026)

Hotovo v gitu: větev release/1.1.2 sloučená do main, verze 1.2.0, karta "Co je nového 1.2.0" ve 33 jazycích, 16 chybějících textů (přehled odstraněných řádků, Beta) ve všech jazycích, 34 popisů, zásady EN (store/privacy-policy.html) a EN + CS (cleedek-portfolio, commit jen lokálně, nepushnuto). Balíček: dist/subtitle-overlay-1.2.0.zip.

**Oprávnění:** Chrome pro manifest 1.1.2 i 1.2.0 hlásí totéž jediné varování ("Read and change all your data on all websites", ověřeno přes chrome.management.getPermissionWarningsByManifest v Chrome). Nová oprávnění žádné další varování nepřidávají, takže se rozšíření po aktualizaci nevypne.

### Privacy practices v Dashboardu (nové a změněné texty, limit 1 000 znaků)

- **tabCapture:** Used only when the user clicks "Make subtitles from the audio" in the popup, for a video that has no subtitles. The extension captures the sound of that one tab and turns it into subtitles with an open-source speech model (Whisper) that runs on the user's device inside the extension. The audio is never saved to a file, uploaded or sent anywhere; only the resulting text goes to the extension's translation queue, and from there to the translator the user picked, like any other subtitles. Capture stops when the video ends, when the user stops it, or when the page moves to another video.
- **offscreen:** Tab capture and the speech model need a page with Web Audio, WebGPU and WebAssembly, which the service worker does not have. An offscreen document (reason USER_MEDIA) receives the captured tab audio, cuts it into pieces at pauses with a bundled speech detector (Silero VAD) and runs the bundled Whisper model on the device. It is created only when the user starts making subtitles from a tab's audio.
- **power:** While subtitles are being made from a tab's audio (a whole film can take an hour or more, and the user may leave the computer), the extension asks the system not to sleep (requestKeepAwake 'system'), so the video keeps playing and the transcription is not cut off. It releases this as soon as the transcription ends or is stopped.
- **notifications (optional, asked only when the user turns on "Notify me when ready"):** Shows one system notification when subtitles made from a tab's audio have been written down and translated, because this runs in the background and can take as long as the video. Nothing is sent anywhere.
- **storage (1.2.0):** Saves, on the device only: style settings and presets, timing offset, languages, translator choice (with the user's own Gemini, Claude or OpenAI key or local model address, if entered), look, sites where the extension is off, keyboard layout for shortcut labels; subtitles loaded on a page (last 30 pages); queued subtitle files, subtitles written down from a tab's audio and the improved subtitles the user keeps; per-show who-is-who notes for the next episode; counters for the rating, support and "What's new" cards; an unsent "Write to me" draft; hint and report codes; up to three recent video site names for the uninstall page; for shared subtitles, a random install code, the share count and the sharing answer. The chosen speech model is kept in the browser's cache. Data leaves the device only as the privacy policy describes.
- **Remote code:** dál **No**. Wasm (ONNX Runtime, Transformers.js) je v balíčku (lib/vendor) a CSP povoluje jen 'self' + 'wasm-unsafe-eval'. Model řeči se stahuje z Hugging Face jako data (váhy .onnx), ne jako kód. To je můj úsudek: recenzent se může zeptat, a pak tahle věta stačí jako odpověď: "The WebAssembly runtime is bundled in the package; the speech model downloaded from Hugging Face is a weights file (data) run by that bundled runtime, not executable code."
- **Data usage:** beze změny. Zvuk ani přepis se nikam neposílají, přepis jde jen do překladače, který už je pod Website content.
- **Host permission, single purpose:** beze změny. Single purpose ("Display subtitles ... optionally translated") pokrývá i titulky ze zvuku, ale nejsem si úplně jistý: kdyby recenzent namítl, odpověď je, že jde pořád o titulky přes video, jen z jiného zdroje.

### Rizika

- **Velikost balíčku:** zip 10,2 MB (rozbalený 28 MB, dřív 1,3 MB). Kontrola může trvat déle (odhad, nic ověřeného).
- **tabCapture je citlivé oprávnění:** recenzent může chtít vidět, že se zvuk nikam neposílá. Kód je veřejný na GitHubu a zásady to popisují.
- Překlady nových textů psal Claude a zkontroloval zpětným překladem, rodilí mluvčí je nečetli.

### Pořadí při vydání

1. Ty: vyzkoušet zip v Arcu (titulky ze zvuku na jednom videu, karta Co je nového).
2. Push main na GitHub a cleedek-portfolio (zásady) ve chvíli odeslání ke kontrole.
3. Dashboard: balíček, 34 popisů (fill.py), Privacy practices výše, screenshot 4 (pokud schválíš nový návrh), Submit for review (ty).
4. Po schválení: changelog na webu, README, deploy extension-feedback.

## Postup pro 1.1.0 (příprava 12. 11. 2026)

**Stav 12. 11. 2026 dopoledne (Claude):**
- Hotovo: `SHARING` + `REUSE_SAVED` zapnuté, verze 1.1.0, karta Co je nového (9 bodů, 30 jazyků), server subs.cleedek.com nasazený (D1 77c1b422…, oprava nahlášení nasazená), testy v Chromu 7/7, 32 popisů, zásady EN+CS (repo + web), changelog EN+CS (web), zdůvodnění storage + Host.
- Dashboard (koncept, NEodesláno): balíček z e79981a (ověřeno podle velikosti content.js v konceptu), 32 popisů (přečteno zpátky cs/ja/ar), Privacy texty storage + Host, Data usage beze změny, Save draft.
- Screenshot 2: nová verze D (sdílené titulky, každý jazyk ve svém jazyce, EN = španělské titulky), schválená Filipem; zdroje ve `store/proposals-1.1.0/`.

**Zbývá (Filip):**
1. Říct "ano" k pushi: cleedek-portfolio (zásady + changelog, nasadí se samo) a GitHub subtitle-overlay. Web musí být online dřív, než odešleš.
2. V Dashboardu zkontrolovat a kliknout **Submit for review**.


Hlavní věc: **sdílené titulky** (`SHARING = true`) + **znovupoužití vlastních uložených titulků** (`REUSE_SAVED = true`). Obojí je v kódu hotové a otestované ve dvou Chromech, jen vypnuté.

**Pozor, už dnes:** popis v obchodě (od 1.0.19) i karta "Co je nového" 1.0.19 slibují, že vylepšené titulky "se vrátí na jakékoli jiné stránce se stejnými titulky". Od d4fb8e7 je to vypnuté (`REUSE_SAVED = false`), takže obchod teď slibuje něco, co nefunguje. 1.1.0 to srovná.

### Co musíš rozhodnout ty

1. **Stav 1.0.20:** je odeslaná / schválená? 1.1.0 jde nahrát až po ní (nebo po Cancel review).
2. **Co dalšího jde do 1.1.0** (stav 12. 11. 08:00: všechno už je commitnuté a pushnuté v 15170dc, b64a76d, 49b8885; navíc i **průběh fronty překladů v kartě nad videem**):
   - uvítací stránka po instalaci (welcome.*, welcome/demo.mp4; jen nové instalace)
   - **Vylepšit** i pro automatické titulky YouTube ve tvém jazyce (interpunkce, přeslechnutá slova)
   - zkratky Alt + = / Alt + − (větší / menší titulky), popisky kláves podle skutečné klávesnice
   - opravy tlačítka CC na YouTube (vypnutí poslední řeči, CC vypnuté během načítání)
   - **poslední weby na stránce po odinstalaci** (`RECENT_SITES = true` od 12. 11.): otestováno v Chromu (video se pamatuje i při automatickém přehrání, malé náhledy ne, skutečné odebrání otevře stránku s weby), server nasazený 12. 11. Při vydání: nahrát nové zásady (store/privacy-policy.html + web cleedek.com, obojí s datem 12. 11.); v Privacy practices se nic nemění (Web history už je zaškrtnuté od 1.0.19).
3. **Spuštění serveru subs.cleedek.com** (`~/subtitle-share/DEPLOY.md`, 4 příkazy). Bez tvého "ano" nenasazuju. Musí běžet dřív, než 1.1.0 projde kontrolou.
4. **Karta "Co je nového"** (níže): vyber body.

### Karta "Co je nového" pro 1.1.0 (návrh k odsouhlasení)

Jak to funguje dnes: karta ukáže všechny záznamy novější než verze, ze které člověk přišel. Kdo má 1.0.19/1.0.20, viděl by jen body 1.1.0. Proto návrh: **jeden záznam 1.1.0**, nahoře novinky, pod nimi zopakované hlavní věci z 1.0.17 až 1.0.19 (vyšly 4., 9. a 11. 11., hodně lidí si jich nevšimlo). Starý záznam 1.0.19 smazat, jinak by lidé z 1.0.18 viděli body dvakrát. Nadpis = stávající "v posledních verzích" (už přeložený ve 30 jazycích). 9 bodů = přesně 3 stránky karuselu.

Nové v 1.1.0:
1. CS: **Sdílené titulky**: když stejné titulky už někdo vylepšil pomocí AI, dostaneš jeho verzi hned, bez čekání. Jestli budeš sdílet i ty svoje, rozhodneš sám
   EN: **Shared subtitles**: if someone already improved the same subtitles with AI, you get their version right away. Whether you share yours is up to you
2. CS: Vylepšené titulky se vrátí kdekoli: na jiné stránce se stejnými titulky se hned použije tvoje kopie z **Uložených titulků**, AI nemusí pracovat znovu
   EN: Improved subtitles come back anywhere: the same subtitles on another page get your copy from **Saved subtitles** at once, without asking the AI again
3. CS: **Vylepšit** teď umí i automatické titulky YouTube ve tvém jazyce: doplní interpunkci a opraví přeslechnutá slova
   EN: **Improve** now also works on YouTube's automatic captions in your own language: it adds punctuation and fixes misheard words

Z posledních verzí:
4. CS: Titulky přímo od webu: když je má ve tvém jazyce (YouTube, **Netflix**, **Prime Video**, HBO Max a další), dostaneš ty místo překladu
   EN: (stávající text z 1.0.19)
5. CS: Překlad pomocí AI zdarma na tvém počítači: **Lokální AI** se nastaví ve dvou krocích (stávající)
6. CS: Než **Vylepšit** začne, AI si zapíše, kdo je kdo, takže jména a oslovení sedí (stávající)
7. CS: Titulky se neukazují? Štítek **Pomoc** na videu tě provede a **Nahlásit problém** mi pošle název webu
   EN: Subtitles don't show? The **Help** label on the video walks you through it, and **Report a problem** sends me the site's name
8. CS: Větší a menší titulky klávesami **Alt + =** a **Alt + −** (jen pokud zkratky jdou do 1.1.0; jinak sem "Rozhraní ve 23 dalších jazycích")
9. Spousta menších vylepšení a oprav (stávající)

Bod 2 byl už v kartě 1.0.19 (tehdy nefungoval). Nové texty (1, 3, 7, 8) přeložím do 30 jazyků až po tvém výběru.

### Obchod: popis (všech 32 jazyků naráz, jinak "Mismatching metadata")

Potřeba změnit, ano:
- **★ Highlights:** řádek "NEW: make the translation sound natural with AI…" nechat (bez NEW), nový řádek "NEW: shared subtitles: if someone already improved these subtitles with AI, you get them at once; sharing yours is your choice".
- **Nová sekce "SHARED SUBTITLES"** (za MAKE IT SOUND NATURAL): hledání je zapnuté, posílá jen začátek otisku titulků, nikdy adresu ani název; "Používat sdílené automaticky" je vypnuté; sdílení vlastních až po kartě se souhlasem, jedním kliknutím smažeš vše sdílené; nahlášení špatné kopie.
- **YOUR OWN FILE / Translation:** bod o Vylepšit pro automatické titulky YouTube.
- **KEYBOARD SHORTCUTS:** + "Alt + = / − bigger or smaller" (pokud jde do verze).
- **PRIVACY odstavec:** věta o sdílení (co se posílá při hledání a co jen se souhlasem).
- Bod o Uložených titulcích "on any other page with the same subtitles" už tam je; s 1.1.0 začne platit.

### Obchod: screenshoty

- **Nutné: žádné.** Žádný současný screenshot neukazuje nic, co by v 1.1.0 přestalo platit.
- **Doporučené (volitelné):** screenshot 2 ("Subtitles that sound like people talk") má vpravo nahoře kartu "gemma3:12b 46 % Improving". Výměna za řádek se sdílenou verzí ("♻ SHARED · improved 2 days ago by #4F2A · Use") by novinku ukázala bez nového obrázku. Obchod dovolí max 5 screenshotů, takže jen výměna, ne přidání. Znamená to přerenderovat 32 jazyků.
- Screenshot 4 (fronta) ukazuje starší vzhled fronty bez přepínače "Vylepšit pomocí AI"; nevadí, přepínač na obrázku není vidět.

### Zásady ochrany soukromí (store/privacy-policy.html + cleedek-portfolio privacy.astro, EN + CS)

Potřeba změnit, **ano**: dnes první věta říká, že rozšíření "nic neukládá na server". Se sdílením to už neplatí. Nové odrážky:
- **Hledání sdílených titulků** (zapnuté od začátku): z časování a textu původních titulků se v prohlížeči spočítá jednosměrný otisk; na subs.cleedek.com jde jen jeho prvních 5 znaků a cílový jazyk. Server vrátí všechny kopie s tímhle začátkem, správná se vybere v prohlížeči. Žádná adresa stránky, název videa ani účet. Vypíná se "Hledat titulky od ostatních".
- **Sdílení vlastních** (jen po souhlasu, vypnuté od začátku): celý otisk, jazyk, název modelu, počet řádků, jak dlouho AI pracovala, vylepšené titulky (.srt) a náhodný kód instalace (zobrazí se ostatním jako krátká značka typu #4F2A). Kdo má stejné původní titulky, může si je stáhnout. "Smazat moje sdílené" smaže vše z této instalace.
- **Nahlášení sdílené kopie:** číslo kopie + náhodný kód; 3 nahlášení od různých lidí kopii schovají.
- **IP adresa:** server běží na Cloudflare, který IP použije jen k omezení příliš mnoha požadavků, k titulkům se neukládá (ověřeno 12. 11. v kódu: tabulky `subs` a `reports` sloupec s IP nemají, IP jde jen do limitu `env.LIMIT`).
- **Kontakt pro stažení obsahu** (autorská práva): e-mail, kam napsat. Viz rizika.
- Úložiště: náhodný kód instalace, počet sdílených, odpověď na kartu souhlasu, rozložení klávesnice.
- Datum zásad + changelog na webu (skill project-changelog) až při odeslání, jako u 1.0.19.

### Privacy practices v Dashboardu

Hotové texty pro 1.1.0 (nahradí stávající; počet znaků: storage 920, Host 933, limit 1 000):

- **storage (1.1.0):** Saves, on the device only: style settings and presets, timing offset, languages, translator choice (with the user's own Gemini, Claude or OpenAI key or local model address, if entered), light or dark look, sites where the extension is off, and the keyboard layout for shortcut labels; subtitles loaded on a page (last 30 pages); queued subtitle files and the improved subtitles the user keeps; counters for the rating, support and "What's new" cards; an unsent "Write to me" draft; hint and report codes; up to three recent video site names for the uninstall page; for shared subtitles, a random install code, the share count and the answer to the sharing card; and, in session storage, the AI's who-is-who notes, a streaming tab's subtitle languages and local model download progress. Data leaves the device only as the privacy policy describes: Send in a form, a shared-subtitles lookup, or a share the user agreed to.
- **Host permission (1.1.0):** Videos with subtitles can be on any website, so the overlay must run on any page, hide the site's own subtitles while showing its own, and read subtitle files the page loaded from their original address. Before translating, it checks whether the site offers subtitles in the user's language and downloads that file instead: YouTube's caption address with only the language changed, the subtitle list Netflix's or Prime Video's player receives, or the HLS/DASH manifest the page loaded. On netflix.com it adds the user's language to the player's subtitle list request (preferredTextLocale); nothing else is changed and video data is never read. Subtitle text goes only to the translator the user picked. To find subtitles others improved, the first 5 characters of a one-way fingerprint of the subtitles and the language go to subs.cleedek.com (the developer's server); improved subtitles go there only after the user agrees to share.
- **Data usage:** Website content už je zaškrtnuté a pokrývá to. Nic nového zaškrtávat nevidím, ale nejsem si jistý (viz rizika).
- **Oprávnění v manifestu se nemění** (manifest má v gitu jen změnu verze), takže uživatelům se po aktualizaci neukáže žádný dialog s novými oprávněními.
- Single purpose a Remote code beze změny.

### Rizika

- **Hledání zapnuté od začátku:** obchod chce u odesílání dat, která nejsou nutná pro hlavní funkci, jasné upozornění a někdy souhlas. Posílá se jen 5 znaků otisku a jazyk, což podle mě nejsou osobní data, ale jistý si nejsem. Bezpečnější varianta: hledání zapnout až po kliknutí na kartu (stejně jako sdílení).
- **Autorská práva:** veřejně sdílené překlady titulků filmů a seriálů jsou odvozené dílo. Server je zná jen podle otisku (bez názvu), ale držitel práv může poslat žádost o stažení. Doporučuju kontakt pro stažení v zásadách a v adminu možnost kopii smazat. Nejsem právník.
- Překlady nových textů psal Claude, rodilí mluvčí nekontrolovali.

### Pořadí při vydání

1. Rozhodnutí výše → commit, `SHARING` + `REUSE_SAVED` na true, verze 1.1.0, nová karta + 30 jazyků.
2. Nasadit subs.cleedek.com, ověřit `curl` z DEPLOY.md a jeden test se dvěma profily proti ostrému serveru.
3. Zip přes `git archive` (pokud jde uvítací stránka, přidat `welcome.*` a `welcome/`).
4. Zásady + changelog na webu push ve chvíli odeslání ke kontrole.
5. Dashboard: balíček, 32 popisů (`fill.py`), případně screenshot 2, Privacy practices, Submit for review (ty).

## Postup pro 1.0.20 (opravná verze, 11. 11. 2026)

Jen oprava chyb, takže stačí **Package > Upload new package** se souborem `dist/subtitle-overlay-1.0.20.zip` a **Submit for review**. Popisy, screenshoty, zásady ani Privacy practices se nemění (žádná nová funkce ani oprávnění).

- Opravy: tlačítka překladače ve frontě (teď přepínač "Vylepšit pomocí AI" jako v popupu), čára nad "Nahlásit problém", tlačítko celé obrazovky při načítání dalšího dílu, dlouhé názvy efektů (de, da, nl, no).
- Zip: z commitu 578386d + jen tyhle opravy (batch.*, content.js, popup.css, lib/whats-new.js, manifest), 102 souborů jako 1.0.19. Uvítací stránka z jiné session v něm **není**. Sdílení a znovupoužití uložených titulků jsou dál vypnuté (to je 1.1.0).
- Karta "Co je nového": 1.0.20 nemá vlastní záznam. Kdo přejde z 1.0.18, uvidí kartu 1.0.19; kdo ji už viděl v 1.0.19, neuvidí ji znovu. Odkaz v patičce dál ukazuje "Co je nového ve verzi 1.0.19".
- Pokud je 1.0.19 ještě v kontrole, nový balíček půjde nahrát až po **Cancel review** (nebo po schválení 1.0.19).

## Postup pro 1.0.19 (co musíš udělat ty)

**Stav 11. 11. 2026 (odesláno):** Do 1.0.19 jde všechna práce z 10. a 11. 11. kromě dvou věcí, které jsou v kódu vypnuté přepínačem: **sdílení vylepšených titulků s ostatními** (`SubSettings.SHARING = false`, server subs.cleedek.com neběží; Filip 11. 11.: "schovat do příště") a **poslední weby pro stránku po odinstalaci** (`RECENT_SITES = false` v content.js, čeká na test a zásady). Lokální knihovna uložených titulků (otisk) jde. Nově v popisech (32 jazyků): hlášení problému ("Pomoc" + "Nahlásit problém"), uložené titulky i na jiné stránce, věta o hlášení v odstavci Privacy. Zásady: nová odrážka o hlášení problému (feedback.cleedek.com/report, ukládá se název webu, bez IP). Data usage: navíc zaškrtnout **Web history** (název webu v hlášení; přiznat víc je bezpečnější).

**Stav 10. 11. 2026:** V obchodě je 1.0.18. Commitnutá 1.0.19 (2cf1e9b) má kartu "Co je nového", "Pustit na…" ve frontě, aktualizaci upraveného vlastního stylu a jednorázovou kartu podpory nad videem. **Předpoklad těchto podkladů:** do 1.0.19 půjde i zatím necommitnutá práce z 10. 11. (titulky přímo od webu: YouTube, Netflix, HLS, a z 11. 11. i Prime Video a HBO Max/DASH; jazyk pro Netflix; průvodce Lokální AI se stažením Gemmy; přepínač Stavové zprávy; titulky webu schované jen, když běží naše). Pokud ne, z popisů vyhoď body označené (N) níže a ze zásad poslední tři nové odrážky.

**Co je připravené (necommitnuté):**

| Podklad | Kde | Stav |
|---|---|---|
| Popis ve 32 jazycích | `store/descriptions/<jazyk>.txt` (EN a CS i níže v tomhle souboru) | hotovo, překlady psal Claude, rodilí mluvčí nekontrolovali |
| Zásady ochrany soukromí | `store/privacy-policy.html` + `cleedek-portfolio/.../subtitle-overlay/privacy.astro` (EN slovo od slova stejné, CS překlad), datum 10. 11. 2026 | hotovo, web **není pushnutý** |
| Changelog na webu | `cleedek-portfolio/src/content/projects/{en,cs}/subtitle-overlay.md`, blok "Coming to the store" (+2 body: titulky od webu, Lokální AI) | hotovo, **není pushnutý** |
| Zdůvodnění storage, declarativeNetRequest a Host permission | níže v sekci Privacy practices (texty nahrazené) | hotovo |
| Karta "Co je nového" | `lib/whats-new.js` + 30 jazyků v `lib/locales` | hotovo 11. 11. (schváleno), ověřeno v Chromu (de, fi, ar, ja, cs, uk) |
| Nový screenshot 1 (podporované služby), 32 jazyků | `store/images/**/screenshot-1.png`, jiná session | rozpracované |
| Balíček zip | `dist/subtitle-overlay-1.0.19.zip` je z commitu 2cf1e9b, **bez** necommitnuté práce | sestavit znovu, až bude vše commitnuté |

**Změny v popisu (všech 32 jazyků naráz, jinak "Mismatching metadata"):**
- (N) Highlight "NOVĚ: fronta překladů…" nahrazený: když má web titulky ve tvém jazyce, dostaneš ty.
- (N) V sekci Překlad nový bod o titulcích od webu; bod "titulky webu se schovají" upřesněný (jen dokud běží naše).
- (N) Lokální AI: místo "3 kroky s příkazem" teď "popup tě provede, Gemma jedním kliknutím, aspoň 16 GB RAM".
- Fronta: přidané "Pustit na…".
- Podpora: místo "Revolut, PayPal, Solana a Sui" (PayPal a Sui už v popupu nejsou) teď "Ko-fi a několik dalších způsobů platby" + věta o jednorázové kartě nad videem (nejvýš 3 videa, jedno kliknutí a zmizí). Kartu přiznávám schválně, aby ji reviewer nebral jako nečekanou reklamu.
- Nový odstavec na konci (všech 32 jazyků): Subtitle Overlay je nezávislý projekt, není spojený s weby ani streamovacími službami, ty ho nepodporují ani nesponzorují, funkčnost je naše práce (vyzkoušeno, někde přizpůsobené přehrávači), názvy a loga patří vlastníkům. Služby v něm jmenovitě nejsou, takže sedí i k novému screenshotu s logy.
- Netflix v textech dál záměrně není.

**Postup v Dashboardu:**
1. **Web:** schválíš push cleedek-portfolio (zásady + changelog). Musí být online dřív, než odešleš ke kontrole, protože karta "Co je nového" i obchod na web odkazují.
2. **Package:** Upload new package, nově sestavený `dist/subtitle-overlay-1.0.19.zip`.
3. **Store listing:** popisy přes `store/dashboard/fill.py <kód> store/descriptions/<jazyk>.txt` pro všech 32 jazyků (nástroje ve `store/dashboard/`).
4. **Screenshot 1:** druhá session ho předělává ve všech 32 jazycích (`store/images/screenshot-1.png` a `store/images/<jazyk>/screenshot-1.png` se 10. 11. mění). V Dashboardu smaž starý screenshot 1 a nahraj nový na stejné místo (globální i v každém jazyce), přes `mkupload.py` + `moveleft.js`. Ostatní screenshoty nech.
5. **Privacy practices:** nahraď zdůvodnění **storage**, **declarativeNetRequestWithHostAccess** a **Host permission** texty níže. Data usage, Single purpose a Remote code beze změny. Pak znovu tři prohlášení.
6. Ulož koncept (`save.js`), zkontroluj a klikni **Submit for review** (to dělá vždycky člověk).

**Rizika, na která se podívej před odesláním:**
- **Jazyk pro Netflix (preferredTextLocale):** rozšíření mění požadavek přehrávače Netflixu, aby se objevily titulky, které Netflix ve tvém regionu běžně nenabízí. Jestli to reviewer nebo Netflix bude brát jako obcházení omezení, nevím jistě. Zdůvodnění to přiznává otevřeně. Bezpečnější varianta je pustit 1.0.19 bez téhle části.
- **Netflix na screenshotu** vs. rozhodnutí z 1.0.18 nechat Netflix mimo texty obchodu (riziko, že to bude znít jako obcházení DRM, a ochranná známka). Rozhodl ses pro screenshot, jen ať o tom víš.
- **Průvodce Lokální AI** je od 10. 11. přeložený do všech 30 jazyků rozhraní (překlady Claude, bez rodilých mluvčích). Stažení 8 GB přes skutečnou Ollamu v Chromu zatím nikdo nevyzkoušel.

### Karta "Co je nového" pro 1.0.19 (vybráno 11. 11. 2026)

Karta je karusel: 3 body na stránku (nejvýš 3 stránky), sama se přepne po 5 s, na najetí myší se zastaví a ukáže šipky u teček, jde posouvat tahem na trackpadu. Body (EN, překlady ve všech 30 jazycích v `lib/locales`):

1. Subtitles straight from the site: if it has them in your language (YouTube, Netflix, Prime Video, HBO Max and more), you get those instead of a translation
2. Free AI translation on your own computer: Local AI now sets itself up in two steps
3. Before Improve starts, the AI notes who is who, so names and forms of address stay consistent
4. Improved subtitles come back anywhere: the same subtitles on another page get your copy from Saved subtitles at once, without asking the AI again
5. The interface now comes in 23 more languages
6. Plus lots of smaller improvements and bug fixes

Bod 4 stojí na necommitnuté práci z 11. 11. (otisk titulků v Uložených titulcích). Pokud do 1.0.19 nepůjde, z `lib/whats-new.js` ho vyhoď.

## Postup pro 1.0.18 (co musíš udělat ty)

**Stav 8. 11. 2026:** Claude vyplnil Dashboard přes Arc (nástroje ve `store/dashboard/`): popisy ve všech 32 jazycích (`store/descriptions/<jazyk>.txt`), nový screenshot 2 (EN i CS), zdůvodnění storage a Host permission a Data usage. Uloženo jako koncept, balíček 1.0.18 v konceptu už byl. Zbývá jen zkontrolovat a kliknout **Submit for review**.

V obchodě je teď podle poznámek 1.0.17 (potvrď v Dashboardu, záložka Package). Položka existuje, takže jen aktualizuješ. Oprávnění v manifestu se proti 1.0.17 nezměnila, nová zdůvodnění oprávnění tedy nejsou potřeba.

1. **Web (zásady ochrany soukromí):** `cleedek-portfolio/src/pages/[...lang]/subtitle-overlay/privacy.astro` je upravená (EN + CS, datum 8. 11. 2026): formulář "Napiš mi", stránka po odinstalaci, poznámky "kdo je kdo" pro AI, automatický režim po nové instalaci, LM Studio. Anglický text je slovo od slova stejný jako `store/privacy-policy.html`. **Musí být online dřív, než odešleš ke kontrole** (commit + push, Claude to udělá na tvoje "jo").
2. **Nahraj balíček:** záložka **Package**, **Upload new package**, soubor `dist/subtitle-overlay-1.0.18.zip` (sestavený 8. 11. 2026 z commitu afb7aff, 98 souborů, ověřený v Chromu: popup EN/CS/AR, titulky přes video).
3. **Store listing, angličtina:** nahraď **Description** blokem níže (změny proti 1.0.17: automatický režim po instalaci, poznámky "kdo je kdo", tlačítko "Exit fullscreen", rozhraní v 31 jazycích s arabštinou, formulář v sekci Privacy a nová sekce PROBLEM OR IDEA?). Summary se bere z balíčku (beze změny).
4. **Další jazyky popisu:** v rozbalovacím seznamu jazyka nahoře ve Store listing postupně vyber Czech, German, Spanish, French, Slovak, Vietnamese a Chinese (Simplified) a do každého vlož celý obsah souboru `store/descriptions/<jazyk>.txt` (cs, de, es, fr, sk, vi, zh_CN). **Změň všech 8 najednou**, jinak obchod hlásí "Mismatching metadata" (stalo se u 1.0.17). Překlady psal Claude, rodilý mluvčí je nekontroloval.
5. **Screenshot 2 (nový, 8. 11. 2026):** ve Store listing smaž starý screenshot 2 a nahraj `store/images/screenshot-2.png` na stejné místo (pořadí 1 až 5 zůstává). V české verzi totéž s `store/images/cs/screenshot-2.png`. Ostatní screenshoty nech. Karta s hodnocením 4/10 a 8/10 je pryč, místo ní je jedna skutečná věta od Googlu a od Gemmy bez úprav (vietnamsky v EN, česky v CS). Video: viz níže.
6. **Privacy practices:** Data usage: nově zaškrtni **Personally identifiable information** (volitelný e-mail ve formuláři) a **Personal communications** (text zprávy). Nech **Website content** (a **Authentication information**, pokud jsi ho zaškrtl u 1.0.17). Pak znovu všechna tři prohlášení. Zdůvodnění **storage** a **Host permission** nahraď texty níže (doplněný formulář, poznámky a Netflix). Přesné názvy políček ověř ve formuláři, odvodil jsem je z dokumentace obchodu.
7. Klikni na **Submit for review**.

Ikona, dlaždice, Distribution, Privacy policy URL a kontaktní e-mail zůstávají.

## Obrázky a video pro 1.0.18

- **Novinky obrázky nepotřebují:** popup na screenshotu 5 vypadá v 1.0.18 stejně, formulář ani arabština nejsou vizuálně zásadní.
- **Screenshot 2 je předělaný** (8. 11.): místo hodnocení "Rated by my wife … 4/10 … 8/10", které obchod u 1.0.17 zamítl v textu jako "Keyword Spam" (Yellow Argon), ukazuje jednu skutečnou větu: Google vs. vylepšeno Gemmou. Zdroj: `promo-video/screens/screenshot-2(.cs).html`, render `node screens/render.mjs 2 2.cs` ve složce `promo-video`.
- **Promo video** hodnocení pořád ukazuje (5s scéna). Rozhodnutí, jestli ho předělat, je otevřené.
- **Netflix:** v textech obchodu záměrně není (riziko, že by to znělo jako obcházení DRM, a ochranná známka). Reviewer se o něm dozví ze zdůvodnění Host permission.

## Store listing

**Name:** Subtitle Overlay: Translate Video Subtitles with AI (z `_locales/*/messages.json`, každý jazyk má vlastní překlad za dvojtečkou; obchod ho bere z balíčku, v Dashboardu se nepíše)

**Summary (max 132 characters):**
Subtitles on any web video, in sync and in 31 languages. AI makes the translation sound natural, free on your own computer.

(Obchod bere shrnutí z balíčku, tohle je jen pro kontrolu. Verze v dalších 31 jazycích jsou ve složce `_locales` a obchod si je vezme sám (portugalština je tam dvakrát: `pt_BR` a `pt_PT`). Pro 1.0.18 beze změny; nově je tam i arabština.)

**Category:** Accessibility (alternative: Tools)

**Language:** English

**Description:** (obchod bere jen čistý text, bez tučného písma a odkazů; zvýraznění proto dělají hvězdičky ★ a nadpisy velkými písmeny. Zkopíruj celý blok.)

Watch any web video with subtitles in your language.

Subtitle Overlay draws subtitles over the video player of any website, also in fullscreen, and keeps them in sync with the video: pause, seek and playback speed just work. Use the subtitles the site already has, translated into your language, or bring your own .srt, .vtt, .ass, .ssa or .ttml file.

★ THE HIGHLIGHTS
★ Any site, any video: subtitles over the player, in a window or fullscreen, always in sync
★ Translate into 31 languages in one click, or fully automatically as soon as you turn on subtitles in the site's player
★ NEW: make the translation sound natural with AI, free on your own computer (Gemma) or with your own Gemini, Claude or OpenAI key
★ NEW: if the site already has subtitles in your language, you get those, and translation steps in only when it doesn't
★ Two languages at once: one at the top, one at the bottom, for watching together or learning a language
★ Finds the subtitles the page loads, YouTube included, so you rarely need a file at all
★ Your style: 1,800+ Google Fonts, outline, shadow, background box, size and position
★ Free and open source: no ads, no account, no tracking, and every line of code is public

━━━━━━━━━━━━━━━━━━━━

TRANSLATE INTO 31 LANGUAGES
• One click translates the loaded subtitles with Google Translate, right in the extension
• Optional: click Improve and AI (Gemma on your computer, or Gemini, Claude or OpenAI) rewrites Google's quick version so it sounds natural (more below). Move the mouse over the video to see how far it got
• Pick your language once; it stays your favourite for every Translate button
• Automatic mode: turn on subtitles in the site's player and they appear over the video already translated, with a short "Translated to …" note instead of a pop-up. New installs start with it on, translating into your browser's language
• If the site has subtitles in your language (YouTube and streaming sites), those come first; Google or AI only translate when there are none
• The site's own subtitles are hidden while ours are on and come back as soon as you turn ours off
• Switch back to the original any time, or save the translation as an .srt file
• Languages: Vietnamese, Czech, English, Slovak, German, French, Spanish, Italian, Portuguese, Polish, Hungarian, Ukrainian, Dutch, Swedish, Danish, Norwegian, Finnish, Greek, Turkish, Romanian, Croatian, Chinese (Simplified and Traditional), Japanese, Korean, Thai, Indonesian, Malay, Filipino, Hindi, Arabic

MAKE IT SOUND NATURAL (OPTIONAL)
Google Translate is quick, but it goes line by line, word for word. Click Improve and an AI model rewrites the subtitles with the whole scene in mind, starting where you are watching.
• Free: Gemma, Google's open model, runs on your own computer with Ollama or LM Studio, so the AI step stays on your computer. You need a fairly powerful computer and about 8 GB of disk space.
• The popup walks you through it: install Ollama from ollama.com, then download Gemma with one click (it needs at least 16 GB of RAM). More about it and the model we recommend right now: cleedek.com/subtitle-overlay/ai
• Or use your own API key: Gemini (has a free tier), Claude or OpenAI (paid).
• Before it starts, it skims the whole file and notes who is who, so gender, forms of address and names stay the same from the first line to the last.
• It never starts by itself: nothing runs and nothing is spent without your click.

TWO LANGUAGES AT ONCE
• Turn on second subtitles in any language: English at the top for you, Vietnamese at the bottom for your partner
• Or keep the original next to the translation, which is great for learning
• Each set has its own distance from the edge
• A small panel over the video turns each language on or off, next to its flag; the other one moves to the usual spot

FINDS THE SUBTITLES A SITE LOADS
• When a page loads subtitles (VTT files or streaming subtitle playlists), a small card offers them
• YouTube: turn on CC and read the captions in your language; YouTube's own CC button switches them on and off, and the lines move up when the player controls appear
• Show, translate or save them as .srt in one click
• Several videos on one page? Pick which one the subtitles belong to

TRANSLATION QUEUE AND SAVED SUBTITLES
• Drop in several .srt, .vtt, .ass, .ssa or .ttml files, or click "Add to queue" on subtitles a site loads. They're translated one after another while you do something else; the queue tab can stay in the background
• Works with Google, Gemini, Claude, OpenAI or your local model
• Improved subtitles are kept in the extension for as long as you choose, and come back when you return to the video
• Play opens the video with its subtitles, "Show on…" puts them over a video already open in another tab, and Download saves the .srt

STYLE THEM YOUR WAY
• 1,800+ Google Fonts, filtered to the ones that have the letters of your language (č ř ž, ư ế ộ, Cyrillic, Greek, Japanese and more)
• Size, weight, color, outline (with its own opacity), drop shadow, background box (with optional blur behind it) and line width
• At the bottom, in the middle or at the top of the video
• Presets (Clean, Boxed, High contrast) plus your own saved looks
• Text scales with the player, with a live preview in the popup
• A tidy popup with three tabs: Subtitles, Style and Behaviour, in a dark or light look (or follow your system)
• Hides sound labels like [Music] and the >> speaker marks (one switch brings them back)

FIX THE TIMING
• Shift subtitles earlier or later in 0.1 s or 1 s steps, from the popup or the keyboard
• The shift is remembered with the page

MADE FOR LEARNING
• Missed a line? Alt + R plays it again from the start
• Click any line to copy it, for a dictionary or your notes

YOUR OWN FILE
• Pick an .srt, .vtt, .ass, .ssa or .ttml file, or drag it straight onto the video
• Broken letters? Automatic text encoding detection (also Japanese, Chinese and Korean files) with a manual override
• Your subtitles come back when you reload the page or return to it later

FULLSCREEN THAT KEEPS THE SUBTITLES
• Alt + F or the button at the top of the video; F or the "Exit fullscreen" button leaves it again
• Subtitles step aside when a site menu or notification covers them

SITE BY SITE
• Turn it off on any site with one switch; the list of turned-off sites is one click away

KEYBOARD SHORTCUTS
Alt + [ / ] sync · Alt + Shift + [ / ] sync by 1 s · Alt + 0 reset sync · Alt + R repeat the line · Alt + S show or hide · Alt + 1 / Alt + 2 show or hide just one language · Alt + ↑ / ↓ move · Alt + F fullscreen with subtitles
Every shortcut can be changed or switched off in the Behaviour tab.

INTERFACE IN 31 LANGUAGES
English, Czech, Slovak, German, French, Spanish, Vietnamese, Simplified Chinese, Traditional Chinese, Italian, Portuguese, Polish, Ukrainian, Hungarian, Dutch, Swedish, Danish, Norwegian, Finnish, Greek, Turkish, Romanian, Croatian, Japanese, Korean, Thai, Indonesian, Malay, Filipino, Hindi, and Arabic (right to left). It follows your browser, or pick one at the bottom of the popup.

FOR TINKERERS
A "Subtitles" tab in DevTools lists every subtitle file the page loaded and saves it as .vtt or .srt.

PRIVACY
No accounts, no analytics, no tracking. Subtitle text is sent to Google Translate only when subtitles are translated (by your click or by automatic mode), and to Gemini, Claude, OpenAI or your local model only when you click Improve. Remembered and saved subtitles stay in your browser. If you write to me with "Write to me" in the popup, your message reaches me by email. Details in the privacy policy.

PROBLEM OR IDEA?
Click "Problem or idea?" at the bottom of the popup and write to me. I read every message.

OPEN SOURCE
The whole extension is open source (GPL-3.0), so anyone can check exactly what it does: github.com/Cleedek/subtitle-overlay. If you like it, a star on GitHub helps other people find it.

SUPPORT THE CREATOR
Subtitle Overlay is free and every feature stays free. If it makes your evenings better, the popup has a "Support the creator" page with Ko-fi and a few other ways to pay. After many translated videos, a small card over the video asks once too (on three videos at most; one click on it and it's gone for good). Completely optional, and thank you!

Created with 💜 by Cleedek in Vietnam.

Subtitle Overlay is an independent project. It is not affiliated with, endorsed by or sponsored by any of the websites or streaming services it works with. Support for them is our own work: we tested it on those sites and, on some of them, adapted it to their players. Names and logos of those services belong to their owners.

Screenshots show frames from Tears of Steel, © Blender Foundation, mango.blender.org, licensed CC BY 3.0.

## Česká verze obchodu (lokalizace)

**Postup:** v Developer Dashboard otevři **Store listing**, nahoře v rozbalovacím seznamu jazyka vyber **Czech (čeština)** a nahraď popis blokem níže. Název a krátké shrnutí si obchod vezme z balíčku (`_locales/cs`), ty se tu nevyplňují.

**Obrázky:** české screenshoty z 1.0.17 (`store/images/cs`) jsou v obchodě; měnit je jen pokud se rozhodneš předělat screenshot 2 (viz výše). České video je `promo-video/out/subtitle-overlay-promo-cs-1080p.mp4`: nahraj ho na YouTube (Unlisted) a odkaz vlož do české verze, pokud tam pole pro video je (nejsem si jistý, jestli ho obchod u překladu nabízí; jinak se ukáže anglické).

**Popis (Description):**

Sleduj jakékoli video na webu s titulky ve svém jazyce.

Subtitle Overlay zobrazí titulky přes přehrávač na jakémkoli webu, i na celé obrazovce, a drží je v synchronizaci s videem: pauza, přetáčení i rychlost přehrávání prostě fungují. Použij titulky, které už web má, přeložené do svého jazyka, nebo nahraj vlastní soubor .srt, .vtt, .ass, .ssa či .ttml.

★ TO HLAVNÍ
★ Jakýkoli web, jakékoli video: titulky přes přehrávač, v okně i na celé obrazovce, vždy v synchronizaci
★ Překlad do 31 jazyků jedním klikem, nebo úplně sám, jakmile zapneš titulky v přehrávači webu
★ NOVĚ: s AI zní překlad přirozeně, zdarma ve tvém počítači (Gemma) nebo s vlastním klíčem Gemini, Claude či OpenAI
★ NOVĚ: když má web titulky ve tvém jazyce, dostaneš rovnou ty a překládá se jen tam, kde chybí
★ Dva jazyky naráz: jeden nahoře, druhý dole, pro společné sledování i učení jazyků
★ Najde titulky, které stránka načte, i na YouTube, takže soubor většinou vůbec nepotřebuješ
★ Tvůj styl: přes 1 800 písem Google Fonts, obrys, stín, podklad, velikost i pozice
★ Zdarma a open source: bez reklam, bez účtu, bez sledování, celý kód je veřejný

━━━━━━━━━━━━━━━━━━━━

PŘEKLAD DO 31 JAZYKŮ
• Jedním klikem přeložíš načtené titulky přes Google Translate, přímo v rozšíření
• Volitelně: klikneš na Vylepšit a AI (Gemma ve tvém počítači, nebo Gemini, Claude či OpenAI) rychlý překlad od Googlu přepíše, aby zněl přirozeně (víc níže). Když pohneš myší nad videem, uvidíš, kolik už je hotovo
• Jazyk si vybereš jednou a platí pro všechna tlačítka Přeložit
• Automatický režim: zapni titulky v přehrávači webu a objeví se přes video rovnou přeložené, jen s krátkou poznámkou "Přeloženo: …". Po nové instalaci je zapnutý a překládá do jazyka tvého prohlížeče
• Má web titulky ve tvém jazyce (YouTube a streamovací služby)? Pak dostaneš ty; Google nebo AI překládá, jen když žádné nejsou
• Původní titulky webu se schovají, dokud běží naše, a vrátí se, jakmile naše vypneš
• Kdykoli se vrátíš k originálu, nebo si překlad uložíš jako .srt
• Jazyky: vietnamština, čeština, angličtina, slovenština, němčina, francouzština, španělština, italština, portugalština, polština, maďarština, ukrajinština, nizozemština, švédština, dánština, norština, finština, řečtina, turečtina, rumunština, chorvatština, čínština (zjednodušená i tradiční), japonština, korejština, thajština, indonéština, malajština, filipínština, hindština, arabština

PŘIROZENÝ PŘEKLAD S AI (VOLITELNĚ)
Google Translate je rychlý, ale překládá řádek po řádku, slovo od slova. Klikni na Vylepšit a AI model titulky přepíše s ohledem na celou scénu, od místa, kde se díváš.
• Zdarma: Gemma, otevřený model od Googlu, běží přímo ve tvém počítači přes Ollamu nebo LM Studio, takže krok s AI z počítače neodchází. Potřebuješ výkonnější počítač a asi 8 GB místa na disku.
• Popup tě nastavením provede: nainstaluj Ollamu z ollama.com a jedním kliknutím stáhni Gemmu (potřebuje aspoň 16 GB RAM). Víc o tom a model, který teď doporučujeme (anglicky): cleedek.com/subtitle-overlay/ai
• Nebo vlastní API klíč: Gemini (má bezplatnou úroveň), Claude nebo OpenAI (placené).
• Než začne, projde celý soubor a poznamená si, kdo je kdo, takže rod, oslovení i jména sedí od první věty po poslední.
• Sám se nikdy nespustí: bez tvého kliknutí nic neběží a nic neutratíš.

DVA JAZYKY NARÁZ
• Zapni druhé titulky v jakémkoli jazyce: nahoře angličtina pro tebe, dole čeština pro partnera
• Nebo nech originál vedle překladu, což se hodí na učení
• Každé titulky mají vlastní odstup od okraje
• Malý panel nad videem zapne a vypne každý jazyk, přepínačem vedle jeho vlajky; ten druhý se přesune na obvyklé místo

NAJDE TITULKY, KTERÉ WEB NAČTE
• Když stránka načte titulky (soubory VTT nebo streamované playlisty), malá karta ti je nabídne, i s názvem filmu nebo epizody, pokud ho stránka prozradí
• YouTube: zapni CC a čti titulky ve svém jazyce; tlačítko CC na YouTube je zapíná a vypíná a řádky se posunou nahoru, když se ukáže ovládání přehrávače
• Zobrazit, přeložit nebo uložit jako .srt jedním klikem
• Víc videí na stránce? Vybereš, ke kterému titulky patří

FRONTA PŘEKLADŮ A ULOŽENÉ TITULKY
• Přidej několik souborů .srt, .vtt, .ass, .ssa nebo .ttml, nebo klikni na "Přidat do fronty" u titulků, které web načte. Přeloží se jeden po druhém, zatímco děláš něco jiného; záložka s frontou může zůstat na pozadí
• Funguje s Googlem, Gemini, Claude, OpenAI i s tvým lokálním modelem
• Vylepšené titulky zůstanou v rozšíření tak dlouho, jak si vybereš, a vrátí se, když se k videu vrátíš
• Přehrát otevře video i s titulky, "Pustit na…" je dá na video, které máš otevřené v jiné záložce, a Stáhnout uloží .srt

STYL PODLE TEBE
• Přes 1 800 písem Google Fonts, vyfiltrovaných na ta, která mají písmena tvého jazyka (č ř ž, ư ế ộ, azbuka, řečtina, japonština a další)
• Velikost, tloušťka, barva, obrys (i s vlastní průhledností), stín, podklad (i s rozmazáním za ním) a šířka řádku
• Dole, uprostřed nebo nahoře
• Předvolby (Čisté, V rámečku, Vysoký kontrast) a tvoje vlastní
• Text se přizpůsobí velikosti přehrávače, s živým náhledem v popupu
• Přehledný popup se třemi záložkami: Titulky, Vzhled a Chování, v tmavém nebo světlém provedení (nebo podle systému)
• Schová popisky zvuků jako [Hudba] a značky mluvčích >> (jedním přepínačem je vrátíš)

NAČASOVÁNÍ
• Posuň titulky dřív nebo později po 0,1 s nebo 1 s, v popupu nebo z klávesnice
• Posun si stránka pamatuje

PRO VÝUKU JAZYKŮ
• Ušla ti věta? Alt + R ji přehraje znovu od začátku
• Klikni na řádek titulků a zkopíruješ ho, třeba do slovníku

VLASTNÍ SOUBOR
• Vyber soubor .srt, .vtt, .ass, .ssa nebo .ttml, nebo ho přetáhni rovnou na video
• Rozsypané znaky? Automatické rozpoznání kódování (i japonské, čínské a korejské soubory) s ručním výběrem
• Titulky se vrátí, když stránku znovu načteš nebo se na ni později vrátíš

CELÁ OBRAZOVKA I S TITULKY
• Alt + F nebo tlačítko nahoře na videu; klávesou F nebo tlačítkem "Ukončit celou obrazovku" ji zase opustíš
• Titulky ustoupí, když je zakryje menu nebo upozornění webu

WEB PO WEBU
• Na kterémkoli webu rozšíření vypneš jedním přepínačem; seznam vypnutých webů máš na jeden klik

KLÁVESOVÉ ZKRATKY
Alt + [ / ] načasování · Alt + Shift + [ / ] načasování po 1 s · Alt + 0 vynulovat · Alt + R zopakovat větu · Alt + S zobrazit/skrýt · Alt + 1 / Alt + 2 zobrazit/skrýt jen jeden jazyk · Alt + ↑ / ↓ posun · Alt + F celá obrazovka s titulky
Každou zkratku si na záložce Chování změníš nebo vypneš.

ROZHRANÍ V 31 JAZYCÍCH
Angličtina, čeština, slovenština, němčina, francouzština, španělština, vietnamština, čínština (zjednodušená), čínština (tradiční), italština, portugalština, polština, ukrajinština, maďarština, nizozemština, švédština, dánština, norština, finština, řečtina, turečtina, rumunština, chorvatština, japonština, korejština, thajština, indonéština, malajština, filipínština, hindština a arabština (zprava doleva). Řídí se prohlížečem, nebo si jazyk vybereš dole v popupu.

PRO ŠŤOURALY
Záložka "Subtitles" v DevTools ukáže všechny soubory titulků, které stránka načetla, a uloží je jako .vtt nebo .srt.

SOUKROMÍ
Žádné účty, žádná analytika, žádné sledování. Text titulků jde do Google Translate jen ve chvíli, kdy se titulky překládají (tvým kliknutím nebo automatickým režimem), a do Gemini, Claude, OpenAI nebo tvého lokálního modelu jen když klikneš na Vylepšit. Zapamatované i uložené titulky zůstávají v tvém prohlížeči. Když mi napíšeš přes "Napiš mi" v popupu, zpráva mi přijde e-mailem. Podrobnosti v zásadách ochrany soukromí.

PROBLÉM NEBO NÁPAD?
Klikni dole v popupu na "Problém nebo nápad?" a napiš mi. Čtu každou zprávu.

OPEN SOURCE
Celé rozšíření je open source (GPL-3.0), takže si kdokoli může ověřit, co přesně dělá: github.com/Cleedek/subtitle-overlay. Jestli se ti líbí, hvězda na GitHubu pomůže, aby ho našli i další.

PODPOŘ AUTORA
Subtitle Overlay je zdarma a všechny funkce zdarma zůstanou. Pokud ti zpříjemňuje večery, v popupu najdeš stránku "Podpořit autora" s Ko-fi a několika dalšími způsoby platby. Po hodně přeložených videích se jednou zeptá i malá karta nad videem (nejvýš u tří videí; jedno kliknutí a už se neukáže). Úplně dobrovolně, a děkuju!

S 💜 ve Vietnamu vytváří Cleedek.

Subtitle Overlay je nezávislý projekt. Není spojený s žádným z webů ani streamovacích služeb, se kterými funguje, ty ho nepodporují ani nesponzorují. Že na nich funguje, je naše vlastní práce: vyzkoušeli jsme ho tam a na některých ho přímo přizpůsobili jejich přehrávači. Názvy a loga těch služeb patří jejich vlastníkům.

Screenshoty ukazují záběry z filmu Tears of Steel, © Blender Foundation, mango.blender.org, licence CC BY 3.0.

## What's new (pro tebe, v obchodě se nikam nevyplňuje)

Chrome Web Store nemá pole "co je nového"; uživatelé vidí nový popis a screenshoty. Kdybys to chtěl někde zmínit (web, sociální sítě):

1.0.18: Before improving the subtitles, the AI skims the whole file and notes who is who, so gender, forms of address and names stay consistent. New installs translate automatically into your browser's language. The interface now speaks 31 languages, Arabic included (right to left). "Problem or idea?" at the bottom of the popup lets you write to me directly. Clearer AI error messages with tips, an alert with a Restart button if the extension's background stops, an "Exit fullscreen" button, a one-language switch right over the video, and fixes for players like Prima+ (ads, audio switch) and YouTube (visible tags in captions, the CC button, nothing of ours on the miniplayer).

1.0.17: Make the translation sound natural with AI. Google's quick translation shows at once; click Improve and Gemma on your own computer (free, with Ollama or LM Studio), Gemini (your own free API key), Claude or OpenAI (your own paid API key) rewrites it with the whole scene in mind, starting where you are watching. It never starts by itself; move the mouse over the video to see how far it got. New translation queue: drop in a whole season of subtitle files and they're translated one after another in the background; improved subtitles are saved for as long as you choose and come back when you return to the video, YouTube included. The popup, the queue and the DevTools panel come in a dark or light look. After 10 translated videos, the popup asks once whether you'd rate or share the extension. Smoother on YouTube: moving the mouse over the video or scrolling the page no longer slows it down. A language you switch off over the video stays off when you come back (and isn't translated meanwhile). On tall videos and Shorts the language panel keeps to the player's corner, and the fullscreen button no longer covers subtitles at the top. YouTube's CC button only switches the subtitles when you press it, not when YouTube flips it by itself (going fullscreen, around ads).

1.0.16: Local bank QR on the "Support the creator" page, shown to people using the extension in Czech (QR platba) or Vietnamese (VietQR). The GitHub link at the bottom is now a quiet "Open source on GitHub".

1.0.15: "Give us a star on GitHub" link at the bottom of the popup; the code is now open source on GitHub (GPL-3.0).

1.0.14: Tabs at the top of the popup (Subtitles, Style, Behaviour). Outline opacity. Alt + 1 and Alt + 2 show or hide only the main or only the second subtitles. Every keyboard shortcut can be changed or switched off. Turning YouTube captions off and on keeps the language you switched off hidden. A reset button for sync.

1.0.13: A "Support the creator" page (Revolut, PayPal, Solana, Sui). Second subtitles in any language (two people, two languages, one at the top and one at the bottom). Alt + R repeats the current line. Switch each language on or off right over the video. Pick your own show/hide shortcut. Click a line to copy it. Subtitles at the bottom, middle or top. Blur behind the background box. Subtitles are remembered when you come back to a page. Japanese, Chinese and Korean file encodings. The interface now speaks English, Czech, Slovak, German, French, Spanish, Vietnamese and Chinese.

## Privacy practices tab

**Single purpose:**
Display subtitles as a styled, synchronized overlay on top of web videos, from a user-chosen file or from the subtitle files the current page loads, optionally translated into the user's language.

**Permission justifications:**

- **storage:** Saves, on the device only: the user's style settings and presets, timing offset, languages, translator choice (with the user's own Gemini, Claude or OpenAI API key or local model address, if entered), light or dark look and the sites where the extension is off; the subtitles loaded on a page (last 30 pages) so they come back on a later visit; queued subtitle files and the improved subtitles the user keeps; local counters that decide when the rating, support and "What's new" cards show; an unsent "Write to me" draft; the sites where the "turn on subtitles" hint already showed, and a random code that makes a problem report count once per day; and, in session storage until the browser closes, the AI's who-is-who notes, the subtitle languages a streaming tab offers and the progress of a local model download. Nothing leaves the device unless the user presses Send in "Write to me" or "Report a problem".
- **unlimitedStorage:** The translation queue and the "Saved subtitles" list keep whole subtitle files (a season of episodes, each with its original and translated lines) in the extension's local storage. Without this permission Chrome's 10 MB limit for extension storage would make adding to the queue or saving fail. Everything stays on the user's device, and the user can delete each file or choose how long improved subtitles are kept.
- **scripting:** Asks each frame of the current tab which videos it contains, so the user can pick the video the subtitles belong to.
- **webRequest:** Observes (never blocks or changes) network requests in the current tab to notice subtitle files (.vtt, .srt, .m3u8 subtitle playlists) the page loads, so the user can display, translate or save them.
- **declarativeNetRequestWithHostAccess:** Used only for a local model the user chose (translating with it, or downloading a model into it from the setup guide): one rule removes the Origin header from the extension's own requests to the local model server address the user entered (by default Ollama on localhost), because Ollama refuses requests that carry a browser extension's Origin. Requests made by websites are never changed.
- **Host permission (all sites):** Videos with subtitles can be on any website, so the overlay must run on any page, hide the site's own subtitles while it shows its own, and read subtitle files the page loaded from their original address. Before translating, it checks whether the site offers subtitles in the user's language and downloads that file from the site instead: YouTube's own caption address with only the language changed; the subtitle list in the data Netflix's or Prime Video's player receives; or the HLS/DASH manifest the page loaded (HBO Max, for example). On netflix.com it also adds the user's translation language to the player's request for that list (preferredTextLocale), so subtitles in that language are listed when Netflix has them; nothing else is changed and video data is never read or saved. Subtitle text goes only to the translator the user picked (Google Translate, Gemini, Claude, OpenAI or the user's local model server, which can be any address).

**Remote code:** No, I am not using remote code. (Google Fonts font files are downloaded as data, and translations come back as plain text, not code.)

**Data usage:** tick **Website content** (subtitle text is sent to Google Translate when subtitles are translated, and to Gemini, Claude, OpenAI or a local model only when the user clicks Improve), **Personal communications** (the message the user writes in "Write to me") and **Personally identifiable information** (the optional reply email in that form) and **Web history** (the site name in a "Report a problem" report). Then tick all three certifications (no selling data, no unrelated use, no creditworthiness use).

Poznámka k Data usage (nejsem si jistý): API klíč, který si uživatel zadá pro Gemini, Claude nebo OpenAI, se posílá jen té službě, aby se u ní přihlásil. Ty ho nikdy nedostaneš, ale obchod by ho mohl brát jako **Authentication information**. Doporučuju to zaškrtnout taky (můj odhad, ne ověřené pravidlo): přiznat víc je bezpečnější než vynechat něco, co obchod za data považuje. Na stránce v obchodě pak bude u rozšíření vidět, že pracuje s přihlašovacími údaji.

**Privacy policy URL:** https://cleedek.com/subtitle-overlay/privacy

## Perština (fa) a bengálština (bn), připraveno 16. 11. 2026

Důvod: na stránce po odinstalaci chyběla 2x perština a 1x bengálština (verze 1.1.0, nikdo nenechal e-mail, takže není komu psát).

Hotovo (necommitnuto). Verze 1.1.1 v manifestu, karta Co je nového 1.1.1 (schváleno Filipem 16. 11., 3 body ve všech 33 jazycích, ověřeno v popupu en/fa/bn):
- Rozhraní: `lib/locales/fa.json`, `lib/locales/bn.json` (všech 619 textů), `_locales/fa`, `_locales/bn` (název + krátký popis), menu jazyků, perština zprava doleva, 11 fontů Google s bengálským písmem označeno v `lib/google-fonts.json`, vlajky IR/BD, kódy titulků per/fas/prs/ben.
- Překlad titulků: fa a bn jsou cíle překladu (Google i AI).
- Oprava AI: Gemma u perštiny přidávala za řádek výslovnost latinkou v závorce. Nové pravidlo v promptu (`AI_PROMPT`) + pojistka `SubLib.dropTransliteration`. Ověřeno na skutečné Gemmě 3 12B: po opravě 0 takových řádků.
- Popis v obchodě: `store/descriptions/fa.txt`, `bn.txt`; ve všech 32 ostatních "31" -> "33" (s gramatikou: pl, hr, uk) a v seznamech jazyků přidaná bengálština a perština.
- Screenshoty: `store/images/fa/`, `store/images/bn/` (5 + 5, ze skutečného rozšíření). Screenshoty 1 a 3 přerenderované ve všech jazycích kvůli "33" (+ EN a CS screenshot 1; EN a CS screenshot 3 nemají HTML zdroj, tak je v nich přepsaný jen odstavec s číslem, stejným písmem, zbytek obrázku je pixel po pixelu původní). Promo banner `marquee-promo-1400x560.png` (globální, `store/` i `cs/`) měl v nadpisu "31 languages / 31 jazyků": přepsaný na 33 stejným způsobem (bez zdroje, kalibrováno proti originálu). Při vydání ho v Dashboardu nahraj znovu (globální i český slot). Kontrola OCR všech 174 obrázků ve `store/images` 16. 11.: "31" už nikde.
- Stránka po odinstalaci (`~/extension-feedback`): stránka i v perštině a bengálštině, fa/bn přesunuté z chybějících do hotových. NENASAZENO: nasadit až s vydáním.

Při vydání:
1. Verze 1.1.1 a karta jsou hotové; zbývá zip `dist/subtitle-overlay-1.1.1.zip`.
2. Nahrát balíček; jazyky fa a bn se v Dashboardu objeví až po nahrání balíčku s `_locales/fa` a `_locales/bn`. Pak `fill.py fa`, `fill.py bn` a 5 screenshotů pro každý.
3. Všech 32 starých popisů znovu (kvůli "33" a seznamu jazyků) + screenshot 1 a 3 všude (globální i jazykové).
4. `~/extension-feedback`: `npx wrangler deploy` (testy 34/34 prošly).
5. Web cleedek.com: v `src/content/projects/{en,cs}/subtitle-overlay.md` je seznam funkcí už lokálně přepsaný na 33 (necommitnuto, řádek 86; "31" v changelogu 1.0.18 na řádku 40 zůstává, to byla tehdy pravda). Zbývá changelog 1.1.1 a push (snap-translate.md se týká jiného rozšíření, to nech).
6. Překlady psal Claude, rodilý mluvčí je nekontroloval.


## 1.2.1: ruština a bulharština (2026-11-23, necommitnuto)

- Nové jazyky ru a bg (rozhraní, překlad, popisy `store/descriptions/ru.txt` a `bg.txt`, 5 screenshotů v `store/images/ru/` a `store/images/bg/`). Počet jazyků všude 35.
- Screenshot 1 a 3 přerenderované ve všech jazycích kvůli "35". EN a CS screenshot 3 a promo banner `marquee-promo-1400x560.png` (globální, `store/` i `cs/`) přepsané stejným písmem jako minule (bez zdroje). Kontrola OCR všech 184 obrázků: "33" ani "34" už nikde.
- Při vydání: nahrát balíček (ru a bg se v Dashboardu objeví až pak), vyplnit ru a bg, nahrát znovu všechny popisy, screenshoty 1 a 3 všude a banner (globální i český slot).
