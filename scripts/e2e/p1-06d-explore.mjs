import { makeEnv, sha } from './p1-06d-lib.mjs'

const E = makeEnv({ url: process.env.URL ?? 'http://localhost:4198', lang: 'en' })
await E.launch()
try {
  const a = await E.linked('fa')
  console.log('linked phase', await a.c.phase())
  await E.saveVersions(a, 3)
  const files = await E.filesOf(a.page, 'fa')
  console.log(Object.keys(files))
  await a.pk.root.waitFor()
  console.log('pk actions', await a.pk.actions())
  await a.pk.action('verifyHistory').click()
  await a.pk.waitIdle()
  console.log((await a.pk.text()).slice(0, 900))
  const exp = await a.pk.exportPackage('versions')
  console.log(exp.name, exp.bytes.length)
  console.log((await a.pk.text()).slice(0, 1500))
} finally {
  await E.close()
}
