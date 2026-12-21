"""Shared chart enrichment. Requires pyswisseph==2.10.3.2; no network or DB."""
import datetime as dt
import hashlib
import json
import math
import swisseph as swe

VERSION = 'natal-relocation-v2'
PLANETS = ['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto']
ASPECTS = [('conjunction',0,8),('sextile',60,4),('square',90,6),('trine',120,6),('opposition',180,8)]

def separation(a,b):
    return abs((a-b+180)%360-180)

def fingerprint(birth,cities):
    return hashlib.sha256(json.dumps({'birth':birth,'cities':cities},sort_keys=True,separators=(',',':')).encode()).hexdigest()

def calculate(report,dataset):
    birth=report['birthData']
    local=dt.datetime(birth['year'],birth['month'],birth['day'],birth['hour'],birth['minute'])
    utc=local-dt.timedelta(hours=birth['timezone'])
    jd=swe.julday(utc.year,utc.month,utc.day,utc.hour+utc.minute/60+utc.second/3600)
    positions={}
    mc_errors={}
    for name in PLANETS:
        planet=getattr(swe,name.upper())
        values,flags=swe.calc_ut(jd,planet,swe.FLG_MOSEPH|swe.FLG_SPEED)
        if not flags & swe.FLG_MOSEPH:
            raise ValueError('Unexpected ephemeris backend')
        positions[name]={'longitude':values[0],'latitude':values[1],'speed':values[3]}
        equatorial,_=swe.calc_ut(jd,planet,swe.FLG_MOSEPH|swe.FLG_EQUATORIAL)
        expected=(equatorial[0]-swe.sidtime(jd)*15+180)%360-180
        line=next(line for line in report['lines'] if line['id']==name.lower()+'-mc')
        mc_errors[name]=separation(expected,line['points'][0]['lng'])
        if mc_errors[name]>.02:
            raise ValueError(f'{name}: local positions do not agree with the map calculation')
    aspects=[]
    for i,first in enumerate(PLANETS):
        for second in PLANETS[i+1:]:
            angle=separation(positions[first]['longitude'],positions[second]['longitude'])
            for kind,target,limit in ASPECTS:
                orb=abs(angle-target)
                if orb<=limit:
                    aspects.append({'first':first,'second':second,'kind':kind,'orb':orb,'strength':1-orb/limit})
                    break
    eps=swe.calc_ut(jd,swe.ECL_NUT,swe.FLG_MOSEPH)[0][0]
    system = b'P'
    try:
        swe.houses_ex(jd,birth['latitude'],birth['longitude'],system)
    except swe.Error:
        system = b'E'  # Explicit equal-house fallback, used consistently in every chart.
    def chart(latitude,longitude):
        if not -90<latitude<90 or not -180<=longitude<=180:
            raise ValueError('Invalid coordinates')
        cusps,angles=swe.houses_ex(jd,latitude,longitude,system)
        houses={}
        for name,position in positions.items():
            house=swe.house_pos(angles[2],latitude,eps,(position['longitude'],position['latitude']),system)
            if not math.isfinite(house) or not 1<=house<13:
                raise ValueError('Invalid house position')
            houses[name]={'number':math.floor(house),'position':house}
        return {'latitude':latitude,'longitude':longitude,'cusps':list(cusps),'ascendant':angles[0],'midheaven':angles[1],'houses':houses}
    natal=chart(birth['latitude'],birth['longitude'])
    relocations={}
    for city in dataset['cities']:
        key=city['city']+'|'+city['country']
        try:
            relocations[key]={'available':True,**chart(city['latitude'],city['longitude'])}
        except swe.Error:
            # Placidus may be undefined at polar latitudes. Never switch house systems silently.
            relocations[key]={'available':False,'reason':'house-calculation-unavailable','latitude':city['latitude'],'longitude':city['longitude']}
    return {'version':VERSION,'approximate':bool(report.get('approximate')), 'fingerprint':fingerprint(birth,dataset['cities']),'birthData':birth,
        'engine':{'library':'pyswisseph','version':swe.version,'ephemeris':'Moshier','zodiac':'tropical','houseSystem':'Placidus' if system==b'P' else 'Equal'},
        'utc':utc.isoformat()+'Z','julianDay':jd,'positions':positions,'aspects':aspects,'natal':natal,'relocations':relocations,
        'verification':{'mcErrorsDegrees':mc_errors,'maxMcErrorDegrees':max(mc_errors.values())}}

