# Lancer : python3 tests/ui.py chemin/vers/un-export.json   (captures dans un dossier temporaire)
# Parcours navigateur : minuteur de poses + question à Claude (capacité simulée).
import sys, json, asyncio, pathlib, tempfile
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = tempfile.mkdtemp(prefix='fdd-shots-') + '/'
SAVE = sys.argv[1]
STUB = """
window.__sent = []; window.__vib = 0; window.__fail = null;
navigator.vibrate = () => { window.__vib++; return true; };
const fake = async (msgs, opts) => {
  window.__sent.push(JSON.parse(JSON.stringify(msgs)));
  if(window.__fail){ const c = window.__fail; window.__fail = null; throw { code: c, message: c }; }
  const full = "Arrête-toi à la courbe : une seule ligne du crâne au pied porteur.\\n- Si tu hésites, retrace à côté.\\n- Pas de tête, pas de membres.";
  let acc = '';
  for(const w of full.split(' ')){ acc += (acc ? ' ' : '') + w; opts.onText && opts.onText({ text: acc, delta: w }); await new Promise(r => setTimeout(r, 5)); }
  return { text: full, truncated: false };
};
window.claude = { use: async n => n === 'sample' ? fake : null };
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script(STUB)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append('PAGEERR ' + str(e)))
        pg.on('console', lambda m: errs.append('CONSOLE ' + m.text) if m.type == 'error' and 'fonts' not in m.text and 'ERR_' not in m.text else None)
        await pg.clock.install(time='2026-12-13T10:00:00')
        await pg.goto((ROOT / 'index.html').as_uri()); await pg.wait_for_timeout(100)
        await pg.click('[data-act=import-open]'); await pg.fill('#impText', open(SAVE).read()); await pg.click('[data-act=import-do]')
        ev = lambda js: pg.evaluate(js)
        print('import', await ev('__fdd.D.totals.sessions'))
        # Carte : bouton question présent dans le détail
        await pg.click('[data-act=tab][data-tab=map]'); await pg.click('.node[data-id="1-1"]')
        assert await pg.locator('#detail [data-act=ask]').count() == 1, 'bouton question absent'
        await pg.click('#detail [data-act=start-item]')
        print('poses par défaut 1-1 :', await ev('__fdd.S.poseSec'))
        await pg.screenshot(path=OUT + '1-brief.png', full_page=True)
        await pg.click('[data-act=s-go]')
        if await ev('__fdd.S.stage') == 'warm': await pg.click('[data-act=s-skip]')
        await pg.clock.fast_forward(3500); await pg.wait_for_timeout(50)
        assert await ev('__fdd.S.stage') == 'run'
        await pg.clock.fast_forward(61000); await pg.wait_for_timeout(50)
        print('après 61 s : pose', await ev('__fdd.S.poseN'), '· vibrations', await ev('__vib'), '· affiché', await pg.text_content('#poseN'), await pg.text_content('#poseClock'))
        await pg.clock.fast_forward(180000); await pg.wait_for_timeout(50)
        print('après 4 min 01 : pose', await ev('__fdd.S.poseN'))
        await pg.screenshot(path=OUT + '2-run.png')
        await pg.click('[data-act=s-pause]'); await pg.clock.fast_forward(150000); await pg.wait_for_timeout(50)
        print('pause 2 min 30 : pose', await ev('__fdd.S.poseN'))
        await pg.click('[data-act=s-resume]'); await pg.click('[data-act=s-nextpose]')
        print('pose suivante :', await ev('__fdd.S.poseN'), '· reste', await pg.text_content('#poseClock'))
        # question pendant la séance
        await pg.click('.over [data-act=ask]'); await pg.click('[data-act=ask-suggest] >> nth=1'); await pg.click('[data-act=ask-send]')
        await pg.clock.run_for(1000); await pg.wait_for_timeout(100)
        first = await ev('__sent[0]')
        c0 = first[0]['content']
        print('envoyé : 1 message ;', all(k in c0 for k in ["C'est fini quand", 'Minuteur de poses : 1 min', 'Consigne de cette séance', 'Je m\'arrête']), '· longueur', len(c0))
        await pg.fill('#askText', 'Et si la pose est assise ?'); await pg.click('[data-act=ask-send]'); await pg.clock.run_for(1000); await pg.wait_for_timeout(100)
        second = await ev('__sent[1]')
        print('relance : rôles', [m['role'] for m in second], '· contexte seulement au 1er :', ('--- Exercice ---' in second[0]['content']) and ('--- Exercice ---' not in second[2]['content']))
        await pg.screenshot(path=OUT + '3-question.png')
        await pg.click('[data-act=ask-close]')
        print('séance toujours en cours :', await ev('__fdd.S.stage'))
        await pg.click('[data-act=s-finish]'); await pg.screenshot(path=OUT + '4-feedback.png', full_page=True)
        await pg.click('.opt >> nth=1'); await pg.click('[data-act=s-save]'); await pg.click('[data-act=s-end]')
        last = await ev('JSON.stringify(__fdd.D.live[__fdd.D.live.length-1])'); print('séance enregistrée', last)
        print('séances', await ev('__fdd.D.totals.sessions'), '· questions gardées', await ev('(__fdd.D.qa["1-1"]||[]).length'))
        await pg.click('[data-act=tab][data-tab=map]'); await pg.click('.node[data-id="1-1"]'); await pg.click('#detail details summary >> text=questions posées'); await pg.wait_for_timeout(200)
        await pg.locator('#detail').screenshot(path=OUT + '5-carte.png')
        # erreur limitée
        await ev("window.__fail = 'rate_limited'"); await pg.click('#detail [data-act=ask]'); await pg.fill('#askText', 'test'); await pg.click('[data-act=ask-send]'); await pg.clock.run_for(300); await pg.wait_for_timeout(50)
        print('erreur affichée :', await pg.locator('.ask-a.err').count(), (await pg.text_content('.ask-a.err'))[:40])
        await pg.click('[data-act=ask-close]')
        await pg.click('[data-act=tab][data-tab=stats]'); print('journal :', (await pg.text_content('.journal li .meta'))[:80])
        # micro : 30 s par défaut si la consigne parle de 30 s, choix mémorisé par exercice
        await pg.click('[data-act=tab][data-tab=home]'); await pg.click('[data-act=start-pick]'); await pg.click('[data-act=s-pose][data-v="120"]'); await pg.click('[data-act=s-close]')
        await pg.reload(); await pg.wait_for_timeout(100)
        print('rechargé : séances', await ev('__fdd.D.totals.sessions'), '· questions', await ev('(__fdd.D.qa["1-1"]||[]).length'), '· réglages poses', await ev('JSON.stringify(__fdd.store.local.poses)'))
        print('largeur', await ev('document.documentElement.scrollWidth'))
        print('ERRS', errs)
        await b.close()
asyncio.run(main())
