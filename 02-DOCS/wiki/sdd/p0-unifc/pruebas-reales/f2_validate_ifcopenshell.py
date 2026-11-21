"""P0-F2: validación con lector independiente (IfcOpenShell) de los IFC generados por las pruebas reales.
Uso: python f2_validate_ifcopenshell.py <carpeta-fixtures-ifc> > salida.json
Comprueba: apertura IFC4, GlobalId únicos y bien formados, IfcProject, grupos del catálogo y sus relaciones,
planos (IfcDocumentReference) y referencias colgantes (inverse/forward)."""
import json, re, sys
from pathlib import Path
import ifcopenshell

GUID = re.compile(r'^[0-9A-Za-z_$]{22}$')

def report(path: Path):
    r = {'file': path.name}
    try:
        m = ifcopenshell.open(str(path))
    except Exception as e:  # noqa
        r['open'] = f'ERROR {type(e).__name__}: {e}'
        return r
    r['open'] = 'OK'
    r['schema'] = m.schema
    rooted = m.by_type('IfcRoot')
    guids = [e.GlobalId for e in rooted]
    r['rooted'] = len(rooted)
    r['guidDuplicates'] = len(guids) - len(set(guids))
    # Los GlobalId sintéticos de las pruebas (extRelGuid...) tienen 22 caracteres: se valida el formato
    r['guidBadFormat'] = [g for g in guids if not GUID.match(g)]
    r['projects'] = [p.GlobalId for p in m.by_type('IfcProject')]
    groups = [g for g in m.by_type('IfcGroup') if g.ObjectType == 'unifc:hlsk']
    r['catalogGroups'] = len(groups)
    rels = m.by_type('IfcRelAssignsToGroup')
    r['assignsToGroup'] = len(rels)
    r['externalAssignsToGroup'] = [
        {'guid': x.GlobalId, 'group': x.RelatingGroup.Name, 'members': [o.Name for o in x.RelatedObjects]}
        for x in rels if any(o.is_a() != 'IfcGroup' for o in x.RelatedObjects)
    ]
    refs = m.by_type('IfcDocumentReference')
    r['documentReferences'] = len(refs)
    r['plans'] = [{'name': d.Name, 'desc': d.Description} for d in refs if (d.Description or '').startswith('unifc:attachment plan')]
    r['storeys'] = [(s.Name, s.Elevation) for s in m.by_type('IfcBuildingStorey')]
    r['actors'] = [(a.Name) for a in m.by_type('IfcActor')]
    # Referencias colgantes: ifcopenshell resuelve #n inexistente como None / falla al leer atributos
    dangling = []
    for e in m:
        try:
            for i in range(len(e)):
                pass
            e.get_info(recursive=False)
        except Exception as ex:  # noqa
            dangling.append(f'#{e.id()} {e.is_a()}: {ex}')
    r['unreadableEntities'] = dangling
    # IfcOpenShell resuelve una referencia #n inexistente como vacía en silencio: una relación sin objetos
    # relacionados (mínimo 1 en IFC4) delata la referencia colgante.
    r['relationsWithEmptyRelatedObjects'] = [x.GlobalId for x in m.by_type('IfcRelAssociatesDocument') if not x.RelatedObjects] +         [x.GlobalId for x in m.by_type('IfcRelAssignsToGroup') if not x.RelatedObjects]
    return r

def main():
    folder = Path(sys.argv[1])
    out = [report(p) for p in sorted(folder.glob('*.ifc'))]
    print(json.dumps(out, indent=2, ensure_ascii=False, default=str))

if __name__ == '__main__':
    main()
