// PoC independiente: transcripcion del algoritmo de src/projectSetup/ifcCatalogWrite.ts
// con addCatalogGroups sintetico y GUIDs de prueba. NO ejecuta el repo ni valida IFC4.
let guidSequence=0
const CATALOG_MARK='unifc:hlsk'
function syntheticAddCatalogGroups(add, selected) {
  for (const key of selected) {
    const guid=`g${String(++guidSequence).padStart(21,'0')}`
    add(`IFCGROUP('${guid}',$,'Wasseranlagen','${key}','${CATALOG_MARK}')`)
  }
}
const GROUP=/#(\d+)=IFCGROUP\([^;]*'unifc:hlsk'\);\r?\n?/g
const RELATION=/#\d+=IFCRELASSIGNSTOGROUP\([^;]*\);\r?\n?/g
function writeCatalog(text,selected) {
  const removed=new Set()
  if(text.includes(CATALOG_MARK)) {
    text=text.replace(GROUP,(_all,id)=>(removed.add(id),''))
    text=text.replace(RELATION,statement=>([...statement.matchAll(/#(\d+)/g)].slice(1).some(match=>removed.has(match[1]))?'':statement))
  }
  let last=0
  for(const match of text.matchAll(/^#(\d+)=/gm))last=Math.max(last,Number(match[1]))
  const added=[]
  syntheticAddCatalogGroups(entity=>{last++;added.push(`#${last}=${entity};`);return last},selected)
  if(added.length) {
    const end=text.lastIndexOf('ENDSEC;')
    if(end<0)throw new Error('Not STEP file')
    text=`${text.slice(0,end)}${added.join('\n')}\n${text.slice(end)}`
  }
  return text
}
const original=`ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#10=IFCGROUP('g000000000000000000000',$,'Wasseranlagen','412','unifc:hlsk');\n#11=IFCRELASSIGNSTOGROUP('rel-guid',$,$,$,(#55),$,#10);\n#55=IFCPROXY('proxy-guid',$,'example',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n`
const first=writeCatalog(original,['412'])
const second=writeCatalog(first,['412'])
const getGroupGuid=(s)=>/IFCGROUP\('([^']+)'/.exec(s)?.[1]
const result={
 originalGuid:getGroupGuid(original),
 firstGuid:getGroupGuid(first),
 secondGuid:getGroupGuid(second),
 groupIdChangedDespiteSameSelection:getGroupGuid(first)!==getGroupGuid(second),
 originalAssociationCount:(original.match(/IFCRELASSIGNSTOGROUP/g)||[]).length,
 firstAssociationCount:(first.match(/IFCRELASSIGNSTOGROUP/g)||[]).length,
 duplicateGroupCount:(second.match(/IFCGROUP/g)||[]).length,
 note:'Demostracion textual del algoritmo heredado con generador sintetico, no validacion IFC.'
}
if(!result.groupIdChangedDespiteSameSelection||result.firstAssociationCount!==0)process.exitCode=1
console.log(JSON.stringify(result,null,2))
