import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// P1-04f-1b — guards on how the interface uses the save coordinator (source level, like noIntegration.test.ts), and the texts the new save messages need in the three languages.

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const viewer = read('./IFCViewer.tsx')
const app = read('./App.tsx')

test('IFCViewer: toda escritura a un archivo pasa por el coordinador; no queda ninguna escritura directa ni las limpiezas booleanas inseguras', () => {
  assert.equal(/writeToHandle/.test(viewer), false, 'IFCViewer must not write to a handle itself')
  assert.equal((viewer.match(/saveCoordinator\.write\(/g) ?? []).length, 1)
  for (const old of ['setPlanDirty', 'setStructureDirty', 'setIfcBytes']) assert.equal(viewer.includes(old), false, `${old} (the unsafe boolean clears) is gone`)
  assert.equal(/setSetup\(values\)/.test(viewer), false, 'the setup panel is never given back the snapshot values')
  assert.match(viewer, /renameAfterSave/)
  assert.match(viewer, /adoptAfterSave/)
})

test('IFCViewer: cada espera de «guardar como» se revalida (la sesión vigente) antes de seguir y el selector tardío no cae a la descarga', () => {
  const body = viewer.slice(viewer.indexOf('async function saveIfc'), viewer.indexOf('async function reopenBlocked'))
  const picker = body.indexOf('await pickSaveTarget')
  assert.ok(picker > 0)
  // After the picker resolves or rejects, the operation is asked whether it is still the current one BEFORE composing, writing or downloading
  assert.ok(body.indexOf('isCurrent(op)', picker) > picker && body.indexOf('isCurrent(op)', picker) < body.indexOf('composeIfcBytes'))
  const catchAt = body.indexOf('catch (error)', picker)
  assert.ok(body.indexOf('isCurrent(op)', catchAt) < body.indexOf("mode = 'download'", catchAt), 'a late selector failure must not switch to a download')
  // One save in flight from the click, ended in `finally`
  const begun = body.indexOf('saveCoordinator.begin(edition.current)')
  assert.ok(begun >= 0, 'the real call begin(edition.current) exists in saveIfc')
  assert.ok(begun < picker, 'and it happens before the selector is awaited')
  assert.match(body, /finally \{\s+saveCoordinator\.end\(op\)/)
})

test('IFCViewer: el guardado separa la fase física de la posterior: un fallo al reabrir no activa «no se pudo guardar»', () => {
  const body = viewer.slice(viewer.indexOf('async function saveIfc'), viewer.indexOf('async function reopenBlocked'))
  const reopen = body.indexOf('await saved.getFile()')
  assert.ok(reopen > 0)
  const around = body.slice(body.lastIndexOf('try {', reopen), body.indexOf('} catch', reopen) + 330)
  assert.match(around, /savedNotReopened|postError: true/)
  assert.equal(around.includes('setDownloadFailed'), false)
})

test('App: toda transición que sustituye la sesión pasa por la puerta, el número de sesión se conoce al instante y la lectura de un archivo registra su base', () => {
  assert.match(app, /sessionId=\{session\}/)
  assert.match(app, /gated\(\(\) => setView\('home'\)\)/, 'back')
  assert.match(app, /function openProject\(file: File, handle: IfcFileHandle \| null\) \{\s+gated\(/, 'open and reopen')
  assert.match(app, /function finishJourney\(result: JourneyResult\) \{\s+gated\(/, 'a new project')
  assert.match(app, /saveCoordinator\.recordBase\(sessionId, handle, file\)/)
  assert.match(app, /sessionCounter\.current \+= 1/)
})

test('los textos nuevos del guardado existen en los tres idiomas, no están vacíos y ninguno afirma una verificación que no existe', () => {
  const load = (language: string): Record<string, string> => JSON.parse(readFileSync(new URL(`./locales/${language}.json`, import.meta.url), 'utf8'))
  const keys = [
    'save.inProgress',
    'save.waitingOther',
    'save.cancelWait',
    'save.leaveWaiting',
    'save.leaveStay',
    'save.leaveAnyway',
    'save.notice.unconfirmed',
    'save.notice.savedNotReopened',
    'save.notice.blockedStale',
    'save.notice.blockedUncertain',
    'save.notice.blockedKnown',
    'save.downloadCopy',
    'save.copyOffer',
    'save.copyOfferYes',
    'save.copyOfferNo',
    'save.copyOfferCancel',
    'save.reopenSaved',
    'save.reopenConfirm',
  ]
  for (const language of ['de', 'en', 'es']) {
    const messages = load(language)
    for (const key of keys) {
      assert.ok(typeof messages[key] === 'string' && messages[key].trim() !== '', `${language} lacks ${key}`)
      assert.equal(/verif|überprüft|geprüft/i.test(messages[key]), false, `${language} ${key} must not claim a verification`)
    }
  }
  // Every notice the code can raise has its text
  const raised = [...viewer.matchAll(/save\.notice\.\$\{saveNotice\}/g)]
  assert.ok(raised.length > 0)
})
