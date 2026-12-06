#!/bin/zsh
# Prints "export ARC_WIN_ID=… ARC_TAB_ID=…" for the first Arc tab whose URL contains $1 (default: the CWS Dashboard).
osascript -e 'on run argv
tell application "Arc"
repeat with w in windows
  repeat with t in tabs of w
    if (URL of t) contains (item 1 of argv) then return "export ARC_WIN_ID=" & (id of w) & " ARC_TAB_ID=" & (id of t)
  end repeat
end repeat
end tell
return "echo NO TAB"
end run' "${1:-webstore/devconsole}"
