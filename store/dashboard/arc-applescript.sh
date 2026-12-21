#!/bin/zsh
# Runs the JS file $1 in Cra (was Arc; same AppleScript dictionary) and prints the result.
# ARC_WIN_ID + ARC_TAB_ID: in that exact tab (fast, works while Filip uses another tab; find ids with arcids.sh).
# ARC_TAB: in the first tab whose URL contains it (slow, ~4 s). Otherwise in the active tab.
if [[ -n "$ARC_TAB_ID" ]]; then
  osascript -e 'on run argv
    set js to read POSIX file (item 1 of argv) as «class utf8»
    tell application "Cra" to tell tab id (item 3 of argv) of window id (item 2 of argv) to return (execute javascript js)
  end run' "$1" "$ARC_WIN_ID" "$ARC_TAB_ID"
  exit
fi
osascript -e 'on run argv
  set js to read POSIX file (item 1 of argv) as «class utf8»
  set needle to item 2 of argv
  tell application "Cra"
    if needle is "" then tell front window to tell active tab to return (execute javascript js)
    repeat with w in windows
      repeat with t in tabs of w
        if (URL of t) contains needle then tell t to return (execute javascript js)
      end repeat
    end repeat
  end tell
  return "NO TAB"
end run' "$1" "${ARC_TAB:-}" ""
