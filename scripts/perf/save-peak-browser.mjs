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

// O1e (full cycle): --post-ms N keeps sampling for N ms after the write is confirmed, WITHOUT forcing a GC, and records what the page does in that time. The window is a FIXED
// length, not the end of React's render (that cannot be told from outside without touching src/): it is declared as a window, never as an exact render measurement.
// Passive probes injected into the page (they change nothing of the product): long tasks of the main thread (`PerformanceObserver`) and the number of `beforeunload` listeners
// the app has registered (the app registers one while it has unsaved work and removes it when the written bytes are adopted and nothing else is pending).
const postMs = Number(option('--post-ms', '0'))
// ATTRIBUTION EXPERIMENT (never used for the benchmark numbers): --gc-at-commit forces a garbage collection in the page at the very instant close() runs, before the app adopts
// the bytes and re-reads them. What the post-close phase peaks at afterwards is then what adoption + the readers allocate on top of what is really alive, without the
// compose phase's garbage. It changes timings (the collection takes time): compare memory only, and only against a run without it.
const gcAtCommit = args.includes('--gc-at-commit')
// E4 measurement: --seed N replaces crypto.getRandomValues in the page with a seeded generator, so two versions of the app write the SAME bytes (GlobalIds included) and their SHA-256
// can be compared; every TextDecoder.decode of more than 1 MiB is logged with its time (the readers' decodings of the whole file, and the writers' ones).
const seed = args.includes('--seed') ? Number(option('--seed', '1')) : null
const installProbes = ([gcAtCommit, seed]) => {
  window.__dec = []
  const decode = TextDecoder.prototype.decode
  TextDecoder.prototype.decode = function (input, options) {
    if (input && input.byteLength > 1048576) window.__dec.push([Date.now(), input.byteLength])
    return decode.call(this, input, options)
  }
  if (seed !== null) {
    let a = seed >>> 0
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    crypto.getRandomValues = array => {
      for (let i = 0; i < array.length; i++) array[i] = Math.floor(next() * 256)
      return array
    }
  }
  // The fake disk logs 'committed' when close() runs; timestamp it IN THE PAGE: Playwright only notices it once the main thread is free again, which is later whenever the app
  // keeps the main thread busy right after the write (adoption, readers), and would mix that work into the «write» phase
  window.__logT = []
  const log = window.__log
  const pushed = log.push.bind(log)
  log.push = (...lines) => {
    for (const line of lines) window.__logT.push([Date.now(), line])
    const result = pushed(...lines)
    if (gcAtCommit && lines.includes('committed') && typeof window.gc === 'function') window.gc()
    return result
  }
  window.__long = []
  try {
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) window.__long.push([performance.timeOrigin + entry.startTime, entry.duration])
    }).observe({ entryTypes: ['longtask'] })
  } catch {
    // longtask not supported: the report says so
  }
  window.__bu = 0
  window.__buLog = []
  const add = window.addEventListener.bind(window)
  const remove = window.removeEventListener.bind(window)
  const registered = new Set()
  window.addEventListener = (type, listener, options) => {
    if (type === 'beforeunload' && !registered.has(listener)) {
      registered.add(listener)
      window.__bu = registered.size
      window.__buLog.push([Date.now(), window.__bu])
    }
    return add(type, listener, options)
  }
  window.removeEventListener = (type, listener, options) => {
    if (type === 'beforeunload' && registered.delete(listener)) {
      window.__bu = registered.size
      window.__buLog.push([Date.now(), window.__bu])
    }
    return remove(type, listener, options)
  }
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
if (postMs > 0) await context.addInitScript(installProbes, [gcAtCommit, seed])
const page = await context.newPage()
const errors = []
let navigations = 0
let crashes = 0
page.on('framenavigated', frame => {
  if (frame === page.mainFrame()) navigations++
})
page.on('crash', () => crashes++)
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
    const buBefore = postMs > 0 ? await page.evaluate(() => window.__bu) : 0
    const navigationsBefore = navigations
    const from = Date.now()
    await saveButton.click()
    await page.waitForFunction(count => window.__log.filter(line => line === 'committed').length > count, before, { timeout: 600000 })
    const to = Date.now()
    let commitAt = to
    if (postMs > 0) {
      commitAt = await page.evaluate(count => window.__logT.filter(([, line]) => line === 'committed')[count]?.[0] ?? null, before)
      if (commitAt === null) throw new Error('no commit timestamp in the page')
      await sleep(Math.max(0, commitAt + postMs - Date.now()))
    } else await sleep(200)
    const during = window_(from - 20, to + 200)
    const peak = Math.max(...during, rssStart)
    const heapEnd = await jsHeapMiB()
    // Full cycle: three phases of the SAME run (never summed from different runs): click → confirmation, confirmation → +postMs (no GC), and both together
    let cycle
    if (postMs > 0) {
      const writePhase = window_(from - 20, commitAt)
      const postPhase = window_(commitAt, commitAt + postMs)
      const writePeak = Math.max(...writePhase, rssStart)
      const postPeak = postPhase.length > 0 ? Math.max(...postPhase) : rssStart
      const probes = await page.evaluate(([start, end]) => ({ long: (window.__long ?? []).filter(([at, dur]) => at + dur >= start && at <= end), bu: window.__bu, buLog: (window.__buLog ?? []).filter(([at]) => at >= start), notices: document.querySelectorAll('[data-testid="save-notice"]').length }), [from, commitAt + postMs])
      const decodes = await page.evaluate(([start, end]) => (window.__dec ?? []).filter(([at]) => at >= start && at <= end).map(([at, bytes]) => [at, bytes]), [from, commitAt + postMs])
      const latency = await page.evaluate(async () => {
        const t = performance.now()
        await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
        return performance.now() - t
      })
      const lastLong = probes.long.length > 0 ? Math.max(...probes.long.map(([at, dur]) => at + dur)) : null
      const adoptedAt = probes.buLog.find(([, count]) => count === 0)?.[0] ?? null
      cycle = {
        postWindowMs: postMs,
        windowKind: 'fixed window after the confirmation instant taken IN THE PAGE (close() of the fake disk); not the end of the React render',
        msClickToCommitInPage: commitAt - from,
        msCommitToPlaywrightNoticed: to - commitAt,
        writePhasePeakRssMiB: round(writePeak),
        writePhasePeakExtraMiB: round(writePeak - rssStart),
        postPhasePeakRssMiB: round(postPeak),
        postPhasePeakExtraOverStartMiB: round(postPeak - rssStart),
        jointPeakRssMiB: round(Math.max(writePeak, postPeak)),
        jointPeakExtraMiB: round(Math.max(writePeak, postPeak) - rssStart),
        postPeakAbovePhaseOfWrite: postPeak > writePeak,
        rssAtEndOfWindowMiB: round(rssNow()),
        postSamples: postPhase.length,
        msClickToConfirmation: commitAt - from,
        msClickToLastLongTask: lastLong === null ? null : Math.round(lastLong - from),
        msCommitToLastLongTaskEnd: lastLong === null ? null : Math.round(lastLong - commitAt),
        // A long task that was already running when close() ran counts for the part after it: the app finishes its save (adoption, re-reading) in the same task
        longTasksAfterConfirmation: probes.long.filter(([at, dur]) => at + dur > commitAt).length,
        longTaskBusyMsAfterConfirmation: Math.round(probes.long.filter(([at, dur]) => at + dur > commitAt).reduce((sum, [at, dur]) => sum + (at + dur - Math.max(at, commitAt)), 0)),
        longestTaskAfterConfirmationMs: Math.round(Math.max(0, ...probes.long.filter(([at, dur]) => at + dur > commitAt).map(([at, dur]) => at + dur - Math.max(at, commitAt)))),
        msClickToBytesAdopted: adoptedAt === null ? null : adoptedAt - from,
        msCommitToBytesAdopted: adoptedAt === null ? null : adoptedAt - commitAt,
        beforeunloadListenersBefore: buBefore,
        beforeunloadListenersAfter: probes.bu,
        bigDecodesFromClickToEndOfWindow: decodes.length,
        bigDecodesBeforeClose: decodes.filter(([at]) => at <= commitAt).length,
        bigDecodesAfterClose: decodes.filter(([at]) => at > commitAt).length,
        saveNotices: probes.notices,
        animationFrameLatencyAfterMs: Math.round(latency),
        saveButtonEnabled: await saveButton.isEnabled(),
        navigationsDuringSave: navigations - navigationsBefore,
      }
    }
    const written = await page.evaluate(() => [...window.__files.values()].map(entry => entry.blob.size).reduce((a, b) => Math.max(a, b), 0))
    // SHA-256 of the bytes the fake disk holds after this save (taken AFTER the measured window)
    const writtenSha = seed === null ? null : await page.evaluate(async () => {
      const entry = [...window.__files.values()].sort((x, y) => y.lastModified - x.lastModified)[0]
      const digest = await crypto.subtle.digest('SHA-256', await entry.blob.arrayBuffer())
      return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
    })
    await settle()
    report.push({
      ...(cycle ? { cycle } : {}),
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
      writtenSha256: writtenSha,
      retainedAfterGc: { rssMiB: round(rssNow()), rssExtraOverBaselineMiB: round(rssNow() - baseline.rssMiB), jsHeapMiB: round(await jsHeapMiB()), jsHeapExtraMiB: round((await jsHeapMiB()) - baseline.jsHeapMiB) },
    })
    console.error(`${label} ${mb} MiB save ${i + 1}: ${to - from} ms, peak +${round(peak - rssStart)} MiB (start ${round(rssStart)})`)
  }
  sampler.kill()
  await execKill(sampler.pid)
  const pidAtEnd = (await browserCdp.send('SystemInfo.getProcessInfo')).processInfo.filter(item => item.type === 'renderer').sort((a, b) => b.cpuTime - a.cpuTime)[0]?.id
  const result = { label, scenario, gcAtCommit, seed, url, browser: `Chromium ${version}`, headless: true, requestedMiB: mb, openedMiB: round(openedBytes / MiB, 1), openMs, baseline, rendererPid: pid, rendererPidAtEnd: pidAtEnd, navigations, crashes, longTaskApi: postMs > 0 ? await page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes('longtask')) : null, samplerSamples: samples.length, errors, saves: report }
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
