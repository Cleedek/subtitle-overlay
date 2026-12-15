# Public backlog on GitHub (published 2026-12-15, GitHub is the current version)

How it works: every planned thing is one issue. People vote with 👍 on the issue and add ideas in comments.
One pinned issue, "Roadmap", links them all. An issue is closed when the version with it is in the Chrome Web Store.

Labels to add: `planned` (I will do it), `looking into it` (not sure yet), `next version` (done, waiting for release).
Already there: `bug`, `enhancement`, `help wanted`.

---

## 1. Roadmap (pinned)

What I'm working on and thinking about. Vote with 👍 on the issues you care about, and say more in their comments. No dates: this is one person's free project.

**Done, coming in the next version**
- YouTube captions turn on by themselves (#2)
- Better translation of short lines (#3)
- One language stays on sites that load them all at once (#4)

**Planned**
- A card that offers subtitles from the audio (#5)

**Looking into it**
- Subtitles packed inside video files (#6)
- More languages (#7)

Something missing? Open a new issue. One idea per issue, please.

## 2. YouTube captions turn on by themselves
Labels: `enhancement`, `next version`

YouTube sends captions only after you press CC, so many people saw no subtitles and thought the extension was broken.

From the next version, with automatic translation on, the extension presses CC for you when the video is in another language than yours. Pressing CC still turns them off, and there's a switch for it in the popup.

## 3. Short lines translated from the wrong language
Labels: `bug`, `next version`

Google guesses the language of each line separately and often gets short ones wrong. The Spanish "Once." stayed "Once." instead of becoming "Eleven."

From the next version, short lines that don't match the rest of the file are translated again with the right language.

## 4. Translation jumps to another language
Labels: `bug`, `next version`

Some sites (Laracasts, for example) download the subtitles in every language at once, and the last one won. From the next version, the one in your language wins, then English.

## 5. A card over the video when there are no subtitles
Labels: `enhancement`, `planned`

When a video has no subtitles, a small card offers to make them from the audio. You can drag it to any corner, and turn it off for a site.

**Tell me:** would you want this on every video without subtitles, or only when you ask for it?

## 6. Subtitles packed inside video files
Labels: `enhancement`, `looking into it`, `help wanted`

Some streaming sites don't send subtitles as a separate text file, but packed in small video pieces (fMP4). The extension skips those today.

**You can help:** if subtitles show in a site's own player but the extension finds none, write the site's name here. A video that plays without paying is the most useful.

## 7. More languages
Labels: `enhancement`, `looking into it`

There are 42 now. New ones come in batches of at least three, because each needs its own store page and pictures. Asked for so far: Bosnian.

**Vote:** write the language you miss, or 👍 a comment that already names it.
