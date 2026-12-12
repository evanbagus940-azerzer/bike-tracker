
// @ts-nocheck

const $ = id => document.getElementById(id);

// MAP
const map = L.map('map').setView([-6.99,110.42],14);

L.tileLayer(
 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
 {
  attribution:'© OpenStreetMap'
 }
).addTo(map);

let trackingRoute = L.polyline([], {
 color:'#55df9b',
 weight:5
}).addTo(map);

let plannedRoute = L.polyline([], {
 color:'#38a9ff',
 weight:6
}).addTo(map);

let marker = null;
let destinationMarkers = [];

// TRACKING
let running = false;
let watch = null;
let timer = null;

let distance = 0;
let speed = 0;
let maxSpeed = 0;

let startTime = 0;
let elapsed = 0;
let lastPosition = null;

// NAVIGATION
let routeStops = [];
let nextStopIndex = 0;

// DISTANCE CALCULATION
function getDistance(a,b) {
 const R = 6371000;
 const rad = x => x*Math.PI/180;

 const dLat = rad(b.lat-a.lat);
 const dLon = rad(b.lng-a.lng);

 const x =
  Math.sin(dLat/2)**2 +
  Math.cos(rad(a.lat)) *
  Math.cos(rad(b.lat)) *
  Math.sin(dLon/2)**2;

 return R*2*Math.atan2(
  Math.sqrt(x),
  Math.sqrt(1-x)
 );
}

// DISPLAY
function updateDisplay() {
 let seconds = elapsed;

 if(running) {
  seconds = Math.floor(
   (Date.now()-startTime)/1000
  );
 }

 const h = Math.floor(seconds/3600);
 const m = Math.floor((seconds%3600)/60);
 const s = seconds%60;

 $('duration').textContent =
  [h,m,s].map(x=>String(x).padStart(2,'0')).join(':');

 $('distance').textContent =
  (distance/1000).toFixed(2)+' km';

 $('speed').textContent =
  speed.toFixed(1)+' km/h';

 $('maxSpeed').textContent =
  maxSpeed.toFixed(1)+' km/h';

 const avg = seconds>0
  ? (distance/1000)/(seconds/3600)
  : 0;

 $('average').textContent =
  avg.toFixed(1)+' km/h';
}

// START GPS
function startTracking() {
 if(running) return;

 if(!navigator.geolocation) {
  $('status').textContent='GPS tidak didukung';
  return;
 }

 running=true;
 startTime=Date.now()-elapsed*1000;

 $('status').textContent='Mencari GPS...';

 watch=navigator.geolocation.watchPosition(
  position => {
   const c=position.coords;

   const p={
    lat:c.latitude,
    lng:c.longitude
   };

   $('accuracy').textContent=
    'Akurasi: '+Math.round(c.accuracy)+' meter';

   if(c.accuracy>35) {
    $('status').textContent='GPS kurang akurat';
    return;
   }

   if(lastPosition) {
    const d=getDistance(lastPosition,p);

    if(d>0 && d<150) {
     distance+=d;
    }
   }

   lastPosition=p;

   speed=c.speed!==null
    ? Math.max(0,c.speed*3.6)
    : 0;

   maxSpeed=Math.max(maxSpeed,speed);

   trackingRoute.addLatLng([p.lat,p.lng]);

   if(!marker) {
    marker=L.marker([p.lat,p.lng])
     .addTo(map).bindPopup('Posisi sepeda');
   } else {
    marker.setLatLng([p.lat,p.lng]);
   }

   map.panTo([p.lat,p.lng]);

   checkNextStop(p);

   $('status').textContent='GPS aktif • Tracking berjalan';

   updateDisplay();
  },

  error => {
   $('status').textContent='GPS error: '+error.message;
  },

  {
   enableHighAccuracy:true,
   maximumAge:1000,
   timeout:20000
  }
 );

 timer=setInterval(updateDisplay,1000);
}

// STOP GPS
function stopTracking() {
 if(!running) return;

 elapsed=Math.floor(
  (Date.now()-startTime)/1000
 );

 running=false;

 if(watch!==null) {
  navigator.geolocation.clearWatch(watch);
  watch=null;
 }

 clearInterval(timer);
 speed=0;

 $('status').textContent='Perjalanan selesai';
 updateDisplay();
}

// RESET
function resetTracking() {
 stopTracking();

 distance=0;
 speed=0;
 maxSpeed=0;
 elapsed=0;
 lastPosition=null;

 trackingRoute.setLatLngs([]);

 if(marker) {
  map.removeLayer(marker);
  marker=null;
 }

 updateDisplay();
 $('status').textContent='GPS belum aktif';
}

