"""Contrato y reglas semanticas propuestas, sin dependencia con la app de produccion."""
import copy,json,unittest
from pathlib import Path
from jsonschema import Draft202012Validator
schema=json.loads((Path(__file__).parent/'contracts_v0_1.schema.json').read_text())
validator=Draft202012Validator(schema)

example={
 'type':'projectSnapshot','schemaVersion':1,'projectId':'project-uuid','projectVersion':4,
 'workMode':'individual','ifcProjectGlobalId':'IFC-GUID',
 'entities':[
  {'entityId':'a','kind':'installation','code':'TW-K-01','name':'Trinkwasser kalt','parentId':None,'version':1,'primaryKgCode':'412'},
  {'entityId':'b','kind':'subsystem','code':'TW-K-01.1','name':'Hausanschluss','parentId':'a','version':0},
  {'entityId':'c','kind':'component','code':'TW-K-01.1.001','name':'Ventil','parentId':'b','version':2}
 ],
 'relations':[{'relationId':'r1','relationType':'based_on_revision','sourceId':'c','targetId':'rev2','version':1,'state':'active'}],
 'parameters':[{'parameterId':'p1','entityId':'c','name':'DN','value':0,'unit':'mm','epistemicStatus':'estimated','approvalStatus':'draft','version':1}],
 'documents':[{'documentId':'doc-a101','documentCode':'A-101','originDiscipline':'architecture',
               'revisions':[{'revisionId':'rev2','externalLabel':'R02','internalSequence':2,'archiveStatus':'archived','blobHash':'0'*64}]}]
}

def semantic_errors(snapshot):
    ids={}
    errors=[]
    for e in snapshot['entities']:
        if e['entityId'] in ids: errors.append('duplicate entityId')
        ids[e['entityId']]=e
    parent_kinds={'installation':None,'subsystem':'installation','component':'subsystem'}
    for e in snapshot['entities']:
        expected=parent_kinds[e['kind']]
        if expected is None and e['parentId'] is not None: errors.append('installation parent must be null')
        if expected and (e['parentId'] not in ids or ids[e['parentId']]['kind']!=expected):
            errors.append('invalid parent kind')
        seen={e['entityId']}; p=e['parentId']
        while p:
            if p in seen: errors.append('cycle');break
            seen.add(p); p=ids[p]['parentId'] if p in ids else None
    revision_ids={r['revisionId'] for d in snapshot['documents'] for r in d['revisions']}
    for r in snapshot['relations']:
        if r['sourceId'] not in ids: errors.append('dangling source')
        if r['relationType']=='based_on_revision' and r['targetId'] not in revision_ids:
            errors.append('unknown document revision')
    return errors

class ContractTests(unittest.TestCase):
    def test_valid_twk_example(self):
        validator.validate(example)
        self.assertEqual(semantic_errors(example),[])
    def test_zero_preserved_distinct_from_null(self):
        self.assertEqual(example['parameters'][0]['value'],0)
        changed=copy.deepcopy(example);changed['parameters'][0]['value']=None
        validator.validate(changed)
        self.assertIsNone(changed['parameters'][0]['value'])
    def test_reject_archived_revision_without_bytes(self):
        changed=copy.deepcopy(example)
        del changed['documents'][0]['revisions'][0]['blobHash']
        self.assertFalse(validator.is_valid(changed))
    def test_reject_wrong_family_kg(self):
        changed=copy.deepcopy(example)
        changed['entities'][0]['primaryKgCode']='212'
        self.assertFalse(validator.is_valid(changed))
    def test_reject_invalid_parent_semantically(self):
        changed=copy.deepcopy(example)
        changed['entities'][2]['parentId']='a'
        self.assertIn('invalid parent kind',semantic_errors(changed))
    def test_reject_dangling_revision_reference(self):
        changed=copy.deepcopy(example)
        changed['relations'][0]['targetId']='rev-missing'
        self.assertIn('unknown document revision',semantic_errors(changed))
    def test_command_contract(self):
        cmd={'type':'command','schemaVersion':1,'commandId':'cmd-1','projectId':'project-uuid',
             'actorId':'editor-a','expectedProjectVersion':4,'expectedEntityVersion':2,
             'operation':'set_parameter','payload':{'componentId':'c','parameterId':'p1','value':32}}
        validator.validate(cmd)
    def test_reject_unknown_fields(self):
        changed=copy.deepcopy(example)
        changed['entities'][0]['unexpectedInternal']='no'
        self.assertFalse(validator.is_valid(changed))
if __name__=='__main__': unittest.main()
