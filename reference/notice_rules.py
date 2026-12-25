import re
ST=["Gombak","Taman Melati","Wangsa Maju","Sri Rampai","Setiawangsa","Jelatek","Dato' Keramat","Damai","Ampang Park","KLCC","Kampung Baru","Dang Wangi","Masjid Jamek","Pasar Seni","KL Sentral","Bangsar","Abdullah Hukum","Kerinchi","Universiti","Taman Jaya","Asia Jaya","Taman Paramount","Taman Bahagia","Kelana Jaya","Lembah Subang","Ara Damansara","Glenmarie","Subang Jaya","SS ?15","SS ?18","USJ 7","Taipan","Wawasan","USJ 21","Alam Megah","Subang Alam","Putra Heights"]
A="("+"|".join(ST)+")"; P=r"(?:Stesen |stesen |LRT )?"
fix=lambda s: re.sub(r"^SS ?(\d+)$",r"SS \1",s)
def turn(t,frm):
    m=re.search(rf"(?:Tren dari|Trains from) {P}{frm}(?: Station)? (?:akan berpatah balik di|will turn back at) {P}{A}",t,re.I)
    return fix(m[1]) if m else None
def bus(t):
    m=re.search(rf"(?:\bbas\b|\bbus(?:es)?\b)[^.:]*?(?:antara|dari|between|from) {P}{A}([^.:]*)",t,re.I)
    if not m: return None
    r=re.findall(A,m[2],re.I)
    return (fix(m[1]),fix(r[-1])) if r else None
def notice(t):
    g,p,b=turn(t,"Gombak"),turn(t,"Putra Heights"),bus(t)
    manual=re.search(r"dipandu secara manual|manually|operate manually",t,re.I)
    done=re.search(r"telah selesai|Service Restored|resumed|ditamatkan|returned to normal|kembali beroperasi",t,re.I)
    if g or p: st="split"
    elif manual: st="slow"
    elif done: st="restored"
    elif b: st="split"
    elif re.search(r"kelewatan|delay|perlahan|terhad",t,re.I): st="slow"
    else: st="info"
    return st,g,p,b
def speech(t):
    n=r"(\d+)"
    m=re.search(n,t); have=int(m[1]) if m else None
    w=re.search(n+r" ?(?:minit|min|\u5206\u949f)",t); wait=int(w[1]) if w else (30 if "setengah jam" in t else 60 if "\u4e00\u4e2a\u5c0f\u65f6" in t else None)
    l=re.search(n+r" (?:\u8f86\u8fd8|lagi|coming)|another "+n,t); later=int(next(x for x in l.groups() if x)) if l else 0
    b=re.search(n+r" breakdown|\u501f\u4e86 "+n,t); off=int(next(x for x in b.groups() if x)) if b else 0
    if have is not None: have-=off
    if "\u5176\u4e2d" in t and have is not None: have-=later
    return have,later,wait
