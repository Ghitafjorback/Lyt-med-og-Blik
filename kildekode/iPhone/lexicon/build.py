"""Build the offline Danish Piper supplement from NST (CC0) and CMUdict.

Usage: python build.py nst-da.lex cmudict.dict path/to/espeak-ng.dll
No signing secrets or network required. Only the resulting da_dict ships.
"""
from pathlib import Path
from collections import defaultdict, Counter
import ctypes, hashlib, json, os, re, shutil, struct, sys, tempfile

HERE = Path(__file__).resolve().parent
DATA = HERE.parent/'modules/lyt/ios/Lyt.bundle/vits-da/espeak-ng-data'
WEIGHTS = {tuple(key):(sound,frequency,count) for key,sound,frequency,count in
           json.loads((HERE/'nst-map.json').read_text(encoding='utf8'))}
IPA = {'a':'&','ɑ':'A','ɒ':'O','ɔ':'0','ə':'@-','ʌ':'V','œ':'W','ε':'?E','ɛ':'E',
       'ɡ':'g','ʁ':'R','ʃ':'S','ʒ':'Z','ʋ':'v','ʔ':'?','ð':'D','ŋ':'N','ɐ':'r','̯':'','ː':':'}
CMU = dict(AA='A', AE='&', AH='V', AO='O', AW='Aw', AY='Aj', B='b', CH='tS', D='d',
           DH='D', EH='?E', ER='V', EY='ej', F='f', G='g', HH='h', IH='?e', IY='i',
           JH='dZ', K='k', L='l', M='m', N='n', NG='N', OW='ow', OY='Oj', P='p',
           R='R', S='s', SH='S', T='t', TH='t', UH='?u', UW='u', V='v', W='w',
           Y='j', Z='s', ZH='S')

def danish(raw):
    # Align stress with the vowel, preserving the Danish voice's sound inventory.
    parts, stresses = [], []
    for syllable in raw.split('$'):
        stress = "'" if '"' in syllable else ',' if '%' in syllable else ''
        units = syllable.replace('"','').replace('%','').replace("s'",'Š').replace("'","")
        for i,k in enumerate(units):
            if k in '?:':
                continue
            if k in 'aiyeEAuOoQ296@':
                parts.append(k + (':' if units[i+1:].startswith(':') else '') + ('?' if '?' in units else ''))
                stresses.append(stress)
                stress = ''
            else:
                parts.append(k)
                stresses.append('')
    result = ''
    for i,k in enumerate(parts):
        left = parts[i-1] if i else '^'
        right = parts[i+1] if i+1<len(parts) else '$'
        keys = [(left,k,right),(left,k),(k,right,'>'),(k,)]
        choices = [WEIGHTS[key] for key in keys if key in WEIGHTS]
        if not choices:
            return ''
        sound,confidence,_ = max(choices,key=lambda p:p[1]*p[2]/(p[2]+6))
        if confidence < .85:
            return ''
        result += stresses[i] + ''.join(IPA.get(ch,ch) for ch in sound)
    # Preserve Danish unaspirated stops following s in the model's alphabet.
    result = result.replace('sb','sp').replace('sg','sk').replace('sd','st')
    return result if result.count("'")==1 else ''

def english(word,raw):
    result = ''
    units=raw.split()
    for i,unit in enumerate(units):
        phone = CMU.get(unit.rstrip('012'))
        if not phone:
            return ''
        if unit.endswith('1'):
            result += "'"
        if unit=='AH0':
            phone = '&' if i==len(units)-1 and word.endswith('a') else '@-'
            if i and units[i-1] in ('SH','CH','JH'):
                phone='?i'
        if unit=='R' and i and units[i-1][-1].isdigit() and (i+1==len(units) or not units[i+1][-1].isdigit()):
            phone='r'
        result+=phone
    return result if result.count("'")==1 else ''