// ADD LOCATION
function addDestination() {
 const input=document.createElement('input');

 input.className='destination';

 const number=
  document.querySelectorAll('.destination').length+1;

 input.placeholder='Lokasi '+number;

 $('destinations').appendChild(input);
}

// SEARCH LOCATION
async function searchPlace(name) {
 const url='https://nominatim.openstreetmap.org/search?'+
  new URLSearchParams({
   q:name,
   format:'json',
   limit:1,
   countrycodes:'id'
  });

 const response=await fetch(url);

 if(!response.ok) {
  throw new Error('Gagal mencari lokasi');
 }

 const data=await response.json();

 if(!data.length) {
  throw new Error('Lokasi tidak ditemukan: '+name);
 }

 return {
  lat:Number(data[0].lat),
  lng:Number(data[0].lon),
  name:name
 };
}

// GET CURRENT GPS
function getCurrentGPS() {
 return new Promise((resolve,reject)=>{
  navigator.geolocation.getCurrentPosition(
   pos=>resolve({
    lat:pos.coords.latitude,
    lng:pos.coords.longitude,
    name:'Lokasi awal'
   }),
   reject,
   {
    enableHighAccuracy:true,
    timeout:20000,
    maximumAge:0
   }
  );
 });
}

// BUILD ROUTE
async function buildRoute() {
 try {
  const names=[
   ...document.querySelectorAll('.destination')
  ].map(x=>x.value.trim()).filter(Boolean);

  if(!names.length) {
   throw new Error('Masukkan minimal satu tujuan');
  }

  $('routeStatus').textContent='Mencari GPS...';

  const places=[await getCurrentGPS()];

  for(let i=0;i<names.length;i++) {
   $('routeStatus').textContent='Mencari lokasi '+(i+1);
   places.push(await searchPlace(names[i]));
  }

  $('routeStatus').textContent='Menghitung rute sepeda...';

  const lonlats=places.map(p=>
   `${p.lng},${p.lat}`
  ).join('|');

  const url='https://brouter.de/brouter?'+
   new URLSearchParams({
    lonlats:lonlats,
    profile:'trekking',
    alternativeidx:'0',
    format:'geojson'
   });

  const response=await fetch(url);

  if(!response.ok) {
   throw new Error('BRouter gagal menghitung rute');
  }

  const data=await response.json();
  const feature=data.features?.[0];

  if(!feature) {
   throw new Error('Jalur tidak ditemukan');
  }

  const coords=feature.geometry.coordinates;

  const points=coords.map(c=>[c[1],c[0]]);

  plannedRoute.setLatLngs(points);

  let total=0;

  for(let i=1;i<points.length;i++) {
   total+=getDistance(
    {lat:points[i-1][0],lng:points[i-1][1]},
    {lat:points[i][0],lng:points[i][1]}
   );
  }

  $('routeDistance').textContent=
   (total/1000).toFixed(2)+' km';

  destinationMarkers.forEach(m=>map.removeLayer(m));
  destinationMarkers=[];

  places.forEach((p,i)=>{
   destinationMarkers.push(
    L.marker([p.lat,p.lng])
     .addTo(map)
     .bindPopup(
      i===0?'START':'TUJUAN '+i+': '+p.name
     )
   );
  });

  routeStops=places.slice(1);
  nextStopIndex=0;

  map.fitBounds(plannedRoute.getBounds());

  $('routeStatus').textContent='Rute berhasil dibuat!';
  updateNextStop();

 } catch(error) {
  $('routeStatus').textContent='Error: '+error.message;
 }
}

// NEXT DESTINATION
function updateNextStop() {
 if(nextStopIndex>=routeStops.length) {
  $('nextStop').textContent='Semua tujuan selesai!';
  return;
 }

 $('nextStop').textContent=
  'Tujuan berikutnya: '+routeStops[nextStopIndex].name;
}

// CHECK ARRIVAL
function checkNextStop(position) {
 if(nextStopIndex>=routeStops.length) return;

 const target=routeStops[nextStopIndex];

 if(getDistance(position,target)<=50) {
  nextStopIndex++;
  updateNextStop();

  alert('Tujuan tercapai! Lanjut ke tujuan berikutnya.');
 }
}

// BUTTONS
$('start').onclick=startTracking;
$('stop').onclick=stopTracking;
$('reset').onclick=resetTracking;
$('add').onclick=addDestination;
$('build').onclick=buildRoute;

updateDisplay();
