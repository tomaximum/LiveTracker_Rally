"""100 distinct pilot streams catching up after 40 minutes. No HTTP or real GPS."""
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
from sync import Fix, Receiver

def bench():
    count, duration, batch_size = 100, 2400, 100
    with TemporaryDirectory() as work:
        server=Receiver(Path(work)/'pc.sqlite')
        start=perf_counter()
        attempts=0
        try:
            for offset in range(0,duration,batch_size):
                for pilot in range(count):
                    stream=f'rally-A-{pilot}'
                    batch=[Fix(stream,i+1,1700000000000+1000*i,
                               48+pilot/1000,4+i/100000,5)
                           for i in range(offset,offset+batch_size)]
                    # The first response for each pilot goes missing. Resend unchanged.
                    if offset==0:
                        server.accept(stream,batch)
                        attempts+=1
                    reply=server.accept(stream,batch)
                    attempts+=1
                    assert reply['acceptees']==[p.seq for p in batch] and not reply['refusees']
            db=server.db
            rows=db.execute("""SELECT stream,count(*),min(seq),max(seq) FROM fixes
                               GROUP BY stream""").fetchall()
            assert len(rows)==count
            for stream,n,first,last in rows:
                assert (n,first,last)==(duration,1,duration),stream
            print(f'{count} streams, {attempts} batches, {duration*count} unique fixes, '
                  f'{perf_counter()-start:.2f} seconds including verification')
        finally:
            server.db.close()

if __name__=='__main__':
    bench()
