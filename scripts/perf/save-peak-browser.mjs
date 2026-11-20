// P1-04f-1b — D37 in the BROWSER: memory and time of each save in Chromium (Playwright), the code before the correction (`main`) against the correction, over a generated IFC.
//
//   node scripts/perf/save-peak-browser.mjs --url http://localhost:5174 --label fixed --mb 50 --saves 5 --out <file.json> [--free-ram-fraction 0.4]
//
// What it measures, per save: the working set (RSS) of the RENDERER process of the page, sampled every ~30 ms by an operating-system sampler outside the browser (so the page cannot
// hide a peak, and a busy main thread does not stop it), the peak and the extra over the value when the save began, the duration (click → the write is committed), and the JS heap
// (CDP Performance.getMetrics). After every save: two forced GCs (the browser is started with --js-flags=--expose-gc) and the retained renderer RSS and JS heap.
// The «disk» is an in-memory fake whose files are Blobs (not arrays), so the page does not keep a second copy of the file in its own heap. The IFC is opened through the home screen's
// file input (no handle: the first save goes through the fake save picker and the later ones write in place). Production builds of both trees are served (vite preview).
// Safety: a size whose estimated peak (25x the size) exceeds --free-ram-fraction of the free RAM is skipped; a watchdog kills the browser if the free RAM drops under 2.5 GiB.

import { spawn } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright'
import { eventually, message } from '../e2e/lib.mjs'
import { bigIfc } from '../e2e/fixtures/make.mjs'
import { applyScenario } from './o1-scenarios.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5174')
const label = option('--label', 'fixed')
const mb = Number(option('--mb', '10'))
const saves = Number(option('--saves', '5'))
const out = option('--out', null)
const fraction = Number(option('--free-ram-fraction', '0.4'))
const lang = 'en'
const MiB = 1024 * 1024
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const round = (value, digits = 0) => +value.toFixed(digits)

if (mb * 25 * MiB > os.freemem() * fraction) {
  const note = { label, requestedMiB: mb, skipped: true, reason: `estimated peak ${mb * 25} MiB > ${fraction * 100}% of the free RAM ${Math.round(os.freemem() / MiB)} MiB` }
  console.log(JSON.stringify(note))
  if (out) await writeFile(out, `${JSON.stringify(note, null, 2)}\n`)
  process.exit(0)
}

const installFakes = () => {
  window.__files = new Map() // name -> { blob, lastModified }
  window.__log = []
  const make = name => {
    const handle = {
      kind: 'file',
      name,
      isSameEntry: async other => other?.__name === name,
      __name: name,
      getFile: async () => {
        const entry = window.__files.get(name)
        return new File(entry ? [entry.blob] : [], name, { lastModified: entry ? entry.lastModified : 0 })
      },
      createWritable: async () => {
        const chunks = []
        return {
          write: async data => void chunks.push(data),
          abort: async () => window.__log.push('abort'),
          close: async () => {
            window.__files.set(name, { blob: new Blob(chunks), lastModified: Date.now() })
            chunks.length = 0
            window.__log.push('committed')
          },
        }
      },
    }
    return handle
  }
  window.showSaveFilePicker = async options => {
    const name = options?.suggestedName ?? 'saved.ifc'
    if (!window.__files.has(name)) window.__files.set(name, { blob: new Blob([]), lastModified: Date.now() })
    return make(name)
  }
  // canUsePickers() needs BOTH pickers to exist (otherwise the app downloads); the home screen never calls this one
  window.showOpenFilePicker = async () => [make('opened.ifc')]
}

const file = join(os.tmpdir(), `unifc-peak-browser-${process.pid}-${mb}.ifc`)
await bigIfc(file, mb, 200)
// O1: --scenario plain|existing-regular|existing-shared (see o1-scenarios.mjs; 'semicolon' needs the setup panel and is Node-only): the file the page opens
const scenario = option('--scenario', 'plain')
if (scenario !== 'plain') await (await import('node:fs/promises')).writeFile(file, applyScenario(new Uint8Array(await (await import('node:fs/promises')).readFile(file)), scenario))
const openedBytes = (await import('node:fs')).statSync(file).size

