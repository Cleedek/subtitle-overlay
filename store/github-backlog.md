# Public backlog on GitHub (published 2026-12-15, GitHub is the current version)

How it works: every planned thing is one issue. People vote with 👍 on the issue and add ideas in comments.
One pinned issue, "Roadmap", links them all. An issue is closed when the version with it is in the Chrome Web Store.

Labels to add: `planned` (I will do it), `looking into it` (not sure yet), `next version` (done, waiting for release).
Already there: `bug`, `enhancement`, `help wanted`.

---

## 1. Roadmap (pinned)

What I'm working on and thinking about. Vote with 👍 on the issues you care about, and say more in their comments. No dates: this is one person's free project.

**Done, coming in the next version**
- Subtitles turn on by themselves, on YouTube and many other sites (#2)
- Better translation of short lines (#3)
- One language stays on sites that load them all at once (#4)
- A card that offers subtitles from the audio (#5)

**Looking into it**
- Subtitles packed inside video files (#6)
- More languages (#7)

Something missing? Open a new issue. One idea per issue, please.

## 2. Subtitles turn on by themselves
Labels: `enhancement`, `next version`

Many players load subtitles only after you press CC, so many people saw none and thought the extension was broken.

From the next version, with automatic translation on, they turn on by themselves when the video is in another language than yours:

- **YouTube:** the extension presses CC for you, also in YouTube videos on other sites.
- **Other sites:** when the video's stream lists its subtitles, the extension loads them without CC. Tested on TED, Arte, Al Jazeera, SVT Play, Vimeo and Apple's developer videos.

You can still turn them off in the player or the popup, and there's a switch for all of it.

**You can help:** if a site has subtitles and they don't turn on by themselves, write its name here.

## 3. Short lines translated from the wrong language
Labels: `bug`, `next version`

Google guesses the language of each line separately and often gets short ones wrong. The Spanish "Once." stayed "Once." instead of becoming "Eleven."

From the next version, short lines that don't match the rest of the file are translated again with the right language.

## 4. Translation jumps to another language
Labels: `bug`, `next version`

Some sites (Laracasts, for example) download the subtitles in every language at once, and the last one won. From the next version, the one in your language wins, then English.

## 5. A card over the video when there are no subtitles
Labels: `enhancement`, `next version`

From the next version, when a video has no subtitles, a small card offers to make them from the audio. If the player has a CC button, the card suggests trying that first.

You can drag it to any corner, close it for one video, or turn it off for a whole site. Chrome only lets the extension listen after you open it from the toolbar, so it takes one more click there.

**Tell me:** does it show up where it shouldn't, or is it missing where you'd want it?

## 6. Subtitles packed inside video files
Labels: `enhancement`, `looking into it`, `help wanted`

Some streaming sites don't send subtitles as a separate text file, but packed in small video pieces (fMP4). The extension skips those today.

**You can help:** if subtitles show in a site's own player but the extension finds none, write the site's name here. A video that plays without paying is the most useful.

## 7. More languages
Labels: `enhancement`, `looking into it`

There are 42 now. New ones come in batches of at least three, because each needs its own store page and pictures. Asked for so far: Bosnian.

**Vote:** write the language you miss, or 👍 a comment that already names it.
