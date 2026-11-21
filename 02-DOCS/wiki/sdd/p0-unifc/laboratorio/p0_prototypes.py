"""PoCs AISLADOS de UniFC P0. No importa codigo de produccion.
Tests: python -m unittest -v /mnt/data/unifc_p0_lab/test_p0.py
"""
from __future__ import annotations
import hashlib, json, os, sqlite3, threading, uuid
from pathlib import Path


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


class Interrupted(Exception):
    pass


class IntegrityError(Exception):
    pass


def durable_atomic_write(path: Path, data: bytes):
    """Only demonstrated for local POSIX filesystem; not promised for browser/SMB."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.tmp-' + uuid.uuid4().hex)
    with tmp.open('xb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    # P0 (Windows): a directory cannot be opened with os.open() on Windows (PermissionError), so the
    # directory fsync is POSIX-only. On NTFS durability of the rename rests on the filesystem journal.
    if os.name != 'nt':
        fd = os.open(str(path.parent), os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def blob_write(root: Path, content: bytes):
    digest = sha(content)
    path = root / '.unifc' / 'objects' / digest[:2] / digest
    if not path.exists():
        durable_atomic_write(path, content)
    elif path.read_bytes() != content:
        raise IntegrityError('hash collision or corrupt object')
    return digest


def blob_read(root: Path, digest: str):
    path = root / '.unifc' / 'objects' / digest[:2] / digest
    content = path.read_bytes()
    if sha(content) != digest:
        raise IntegrityError('object tampered/corrupt')
    return content


def load_head(root: Path):
    manifest = root / '.unifc' / 'manifest.json'
    if not manifest.exists():
        return None
    head = json.loads(manifest.read_bytes())
    if head['schemaVersion'] != 1:
        raise IntegrityError('unsupported format')
    commit_data = blob_read(root, head['commitHash'])
    commit = json.loads(commit_data)
    if commit['sequence'] != head['sequence']:
        raise IntegrityError('manifest mismatch')
    for key in ('snapshotHash', 'ifcHash', 'eventHash'):
        blob_read(root, commit[key])
    return head, commit


def commit_project(root: Path, state: dict, ifc: bytes, event: dict, interrupt_at=None):
    current = load_head(root)
    previous_seq = current[0]['sequence'] if current else 0
    parent = current[0]['commitHash'] if current else None
    snap_hash = blob_write(root, canonical(state))
    ifc_hash = blob_write(root, ifc)
    if interrupt_at == 'after_blobs':
        raise Interrupted('after_blobs')
    ev_hash = blob_write(root, canonical(event))
    if interrupt_at == 'after_event':
        raise Interrupted('after_event')
    commit = {'schemaVersion': 1, 'sequence': previous_seq+1, 'parent': parent,
              'snapshotHash': snap_hash, 'ifcHash': ifc_hash, 'eventHash': ev_hash}
    commit_hash = blob_write(root, canonical(commit))
    if interrupt_at == 'after_commit':
        raise Interrupted('after_commit')
    head = {'schemaVersion': 1, 'sequence': previous_seq+1, 'commitHash': commit_hash}
    durable_atomic_write(root/'.unifc'/'manifest.json', canonical(head))
    if interrupt_at == 'after_manifest':
        raise Interrupted('after_manifest')
    durable_atomic_write(root/'Proyecto.ifc', ifc)
    if interrupt_at == 'after_ifc':
        raise Interrupted('after_ifc')
    return head


def recover(root: Path):
    loaded = load_head(root)
    if not loaded:
        return None
    head, commit = loaded
    expected_ifc = blob_read(root, commit['ifcHash'])
    actual = root / 'Proyecto.ifc'
    if not actual.exists() or actual.read_bytes() != expected_ifc:
        durable_atomic_write(actual, expected_ifc)
    state = json.loads(blob_read(root, commit['snapshotHash']))
    return head, state


SCHEMA = '''
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS projects (project_id TEXT PRIMARY KEY, version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS properties (project_id TEXT NOT NULL, entity_id TEXT NOT NULL,
  field TEXT NOT NULL, value TEXT NOT NULL, version INTEGER NOT NULL,
  PRIMARY KEY(project_id, entity_id, field));
CREATE TABLE IF NOT EXISTS permissions (project_id TEXT NOT NULL, actor_id TEXT NOT NULL,
  can_edit INTEGER NOT NULL, PRIMARY KEY(project_id,actor_id));
CREATE TABLE IF NOT EXISTS events (project_id TEXT NOT NULL, sequence INTEGER NOT NULL,
  command_id TEXT NOT NULL, request_hash TEXT NOT NULL, actor_id TEXT NOT NULL,
  entity_id TEXT NOT NULL, field TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY(project_id,sequence), UNIQUE(project_id,command_id));
'''


def db_init(path):
    conn = sqlite3.connect(path, timeout=10, isolation_level=None)
    conn.executescript(SCHEMA)
    conn.execute('INSERT INTO projects VALUES (?,?)', ('prj-1', 0))
    conn.executemany('INSERT INTO permissions VALUES (?,?,?)',
                     [('prj-1','editor-a',1),('prj-1','editor-b',1),('prj-1','viewer',0)])
    conn.close()


def command(path, *, actor, command_id, entity, field, value, expected_field_version):
    conn = sqlite3.connect(path, timeout=10, isolation_level=None)
    req_hash = sha(canonical([actor,command_id,entity,field,value,expected_field_version]))
    try:
        conn.execute('BEGIN IMMEDIATE')
        previous = conn.execute('SELECT request_hash,sequence FROM events WHERE project_id=? AND command_id=?',
                                ('prj-1',command_id)).fetchone()
        if previous:
            conn.execute('ROLLBACK')
            return ('accepted-retry',previous[1]) if previous[0] == req_hash else ('rejected-duplicate-id',None)
        role = conn.execute('SELECT can_edit FROM permissions WHERE project_id=? AND actor_id=?',
                            ('prj-1',actor)).fetchone()
        if not role or not role[0]:
            conn.execute('ROLLBACK')
            return ('rejected-permission', None)
        prop = conn.execute('SELECT version FROM properties WHERE project_id=? AND entity_id=? AND field=?',
                            ('prj-1',entity,field)).fetchone()
        actual = prop[0] if prop else 0
        if actual != expected_field_version:
            conn.execute('ROLLBACK')
            return ('conflict',actual)
        conn.execute('INSERT INTO properties VALUES(?,?,?,?,?) ON CONFLICT(project_id,entity_id,field) '
                     'DO UPDATE SET value=excluded.value,version=excluded.version',
                     ('prj-1',entity,field,json.dumps(value),actual+1))
        conn.execute('UPDATE projects SET version=version+1 WHERE project_id=?',('prj-1',))
        version = conn.execute('SELECT version FROM projects WHERE project_id=?',('prj-1',)).fetchone()[0]
        conn.execute('INSERT INTO events VALUES(?,?,?,?,?,?,?,?)',
                     ('prj-1',version,command_id,req_hash,actor,entity,field,json.dumps(value)))
        conn.execute('COMMIT')
        return ('accepted',version)
    except Exception:
        try: conn.execute('ROLLBACK')
        except sqlite3.OperationalError: pass
        raise
    finally:
        conn.close()


def replay(path, last_seen_seq):
    conn=sqlite3.connect(path)
    try:
        return conn.execute('SELECT sequence,command_id,entity_id,field,value FROM events '
                            'WHERE project_id=? AND sequence>? ORDER BY sequence',('prj-1',last_seen_seq)).fetchall()
    finally: conn.close()


def archive_document(root, filebytes, document_id, external_rev):
    digest = blob_write(root,filebytes)
    assert blob_read(root,digest)==filebytes
    return {'documentId':document_id,'externalRevision':external_rev,'blobHash':digest,
            'archiveState':'archived'}


def scan_duplicate_source(content_a: bytes, content_b: bytes):
    return 'same-bytes' if sha(content_a)==sha(content_b) else 'content-differs'


def clean_release(technical: dict):
    ALLOWED={'name','ifcGlobalId','category','technicalProperties','components'}
    public={key:technical[key] for key in ALLOWED if key in technical}
    for component in public.get('components', []):
        assert set(component).issubset({'id','name','ifcType','technicalProperties'})
    return canonical(public)
