"""Executable V5 protocol model. No real GPS, credentials or network transport."""
import sqlite3
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
import math
import time
import warnings
from dataclasses import dataclass

@dataclass(frozen=True)
class Fix:
    stream: str
    seq: int
    utc_ms: int
    lat: float
    lon: float
    accuracy_m: float

    def validate(self):
        if not isinstance(self.stream,str) or not self.stream:
            raise ValueError("flux absent")
        if any(type(n) is not int or n<=0 for n in (self.seq,self.utc_ms)):
            raise ValueError("séquence ou heure invalide")
        if not all(type(n) in (float,int) and math.isfinite(n)
                   for n in (self.lat,self.lon,self.accuracy_m)):
            raise ValueError("mesure non numérique")
        if abs(self.lat)>90 or abs(self.lon)>180 or self.accuracy_m<0:
            raise ValueError("mesure hors limites")

def database(path):
    conn=sqlite3.connect(path)
    conn.execute("PRAGMA synchronous=FULL")
    conn.execute("""CREATE TABLE IF NOT EXISTS fixes(
        stream TEXT, seq INTEGER, utc_ms INTEGER, lat REAL, lon REAL, accuracy_m REAL,
        PRIMARY KEY(stream,seq))""")
    return conn

class Recorder:
    """One writer. Keep the local track after ACK for recovery and GPX export."""
    def __init__(self,path,stream):
        self.db=database(path)
        self.stream=stream
        self.db.execute("""CREATE TABLE IF NOT EXISTS receipts(
            stream TEXT, seq INTEGER, PRIMARY KEY(stream,seq))""")

        self.db.execute("""CREATE TABLE IF NOT EXISTS rejected(
            stream TEXT, seq INTEGER, cause TEXT NOT NULL, PRIMARY KEY(stream,seq))""")

    def record(self,utc_ms,lat,lon,accuracy_m):
        with self.db:
            seq=self.db.execute("SELECT COALESCE(MAX(seq),0)+1 FROM fixes WHERE stream=?",
                                (self.stream,)).fetchone()[0]
            fix=Fix(self.stream,seq,utc_ms,lat,lon,accuracy_m)
            fix.validate()
            self.db.execute("INSERT INTO fixes VALUES(?,?,?,?,?,?)",
                            (self.stream,seq,utc_ms,lat,lon,accuracy_m))
        return fix

    def export_gpx(self, *, role, max_gap_ms=30000):
        """Export recorded points, including pending fixes, without device identifiers."""
        if role!='directeur':
            raise PermissionError("export réservé au directeur de course")
        if max_gap_ms<=0:
            raise ValueError("seuil de rupture invalide")
        root=ET.Element('gpx',version='1.1',creator='Rally Control',
                        xmlns='http://www.topografix.com/GPX/1/1')
        track=ET.SubElement(root,'trk')
        previous=None
        for seq,ts,lat,lon in self.db.execute(
                'SELECT seq,utc_ms,lat,lon FROM fixes WHERE stream=? ORDER BY seq',(self.stream,)):
            if previous is not None and ts<=previous[1]:
                warnings.warn("Heure non croissante, nouveau segment GPS", RuntimeWarning)
            if previous is None or seq!=previous[0]+1 or ts<=previous[1] or ts-previous[1]>max_gap_ms:
                segment=ET.SubElement(track,'trkseg')
            point=ET.SubElement(segment,'trkpt',lat=str(lat),lon=str(lon))
            instant=datetime.fromtimestamp(ts/1000,timezone.utc)
            ET.SubElement(point,'time').text=instant.isoformat(timespec='milliseconds').replace('+00:00','Z')
            previous=(seq,ts)
        if previous is None:
            raise ValueError("aucune position à exporter")
        return ET.tostring(root,encoding='utf-8',xml_declaration=True)

    def batch(self):
        return [Fix(*row) for row in self.db.execute("""SELECT f.* FROM fixes f
            LEFT JOIN receipts r USING(stream,seq)
            LEFT JOIN rejected q USING(stream,seq)
            WHERE f.stream=? AND r.seq IS NULL AND q.seq IS NULL ORDER BY f.seq LIMIT 500""",(self.stream,))]

    def sync(self,send):
        batch=self.batch()
        if not batch:
            return 0
        # A timeout here leaves the entire batch eligible for a retry.
        receipt=send(batch)
        if (not isinstance(receipt,dict) or receipt.get('contrat')!='position/0.1'
                or receipt.get('flux')!=self.stream or type(receipt.get('recue_ms')) is not int
                or receipt['recue_ms']<=0):
            raise ValueError("accusé invalide ou étranger")
        good,bad=receipt.get('acceptees'),receipt.get('refusees')
        if not isinstance(good,list) or not isinstance(bad,list) or any(
                not isinstance(e,dict) or e.get('cause') not in ('invalide','conflit') for e in bad):
            raise ValueError("réponse illisible")
        ids=good+[e.get('seq') for e in bad]
        if (any(type(i) is not int for i in ids) or len(ids)!=len(batch)
                or set(ids)!={p.seq for p in batch}):
            raise ValueError("accusé incomplet, en double ou étranger")
        with self.db:
            self.db.executemany("INSERT OR IGNORE INTO receipts VALUES(?,?)",
                                [(self.stream,i) for i in good])
            self.db.executemany("INSERT OR IGNORE INTO rejected VALUES(?,?,?)",
                                [(self.stream,e['seq'],e['cause']) for e in bad])
        return len(good)

class Receiver:
    """The trusted scope comes from authentication, never from a client-supplied pilot id."""
    def __init__(self,path):
        self.db=database(path)

    def accept(self,authorized_stream,batch):
        if not 1<=len(batch)<=500:
            raise ValueError("taille du lot")
        if not authorized_stream or any(p.stream!=authorized_stream for p in batch):
            raise PermissionError("flux interdit")
        if any(type(p.seq) is not int or p.seq<=0 for p in batch) or len({p.seq for p in batch})!=len(batch):
            raise ValueError("séquence invalide ou dupliquée")
        accepted,rejected=[],[]
        with self.db:
            for p in batch:
                try:
                    p.validate()
                    if max(p.seq,p.utc_ms)>2**63-1:
                        raise ValueError("dépassement")
                except (ValueError,OverflowError):
                    rejected.append(dict(seq=p.seq,cause='invalide'))
                    continue
                values=(p.stream,p.seq,p.utc_ms,p.lat,p.lon,p.accuracy_m)
                self.db.execute("INSERT OR IGNORE INTO fixes VALUES(?,?,?,?,?,?)",values)
                if self.db.execute("SELECT * FROM fixes WHERE stream=? AND seq=?",
                                   values[:2]).fetchone()!=values:
                    rejected.append(dict(seq=p.seq,cause='conflit'))
                else:
                    accepted.append(p.seq)
        return dict(contrat='position/0.1',flux=authorized_stream,recue_ms=time.time_ns()//1000000,
                    acceptees=accepted,refusees=rejected)
