import unittest
import xml.etree.ElementTree as ET
from tempfile import TemporaryDirectory
from pathlib import Path
from dataclasses import replace
from sync import Recorder, Receiver

class OfflineTest(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'phone.sqlite'
        self.phone=Recorder(self.path,'A')
        self.server=Receiver(Path(tmp.name)/'pc.sqlite')
        self.addCleanup(self.server.db.close)
        self.addCleanup(self.phone.db.close)

    def receive(self,batch):
        return self.server.accept('A',batch)

    def test_outage_and_restart(self):
        for i in range(2400):
            self.phone.record(1700000000000+i*1000,48,4+i/100000,5)
        def lost(batch):
            self.receive(batch)
            raise TimeoutError
        with self.assertRaises(TimeoutError):
            self.phone.sync(lost)
        self.phone.db.close()
        phone=Recorder(self.path,'A')
        self.addCleanup(phone.db.close)
        self.assertEqual(phone.record(1700002400000,48,4.024,6).seq,2401)
        self.assertEqual(sum(phone.sync(self.receive) for _ in range(25)),2401)
        self.assertEqual(phone.batch(),[])
        for db in (phone.db,self.server.db):
            self.assertEqual(db.execute("SELECT COUNT(*) FROM fixes").fetchone()[0],2401)
        self.assertEqual(list(phone.db.execute("SELECT * FROM fixes ORDER BY seq")),
                         list(self.server.db.execute("SELECT * FROM fixes ORDER BY seq")))

    def test_scope_and_conflict(self):
        p=self.phone.record(1000,48,4,5)
        with self.assertRaises(PermissionError):
            self.receive([p,replace(p,stream='B')])
        with self.assertRaises(ValueError):
            self.receive([p,replace(p,lon=0)])
        self.assertEqual(self.server.db.execute('SELECT COUNT(*) FROM fixes').fetchone()[0],0)
        with self.assertRaises(PermissionError):
            self.phone.sync(lambda batch:self.server.accept(None,batch))
        self.assertEqual(self.phone.batch(),[p])

    def test_partial_and_unknown_ack(self):
        self.phone.record(1000,48,4,5)
        self.phone.record(2000,48,4,5)
        with self.assertRaises(ValueError):
            self.phone.sync(lambda batch:[('B',1)])
        with self.assertRaises(ValueError):
            self.phone.sync(lambda batch:self.receive(batch[1:]))
        with self.assertRaises(ValueError):
            self.phone.sync(lambda batch:dict(self.receive(batch),acceptees=[1,1]))
        self.assertEqual([p.seq for p in self.phone.batch()],[1,2])
        self.assertEqual(self.phone.sync(self.receive),2)

    def test_gpx_with_unsent_points_and_gap(self):
        with self.assertRaises(ValueError):
            self.phone.export_gpx(role='directeur')
        for ts in (1001,2001):
            self.phone.record(ts,48,3,7)
        self.phone.sync(self.receive)
        for ts in (40001,41001):
            self.phone.record(ts,48,4,8)
        doc=ET.fromstring(self.phone.export_gpx(role='directeur'))
        segments=doc.findall('.//{*}trkseg')
        self.assertEqual([len(s) for s in segments],[2,2])
        self.assertEqual(segments[0][0][0].text,'1970-01-01T00:00:01.001Z')
        self.assertEqual(len(self.phone.batch()),2)
        self.phone.record(39000,48,4,8)
        with self.assertWarns(RuntimeWarning):
            data=self.phone.export_gpx(role='directeur')
        self.assertEqual(len(ET.fromstring(data).findall('.//{*}trkseg')),3)
        with self.assertRaises(PermissionError):
            self.phone.export_gpx(role='pilote')
        self.assertEqual(len(self.phone.batch()),3)

    def test_isolated_conflict(self):
        fixes=[self.phone.record(1000+i,48,4,5) for i in range(250)]
        self.receive([replace(fixes[121],lon=3)])
        self.assertEqual(self.phone.sync(self.receive),249)
        self.assertEqual(self.phone.batch(),[])
        self.assertEqual(self.phone.db.execute('SELECT seq,cause FROM rejected').fetchall(),[(122,'conflit')])
        self.assertEqual(self.phone.db.execute('SELECT count(*) FROM fixes').fetchone()[0],250)
        self.assertEqual(self.phone.sync(self.receive),0)

    def test_invalid_neighbor(self):
        p=self.phone.record(1000,48,4,5)
        r=self.receive([replace(p,seq=2,lat=91),p])
        self.assertEqual(r['acceptees'],[1])
        self.assertEqual(r['refusees'],[dict(seq=2,cause='invalide')])

    def test_invalid_fixes(self):
        for value in (float('nan'),91,-91):
            with self.assertRaises(ValueError):
                self.phone.record(1000,value,4,0)
        self.assertFalse(self.phone.batch())

if __name__=='__main__':
    unittest.main()