const browser = await chromium.launch({ args: [...(process.env.PEAK_GL_ARGS ? process.env.PEAK_GL_ARGS.split(' ') : ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']), '--js-flags=--expose-gc', '--enable-precise-memory-info'] })
const version = browser.version()
const context = await browser.newContext({ viewport: { width: 1400, height: 850 }, acceptDownloads: true })
await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)
await context.addInitScript(installFakes)
const page = await context.newPage()
const errors = []
page.on('pageerror', error => errors.push(String(error).slice(0, 200)))
if (process.env.PEAK_DEBUG) page.on('console', item => console.error(`[page ${item.type()}] ${item.text().slice(0, 300)}`))
page.on('crash', () => console.error('[page CRASHED]'))
const cdp = await context.newCDPSession(page)
await cdp.send('Performance.enable')
const jsHeapMiB = async () => ((await cdp.send('Performance.getMetrics')).metrics.find(metric => metric.name === 'JSHeapUsedSize')?.value ?? 0) / MiB
const browserCdp = await browser.newBrowserCDPSession()

// ---- watchdog on the free RAM --------------------------------------------------------------------------------------------------------------------------
let killed = false
const watchdog = setInterval(async () => {
  if (os.freemem() < 2.5 * 1024 * MiB && !killed) {
    killed = true
    console.error('WATCHDOG: free RAM under 2.5 GiB, closing the browser')
    await browser.close().catch(() => {})
  }
}, 250)

try {
  await page.goto(url)
  const t0 = Date.now()
  await page.locator('input[type=file][accept=".ifc"]').setInputFiles(file)
  const saveButton = page.getByRole('button', { name: message(lang, 'downloadIfc') })
  await saveButton.waitFor({ timeout: 600000 })
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'the loading notice goes away', 600000)
  const openMs = Date.now() - t0
  console.error('step: opened')
  await sleep(1500)

  // The renderer of the page: the renderer process with the most CPU time (the app and the file are all there)
  const info = (await browserCdp.send('SystemInfo.getProcessInfo')).processInfo
  const renderers = info.filter(item => item.type === 'renderer').sort((a, b) => b.cpuTime - a.cpuTime)
  const pid = renderers[0].id

  // Operating-system sampler: one line per sample «epoch-ms working-set-bytes»
  const samples = []
  const sampler = spawn('powershell.exe', ['-NoProfile', '-Command', `$p=[System.Diagnostics.Process]::GetProcessById(${pid}); while($true){ try { $p.Refresh(); '{0} {1}' -f [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(), $p.WorkingSet64 } catch {}; Start-Sleep -Milliseconds 20 }`])
  let carry = ''
  sampler.stdout.on('data', chunk => {
    const lines = (carry + chunk).split(/\r?\n/)
    carry = lines.pop()
    for (const line of lines) {
      const [ms, bytes] = line.trim().split(' ').map(Number)
      if (Number.isFinite(ms) && Number.isFinite(bytes)) samples.push([ms, bytes / MiB])
    }
  })
  await sleep(1500)
  const rssNow = () => samples.at(-1)?.[1] ?? 0
  const window_ = (from, to) => samples.filter(([ms]) => ms >= from && ms <= to).map(([, value]) => value)
  const settle = async () => {
    await page.evaluate(async () => {
      window.gc()
      await new Promise(resolve => setTimeout(resolve, 300))
      window.gc()
    })
    await sleep(700)
  }
  await settle()
  const baseline = { rssMiB: round(rssNow()), jsHeapMiB: round(await jsHeapMiB()) }

  // ---- the edits (same UI paths as the successive-saves E2E) ----
  const openSection = async key => {
    const title = message(lang, key)
    if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
    await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
    await page.locator('.ps-body:not([hidden])').first().waitFor()
  }
  const edit = async i => {
    if (i % 3 === 0) {
      await openSection('settings.title')
      if ((await page.getByTestId('unit-length').count()) === 0 || !(await page.getByTestId('unit-length').isVisible())) await page.getByTestId('settings-units-head').click()
      await page.getByTestId('unit-length').selectOption(i % 2 === 0 ? 'cm' : 'm')
      await page.getByTestId('unit-area').selectOption(i % 2 === 0 ? 'ft2' : 'm2')
    } else if (i % 3 === 1) {
      await openSection('structure.title')
      await page.getByTestId('structure-tab-catalog').click()
      await page.getByTestId('structure-catalog-tree-box-470').click()
    } else {
      await openSection('settings.title')
      if (!(await page.getByTestId('settings-views-config-400').isVisible().catch(() => false))) await page.getByTestId('settings-views-head').click()
      await page.getByTestId('settings-views-config-400').click()
      await page.getByTestId('view-scale').locator('button').nth(1 + (i % 2)).click()
      await page.getByTestId('view-apply').click()
    }
  }

  const report = []
  for (let i = 0; i < saves; i++) {
    console.error('step: edit', i)
    await edit(i)
    console.error('step: settle')
    await settle()
    console.error('step: click')
    const rssStart = rssNow()
    const heapStart = await jsHeapMiB()
    const before = await page.evaluate(() => window.__log.filter(line => line === 'committed').length)
    const from = Date.now()
    await saveButton.click()
    await page.waitForFunction(count => window.__log.filter(line => line === 'committed').length > count, before, { timeout: 600000 })
    const to = Date.now()
    await sleep(200)
    const during = window_(from - 20, to + 200)
    const peak = Math.max(...during, rssStart)
    const heapEnd = await jsHeapMiB()
    const written = await page.evaluate(() => [...window.__files.values()].map(entry => entry.blob.size).reduce((a, b) => Math.max(a, b), 0))
    await settle()
    report.push({
      save: i + 1,
      msClickToCommit: to - from,
      samplesInWindow: during.length,
      rssStartMiB: round(rssStart),
      peakRssMiB: round(peak),
      peakExtraOverStartMiB: round(peak - rssStart),
      peakExtraInFileSizes: round((peak - rssStart) / (openedBytes / MiB), 2),
      jsHeapStartMiB: round(heapStart),
      jsHeapAtEndMiB: round(heapEnd),
      writtenMiB: round(written / MiB, 1),
      retainedAfterGc: { rssMiB: round(rssNow()), rssExtraOverBaselineMiB: round(rssNow() - baseline.rssMiB), jsHeapMiB: round(await jsHeapMiB()), jsHeapExtraMiB: round((await jsHeapMiB()) - baseline.jsHeapMiB) },
    })
    console.error(`${label} ${mb} MiB save ${i + 1}: ${to - from} ms, peak +${round(peak - rssStart)} MiB (start ${round(rssStart)})`)
  }
  sampler.kill()
  await execKill(sampler.pid)
  const result = { label, scenario, url, browser: `Chromium ${version}`, headless: true, requestedMiB: mb, openedMiB: round(openedBytes / MiB, 1), openMs, baseline, rendererPid: pid, samplerSamples: samples.length, errors, saves: report }
  if (out) {
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, `${JSON.stringify(result, null, 2)}\n`)
  }
  console.log(JSON.stringify(result))
} finally {
  clearInterval(watchdog)
  await rm(file, { force: true })
  await browser.close().catch(() => {})
}

function execKill(pid) {
  return new Promise(resolve => spawn('taskkill', ['/PID', String(pid), '/T', '/F']).on('close', resolve))
}
