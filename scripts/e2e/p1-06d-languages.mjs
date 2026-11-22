// P1-06d — the packages section in DE, EN and ES in a real browser (appended by p1-06d-packages.mjs): the same four states in each language, texts taken from the locale files, no
// placeholder left unfilled, no raw key on screen, and a screenshot of each (evidence). The wording rules themselves are tested in `packagesView.test.ts`; this is what reaches the screen.

import { join } from 'node:path'
import { experimentalText } from '../../src/projectFolder/experimental/locales/index.ts'
import { ok, same, makeEnv } from './p1-06d-lib.mjs'
import { historyOf, partialPackage } from './p1-06d-build.mjs'

const projectIdOf = ifc => /IFCPROJECT\('([^']+)'/.exec(ifc.toString('latin1'))?.[1]

export function scenarios(E, { scenario, noConsoleErrors, screenshotDir }) {
  scenario('L01', 'U-02', 'DE, EN and ES in the real page: four states (versions ready, inspected package, partial recovery, damaged package) with the locale\'s own texts, no unfilled placeholder, no raw key; screenshots kept', async () => {
    const seen = []
    const titles = new Map()
    for (const lang of ['de', 'en', 'es']) {
      const L = makeEnv({ url: E.env.url, lang })
      L.env.browser = E.env.browser
      const t = (key, values) => experimentalText(lang, key, values)
      const app = await L.ready({ name: `P1-06d ${lang}` })
      const ifcs = []
      for (const value of ['P1', 'P2', 'P3']) {
        await L.setField(app.page, value)
        ifcs.push(await L.downloadIfc(app.page))
      }
      await app.page.setViewportSize({ width: 1100, height: 3200 })
      const projectId = projectIdOf(ifcs[0])
      const history = await historyOf(ifcs, projectId)
      const { versionsPackage } = await import('./p1-06d-build.mjs')
      const normal = await versionsPackage(history.fs, projectId)
      const partial = await partialPackage(ifcs, projectId)
      await L.openSection(app.page, 'export.title')
      await L.emptyFolder(app.page, `l01${lang}`)
      await L.pick(app.page, `l01${lang}`)
      await app.c.click('choose')
      await app.c.waitPhase('connected', `${lang}: folder linked`)
      const check = async (state, mustContain) => {
        const text = await app.pk.text()
        ok(!/\{[a-zA-Z]+\}/.test(text), `${lang}/${state}: an unfilled placeholder is on screen`)
        ok(!/\bpackages\.[a-z]+\.[a-zA-Z.]+\b/.test(text), `${lang}/${state}: a raw key is on screen`)
        for (const key of mustContain) ok(text.includes(t(key)), `${lang}/${state}: the text of ${key} is not on screen`)
        if (screenshotDir) await app.pk.root.screenshot({ path: join(screenshotDir, `${lang}-${state}.png`) })
        seen.push(`${lang}/${state}`)
      }
      titles.set(lang, t('packages.title'))
      await check('initial', ['packages.title', 'packages.note.experimental', 'packages.versions.heading', 'packages.export.heading', 'packages.import.heading'])
      // an inspected normal package
      await app.pk.pickPackage(normal.bytes, normal.fileNameSuffix)
      await check('inspected', ['packages.import.button'])
      // a partial recovery: read only
      await app.pk.pickPackage(partial.bytes, partial.fileNameSuffix)
      await check('partial', ['packages.partial.readOnly'])
      same((await app.pk.actions()).includes('import'), false, `${lang}: no import for a partial recovery`)
      // a damaged package
      const broken = Buffer.from(normal.bytes)
      broken[Math.floor(broken.length / 2)] ^= 1
      await app.pk.pickPackage(broken, 'x.zip')
      await check('damaged', [])
      ok((await app.pk.root.locator('[role=alert]').count()) > 0, `${lang}: the refusal is an alert`)
      noConsoleErrors(app)
      await app.context.close()
    }
    same(new Set(titles.values()).size, 3, 'the three languages show three different titles (the page is not showing one language three times)')
    return `${seen.length} language/state views checked: ${seen.join(', ')}`
  })
}
