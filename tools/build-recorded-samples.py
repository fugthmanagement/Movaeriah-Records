import argparse, concurrent.futures, hashlib, json, math, pathlib, subprocess, urllib.parse, urllib.request
import numpy as np
from collections import defaultdict
from array import array
BASE={
 'vcsl':('sgossner/VCSL','c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e'),
 'vsco':('sgossner/VSCO-2-CE','440300901dfe9275fd84e0b7763af1f8443ae62e'),
 'fischer':('tidalcycles/sounds-tr808-fischer','85fbecf1bec32553395625ea659e2a56dfd7c0e1'),
 'guitar':('freepats/spanish-classical-guitar','6f4eb1b092acc88f5448cea1a0001bd07b971af8')
}
SR=32000
P={
 'piano':'Chordophones/Zithers/Grand Piano, Kawai/Sustains/',
 'winds':'Aerophones/Reed Aerophones/Tenor Saxophone/Non-Vibrato/',
 'bells':'Idiophones/Struck Idiophones/Tubular Bells 2/',
 'snare':'Membranophones/Struck Membranophones/Snare Drum, Modern 1/',
 'kick':'Membranophones/Struck Membranophones/Bass Drum 1/',
 'hat':'Idiophones/Struck Idiophones/Hi-Hat Cymbal/'
}
def item(key,bank,source,path,length,root=None,variant=None,rate=None):
 return dict(key=key,bank=bank,source=source,path=path,length=length,root=root,variant=variant,rate=rate)
