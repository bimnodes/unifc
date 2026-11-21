"""Tests de pruebas de concepto P0 con datos ficticios; NO son tests del repo real."""
import concurrent.futures
import json
import tempfile
import unittest
from pathlib import Path
from p0_prototypes import (
    Interrupted, IntegrityError, commit_project, recover, load_head, blob_write, blob_read,
    db_init, command, replay, archive_document, scan_duplicate_source, clean_release,
)


class LocalSavePoC(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=Path(self.temp.name)
        commit_project(self.root,{'revision':0},b'IFC0',{'action':'init'})
    def tearDown(self): self.temp.cleanup()

    def test_crash_at_each_boundary_recovers_committed_state(self):
        for stage in ('after_blobs','after_event','after_commit','after_manifest','after_ifc'):
            with self.subTest(stage=stage):
                with tempfile.TemporaryDirectory() as d:
                    root=Path(d)
                    commit_project(root,{'revision':0},b'IFC0',{'action':'init'})
                    with self.assertRaises(Interrupted):
                        commit_project(root,{'revision':1},b'IFC1',{'action':'set'},interrupt_at=stage)
                    head,state=recover(root)
                    expected=1 if stage in ('after_manifest','after_ifc') else 0
                    self.assertEqual(state['revision'], expected)
                    self.assertEqual((root/'Proyecto.ifc').read_bytes(),b'IFC'+str(expected).encode())
                    self.assertEqual(head['sequence'], expected+1)

    def test_corruption_detected(self):
        old=load_head(self.root)
        digest=old[1]['ifcHash']
        obj=self.root/'.unifc'/'objects'/digest[:2]/digest
        obj.write_bytes(b'TAMPER')
        with self.assertRaises(IntegrityError):
            recover(self.root)

    def test_snapshot_matches_committed_ifc_after_manual_tamper(self):
        (self.root/'Proyecto.ifc').write_bytes(b'BAD_IFC')
        recover(self.root)
        self.assertEqual((self.root/'Proyecto.ifc').read_bytes(),b'IFC0')


class ArchivePoC(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(); self.root=Path(self.temp.name)
    def tearDown(self): self.temp.cleanup()

    def test_immutable_blob_duplicate_byte_content(self):
        a=archive_document(self.root,b'%PDF-synthetic\n','arch-101','R01')
        b=archive_document(self.root,b'%PDF-synthetic\n','arch-102','R09')
        self.assertEqual(a['blobHash'],b['blobHash'])
        self.assertNotEqual(a['documentId'],b['documentId'])
        self.assertEqual(blob_read(self.root,a['blobHash']),b'%PDF-synthetic\n')

    def test_different_bytes_same_external_rev_not_merged(self):
        a=archive_document(self.root,b'%PDF-v1','arch-101','R03')
        b=archive_document(self.root,b'%PDF-v2','arch-101','R03')
        self.assertNotEqual(a['blobHash'],b['blobHash'])
        self.assertEqual(scan_duplicate_source(b'%PDF-v1',b'%PDF-v2'),'content-differs')

    def test_archive_survives_source_deletion(self):
        src=self.root/'inbound.pdf'; src.write_bytes(b'%PDF-synthetic')
        archive=archive_document(self.root,src.read_bytes(),'doc-1','R01')
        src.unlink()
        self.assertEqual(blob_read(self.root,archive['blobHash']),b'%PDF-synthetic')


class HubCommandPoC(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(); self.path=str(Path(self.temp.name)/'hub.sqlite')
        db_init(self.path)
    def tearDown(self): self.temp.cleanup()

    def run_command(self,**override):
        defaults={'actor':'editor-a','command_id':'one','entity':'TW-K-01.1.001',
                  'field':'DN','value':32,'expected_field_version':0}
        defaults.update(override)
        return command(self.path,**defaults)

    def test_same_property_concurrent_update_conflicts(self):
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            a=pool.submit(self.run_command,actor='editor-a',command_id='c-a',value=32)
            b=pool.submit(self.run_command,actor='editor-b',command_id='c-b',value=40)
            results=[a.result(),b.result()]
        self.assertCountEqual([r[0] for r in results],['accepted','conflict'])
        self.assertEqual(len(replay(self.path,0)),1)

    def test_two_independent_properties_both_succeed(self):
        a=self.run_command(command_id='c1',field='DN')
        b=self.run_command(command_id='c2',field='material',value='Edelstahl')
        self.assertEqual([a[0],b[0]],['accepted','accepted'])
        self.assertEqual([event[0] for event in replay(self.path,0)],[1,2])

    def test_idempotent_command_retry(self):
        x=self.run_command(); y=self.run_command()
        self.assertEqual(x,('accepted',1))
        self.assertEqual(y,('accepted-retry',1))
        self.assertEqual(len(replay(self.path,0)),1)

    def test_command_id_reuse_with_different_payload_rejected(self):
        self.run_command()
        self.assertEqual(self.run_command(value=70)[0],'rejected-duplicate-id')

    def test_permission_enforced_by_authority(self):
        self.assertEqual(self.run_command(actor='viewer')[0],'rejected-permission')
        self.assertEqual(len(replay(self.path,0)),0)

    def test_replay_after_reconnect_with_no_holes(self):
        for i in range(1,5):
            self.run_command(command_id=f'e{i}',entity=f'valve-{i}')
        self.assertEqual([row[0] for row in replay(self.path,2)],[3,4])

    def test_stale_property_version_rejected(self):
        self.run_command()
        self.assertEqual(self.run_command(command_id='second',value=33)[0],'conflict')


class ExportPoC(unittest.TestCase):
    def test_allowlist_removes_private_information_in_synthetic_format(self):
        src={'name':'TW-K-01','category':'KG 412','technicalProperties':{'DN':32},
             'privateEmail':'private@example.com','localPath':'K:\\PRIVATE\\Projekt',
             'history':[{'actor':'employee-secret','event':'change'}],
             'components':[{'id':'valve1','name':'Válvula','ifcType':'IfcValve'}]}
        output=clean_release(src)
        self.assertNotIn(b'private@example.com',output)
        self.assertNotIn(b'K:',output)
        self.assertNotIn(b'employee-secret',output)
        self.assertEqual(json.loads(output)['category'],'KG 412')


if __name__=='__main__': unittest.main()
