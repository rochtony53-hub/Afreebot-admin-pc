import sys, subprocess, json, os, re, time
from playwright.sync_api import sync_playwright
chrome, root, shots = sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else ''
br = subprocess.Popen(['node', os.path.join(root, 'tests', 'ui_bridge.js')], stdout=subprocess.PIPE, text=True)
port = None
for _ in range(50):
    line = br.stdout.readline()
    m = re.match(r'PORT=(\d+)', line)
    if m: port = int(m.group(1)); break
total = fails = 0
def check(name, ok):
    global total, fails
    total += 1
    if not ok:
        fails += 1; print('ECHEC: ' + name)
INIT = """
window.api = { call: (name, arg) => fetch('http://127.0.0.1:%d/call/' + name, {method:'POST', body: JSON.stringify(arg||{})}).then(r => r.json()) };
window.confirm = () => true; window.prompt = () => 'RESET';
""" % port
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome, args=['--no-sandbox', '--disable-web-security'])
        pg = b.new_page(viewport={'width': 1180, 'height': 860})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'favicon' not in m.location.get('url','') and 'CSP' not in m.text and 'Content Security' not in m.text else None)
        pg.add_init_script(INIT)
        pg.goto('http://127.0.0.1:%d/' % port)
        pg.wait_for_timeout(500)
        def shot(n):
            if shots: pg.screenshot(path=os.path.join(shots, n))
        shot('01-accueil.png')
        # perso AfreeBot 30 jours
        pg.fill('#device', 'A1B2-C3D4'); pg.fill('#note', 'Client test')
        check('bouton generer AfreeBot', 'afreebot' in pg.text_content('#btnGen').lower())
        pg.click('#btnGen'); pg.wait_for_timeout(500)
        tok = pg.input_value('#resToken')
        check('jeton affiche', len(tok) > 100 and 'AfreeBot' in pg.text_content('#resSummary'))
        check('message client affiche', 'Ce jeton est personnel' in pg.input_value('#resShare'))
        shot('02-resultat.png')
        clip = json.loads(__import__('urllib.request').request.urlopen(urlreq := __import__('urllib.request').request.Request('http://127.0.0.1:%d/call/clip' % port, data=b'{}')).read())
        check('jeton copie dans le presse-papiers', clip['text'] == tok)
        # code TB- bascule le produit
        pg.fill('#device', 'TB-0102-0304'); pg.wait_for_timeout(150)
        check('TB- bascule TurboBot', 'turbobot' in pg.text_content('#btnGen').lower())
        # erreur : code vide
        pg.fill('#device', ''); pg.click('#btnGen'); pg.wait_for_timeout(300)
        check('erreur code appareil', 'obligatoire' in pg.text_content('#genErr'))
        # public AfreeBot
        pg.click('[data-type=pub]'); pg.click('[data-prod="0"]'); pg.wait_for_timeout(150)
        check('public : produit visible, appareil cache', pg.is_visible('#prodRow') and not pg.is_visible('#persoBox') and pg.is_visible('#pubInfo'))
        check('public : bouton', 'public afreebot' in pg.text_content('#btnGen').lower())
        shot('03-public.png')
        pg.click('#btnGen'); pg.wait_for_timeout(500)
        check('public : jeton', 'jeton PUBLIC' in pg.text_content('#resSummary') and 'AfreeBot' in pg.text_content('#resSummary') and '1.10.17' in pg.input_value('#resShare'))
        # date trop lointaine
        pg.fill('#untilDate', '2027-12-31'); pg.dispatch_event('#untilDate', 'change'); pg.click('#btnGen'); pg.wait_for_timeout(300)
        check('public : 30 jours max', '30 jours' in pg.text_content('#genErr'))
        # historique
        pg.click('[data-tab=history]'); pg.wait_for_timeout(400)
        check('historique : 2 jetons', pg.locator('.hrow').count() == 2)
        check('historique : etiquette public', 'public' in pg.text_content('#histList'))
        pg.fill('#histSearch', 'a1b2-c3d4'); pg.wait_for_timeout(300)
        check('historique : recherche', pg.locator('.hrow').count() == 1)
        shot('04-historique.png')
        pg.fill('#histSearch', '')
        # verifier
        pg.click('[data-tab=verify]'); pg.fill('#verText', tok); pg.click('#btnVerify'); pg.wait_for_timeout(300)
        check('verifier : authentique', 'AUTHENTIQUE' in pg.text_content('#verOut'))
        pg.fill('#verText', 'bla'); pg.click('#btnVerify'); pg.wait_for_timeout(300)
        check('verifier : illisible', 'illisible' in pg.text_content('#verOut'))
        shot('05-verifier.png')
        # equipe / cloud
        pg.click('[data-tab=team]'); pg.fill('#cloudUrl', 'https://demo.workers.dev'); pg.fill('#cloudKey', 'secret')
        pg.click('#btnCloudSave'); pg.wait_for_timeout(1200)
        txt = pg.inner_text('#cloudStatus')
        check('equipe : connecte principal', 'principal' in txt.lower())
        check('equipe : panneaux admin', pg.locator('.panel').count() >= 3 and 'TOTAL 14' in pg.text_content('#cloudBody').upper())
        pg.click('#cloudBody .panel:nth-of-type(2) h3'); pg.wait_for_timeout(200)
        check('equipe : note HTML non interpretee', pg.locator('#cloudBody img').count() == 0 and '<img' in pg.text_content('#cloudBody'))
        shot('06-equipe.png')
        # cle
        pg.click('[data-tab=key]'); pg.wait_for_timeout(400)
        check('cle : empreinte et publique', re.match(r'^[0-9A-F]{4}-[0-9A-F]{4}$', pg.inner_text('#keyFp')) is not None and len(pg.input_value('#keyPub')) > 80)
        check('cle : regles', pg.locator('#rules li').count() == 10)
        shot('07-cle.png')
        check('aucune erreur JavaScript', not errs)
        if errs: print(errs)
        b.close()
finally:
    br.terminate()
print('Interface : %d verifications, %d echec(s)' % (total, fails))
sys.exit(1 if fails else 0)