FILES=[
 item('kick-808','drums','fischer','bd8/BD5050.WAV',.54,variant='machine'),
 item('kick-tight','drums','fischer','bd8/BD2500.WAV',.40,variant='tight'),
 item('kick-acoustic','drums','vcsl',P['kick']+'BDrumNew_hit_v3_rr1_Sum.wav',.66,variant='acoustic'),
 item('snare-808','drums','fischer','sd8/SD5050.WAV',.49,variant='machine'),
 item('snare-rim','drums','fischer','rs8/RS.WAV',.32,variant='tight'),
 item('snare-acoustic','drums','vcsl',P['snare']+'Snare2_HitSN_v5_rr1_Mid.wav',.56,variant='acoustic'),
 item('clap-808','drums','fischer','cp8/CP.WAV',.44,variant='machine'),
 item('hat-808','drums','fischer','ch8/CH.WAV',.25,variant='machine'),
 item('hat-acoustic','drums','vcsl',P['hat']+'HiHat_HitC_v3_rr1_Mid.wav',.31,variant='acoustic'),
 item('openhat-808','drums','fischer','oh8/OH50.WAV',.63,variant='machine'),
 item('openhat-acoustic','drums','vcsl',P['hat']+'HiHat_HitO_rr1_Mid.wav',.74,variant='acoustic'),
 item('sub-808','drums','fischer','bd8/BD0075.WAV',.95,32),
 item('sub-bright','drums','fischer','bd8/BD1075.WAV',.95,32),
 *[item('piano-c'+str(i),'keys-strings','vcsl',P['piano']+f'GPiano_sus_C{i}_v2_rr1_Player.wav',1.67,12*(i+1)) for i in (2,3,4,5,6)],
 item('strings-low','keys-strings','vsco','Strings/Cello Section/susvib/susvib_C3_v1_1.wav',2.2,60),
 item('strings-c4','keys-strings','vsco','Strings/Viola Section/susvib/ViolaEns_susvib_C4_v2_1.wav',2.2,60),
 item('strings-g4','keys-strings','vsco','Strings/Violin Section/susVib/VlnEns_susVib_G4_v2.wav',2.2,67),
 item('strings-c5','keys-strings','vsco','Strings/Violin Section/susVib/VlnEns_susVib_D5_v2.wav',2.03,72),
 *[item('guitar-c'+str(i),'lead','guitar',f'samples/C{i}.flac',1.16,12*(i+1)) for i in (3,4,5,6)],
 item('sax-c3','lead','vcsl',P['winds']+'BrettTenor_NV_Main_C3_vl2_rr1.wav',1.05,60),
 item('sax-c4','lead','vcsl',P['winds']+'BrettTenor_NV_Main_C4_vl2_rr1.wav',1.05,60),
 item('sax-c5','lead','vcsl',P['winds']+'BrettTenor_NV_Main_C5_vl2_rr1.wav',1.05,72),
 item('bell-c5','lead','vcsl',P['bells']+'TB_hit_C5_v2_1.wav',1.08,72),
 item('bell-e5','lead','vcsl',P['bells']+'TB_hit_E5_v2_1.wav',1.08,76),
 item('marimba-c4','lead','vsco','Percussion/Marimba/Marimba_hit_Outrigger_C4_loud_01.wav',.9,60),
 item('marimba-c6','lead','vsco','Percussion/Marimba/Marimba_hit_Outrigger_C6_loud_01.wav',.9,84),
 item('fm-c3','lead','vcsl','Electrophones/TX81Z/Clavisynth/Clavisynth_C3_vl1.wav',1.02,48),
 item('fm-c4','lead','vcsl','Electrophones/TX81Z/Clavisynth/Clavisynth_C4_vl1.wav',.78,60),
 item('fm-c5','lead','vcsl','Electrophones/TX81Z/Clavisynth/Clavisynth_C5_vl1.wav',.47,72)
]
PATCHES={
 'kick':dict(label='Recorded TR-808 / acoustic kick',kind='drum',level=.82,maxGate=.46,files=['kick-808','kick-tight','kick-acoustic']),
 'snare':dict(label='Recorded TR-808 snare, rim and acoustic snare',kind='drum',level=.65,maxGate=.40,files=['snare-808','snare-rim','snare-acoustic']),
 'clap':dict(label='Recorded TR-808 clap',kind='drum',level=.49,maxGate=.31,files=['clap-808']),
 'hat':dict(label='Recorded TR-808 and acoustic closed hi-hats',kind='drum',level=.38,maxGate=.22,files=['hat-808','hat-acoustic']),
 'openhat':dict(label='Recorded TR-808 and acoustic open hi-hats',kind='drum',level=.40,maxGate=.51,files=['openhat-808','openhat-acoustic']),
 'bass':dict(label='Recorded TR-808 low-end',kind='pitched',root=36,level=.66,maxGate=.72,attack=.009,release=.049,files=['sub-808','sub-bright']),
 'piano':dict(label='Recorded Kawai grand piano',kind='pitched',root=60,level=.64,maxGate=.96,release=.064,files=['piano-c2','piano-c3','piano-c4','piano-c5','piano-c6']),
 'pluck':dict(label='Recorded tubular bells and marimba',kind='pitched',root=72,level=.63,maxGate=.54,files=['marimba-c4','bell-c5','bell-e5','marimba-c6']),
 'pad':dict(label='Recorded cello, viola, and violin sections',kind='pitched',root=60,level=.58,maxGate=1.34,attack=.031,release=.11,files=['strings-low','strings-c4','strings-g4','strings-c5']),
 'guitar':dict(label='Recorded Spanish nylon-string guitar',kind='pitched',root=60,level=.75,maxGate=.66,files=['guitar-c3','guitar-c4','guitar-c5','guitar-c6']),
 'sax':dict(label='Recorded tenor saxophone',kind='pitched',root=64,level=.60,maxGate=.67,attack=.014,release=.065,files=['sax-c3','sax-c4','sax-c5']),
 'synth':dict(label='Recorded Yamaha TX81Z hardware synth',kind='pitched',root=60,level=.66,maxGate=.55,files=['fm-c3','fm-c4','fm-c5']),
 'mallet':dict(label='Recorded acoustic marimba',kind='pitched',root=72,level=.61,maxGate=.44,files=['marimba-c4','marimba-c6']),
 'snare-rim':dict(label='Tight TR-808 rimshot',kind='drum',level=.61,maxGate=.22,files=['snare-rim']),
 'snare-room':dict(label='Acoustic snare with room tone',kind='drum',level=.71,maxGate=.42,files=['snare-acoustic']),
 'bass-deep':dict(label='Deep recorded TR-808 sub',kind='pitched',root=36,level=.7,maxGate=.84,attack=.009,release=.068,files=['sub-808']),
 'bass-bright':dict(label='Punchy recorded TR-808 sub',kind='pitched',root=36,level=.66,maxGate=.74,attack=.004,release=.055,files=['sub-bright']),
 'bells':dict(label='Recorded tubular bells',kind='pitched',root=72,level=.49,maxGate=.86,release=.11,files=['bell-c5','bell-e5'])
}

# VCSL/VSCO do not share the FreePats octave naming convention. The
# numeric root of each recording below was checked against its spectrum.
CALIBRATED={
 'piano-c2':48,'piano-c3':59.96,'piano-c4':71.96,'piano-c5':83.99,'piano-c6':96,
 'strings-low':60,'strings-c4':72.10,'strings-g4':79.06,'strings-c5':86,
 'sax-c3':60,'sax-c4':72.01,'sax-c5':84,
 'bell-c5':84.07,'bell-e5':88.12,'marimba-c4':72.06,'marimba-c6':96.01,
 'fm-c3':72.02,'fm-c4':84.01,'fm-c5':96.01
}
def run(args, **kw):
 return subprocess.check_output(args,stderr=subprocess.DEVNULL,**kw)
