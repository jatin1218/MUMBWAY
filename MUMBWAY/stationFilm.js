// Shared Mumbai landmarks are illustrative, not views from individual platforms.
export const highlights=[
 ['coast','Rajabai Clock Tower','Churchgate','Churchgate'],
 ['marine','Marine Drive','Marine Lines','Marine Lines|Charni Road|Grant Road|Mumbai Central|Mahalaxmi'],
 ['heritage','Chhatrapati Shivaji Maharaj Terminus','CSMT','CSMT|Masjid|Sandhurst Road|Byculla|Chinchpokli|Dockyard Road|Reay Road|Cotton Green|Sewri|Vadala Road|GTB Nagar|Chunabhatti'],
 ['temple','Siddhivinayak Temple','Dadar','Prabhadevi|Dadar|Lower Parel|Parel|Currey Road|Matunga|Matunga Road|Sion'],
 ['bridge','Bandra–Worli Sea Link','Bandra','Bandra|Khar Road|Mahim|Kurla|Chembur|Govandi|Tilak Nagar|Mankhurd|Vashi|Sanpada|Juinagar|Nerul|Seawoods|CBD Belapur|Kharghar|Mansarovar|Khandeshwar|Panvel'],
 ['juhu','Juhu Beach','Vile Parle','Vile Parle|Santacruz|Andheri|Jogeshwari|Ram Mandir'],
 ['kanheri','Kanheri Caves','Borivali','Goregaon|Malad|Kandivali|Borivali|Dahisar|Mira Road|Bhayandar|Naigaon|Vasai Road|Nalasopara|Virar'],
 ['powai','Powai Lake','Kanjurmarg','Vidyavihar|Ghatkopar|Vikhroli|Kanjurmarg|Bhandup|Nahur|Mulund|Thane|Kalwa|Mumbra|Diva|Kopar|Dombivli|Thakurli|Kalyan']
]
export const views=Object.fromEntries(highlights.flatMap(([key,title,,stops])=>stops.split('|').map(s=>[s,[key,title]])))
export const stationFilm=s=>views[s]?.[0]||'coast'
