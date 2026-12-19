# Input is the Mumbai Atlas 0.3.0 data bundle ZIP inside the PyPI wheel.
import csv,io,json,sys,zipfile
z=zipfile.ZipFile(sys.argv[1])
def rows(n):
 return csv.DictReader(io.TextIOWrapper(z.open(next(p for p in z.namelist() if p.endswith(n))),encoding='utf-8-sig'))
aliases={'Chhatrapati Shivaji Maharaj Terminus':'CSMT','Guru Tegh Bahadur Nagar':'GTB Nagar','Seawoods-Darave-Karave':'Seawoods','Kandivli':'Kandivali','Nallasopara':'Nalasopara'}
coords={}
ids={}
for r in rows('mumbai_suburban_stations.csv'):
 name=r['station_name'].split(' (')[0].removesuffix(' Junction')
 name=aliases.get(name,name)
 coords[name]=[float(r['latitude']),float(r['longitude'])]
 ids[r['station_id']]=list(coords).index(name)
trains={}
for line in ['wr','cr']:
 for r in rows(line+'/data/processed/stop_times.csv'):
  t=r['departure_time'] or r['arrival_time']
  if r['station_id'] not in ids or not t or not r['train_number'].isdigit() or len(r['train_number'])!=5:continue
  h,m=map(int,t.split(':')[:2])
  a=trains.setdefault(r['train_id'],[r['train_number'],[],[]])
  a[1].append(ids[r['station_id']]);a[2].append((h*60+m)%1440)
with open('atlas.js','w') as f:
 print('// Mumbai Data Atlas, Naijil Aji / Urbionic, CC BY-SA 4.0. See README.md.',file=f)
 print('export const coords='+json.dumps(coords,separators=(',',':')),file=f)
 print('export const services='+json.dumps(list(trains.values()),separators=(',',':')),file=f)
print(len(trains),len(coords))
