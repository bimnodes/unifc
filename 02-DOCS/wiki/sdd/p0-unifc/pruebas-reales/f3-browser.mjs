// P0-F3 — comportamiento de File System Access / OPFS / IndexedDB en los motores disponibles (Playwright).
// Uso: node f3-browser.mjs > ../evidencia/f3-navegadores.json
// Límite honesto: los diálogos NATIVOS (showDirectoryPicker/showSaveFilePicker) exigen un gesto y un clic humano en
// el selector del sistema; no se automatizan. Aquí se prueba lo que sí es verificable sin humano: detección de
// capacidades, semántica de escritura de FileSystemWritableFileStream (OPFS, mismo contrato que un handle de carpeta),
// escritura interrumpida, persistencia de handles en IndexedDB y aislamiento por origen.
import http from 'node:http'
import { chromium, firefox, webkit } from 'playwright'

const serve = () =>
  new Promise(resolve => {
    const s = http.createServer((_q, r) => (r.setHeader('content-type', 'text/html'), r.end('<!doctype html><title>p0</title><body>p0</body>')))
    s.listen(0, '127.0.0.1', () => resolve({ s, port: s.address().port }))
  })

const engines = [
  ['chromium', () => chromium.launch()],
  ['msedge', () => chromium.launch({ channel: 'msedge' })],
  ['firefox', () => firefox.launch()],
  ['webkit', () => webkit.launch()],
]

