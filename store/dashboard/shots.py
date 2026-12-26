# shots.py <folder|GLOBAL>...: replace all 5 screenshots of a language with the local files, one Save draft each.
import sys,os,time,json,subprocess
D='/Users/filip/subtitle-overlay/store/dashboard'; IMG=os.environ.get('IMG',D+'/../images'); T=os.environ['CRA_TAB']
g={'__file__':D+'/fill.py'}; exec(open(D+'/fill.py').read().split("code = sys.argv[1]")[0],g); js=g['js']
def poll(f,secs,step=.4):
    e=time.time()+secs
    while time.time()<e:
        if f(): return True
        time.sleep(step)
    return False
def die(*a): print(*a,flush=True); sys.exit(1)
PRESS="for(const t of ['mousedown','mouseup','click'])b.dispatchEvent(new MouseEvent(t,{bubbles:true,cancelable:true,view:window}));"
DLG="[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].find(x=>x.innerText.includes('remove this image'))"
URL=js('location.href').split('/edit')[0]+'/edit' # the item open in CRA_TAB; no account id in the repo
if 'devconsole' not in URL: sys.exit('CRA_TAB is not a Dashboard item tab')
CRA='/Users/filip/.local/bin/cra'; used=99; mine=None
def cra(*a): return json.loads(subprocess.run([CRA,'--json',*a],capture_output=True,text=True).stdout or '{}')
def fresh():
    # Cra stages at most 16 files per tab: a new background tab every 3 languages, closing only the one opened here.
    global T,used,mine
    used+=1
    if used<=3: js("location.reload();'ok'"); time.sleep(3); return
    r=cra('tab_open','url='+URL)
    if not r.get('ok'): die('TAB',r)
    old,mine=mine,r['result']['tabId']; T=os.environ['CRA_TAB']=mine; used=1
    if old: cra('tab_close','tabId='+old)
    time.sleep(3)
def do(f):
    t0=time.time(); glob=f=='GLOBAL'
    sel='[data-image-upload-type="4"]'+('[data-is-global="true"]' if glob else ':not([data-is-global])')
    fresh()
    if not poll(lambda: js("String(document.readyState==='complete'&&!!document.querySelector('[data-image-upload-type=\"4\"]')&&!!document.querySelector('textarea'))")=='true',40): die(f,'RELOAD')
    if 'devconsole' not in js('location.href'): die('WRONG TAB')
    time.sleep(1.5)
    if not g['switch']('en' if glob else {'he':'iw'}.get(f,f.replace('_','-'))): die(f,'SWITCH FAILED')
    vis=f"[...document.querySelector('{sel}').querySelectorAll('[data-image-key]')].filter(x=>x.offsetParent)"
    def count():
        try: return int(js(vis+'.length'))
        except ValueError: return -1
    time.sleep(.8); n=count(); start=n
    while n>0:
        js(f"(()=>{{const b=[...{vis}[0].querySelectorAll('[role=button]')].find(x=>/Remove image/.test(x.getAttribute('aria-label')));{PRESS}return 'ok'}})()")
        if not poll(lambda: js(f"String(!!({DLG}))")=='true',8,.2): die(f,'no remove dialog')
        time.sleep(.3)
        js(f"(()=>{{const b=[...{DLG}.querySelectorAll('button,[role=button]')].find(x=>x.innerText.trim()==='Remove');{PRESS}return 'ok'}})()")
        if not poll(lambda: count()==n-1,15): die(f,'remove not seen',count())
        poll(lambda: js(f"String(!!({DLG}))")=='false',5,.2); n-=1; time.sleep(.3)
    for i in range(1,6):
        p=os.path.realpath(os.path.join(IMG,'' if glob else f,f'screenshot-{i}.png'))
        r=subprocess.run(['/Users/filip/.local/bin/cra','--json','page_upload',f'tabId={T}',f'selector={sel} input[type=file]',f'paths={json.dumps([p])}','changes=false'],capture_output=True,text=True)
        if '"ok":true' not in r.stdout: die(f,i,'UPLOAD',r.stdout[:300],r.stderr[:200])
        if not poll(lambda: count()==i,45): die(f,f'upload {i} not seen',count())
        time.sleep(.4)
    js(open(D+'/save.js').read())
    if not poll(lambda: 'Item saved' in js("[...document.querySelectorAll('[role=status],[role=alert]')].map(e=>e.innerText).join('|')"),60,.3): die(f,'SAVE NOT CONFIRMED')
    time.sleep(1); print(f,'had',start,'now',count(),f'{time.time()-t0:.0f}s',flush=True)
bad=[]
for f in sys.argv[1:]:
    for go in range(3):
        try: do(f); break
        except SystemExit: used=99; time.sleep(5)
    else:
        bad.append(f)
        if len(bad)>2: break
print('BAD',bad)
print('ALL DONE, tab',mine)
