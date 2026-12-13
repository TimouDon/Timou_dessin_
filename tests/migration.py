# Lancer : python3 tests/migration.py . chemin/vers/un-export-de-l-ancienne-version.json
# Simule le téléphone : l'ancienne version a laissé sa sauvegarde (roadmap-state-v1), la nouvelle s'ouvre pour la première fois.
import sys, json, asyncio, subprocess, time
from playwright.async_api import async_playwright
SITE, SAVE = sys.argv[1], sys.argv[2]
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=SITE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            pg = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            url = 'http://127.0.0.1:8765/index.html'
            await pg.goto(url); await pg.wait_for_timeout(300)
            legacy = open(SAVE).read()
            await pg.evaluate("([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); localStorage.setItem('arbre-autre-app', 'intact'); }", ['roadmap-state-v1', legacy])
            await pg.reload(); await pg.wait_for_timeout(400)
            j = json.loads(legacy)
            got = await pg.evaluate('[__fdd.D.totals.sessions, __fdd.D.totals.acquired, __fdd.store.local.migrated, document.getElementById("toast").textContent]')
            print('ancienne sauvegarde :', len(j['sessionLog']), 'séances ·', sum(1 for v in j['items'].values() if v.get('s') == 2), 'acquises')
            print('reprise           :', got)
            await pg.reload(); await pg.wait_for_timeout(300)
            again = await pg.evaluate('[__fdd.D.totals.sessions, localStorage.getItem("roadmap-state-v1") !== null, localStorage.getItem("arbre-autre-app"), document.getElementById("toast").className]')
            print('2e ouverture      :', again, '(pas de doublon, ancienne sauvegarde gardée, autre app intacte, pas de message)')
            print('bouton question visible :', await pg.locator('[data-act=ask]').count())
            await pg.click('[data-act=tab][data-tab=stats]'); print('pied Suivi :', (await pg.text_content('[data-sync]')), '|', await pg.evaluate("document.querySelector('[data-sync]').parentElement.textContent"))
            print('ERRS', errs)
            await b.close()
    finally: srv.terminate()
asyncio.run(main())
