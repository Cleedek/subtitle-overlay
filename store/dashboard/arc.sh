#!/bin/zsh
# Runs the JS file $1 in the Dashboard tab through the cra CLI (Cra = Arc renamed; AppleScript JS is off there).
# CRA_TAB = the tab id from `cra --json tabs_search query=devconsole`. Prints a string result as is, anything else as JSON.
python3 - "$1" "$CRA_TAB" <<'PY'
import json, subprocess, sys
code = open(sys.argv[1], encoding='utf-8').read()
r = subprocess.run(['/Users/filip/.local/bin/cra', '--json', 'page_evaluate', f'tabId={sys.argv[2]}', f'expression={code}'], capture_output=True, text=True)
try:
    res = json.loads(r.stdout)['result']['result']
    v = res.get('value')
    print(v if isinstance(v, str) else json.dumps(v))
except Exception:
    print((r.stdout + r.stderr).strip()[:500])
PY