def entries(nst,cmu):
    groups=defaultdict(set)
    for line in nst.read_text(encoding='cp1252').splitlines():
        p=line.split(';')
        if len(p)>14 and p[0]:
            groups[p[0].lower()].add((p[1].split('|')[0],p[11],p[14]))
    en=defaultdict(list)
    for line in cmu.read_text(encoding='utf8').splitlines():
        key,sound=line.split(' ',1)
        en[re.sub(r'\(\d+\)$','',key)].append(sound.split('#')[0].strip())
    print('NST',len(groups),'CMU',len(en))
    for word in sorted(groups.keys() | en.keys()):
        if not re.fullmatch('[a-zæøå]{4,30}',word) or len(word.encode())>40:
            continue
        roles=groups.get(word,set())
        kinds={k for k,s,l in roles}
        forms={s for k,s,l in roles}
        if kinds=={'NN'} and len(forms)==1:
            ph=danish(next(iter(forms)))
            if ph:
                yield word,ph,'$only'
        # Never route ordinary Danish words to English. Preserve domestic
        # proper names and ambiguous all-Danish spellings.
        if word in en and (not roles or (kinds=={'PM'} and all(lang!='DAN' for _,_,lang in roles))):
            if 'aa' in word or not word.isascii():
                continue
            ph=english(word,en[word][0])
            if ph:
                yield word,ph,'$only $capital'

def unpack(data):
    count,end=struct.unpack_from('<II',data)
    if count!=1024 or not 8<end<len(data):
        raise ValueError('Unexpected eSpeak dictionary format')
    pos=8
    groups=[]
    for _ in range(count):
        bucket=[]
        while data[pos]:
            length=data[pos]
            if length<3 or pos+length>=end:
                raise ValueError('Invalid record')
            bucket.append(data[pos:pos+length])
            pos+=length
        groups.append(bucket)
        pos+=1
    if pos!=end:
        raise ValueError('Invalid boundary')
    return groups,data[end:]

def merge(base,extra,expected):
    # The supplied Piper package has specific rules and phoneme data. Keep
    # every existing entry and the complete original rule block byte for byte.
    old,rules=unpack(base)
    added,_=unpack(extra)
    if sum(map(len,added))!=expected:
        raise ValueError('Entry count mismatch')
    def key(r):
        return r[1]&127,r[2:2+(r[1]&63)]
    result=bytearray()
    stats=Counter()
    for original,new in zip(old,added):
        taken={key(r) for r in original}
        result.extend(b''.join(original))
        for r in new:
            if key(r) in taken:
                continue
            if r[1]&128 or (r[-1]!=46 and r[-2:]!=bytes([46,41])):
                raise ValueError('Unexpected eSpeak flags')
            stats['CMU' if r[-1]==41 else 'NST']+=1
            result.extend(r)
        result.append(0)
    print('Added',dict(stats))
    return struct.pack('<II',1024,len(result)+8)+result+rules

def build(nst,cmu,library):
    base=(HERE/'base.da').read_bytes()
    if hashlib.sha256(base).hexdigest()!='fe0c21895b4844868612f9ea846bc6010e30b5dd1f4cb1567459d73d2792a8ac':
        raise ValueError('Wrong base dictionary')
    lines=[' '.join(row) for row in entries(nst,cmu)]
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)
        local=folder/DATA.name
        shutil.copytree(DATA,local)
        (local/'da_dict').write_bytes(base)
        (folder/'da_list').write_text('\n'.join(lines)+'\n',encoding='utf8',newline='\n')
        (folder/'da_rules').write_text('.group a\n a  &\n',encoding='ascii')
        lib=ctypes.CDLL(str(library.resolve()))
        lib.espeak_Info.restype=ctypes.c_char_p
        if lib.espeak_Info(None)!=b'1.52.0' or lib.espeak_Initialize(2,0,os.fsencode(tmp),0)<=0 or lib.espeak_SetVoiceByName(b'da')!=0:
            raise RuntimeError('Expected eSpeak NG 1.52.0 and Danish voice')
        lib.espeak_CompileDictionary(os.fsencode(tmp+os.sep),None,0)
        data=merge(base,(local/'da_dict').read_bytes(),len(lines))
        unpack(data)
    (DATA/'da_dict').write_bytes(data)
    print(len(data),hashlib.sha256(data).hexdigest())

if __name__=='__main__':
    build(*map(Path,sys.argv[1:]))
