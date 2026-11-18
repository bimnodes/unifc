// Sample files for the new-project journey tests: IFCs (small, in millimetres, and a huge one), a
// multi-page PDF, a DXF, a stand-in DWG and a broken file. Nothing here is committed as a binary:
// everything is generated on demand.
//
//   node scripts/e2e/fixtures/make.mjs [outDir] [--big]

import { createWriteStream } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const guid = n => String(n).padStart(22, '0')

// A STEP real: always with a decimal point
const real = n => {
  const text = String(Number(n.toFixed(4)))
  return text.includes('.') ? text : `${text}.`
}

// A small IFC with `levels` storeys (3 m apart) and one wall on each, in metres or in millimetres
export function smallIfc({ unit = 'm', levels = 5 } = {}) {
  const k = unit === 'mm' ? 1000 : 1
  const lengthUnit = unit === 'mm' ? 'IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)' : 'IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)'
  const lines = [
    `#1=IFCPROJECT('${guid(1)}',$,'Muestra',$,$,$,$,(#20),#10);`,
    `#10=IFCUNITASSIGNMENT((#11));`,
    `#11=${lengthUnit};`,
    `#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);`,
    `#21=IFCAXIS2PLACEMENT3D(#22,$,$);`,
    `#22=IFCCARTESIANPOINT((0.,0.,0.));`,
    `#30=IFCSITE('${guid(2)}',$,'Site',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);`,
    `#31=IFCBUILDING('${guid(3)}',$,'Haus',$,$,$,$,$,.ELEMENT.,$,$,$);`,
    `#40=IFCCARTESIANPOINT((0.,0.));`,
    `#41=IFCAXIS2PLACEMENT2D(#40,$);`,
    `#42=IFCRECTANGLEPROFILEDEF(.AREA.,$,#41,${real(4 * k)},${real(0.3 * k)});`,
    `#43=IFCDIRECTION((0.,0.,1.));`,
  ]
  const storeys = []

  for (let i = 0; i < levels; i++) {
    const base = 100 + i * 10
    const z = i * 3 * k
    lines.push(
      `#${base}=IFCBUILDINGSTOREY('${guid(10 + i)}',$,'Level ${i}',$,$,$,$,$,.ELEMENT.,${real(z)});`,
      `#${base + 1}=IFCCARTESIANPOINT((0.,0.,${real(z)}));`,
      `#${base + 2}=IFCAXIS2PLACEMENT3D(#${base + 1},$,$);`,
      `#${base + 3}=IFCLOCALPLACEMENT($,#${base + 2});`,
      `#${base + 4}=IFCEXTRUDEDAREASOLID(#42,#21,#43,${real(3 * k)});`,
      `#${base + 5}=IFCSHAPEREPRESENTATION(#20,'Body','SweptSolid',(#${base + 4}));`,
      `#${base + 6}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${base + 5}));`,
      `#${base + 7}=IFCWALL('${guid(50 + i)}',$,'Wall ${i}',$,$,#${base + 3},#${base + 6},$,.STANDARD.);`,
      `#${base + 8}=IFCRELCONTAINEDINSPATIALSTRUCTURE('${guid(70 + i)}',$,$,$,(#${base + 7}),#${base});`
    )
    storeys.push(`#${base}`)
  }

  lines.push(
    `#900=IFCRELAGGREGATES('${guid(90)}',$,$,$,#1,(#30));`,
    `#901=IFCRELAGGREGATES('${guid(91)}',$,$,$,#30,(#31));`,
    `#902=IFCRELAGGREGATES('${guid(92)}',$,$,$,#31,(${storeys.join(',')}));`
  )

  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('muestra.ifc','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${lines.join('\n')}
ENDSEC;
END-ISO-10303-21;
`
}

// A PDF with `pages` blank pages; offsets in the xref table are exact
export function samplePdf(pages = 3) {
  const objects = []
  const kids = Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(' ')

  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`)
  for (let i = 0; i < pages; i++) objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>')

  let out = '%PDF-1.4\n'
  const offsets = []

  objects.forEach((body, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
  })

  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`

  return out
}

// A vector PDF for the snap of the scale tool (3 pages, all drawn with PDF operators, nothing embedded):
//  1  an L (100,100 > 500,100 > 500,300) and, around it, things that must NOT give a snap: a filled square with no
//     stroke, a clip, text and a line on a layer that is switched off; plus lines that DO: one inside a cm block
//     (50,50 > 90,50) and one inside a form (300,200 > 350,200)
//  2  the same size with a CropBox [100 50 500 350] and /Rotate 90, one line 150,100 > 450,100
//  3  one line 10,10 > 300,10 (to tell pages apart)
export function vectorPdf() {
  const stream = (dict, text) => `<< ${dict} /Length ${text.length} >>\nstream\n${text}\nendstream`
  const page = (extra, contents, resources = '<< >>') => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] ${extra} /Contents ${contents} 0 R /Resources ${resources} >>`
  const first = [
    '1 w 0 0 0 RG',
    '100 100 m 500 100 l 500 300 l S',
    '0 0 1 rg 200 200 50 50 re f',
    'q 2 0 0 2 10 10 cm 20 20 m 40 20 l S Q',
    'q 300 50 100 40 re W n Q',
    'BT /F1 12 Tf 50 350 Td (hola) Tj ET',
    '/Fm1 Do',
    '/OC /MC0 BDC 50 380 m 150 380 l S EMC',
  ].join('\n')

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [11 0 R] /D << /Order [11 0 R] /OFF [11 0 R] >> >> >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
    page('', 6, '<< /Font << /F1 9 0 R >> /XObject << /Fm1 10 0 R >> /Properties << /MC0 11 0 R >> >>'),
    page('/CropBox [100 50 500 350] /Rotate 90', 7),
    page('', 8),
    stream('', first),
    stream('', '150 100 m 450 100 l S'),
    stream('', '10 10 m 300 10 l S'),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream('/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Matrix [1 0 0 1 300 200]', '0 0 m 50 0 l S'),
    '<< /Type /OCG /Name (Oculta) >>',
  ]

  let out = '%PDF-1.5\n'
  const offsets = []
  objects.forEach((body, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return out
}

// A DXF with a 10 x 6 rectangle drawn in millimetres
export function sampleDxf() {
  const line = (x1, y1, x2, y2) => `0\nLINE\n8\n0\n10\n${x1}\n20\n${y1}\n30\n0\n11\n${x2}\n21\n${y2}\n31\n0\n`

  return `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${line(0, 0, 10000, 0)}${line(10000, 0, 10000, 6000)}${line(10000, 6000, 0, 6000)}${line(0, 6000, 0, 0)}0\nENDSEC\n0\nEOF\n`
}

// Not a real drawing: only what is needed to look like a DWG to the file type check
export const fakeDwg = () => Buffer.concat([Buffer.from('AC1032'), Buffer.alloc(2048, 7)])

export const brokenFile = () => Buffer.from('this is not an IFC file\n')

// A valid IFC padded with cheap statements to reach about `megabytes` MB (walls are real, so 3D has something to draw)
export async function bigIfc(path, megabytes, walls = 6000) {
  const out = createWriteStream(path)
  const write = async text => {
    if (!out.write(text)) await once(out, 'drain')
  }

  let id = 100
  await write(`ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');\nFILE_NAME('big.ifc','2026-01-01T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n`)
  await write(`#1=IFCPROJECT('${guid(1)}',$,'Grande',$,$,'Long',$,(#20),#10);\n#10=IFCUNITASSIGNMENT((#11));\n#11=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);\n#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);\n#21=IFCAXIS2PLACEMENT3D(#22,$,$);\n#22=IFCCARTESIANPOINT((0.,0.,0.));\n`)
  await write(`#30=IFCSITE('${guid(2)}',$,'Site',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);\n#31=IFCBUILDING('${guid(3)}',$,'Haus',$,$,$,$,$,.ELEMENT.,$,$,$);\n#32=IFCBUILDINGSTOREY('${guid(4)}',$,'EG',$,$,$,$,$,.ELEMENT.,0.);\n`)
  await write(`#40=IFCCARTESIANPOINT((0.,0.));\n#41=IFCAXIS2PLACEMENT2D(#40,$);\n#42=IFCRECTANGLEPROFILEDEF(.AREA.,$,#41,4.,0.3);\n#43=IFCDIRECTION((0.,0.,1.));\n`)

  const columns = Math.ceil(Math.sqrt(walls))
  for (let i = 0; i < walls; i++) {
    const x = (i % columns) * 6
    const y = Math.floor(i / columns) * 4
    const [point, axis, placement, solid, rep, shape, wall] = Array.from({ length: 7 }, () => id++)
    await write(
      `#${point}=IFCCARTESIANPOINT((${real(x)},${real(y)},0.));\n#${axis}=IFCAXIS2PLACEMENT3D(#${point},$,$);\n#${placement}=IFCLOCALPLACEMENT($,#${axis});\n#${solid}=IFCEXTRUDEDAREASOLID(#42,#21,#43,3.);\n#${rep}=IFCSHAPEREPRESENTATION(#20,'Body','SweptSolid',(#${solid}));\n#${shape}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${rep}));\n#${wall}=IFCWALL('${guid(100 + i)}',$,'Wall ${i}',$,$,#${placement},#${shape},$,.STANDARD.);\n`
    )
  }

  await write(`#900=IFCRELAGGREGATES('${guid(90)}',$,$,$,#1,(#30));\n#901=IFCRELAGGREGATES('${guid(91)}',$,$,$,#30,(#31));\n#902=IFCRELAGGREGATES('${guid(92)}',$,$,$,#31,(#32));\n`)

  // Padding: statements the readers skip, each with its own id (real files are mostly geometry nobody lists)
  const target = megabytes * 1024 * 1024
  let padId = 1_000_000
  let written = 0

  while (written < target) {
    let chunk = ''
    for (let i = 0; i < 20000; i++) chunk += `#${padId++}=IFCCARTESIANPOINT((12.5,33.25,1.125));\n`
    written += chunk.length
    await write(chunk)
  }

  await write('ENDSEC;\nEND-ISO-10303-21;\n')
  out.end()
  await once(out, 'finish')
}

export async function makeAll(dir, { big = false, bigMegabytes = 300 } = {}) {
  await mkdir(dir, { recursive: true })

  const files = {
    ifc5: join(dir, 'levels-m.ifc'),
    ifc5mm: join(dir, 'levels-mm.ifc'),
    pdf: join(dir, 'plan-3-pages.pdf'),
    vectorPdf: join(dir, 'plan-vector.pdf'),
    dxf: join(dir, 'plan.dxf'),
    dwg: join(dir, 'plan.dwg'),
    broken: join(dir, 'broken.ifc'),
  }

  await writeFile(files.ifc5, smallIfc({ unit: 'm', levels: 5 }))
  await writeFile(files.ifc5mm, smallIfc({ unit: 'mm', levels: 5 }))
  await writeFile(files.pdf, samplePdf(3))
  await writeFile(files.vectorPdf, vectorPdf())
  await writeFile(files.dxf, sampleDxf())
  await writeFile(files.dwg, fakeDwg())
  await writeFile(files.broken, brokenFile())

  if (big) {
    files.big = join(dir, 'big.ifc')
    await bigIfc(files.big, bigMegabytes)
  }

  return files
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const dir = args.find(arg => !arg.startsWith('--')) ?? join(tmpdir(), 'unifc-fixtures')
  const files = await makeAll(dir, { big: args.includes('--big') })

  for (const [name, path] of Object.entries(files)) console.log(`${name}: ${path}`)
}
