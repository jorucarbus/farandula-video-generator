# Baja un tramo PASADO de un directo de YouTube que sigue al aire (segmentos DASH, hasta ~4,5-5 dias atras).
# python rebobinar.py <url> video|audio|audio-alto|<itag> <inicio ISO con zona> <minutos> <salida>
import sys,datetime,urllib.request,concurrent.futures as cf,time,yt_dlp
url,itag,ini,mins,sal=sys.argv[1:6]
ITAGS={'video':['137','248','136','247','135'],'audio':['139','140'],'audio-alto':['140','139']}.get(itag,[itag])
# inicio 'sq:N' = empezar en ese trozo exacto: video y audio DEBEN usar el mismo, o quedan desfasados 5 s
t0=0 if ini.startswith('sq:') else datetime.datetime.fromisoformat(ini).timestamp()
def fuente():
    i=yt_dlp.YoutubeDL({'quiet':True,'no_warnings':True,'live_from_start':True}).extract_info(url,download=False,process=False)
    F={str(x['format_id']).split('-')[0]:x for x in i.get('formats') or [] if x.get('is_from_start')}
    f=next((F[k] for k in ITAGS if k in F),None)
    if not f: sys.exit('YouTube no ofrece rebobinar este directo (ya termino o no guarda lo anterior)')
    return f['url'],f.get('http_headers') or {}
U,H=fuente()
def pedir(q=None):
    for k in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(U+('' if q is None else '&sq=%d'%q),headers=H),timeout=40) as z: return z.read(),z.headers
        except Exception as e:
            if k==4: return None,str(e)
            time.sleep(2*(k+1))
_,h=pedir()
if isinstance(h,str): sys.exit('YouTube no respondio: '+h)
cab=int(h['X-Head-Seqnum']); dur=int(h['X-Head-Time-Sec'])/cab; ahora=int(h['X-Walltime-Ms'])/1000
a=int(ini[3:]) if ini.startswith('sq:') else cab-round((ahora-t0)/dur); n=round(float(mins)*60/dur); print('segmentos',a,'a',a+n,'de',cab,'| %.3f s cada uno'%dur,flush=True)
if a<0: sys.exit('ese momento ya no esta disponible')
mal=0
with open(sal,'wb') as o, cf.ThreadPoolExecutor(4) as ex:
    for b in range(a,a+n,200):
        for q,(d,e) in zip(range(b,min(b+200,a+n)),ex.map(pedir,range(b,min(b+200,a+n)))):
            if d: o.write(d)
            else: mal+=1; print('falta',q,e,flush=True)
        if mal>20: sys.exit('demasiados fallos')
        print(b-a+200,'/',n,flush=True)
print('listo, faltan',mal)