def synth_pitch(x,root,sub=False):
 win=x[int(SR*(.13 if sub else .08)):int(SR*(.54 if sub else .41))]
 if len(win)<int(.07*SR): win=x
 win=win[::4]; rate=SR/4; win=win-np.mean(win)
 want=440*2**((root-69)/12)
 # Ambiguous octave conventions are resolved on the physical recording.
 bass=.55 if sub else .7
 lower=max(28 if sub else 52,want*bass)
 upper=want*(2.3 if not sub else 2.0)
 begin=max(4,int(rate/upper)); end=min(int(rate/lower),len(win)//2)
 if end<=begin: return root
 def corr(lag):
  a=win[:-lag];b=win[lag:]
  return float(np.dot(a,b)/(np.linalg.norm(a)*np.linalg.norm(b)+1e-12))
 peaks=[(corr(lag),lag) for lag in range(begin,end+1)]
 best=max(peaks)
 edge=[(c,lag) for c,lag in peaks[1:-1] if c>=.4 and c>corr(lag-1) and c>=corr(lag+1) and c>=best[0]*(.89 if sub else .91)]
 if not edge: return root
 v,lag=min(edge,key=lambda x:x[1])
 before,after=corr(lag-1),corr(lag+1)
 base=2*(before-2*v+after)
 fine=lag+(max(-.5,min(.5,(before-after)/base)) if base else 0)
 return round(69+12*math.log2(rate/fine/440),3)
def prepare(item,work):
 repo,sha=BASE[item['source']]
 url=f'https://raw.githubusercontent.com/{repo}/{sha}/'+urllib.parse.quote(item['path'])
 original=work/(item['key']+pathlib.Path(item['path']).suffix.lower())
 if not original.exists():
  req=urllib.request.Request(url,headers={'User-Agent':'Movaeriah recorded sound bank reproducibility'})
  with urllib.request.urlopen(req,timeout=40) as response:
   original.write_bytes(response.read())
 raw=run(['ffmpeg','-nostdin','-v','error','-i',str(original),'-vn','-ac','1','-ar',str(SR),'-f','f32le','-'])
 wave=np.frombuffer(raw,dtype='<f4')
 if not len(wave):raise RuntimeError('Empty recording '+item['key'])
 top=float(np.max(abs(wave)))
 threshold=max(top*(.018 if item['root'] is None else .011),.0004)
 indices=np.where(abs(wave)>threshold)[0]
 onset=max(0,int(indices[0])-int(SR*(.002 if item['root'] is None else .010))) if len(indices) else 0
 wave=np.array(wave[onset:onset+int(SR*item['length'])],dtype=np.float32)
 root=CALIBRATED.get(item['key'])
 if root is None and item['root'] is not None:root=synth_pitch(wave,item['root'],item['key'].startswith('sub-'))
 peak=float(np.max(abs(wave)))
 wave=wave*(.84/max(peak,.001))
 fade=min(len(wave)//3,int(SR*.036))
 if fade>1:wave[-fade:]*=np.linspace(1,0,fade)
 print(item['key'], 'detected midi', root, 'anchor',item['root'], 'duration',round(len(wave)/SR,3),flush=True)
 return {'data':wave,'asset':dict(sourceUrl=url,sourceId=item['source'],rawSha256=hashlib.sha256(original.read_bytes()).hexdigest(),
     **({'root':root} if root is not None else {}),**({'variant':item['variant']} if item['variant'] else {}))}
def main():
 ap=argparse.ArgumentParser()
 ap.add_argument('--work',type=pathlib.Path,required=True);ap.add_argument('--output',type=pathlib.Path,required=True)
 args=ap.parse_args();args.work.mkdir(parents=True,exist_ok=True);args.output.mkdir(parents=True,exist_ok=True)
 with concurrent.futures.ThreadPoolExecutor(max_workers=9) as pool:
  results=list(pool.map(lambda item:prepare(item,args.work),FILES))
 grouped=defaultdict(list)
 for source,result in zip(FILES,results):grouped[source['bank']].append((source,result))
 assets={}
 for bank,items in grouped.items():
  silent=np.zeros(int(SR*.08),dtype=np.float32)
  blocks=[silent]; frames=len(silent)
  name=f'recorded-{bank}.mp3'
  for item, result in items:
   raw=result['data']; meta=result['asset']
   meta.update(file=name,offset=round(frames/SR,7),duration=round(len(raw)/SR,7))
   blocks.extend([raw,silent]);frames+=len(raw)+len(silent)
   assets[item['key']]=meta
  subprocess.run(['ffmpeg','-y','-nostdin','-v','error','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-c:a','libmp3lame','-b:a','80k','-map_metadata','-1',str(args.output/name)],
    input=np.concatenate(blocks).astype('<f4').tobytes(),check=True)
  print(name,(args.output/name).stat().st_size,flush=True)
 with (args.output/'catalog.mjs').open('w') as out:
  out.write('// Generated by tools/build-recorded-samples.py; see RECORDING-CREDITS.md for source licenses.\n')
  out.write('export const assets='+json.dumps(assets,ensure_ascii=False,indent=2)+';\n')
  out.write('export const patchDefinitions='+json.dumps(PATCHES,ensure_ascii=False,indent=2)+';\n')
if __name__=='__main__':main()