// Todo lo que corre dentro de la página
const inPage = async () => {
  const out = {}
  const t = async (name, fn) => {
    try {
      out[name] = await fn()
    } catch (e) {
      out[name] = `ERROR ${e?.name}: ${String(e?.message).slice(0, 120)}`
    }
  }
  out.capabilities = {
    isSecureContext: window.isSecureContext,
    showDirectoryPicker: typeof window.showDirectoryPicker === 'function',
    showOpenFilePicker: typeof window.showOpenFilePicker === 'function',
    showSaveFilePicker: typeof window.showSaveFilePicker === 'function',
    opfs: typeof navigator.storage?.getDirectory === 'function',
    indexedDB: typeof indexedDB !== 'undefined',
    storagePersist: typeof navigator.storage?.persist === 'function',
    webkitGetAsEntry: typeof DataTransferItem !== 'undefined' && 'webkitGetAsEntry' in DataTransferItem.prototype,
  }
  await t('pickerWithoutUserGesture', async () => {
    if (!window.showDirectoryPicker) return 'n/a (API ausente)'
    try {
      await window.showDirectoryPicker()
      return 'abrió selector (inesperado)'
    } catch (e) {
      return `${e.name}`
    }
  })
  if (!out.capabilities.opfs) return out
  const root = await navigator.storage.getDirectory()
  const dir = await root.getDirectoryHandle('p0-' + Math.random().toString(36).slice(2), { create: true })
  const read = async name => (await (await dir.getFileHandle(name)).getFile()).text()
  const write = async (name, text) => {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable()
    await w.write(text)
    await w.close()
  }
  await write('a.ifc', 'v1')

  await t('abortKeepsPrevious', async () => {
    const w = await (await dir.getFileHandle('a.ifc')).createWritable()
    await w.write('PARTIAL-v2')
    await w.abort()
    return (await read('a.ifc')) === 'v1' ? 'OK: abort() deja v1 intacto' : 'FALLO: ' + (await read('a.ifc'))
  })
  await t('unclosedWritableNotVisible', async () => {
    const w = await (await dir.getFileHandle('a.ifc')).createWritable()
    await w.write('UNCLOSED-v2')
    const seen = await read('a.ifc')
    window.__leak = w // no se cierra: simula corte antes de close()
    return seen === 'v1' ? 'OK: sin close() el contenido anterior sigue siendo el visible' : 'FALLO: ' + seen
  })
  await t('keepExistingData', async () => {
    const w = await (await dir.getFileHandle('a.ifc')).createWritable({ keepExistingData: true })
    await w.write({ type: 'write', position: 0, data: 'X' })
    await w.close()
    const v = await read('a.ifc')
    await write('a.ifc', 'v1')
    return v
  })
  await t('multiFileNotAtomic', async () => {
    // Dos archivos de un mismo "guardado": se escribe el primero y se corta antes del segundo
    await write('proyecto.ifc', 'IFC-v1')
    await write('historial.unifc', 'LOG-v1')
    await write('proyecto.ifc', 'IFC-v2') // corte aquí: historial.unifc no llega a escribirse
    return { proyecto: await read('proyecto.ifc'), historial: await read('historial.unifc'), consistente: false, nota: 'el motor no ofrece atomicidad multiarchivo: hace falta manifiesto/commit' }
  })
  await t('renameMove', async () => {
    const h = await dir.getFileHandle('proyecto.ifc')
    if (typeof h.move !== 'function') return 'FileSystemHandle.move() ausente'
    await h.move('proyecto-renombrado.ifc')
    return (await read('proyecto-renombrado.ifc')) === 'IFC-v2' ? 'OK move() renombra' : 'FALLO'
  })
  await t('quota', async () => {
    const e = await navigator.storage.estimate()
    return { quotaMB: Math.round((e.quota ?? 0) / 1048576), usageKB: Math.round((e.usage ?? 0) / 1024) }
  })
  await t('persistGranted', async () => (await navigator.storage.persisted?.()) ?? 'n/a')
  // Persistencia de handle en IndexedDB (lo que hace planStore.ts con los handles de archivo)
  await t('handleInIndexedDB', async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('p0-handles', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('h')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    const fh = await dir.getFileHandle('a.ifc')
    await new Promise((res, rej) => {
      const tx = db.transaction('h', 'readwrite')
      tx.objectStore('h').put(fh, 'a')
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    db.close()
    sessionStorage.setItem('p0dir', dir.name)
    return 'handle guardado'
  })
  return out
}

// Tras recargar: ¿el handle sigue ahí y qué permiso dice tener?
const afterReload = async () => {
  const r = {}
  try {
    const db = await new Promise((res, rej) => {
      const q = indexedDB.open('p0-handles', 1)
      q.onsuccess = () => res(q.result)
      q.onerror = () => rej(q.error)
    })
    const fh = await new Promise((res, rej) => {
      const g = db.transaction('h').objectStore('h').get('a')
      g.onsuccess = () => res(g.result)
      g.onerror = () => rej(g.error)
    })
    r.handleRecovered = !!fh
    if (fh) {
      r.queryPermission = fh.queryPermission ? await fh.queryPermission({ mode: 'readwrite' }) : 'queryPermission ausente'
      r.readable = (await (await fh.getFile()).text()).slice(0, 12)
    }
  } catch (e) {
    r.error = `${e.name}: ${e.message}`.slice(0, 120)
  }
  // el writable sin cerrar del documento anterior ya no existe: el archivo conserva lo último confirmado
  return r
}

const A = await serve()
const B = await serve()
const result = { generated: new Date().toISOString().slice(0, 10), engines: {} }

for (const [name, launch] of engines) {
  const entry = {}
  result.engines[name] = entry
  let browser
  try {
    browser = await launch()
  } catch (e) {
    entry.status = 'BLOCKED: no se pudo lanzar (' + String(e.message).split('\n')[0].slice(0, 100) + ')'
    continue
  }
  try {
    entry.version = browser.version()
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await page.goto(`http://127.0.0.1:${A.port}/`)
    try {
      entry.run = await page.evaluate(inPage)
    } catch (e) {
      // p.ej. Playwright WebKit en Windows: navigator.storage.getDirectory() falla ("unknown transient reason")
      entry.run = { capabilities: await page.evaluate(() => ({ isSecureContext, showDirectoryPicker: typeof window.showDirectoryPicker === 'function', showSaveFilePicker: typeof window.showSaveFilePicker === 'function', opfsApiPresent: typeof navigator.storage?.getDirectory === 'function', indexedDB: typeof indexedDB !== 'undefined' })), opfsRun: 'BLOCKED: ' + String(e.message).split('\n')[0].slice(0, 140) }
    }
    await page.reload() // "cierre/reapertura" de la pestaña
    entry.afterReload = await page.evaluate(afterReload)
    // Otro origen (otro puerto): sin acceso al handle ni a la carpeta
    const other = await ctx.newPage()
    await other.goto(`http://127.0.0.1:${B.port}/`)
    entry.otherOrigin = await other.evaluate(afterReload).catch(e => ({ error: String(e).slice(0, 100) }))
    // Contexto nuevo (perfil limpio): nada persiste
    const ctx2 = await browser.newContext()
    const p2 = await ctx2.newPage()
    await p2.goto(`http://127.0.0.1:${A.port}/`)
    entry.freshProfile = await p2.evaluate(afterReload).catch(e => ({ error: String(e).slice(0, 100) }))
    entry.status = 'RUN'
  } catch (e) {
    entry.status = 'ERROR: ' + String(e.message).slice(0, 160)
  } finally {
    await browser.close()
  }
}
A.s.close()
B.s.close()
console.log(JSON.stringify(result, null, 2))
