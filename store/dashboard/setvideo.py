# setvideo.py <dashboard-code> <localized|global> <url>: switch the language, put the YouTube link in that video field.
import json, os, subprocess, sys, time
D = os.path.dirname(os.path.abspath(__file__))
def js(code):
    p = os.path.join(D, '_video.js'); open(p, 'w', encoding='utf-8').write(code)
    r = subprocess.run([os.path.join(D, 'arc.sh'), p], capture_output=True, text=True); return r.stdout.strip()
code, which, url = sys.argv[1:4]
r = subprocess.run([sys.executable, os.path.join(D, 'fill.py'), code], capture_output=True, text=True)
if r.returncode: print('SWITCH FAILED', r.stdout); sys.exit(1)
idx = 0 if which == 'localized' else 1
print(js(f"""(() => {{
  const ins = [...document.querySelectorAll('input')].filter(i => i.placeholder === 'Youtube URL');
  if (ins.length !== 2) return 'found ' + ins.length + ' fields';
  const i = ins[{idx}], set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const before = i.value;
  i.focus(); set.call(i, {json.dumps(url)});
  i.dispatchEvent(new Event('input', {{bubbles: true}})); i.dispatchEvent(new Event('change', {{bubbles: true}})); i.blur();
  return '{code} {which}: ' + before + ' -> ' + i.value;
}})()"""))
