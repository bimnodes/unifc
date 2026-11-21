"""P0-F2/ADR-03: (1) validación formal contra el esquema IFC4 de los IFC generados por UniFC y por las pruebas;
(2) prueba semántica de IfcDistributionSystem: agregación de subsistemas, componentes, grupos, documentos y GlobalId,
con round-trip (escribir -> reabrir -> comparar). Datos ficticios. Uso: python f2_schema_and_systems.py <fixtures-ifc> <tmp-out>"""
import json, sys, logging
from pathlib import Path
import ifcopenshell, ifcopenshell.api, ifcopenshell.validate

folder, tmp = Path(sys.argv[1]), Path(sys.argv[2])
tmp.mkdir(parents=True, exist_ok=True)
out = {'ifcopenshell': ifcopenshell.version, 'schemaValidation': {}, 'systems': {}}

def validate(path):
    log = ifcopenshell.validate.json_logger()
    m = ifcopenshell.open(str(path))
    ifcopenshell.validate.validate(m, log)
    msgs = [s['message'][:160] for s in log.statements]
    return {'errors': len(msgs), 'first': msgs[:4]}

for p in sorted(folder.glob('*.ifc')):
    try:
        out['schemaValidation'][p.name] = validate(p)
    except Exception as e:  # noqa
        out['schemaValidation'][p.name] = {'exception': f'{type(e).__name__}: {e}'[:200]}

# --- IfcDistributionSystem: instalación -> subsistema (IfcRelAggregates) -> componente (IfcRelAssignsToGroup)
api = ifcopenshell.api
m = api.run('project.create_file', version='IFC4')
project = api.run('root.create_entity', m, ifc_class='IfcProject', name='P0 sintético')
api.run('unit.assign_unit', m)
inst = api.run('root.create_entity', m, ifc_class='IfcDistributionSystem', name='TWK-01 Trinkwasser kalt')
sub = api.run('root.create_entity', m, ifc_class='IfcDistributionSystem', name='TWK-01.1 Steigleitung')
comp = api.run('root.create_entity', m, ifc_class='IfcValve', name='Absperrventil V1')
api.run('aggregate.assign_object', m, products=[sub], relating_object=inst)
api.run('group.assign_group', m, products=[comp], group=sub)
doc = api.run('document.add_information', m)
api.run('document.edit_information', m, information=doc, attributes={'Name': 'Datenblatt', 'Identification': 'DOC-0001'})
ref = api.run('document.add_reference', m, information=doc)
api.run('document.edit_reference', m, reference=ref, attributes={'Name': 'Datenblatt.pdf', 'Identification': 'REF-0001', 'Location': 'Datenblatt.pdf'})
api.run('document.assign_document', m, products=[comp], document=ref)
before = {e.Name: e.GlobalId for e in m.by_type('IfcRoot') if e.Name}
path = tmp / 'systems.ifc'
m.write(str(path))
m2 = ifcopenshell.open(str(path))
after = {e.Name: e.GlobalId for e in m2.by_type('IfcRoot') if e.Name}
sub2 = [e for e in m2.by_type('IfcDistributionSystem') if e.Name.startswith('TWK-01.1')][0]
inst2 = [e for e in m2.by_type('IfcDistributionSystem') if e.Name.startswith('TWK-01 ')][0]
out['systems'] = {
    'roundTripGuidsIdentical': before == after,
    'subsystemAggregatedUnderInstallation': any(r.RelatingObject == inst2 and sub2 in r.RelatedObjects for r in m2.by_type('IfcRelAggregates')),
    'componentAssignedToSubsystem': any(r.RelatingGroup == sub2 and r.RelatedObjects[0].is_a('IfcValve') for r in m2.by_type('IfcRelAssignsToGroup')),
    'documentReferenceIdentificationPersists': [r.Identification for r in m2.by_type('IfcDocumentReference')],
    'schemaValidation': validate(path),
    'note': 'IfcDistributionSystem agregado con IfcRelAggregates y componentes por IfcRelAssignsToGroup es válido en IFC4; IfcDocumentReference.Identification permite un id de plano estable (no tiene GlobalId).',
}
print(json.dumps(out, indent=2, ensure_ascii=False))
