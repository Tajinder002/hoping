import getpass, http.client, json, pathlib, re, shutil, time, urllib.parse
def cpu():
    values=list(map(int,pathlib.Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
    return sum(values),sum(values[3:5])
def sample():
    total,idle=cpu()
    time.sleep(1)
    t,i=cpu()
    mem={s.split(':')[0]:int(s.split()[1]) for s in pathlib.Path('/proc/meminfo').read_text().splitlines()}
    disk=shutil.disk_usage('/')
    return dict(cpu=max(0,min(100,round(100*(1-(i-idle)/max(1,t-total))))),
                ram=round(100*(1-mem['MemAvailable']/mem['MemTotal'])),
                disk=round(100*disk.used/disk.total),
                uptime=int(float(pathlib.Path('/proc/uptime').read_text().split()[0])))
import argparse, subprocess

def launch(job, cap):
    label=job.get('label')
    if not isinstance(label,str) or not re.fullmatch('[a-z0-9]{1,30}',label):
        return 'failed'
    try:
        raw=subprocess.check_output(['lxc','list','local:','--format=json'],timeout=30)
        instances=json.loads(raw)
        if not isinstance(instances,list) or len(instances)>=cap:
            return 'capacity'
        subprocess.run(['lxc','launch','ubuntu:24.04','local:alpm-'+label,
                        '-c','limits.cpu=1','-c','limits.memory=512MiB',
                        '-c','limits.processes=256','-c','security.privileged=false',
                        '-c','security.nesting=false','-d','root,size=5GiB'],
                       check=True,timeout=600)
        return 'created'
    except subprocess.TimeoutExpired:
        return 'timeout'
    except (OSError,subprocess.CalledProcessError,ValueError) as exc:
        print(exc,flush=True)
        return 'failed'

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--lxd-max',type=int,default=0,choices=range(0,101),metavar='0-100')
    cap=parser.parse_args().lxd_max
    if cap:
        subprocess.run(['lxc','list','local:'],check=True,timeout=30)
    result=None
    url=urllib.parse.urlsplit(input('Panel HTTPS origin: ').strip())
    if url.scheme!='https' or not url.hostname or url.username or url.path not in ('','/'):
        raise SystemExit('Use https://panel.example.com')
    key=getpass.getpass('Private agent key: ').strip()
    if not re.fullmatch('[0-9a-f]{64}',key): raise SystemExit('Invalid key format')
    while True:
        conn=http.client.HTTPSConnection(url.hostname,url.port,timeout=15)
        try:
            conn.request('POST','/standalone/report',json.dumps(dict(sample(),lxd=bool(cap),result=result)),{'Content-Type':'application/json','Authorization':'Bearer '+key})
            response=conn.getresponse()
            status=response.status
            if status==200 and cap:
                job=json.loads(response.read(2048))
                if isinstance(job,dict) and type(job.get('id')) is int:
                    result=dict(id=job['id'],state=launch(job,cap))
                    print(result,flush=True)
                    continue
            if status==204:
                result=None
            print('Report accepted' if status==204 else 'HTTP '+str(status),flush=True)
            if status==401: break
        except (ValueError,OSError,http.client.HTTPException) as exc:
            print(type(exc).__name__,flush=True)
        finally: conn.close()
        time.sleep(30)
