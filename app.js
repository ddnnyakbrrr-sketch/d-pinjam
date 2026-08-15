/* ====================== D PINJAM — PWA CLIENT ====================== */
var CONFIG  = window.DPINJAM_CONFIG || {};
var API_URL = (CONFIG.API_URL || '').trim();
var USE_MOCK = !API_URL || /PASTE|exec_disini/i.test(API_URL);

var TOKEN = localStorage.getItem('dpinjam_token') || '';
var USER  = null;
var STATE = { pangkalan: [], lastTrx: [], lastMon: [], supir: [], lastFilter: null };

/* ---------- API layer: fetch ke Google Apps Script (atau mock) ---------- */
async function api(action, payload){
  if (USE_MOCK) return MOCK(action, payload || {});
  payload = payload || {};
  // 1) Coba POST text/plain (header default fetch → tanpa CORS preflight di GAS)
  try{
    var res = await fetch(API_URL, { method:'POST', body: JSON.stringify({ action:action, token:TOKEN, payload:payload }) });
    var txt = await res.text();
    try { return JSON.parse(txt); } catch(e){}
  }catch(e){}
  // 2) Fallback GET (kecuali upload foto yang datanya besar)
  if (action !== 'uploadFoto'){
    try{
      var url = API_URL + (API_URL.indexOf('?')<0?'?':'&')
        + 'action=' + encodeURIComponent(action)
        + '&token=' + encodeURIComponent(TOKEN)
        + '&payload=' + encodeURIComponent(JSON.stringify(payload));
      var res2 = await fetch(url);
      var txt2 = await res2.text();
      try { return JSON.parse(txt2); } catch(e){}
    }catch(e){}
  }
  return { ok:false, error:'Gagal terhubung ke server. Cek API_URL di config.js & koneksi internet.' };
}

/* ---------- cache lokal (biar buka & pindah halaman instan) ---------- */
function cacheSet(k,v){ try{ localStorage.setItem('dpc_'+k, JSON.stringify(v)); }catch(e){} }
function cacheGet(k){ try{ return JSON.parse(localStorage.getItem('dpc_'+k)); }catch(e){ return null; } }
function cacheClear(){ ['user','dashboard','pangkalan','monitoring','supir'].forEach(function(k){ localStorage.removeItem('dpc_'+k); }); }

/* ---------- util ---------- */
function $(id){ return document.getElementById(id); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function fmtNum(n){ return Number(n||0).toLocaleString('id-ID'); }
function fmtTgl(s){ if(!s)return'-'; var m=String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); if(!m)return s;
  var b=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']; return parseInt(m[3],10)+' '+b[parseInt(m[2],10)-1]+' '+m[1]; }
function todayISO(){ var d=new Date(),o=d.getTimezoneOffset(); return new Date(d.getTime()-o*60000).toISOString().slice(0,10); }
function toast(msg,isErr){ var t=$('toast'); t.textContent=msg; t.className='toast '+(isErr?'err ':'')+'show'; clearTimeout(t._t); t._t=setTimeout(function(){ t.className='toast '+(isErr?'err':''); },2600); }

/* ====================== ANTI COPY-PASTE ====================== */
['copy','cut','contextmenu','selectstart','dragstart'].forEach(function(ev){ document.addEventListener(ev,function(e){ var t=e.target; if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.isContentEditable))return; e.preventDefault(); }); });
document.addEventListener('keydown',function(e){ var t=e.target,inField=t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'); var k=(e.key||'').toLowerCase();
  if((e.ctrlKey||e.metaKey)&&['c','x','s','u','p'].indexOf(k)>=0&&!(inField&&['c','x'].indexOf(k)>=0)){ e.preventDefault(); } });

/* ====================== BOOT ====================== */
window.addEventListener('DOMContentLoaded', boot);
async function boot(){
  injectLogos();
  $('yr').textContent = new Date().getFullYear();
  $('loginHint').innerHTML = USE_MOCK ? 'Mode demo: <b>admin / admin123</b> atau <b>budi / budi</b>' : '';
  bindEvents();
  registerSW();
  initInstall();

  if (TOKEN){
    // 1) tampilkan dari cache dulu (instan)
    var cu = cacheGet('user');
    if (cu){
      applyUser(cu);
      STATE.pangkalan = cacheGet('pangkalan') || [];
      STATE.supir = cacheGet('supir') || [];
      fillPangkalanDatalist();
      var cd = cacheGet('dashboard'); if (cd) renderDashboard(cd);
      showApp(); showPage('dashboard');   // tampilkan cache instan — TANPA nembak server
    }
    // 2) segarkan dari server (satu panggilan; bootstrap sudah membawa data dashboard)
    var r = await api('bootstrap');
    if (r && r.ok){ onBootstrap(r); }
    else if (r && r.error==='SESSION_EXPIRED'){ doLogout(false); }
    else if (!cu){ showLogin(); }   // tidak ada cache & gagal → minta login
  } else {
    setTimeout(showLogin, 300);
  }
}

function showLogin(){ $('splash').classList.add('hidden'); $('app').classList.add('hidden'); $('loginScreen').classList.remove('hidden'); }
function showApp(){ $('splash').classList.add('hidden'); $('loginScreen').classList.add('hidden'); $('app').classList.remove('hidden'); if(USE_MOCK) $('demoBanner').classList.remove('hidden'); }

function applyUser(u){
  USER = u;
  $('userName').textContent = u.nama;
  $('userRole').textContent = u.role;
  $('trxSupirInfo').textContent = u.nama + (u.nopol && u.nopol!=='-' ? ' • '+u.nopol : '');
  // menu khusus admin (Cari & panel Admin) — supir/kernet hanya Beranda, Input, Pinjaman
  var isAdmin = u.role==='admin';
  document.querySelectorAll('.nav-admin').forEach(function(el){ el.classList.toggle('hidden', !isAdmin); });
  // admin view-only: menu Input hanya untuk supir/kernet
  document.querySelectorAll('.nav-supir').forEach(function(el){ el.classList.toggle('hidden', isAdmin); });
}
function onBootstrap(r){
  applyUser(r.user); cacheSet('user', r.user);
  STATE.pangkalan = r.pangkalan || []; cacheSet('pangkalan', STATE.pangkalan); fillPangkalanDatalist();
  if (r.supir){ STATE.supir = r.supir; cacheSet('supir', r.supir); if($('fSupir').dataset.loaded){ fillSupirOptions(r.supir); } }
  if (r.dashboard){ renderDashboard(r.dashboard); cacheSet('dashboard', r.dashboard); }
  if ($('trxTanggal') && !$('trxTanggal').value) $('trxTanggal').value = todayISO();
  var wasHidden = $('app').classList.contains('hidden');
  showApp();
  if (wasHidden) showPage('dashboard');   // baru masuk dari splash/login → tampilkan dashboard (data sudah dirender di atas)
}

/* ====================== EVENTS ====================== */
function bindEvents(){
  $('loginForm').addEventListener('submit', onLogin);
  $('logoutBtn').addEventListener('click', function(){ doLogout(true); });
  document.querySelectorAll('.nav-btn').forEach(function(b){ b.addEventListener('click', function(){ go(b.getAttribute('data-page')); }); });
  $('refreshDash').addEventListener('click', function(){ loadDashboard(true); });
  document.querySelectorAll('.seg-btn').forEach(function(b){ b.addEventListener('click', function(){ document.querySelectorAll('.seg-btn').forEach(function(x){x.classList.remove('active');}); b.classList.add('active'); $('trxKategori').value=b.getAttribute('data-kat'); }); });
  $('trxFoto').addEventListener('change', function(){ var f=this.files[0]; if(!f){ $('fotoPreviewWrap').classList.add('hidden'); return; } var rd=new FileReader(); rd.onload=function(){ $('fotoPreview').src=rd.result; $('fotoPreviewWrap').classList.remove('hidden'); }; rd.readAsDataURL(f); });
  $('trxForm').addEventListener('submit', submitTransaksi);
  $('monSearch').addEventListener('input', function(){ renderMonitoring(filterMon(this.value)); });
  $('monDownload').addEventListener('click', downloadMonitoringCSV);
  $('fApply').addEventListener('click', function(e){ e.preventDefault(); doSearch(); });
  $('fReset').addEventListener('click', function(e){ e.preventDefault(); ['fQ','fDari','fSampai','fSupir','fKat'].forEach(function(id){ $(id).value=''; }); $('cariList').innerHTML=''; $('cariMeta').textContent=''; });
  $('cariDownload').addEventListener('click', downloadCariCSV);
  $('presetHari').addEventListener('click', function(){ $('fQ').value=''; $('fDari').value=todayISO(); $('fSampai').value=todayISO(); doSearch(); });
  $('presetBulan').addEventListener('click', function(){ $('fQ').value=''; $('fDari').value=firstOfMonth(); $('fSampai').value=lastOfMonth(); doSearch(); });
  $('cariPDF').addEventListener('click', generatePDF);
  document.querySelectorAll('.acc-head').forEach(function(h){ h.addEventListener('click', function(){ var body=$(h.getAttribute('data-acc')); h.classList.toggle('open'); body.classList.toggle('hidden'); }); });
  $('supirForm').addEventListener('submit', addSupir);
  $('pangForm').addEventListener('submit', addPangkalan);
  $('pangImport').addEventListener('click', importPangkalan);
  $('loadTrxAdmin').addEventListener('click', loadAdminTrx);
  $('pwForm').addEventListener('submit', changePassword);
  $('imgClose').addEventListener('click', function(){ $('imgModal').classList.add('hidden'); });
  $('imgModal').addEventListener('click', function(e){ if(e.target===this) this.classList.add('hidden'); });
}

async function onLogin(e){
  e.preventDefault();
  var btn=$('loginBtn'); btn.disabled=true; btn.textContent='Memproses...'; $('loginError').classList.add('hidden');
  var r = await api('login', { username:$('loginUser').value.trim(), password:$('loginPass').value });
  btn.disabled=false; btn.textContent='Masuk';
  if (r && r.ok){
    TOKEN = r.token; localStorage.setItem('dpinjam_token', TOKEN);
    if (r.user){ applyUser(r.user); cacheSet('user', r.user); }
    var b = await api('bootstrap');
    if (b && b.ok) onBootstrap(b);   // onBootstrap sudah menampilkan dashboard (tanpa panggilan tambahan)
  } else {
    var el=$('loginError'); el.textContent=(r&&r.error)||'Gagal masuk.'; el.classList.remove('hidden');
  }
}

/* logout INSTAN — tanpa reload halaman */
function doLogout(confirmFirst){
  if (confirmFirst && !confirm('Keluar dari aplikasi?')) return;
  TOKEN=''; USER=null;
  localStorage.removeItem('dpinjam_token'); cacheClear();
  document.querySelectorAll('.nav-admin').forEach(function(el){ el.classList.add('hidden'); });
  document.querySelectorAll('.page').forEach(function(p){p.classList.add('hidden');});
  $('page-dashboard').classList.remove('hidden');
  document.querySelectorAll('.nav-btn').forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-page')==='dashboard'); });
  $('loginUser').value=''; $('loginPass').value=''; $('loginError').classList.add('hidden');
  showLogin();
}

/* ====================== NAVIGASI ====================== */
/* pindah tampilan halaman SAJA (tanpa memicu request) — dipakai saat boot & login */
function showPage(page){
  document.querySelectorAll('.page').forEach(function(p){p.classList.add('hidden');});
  var el=$('page-'+page); if(el) el.classList.remove('hidden');
  document.querySelectorAll('.nav-btn').forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-page')===page); });
  window.scrollTo(0,0);
}
/* dipanggil saat user menekan tab → pindah halaman + muat datanya */
function go(page){
  showPage(page);
  if(page==='dashboard') loadDashboard();
  if(page==='pinjaman')  loadMonitoring();
  if(page==='cari')      ensureSupirOptions();
  if(page==='admin')     { loadUsers(); renderPangkalanChips(); }
}

/* ====================== DASHBOARD ====================== */
/* hindari nembak server berulang saat gonta-ganti tab: skip kalau baru <10 dtk dimuat.
   Panggil dengan force=true (mis. tombol "Segarkan") untuk memaksa ambil data terbaru. */
var _lastLoad = {};
function fresh(key){ var now=Date.now(); if(_lastLoad[key] && now-_lastLoad[key] < 10000) return true; _lastLoad[key]=now; return false; }

async function loadDashboard(force){
  var cd=cacheGet('dashboard'); if(cd) renderDashboard(cd);   // instan dari cache
  if(!force && fresh('dashboard')) return;                    // baru dimuat → jangan panggil server lagi
  var r=await api('dashboard'); if(handle(r)){ renderDashboard(r.dashboard); cacheSet('dashboard', r.dashboard); }
}
function renderDashboard(d){
  $('dashDate').textContent='('+fmtTgl(d.tanggal)+')';
  $('stPinjam').textContent=fmtNum(d.total_pinjam); $('stTurun').textContent=fmtNum(d.total_turun);
  $('stTrx').textContent=fmtNum(d.total_transaksi); $('stSupir').textContent=fmtNum(d.supir_aktif);
  var list=d.terbaru||[];
  $('recentList').innerHTML=list.length?list.map(function(t){return trxCard(t);}).join(''):'<div class="empty">Belum ada transaksi.</div>';
  bindFotoLinks($('recentList'));
}
function trxCard(t,opt){ opt=opt||{}; var pinjam=t.kategori==='Pinjam Tabung';
  var foto=t.foto_url?'<span class="link-foto" data-foto="'+esc(t.foto_url)+'">📷 Lihat Bukti</span>':'';
  var del=opt.admin?'<button class="btn btn-danger btn-sm" data-del="'+esc(t.id)+'">Hapus</button>':'';
  return '<div class="trx-card '+(pinjam?'k-pinjam':'k-turun')+'"><div class="trx-top"><div class="trx-pangkalan">'+esc(t.nama_pangkalan)+'</div><div class="trx-amount">'+fmtNum(t.jumlah_tabung)+' tabung</div></div>'+
    '<div class="trx-meta"><span>📅 '+fmtTgl(t.tanggal)+'</span><span>👤 '+esc(t.nama_supir)+(t.nopol&&t.nopol!=='-'?' • '+esc(t.nopol):'')+'</span></div>'+
    (t.catatan?'<div class="trx-note">📝 '+esc(t.catatan)+'</div>':'')+'<div class="trx-foot"><span class="tag '+(pinjam?'tag-pinjam':'tag-turun')+'">'+esc(t.kategori)+'</span><span style="display:flex;gap:12px;align-items:center">'+foto+del+'</span></div></div>'; }
/* endpoint lama "uc?export=view" sudah tak reliabel (sering gambar rusak / halaman "can't scan").
   Ubah URL Drive apa pun ke endpoint thumbnail yang stabil untuk <img>. */
function driveImg(u){ u=String(u||''); if(!u) return u; if(/drive\.google\.com/.test(u)){ var m=u.match(/[-\w]{25,}/); if(m) return 'https://drive.google.com/thumbnail?id='+m[0]+'&sz=w1200'; } return u; }
function bindFotoLinks(scope){ (scope||document).querySelectorAll('[data-foto]').forEach(function(el){ el.onclick=function(){ $('imgModalImg').src=driveImg(el.getAttribute('data-foto')); $('imgModal').classList.remove('hidden'); }; }); }

/* ====================== INPUT ====================== */
function fillPangkalanDatalist(){ $('pangkalanOptions').innerHTML=STATE.pangkalan.map(function(n){return '<option value="'+esc(n)+'">';}).join(''); }
async function submitTransaksi(e){
  e.preventDefault();
  var err=$('trxError'); err.classList.add('hidden');
  var pangkalan=$('trxPangkalan').value.trim(), jumlah=$('trxJumlah').value;
  if(!pangkalan) return showErr(err,'Nama pangkalan wajib dipilih.');
  if(!(Number(jumlah)>0)) return showErr(err,'Jumlah tabung harus angka lebih dari 0.');
  var btn=$('trxSubmit'); btn.disabled=true; btn.textContent='Menyimpan...';
  var payload={ nama_pangkalan:pangkalan, kategori:$('trxKategori').value, jumlah_tabung:Number(jumlah), tanggal:$('trxTanggal').value||todayISO(), catatan:$('trxCatatan').value.trim() };
  var file=$('trxFoto').files[0];
  try{
    if(file){ var url=await uploadFoto(file); payload.foto_url=url||''; }
    var r=await api('addTransaksi', payload);
    btn.disabled=false; btn.textContent='💾 Simpan Transaksi';
    if(r&&r.ok){
      toast('✅ Data berhasil disimpan');
      $('trxForm').reset(); $('trxKategori').value='Pinjam Tabung';
      document.querySelectorAll('.seg-btn').forEach(function(x){x.classList.remove('active');}); $('segPinjam').classList.add('active');
      $('trxTanggal').value=todayISO(); $('fotoPreviewWrap').classList.add('hidden');
      if(r.dashboard){ renderDashboard(r.dashboard); cacheSet('dashboard', r.dashboard); }
      localStorage.removeItem('dpc_monitoring');
      _lastLoad.dashboard = Date.now();   // dashboard sudah fresh dari respons simpan (tak perlu nembak ulang)
      delete _lastLoad.monitoring;        // data pinjaman berubah → paksa muat ulang saat dibuka
      go('dashboard');
    } else { showErr(err,(r&&r.error)||'Gagal menyimpan.'); }
  }catch(ex){ btn.disabled=false; btn.textContent='💾 Simpan Transaksi'; showErr(err,'Gagal menyimpan / upload foto.'); }
}
function showErr(el,msg){ el.textContent=msg; el.classList.remove('hidden'); var b=$('trxSubmit'); if(b){b.disabled=false;b.textContent='💾 Simpan Transaksi';} return false; }
function uploadFoto(file){ return new Promise(function(resolve,reject){ var rd=new FileReader(); rd.onload=async function(){ var b64=rd.result.split(',')[1]; var r=await api('uploadFoto',{data:b64,mimeType:file.type,name:file.name}); resolve(r&&r.ok?r.url:''); }; rd.onerror=reject; rd.readAsDataURL(file); }); }

/* ====================== MONITORING ====================== */
async function loadMonitoring(force){
  var cm=cacheGet('monitoring'); if(cm){ STATE.lastMon=cm.data||[]; paintMonHead(cm.ringkasan); renderMonitoring(STATE.lastMon); }
  if(!force && fresh('monitoring')) return;                   // baru dimuat → pakai cache dulu
  var r=await api('monitoring',{q:''});
  if(handle(r)){ STATE.lastMon=r.data||[]; paintMonHead(r.ringkasan); renderMonitoring(STATE.lastMon); cacheSet('monitoring',{data:r.data,ringkasan:r.ringkasan}); }
}
function paintMonHead(rk){ if(!rk)return; $('mTotal').textContent=fmtNum(rk.total_pinjaman); $('mBelum').textContent=fmtNum(rk.belum_lunas); $('mPangkalan').textContent=fmtNum(rk.pangkalan); }
function filterMon(q){ q=(q||'').toLowerCase(); return STATE.lastMon.filter(function(a){ return a.nama_pangkalan.toLowerCase().indexOf(q)>=0; }); }
function renderMonitoring(rows){ if(!rows.length){ $('monBody').innerHTML='<tr><td colspan="5" class="empty">Belum ada data.</td></tr>'; return; }
  $('monBody').innerHTML=rows.map(function(a){ var lunas=a.selisih<=0; return '<tr class="'+(lunas?'row-green':'row-red')+'"><td class="pangkalan-name">'+esc(a.nama_pangkalan)+'</td><td class="num">'+fmtNum(a.pinjam)+'</td><td class="num">'+fmtNum(a.turun)+'</td><td class="num '+(lunas?'selisih-green':'selisih-red')+'">'+fmtNum(a.selisih)+'</td><td><span class="status-pill '+(lunas?'status-green':'status-red')+'">'+(lunas?'LUNAS':'PINJAM')+'</span></td></tr>'; }).join(''); }

/* ====================== CARI ====================== */
function fillSupirOptions(list){
  var opts='<option value="">Semua</option>';
  (list||[]).slice().sort(function(a,b){ return String(a.nama).localeCompare(String(b.nama)); })
    .forEach(function(u){ opts+='<option value="'+esc(u.username||u.nama)+'">'+esc(u.nama)+'</option>'; });
  $('fSupir').innerHTML=opts;
}
async function ensureSupirOptions(){
  if($('fSupir').dataset.loaded) return;
  var list = (STATE.supir && STATE.supir.length) ? STATE.supir : null;
  if(!list){
    var r=await api('listSupir');
    if(r && r.ok){ list=r.data||[]; }
    else {
      // fallback (backend versi lama belum di-redeploy): derive dari transaksi, dibatasi 500 baris
      var r2=await api('transaksi',{limit:500});
      if(r2 && r2.ok){ var names={}; (r2.data||[]).forEach(function(t){ if(t.nama_supir) names[t.nama_supir]=t.username||t.nama_supir; });
        list=Object.keys(names).map(function(n){ return {nama:n, username:names[n]}; }); }
    }
    if(list){ STATE.supir=list; cacheSet('supir', list); }
  }
  if(!list) return;
  fillSupirOptions(list);
  $('fSupir').dataset.loaded='1';
}
var CARI_LIMIT = 300;   // tampilkan maksimal 300 kartu biar ringan; unduh CSV tetap ambil semua
async function doSearch(){
  var filter={ q:$('fQ').value.trim(), tanggal_dari:$('fDari').value, tanggal_sampai:$('fSampai').value, supir:$('fSupir').value, kategori:$('fKat').value };
  STATE.lastFilter=filter;                 // disimpan tanpa limit → dipakai saat unduh (ambil semua)
  $('cariMeta').textContent='Mencari...';
  var r=await api('transaksi', Object.assign({limit:CARI_LIMIT}, filter)); if(!handle(r)) return;
  STATE.lastTrx=r.data||[];
  var shown=STATE.lastTrx.length, total=r.total||shown;
  $('cariMeta').textContent = total>shown
    ? 'Menampilkan '+fmtNum(shown)+' dari '+fmtNum(total)+' transaksi — persempit filter, atau "Unduh Hasil" untuk semua'
    : 'Ditemukan '+fmtNum(total)+' transaksi';
  $('cariList').innerHTML=STATE.lastTrx.length?STATE.lastTrx.map(function(t){return trxCard(t);}).join(''):'<div class="empty">Tidak ada transaksi yang cocok.</div>';
  bindFotoLinks($('cariList'));
}

/* ====================== ADMIN ====================== */
async function loadUsers(){
  var r=await api('getUsers'); if(!r.ok) return;
  $('userList').innerHTML=(r.data||[]).map(function(u){ return '<div class="user-row"><div class="u-info"><b>'+esc(u.nama)+'</b> <span class="role-badge '+(u.role==='admin'?'admin':'')+'">'+esc(u.role)+'</span><div>@'+esc(u.username)+(u.nopol&&u.nopol!=='-'?' • '+esc(u.nopol):'')+'</div></div><button class="btn btn-danger btn-sm" data-deluser="'+esc(u.username)+'">Hapus</button></div>'; }).join('');
  $('userList').querySelectorAll('[data-deluser]').forEach(function(b){ b.onclick=async function(){ var un=b.getAttribute('data-deluser'); if(!confirm('Hapus akun @'+un+'?'))return; var r=await api('deleteUser',{username:un}); if(r.ok){toast('Akun dihapus');loadUsers();}else toast(r.error,true); }; });
}
async function addSupir(e){ e.preventDefault();
  var p={nama:$('suNama').value.trim(),nopol:$('suNopol').value.trim(),username:$('suUser').value.trim(),password:$('suPass').value.trim(),role:$('suRole').value};
  var r=await api('addSupir', p); if(r.ok){ toast('✅ Akun ditambahkan'); $('supirForm').reset(); loadUsers(); } else toast(r.error,true);
}
async function addPangkalan(e){ e.preventDefault(); var n=$('pangNama').value.trim(); if(!n)return;
  var r=await api('addPangkalan',{nama:n}); if(r.ok){ STATE.pangkalan=r.data; cacheSet('pangkalan',r.data); fillPangkalanDatalist(); renderPangkalanChips(); $('pangNama').value=''; toast('Pangkalan ditambah'); } else toast(r.error,true);
}
async function importPangkalan(){ var txt=$('pangBulk').value; if(!txt.trim()){ toast('Isi daftar dulu',true); return; } $('pangMeta').textContent='Mengimport...';
  var r=await api('importPangkalan',{text:txt}); if(r.ok){ STATE.pangkalan=r.data; cacheSet('pangkalan',r.data); fillPangkalanDatalist(); renderPangkalanChips(); $('pangBulk').value=''; $('pangMeta').textContent='✅ '+r.ditambah+' ditambahkan • total '+r.total+' pangkalan'; toast('Import selesai'); } else { $('pangMeta').textContent=''; toast(r.error,true); }
}
function renderPangkalanChips(){ $('pangList').innerHTML=STATE.pangkalan.map(function(n){ return '<span class="chip">'+esc(n)+' <span class="x" data-delpang="'+esc(n)+'">✕</span></span>'; }).join('')||'<span class="muted small">Belum ada pangkalan.</span>';
  $('pangList').querySelectorAll('[data-delpang]').forEach(function(x){ x.onclick=async function(){ var n=x.getAttribute('data-delpang'); if(!confirm('Hapus pangkalan "'+n+'"?'))return; var r=await api('deletePangkalan',{nama:n}); if(r.ok){STATE.pangkalan=r.data;cacheSet('pangkalan',r.data);fillPangkalanDatalist();renderPangkalanChips();toast('Dihapus');}else toast(r.error,true); }; });
}
async function loadAdminTrx(){ var r=await api('transaksi',{limit:100}); if(!r.ok) return;
  $('adminTrxList').innerHTML=(r.data||[]).map(function(t){return trxCard(t,{admin:true});}).join('')||'<div class="empty">Belum ada transaksi.</div>'; bindFotoLinks($('adminTrxList'));
  $('adminTrxList').querySelectorAll('[data-del]').forEach(function(b){ b.onclick=async function(){ if(!confirm('Hapus transaksi ini?'))return; var r=await api('deleteTransaksi',{id:b.getAttribute('data-del')}); if(r.ok){toast('Transaksi dihapus');localStorage.removeItem('dpc_monitoring');delete _lastLoad.monitoring;delete _lastLoad.dashboard;loadAdminTrx();}else toast(r.error,true); }; });
}
async function changePassword(e){ e.preventDefault(); var r=await api('changePassword',{oldPass:$('pwOld').value,newPass:$('pwNew').value}); if(r.ok){ toast('Password diperbarui'); $('pwForm').reset(); } else toast(r.error,true); }

/* ====================== DOWNLOAD CSV ====================== */
function downloadCSV(filename,rows){ var csv=rows.map(function(r){ return r.map(function(c){ var s=String(c==null?'':c).replace(/"/g,'""'); return '"'+s+'"'; }).join(','); }).join('\r\n');
  var blob=new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8;'}); var url=URL.createObjectURL(blob); var a=document.createElement('a'); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); document.body.removeChild(a); setTimeout(function(){URL.revokeObjectURL(url);},1500); toast('⬇ File diunduh'); }
function downloadMonitoringCSV(){ var rows=[['Pangkalan','Pinjam','Turun','Selisih','Status']]; filterMon($('monSearch').value).forEach(function(a){ rows.push([a.nama_pangkalan,a.pinjam,a.turun,a.selisih,a.selisih<=0?'LUNAS':'PINJAM']); }); downloadCSV('monitoring-pinjaman-'+todayISO()+'.csv',rows); }
function downloadTrxCSV(data,name){ if(!data||!data.length){ toast('Tidak ada data',true); return; } var rows=[['Tanggal','Supir','Nopol','Pangkalan','Kategori','Jumlah','Catatan','Dibuat']]; data.forEach(function(t){ rows.push([t.tanggal,t.nama_supir,t.nopol,t.nama_pangkalan,t.kategori,t.jumlah_tabung,t.catatan,t.created_at]); }); downloadCSV(name+'-'+todayISO()+'.csv',rows); }
/* Unduh hasil Cari: ambil SEMUA baris yang cocok (tanpa batas 300 kartu di layar). */
async function downloadCariCSV(){
  if(!STATE.lastFilter){ toast('Lakukan pencarian dulu',true); return; }
  toast('Menyiapkan unduhan...');
  var r=await api('transaksi', STATE.lastFilter);   // tanpa limit → semua yang cocok
  if(!handle(r)) return;
  downloadTrxCSV(r.data||[], 'transaksi');
}

/* ====================== LAPORAN PDF ====================== */
function isoLocal(d){ var o=d.getTimezoneOffset(); return new Date(d.getTime()-o*60000).toISOString().slice(0,10); }
function firstOfMonth(){ var d=new Date(); return isoLocal(new Date(d.getFullYear(), d.getMonth(), 1)); }
function lastOfMonth(){ var d=new Date(); return isoLocal(new Date(d.getFullYear(), d.getMonth()+1, 0)); }
function periodeLabel(d1,d2){ if(d1&&d2) return d1===d2 ? fmtTgl(d1) : (fmtTgl(d1)+' s/d '+fmtTgl(d2)); if(d1) return 'Sejak '+fmtTgl(d1); if(d2) return 'Sampai '+fmtTgl(d2); return 'Semua Periode'; }

/* Buat laporan rekap transaksi lalu buka dialog cetak (Simpan sebagai PDF). */
async function generatePDF(){
  var filter={ q:$('fQ').value.trim(), tanggal_dari:$('fDari').value, tanggal_sampai:$('fSampai').value, supir:$('fSupir').value, kategori:$('fKat').value };
  $('cariMeta').textContent='Menyiapkan laporan PDF...';
  var r=await api('transaksi', filter);   // ambil semua yang cocok (tanpa limit)
  if(!handle(r)){ $('cariMeta').textContent=''; return; }
  var data=r.data||[];
  if(!data.length){ toast('Tidak ada transaksi pada filter ini',true); $('cariMeta').textContent=''; return; }
  buildReport(data, filter);
  $('cariMeta').textContent='Laporan '+fmtNum(data.length)+' transaksi siap dicetak/PDF';
  setTimeout(function(){ window.print(); }, 80);
}

function buildReport(data, f){
  var totP=0, totT=0, byP={};
  data.forEach(function(t){
    var isP = t.kategori==='Pinjam Tabung', isT = t.kategori==='Turun Tabung';
    if(isP) totP+=t.jumlah_tabung; if(isT) totT+=t.jumlah_tabung;
    if(!byP[t.nama_pangkalan]) byP[t.nama_pangkalan]={pinjam:0,turun:0};
    if(isP) byP[t.nama_pangkalan].pinjam+=t.jumlah_tabung; if(isT) byP[t.nama_pangkalan].turun+=t.jumlah_tabung;
  });
  var detail=data.slice().sort(function(a,b){ return (a.tanggal||'').localeCompare(b.tanggal||'') || (a.created_at||'').localeCompare(b.created_at||''); });
  var pangs=Object.keys(byP).sort(function(a,b){ return a.localeCompare(b); });
  var extra=(f.kategori?' • Kategori: '+esc(f.kategori):'')+(f.supir?' • Supir: '+esc(f.supir):'')+(f.q?' • Pangkalan: '+esc(f.q):'');

  var sumHtml='<div class="rpt-sum">'+
    '<div>Total Pinjam<b>'+fmtNum(totP)+' tabung</b></div>'+
    '<div>Total Turun<b>'+fmtNum(totT)+' tabung</b></div>'+
    '<div>Selisih (Sisa Pinjaman)<b>'+fmtNum(totP-totT)+' tabung</b></div>'+
    '<div>Jumlah Transaksi<b>'+fmtNum(data.length)+'</b></div>'+
  '</div>';

  var pangRows=pangs.map(function(n){ var a=byP[n], s=a.pinjam-a.turun; return '<tr><td>'+esc(n)+'</td><td class="num">'+fmtNum(a.pinjam)+'</td><td class="num">'+fmtNum(a.turun)+'</td><td class="num">'+fmtNum(s)+'</td></tr>'; }).join('');
  var pangHtml='<h3>Rekap per Pangkalan ('+fmtNum(pangs.length)+' pangkalan)</h3><table><thead><tr><th>Pangkalan</th><th class="num">Pinjam</th><th class="num">Turun</th><th class="num">Selisih</th></tr></thead><tbody>'+pangRows+'</tbody></table>';

  var detRows=detail.map(function(t,i){ return '<tr><td class="num">'+(i+1)+'</td><td>'+fmtTgl(t.tanggal)+'</td><td>'+esc(t.nama_pangkalan)+'</td><td>'+esc(t.nama_supir)+'</td><td>'+esc(t.nopol||'')+'</td><td>'+esc(t.kategori)+'</td><td class="num">'+fmtNum(t.jumlah_tabung)+'</td><td>'+esc(t.catatan||'')+'</td></tr>'; }).join('');
  var detHtml='<h3>Detail Transaksi</h3><table><thead><tr><th class="num">No</th><th>Tanggal</th><th>Pangkalan</th><th>Supir</th><th>Nopol</th><th>Kategori</th><th class="num">Jumlah</th><th>Catatan</th></tr></thead><tbody>'+detRows+'</tbody></table>';

  var now=new Date();
  var cetak=fmtTgl(isoLocal(now))+' '+('0'+now.getHours()).slice(-2)+':'+('0'+now.getMinutes()).slice(-2);

  $('printReport').innerHTML='<div class="rpt">'+
    '<div class="rpt-head"><span class="rpt-logo">'+$('LOGO_TPL').innerHTML+'</span>'+
      '<div><div class="rpt-title">D PINJAM</div><div class="rpt-sub">Laporan Transaksi Tabung LPG</div></div></div>'+
    '<div class="rpt-period"><b>Periode:</b> '+esc(periodeLabel(f.tanggal_dari,f.tanggal_sampai))+extra+'</div>'+
    sumHtml + pangHtml + detHtml +
    '<div class="rpt-foot">Dicetak: '+cetak+(USER?' • oleh '+esc(USER.nama):'')+'</div>'+
  '</div>';
}

/* ====================== UMUM ====================== */
function handle(r){ if(r&&r.ok)return true; if(r&&r.error==='SESSION_EXPIRED'){ toast('Sesi berakhir, silakan login ulang',true); doLogout(false); return false; } if(r&&r.error)toast(r.error,true); return false; }
function injectLogos(){ var svg=$('LOGO_TPL').innerHTML; Array.prototype.forEach.call(document.querySelectorAll('.logohere'),function(el){ el.innerHTML=svg; }); }

/* ====================== SERVICE WORKER + INSTALL ====================== */
function registerSW(){ if('serviceWorker' in navigator){ window.addEventListener('load',function(){ navigator.serviceWorker.register('sw.js').catch(function(){}); }); } }
var deferredPrompt=null;
function initInstall(){
  window.addEventListener('beforeinstallprompt', function(e){ e.preventDefault(); deferredPrompt=e; showInstallBar(); });
  window.addEventListener('appinstalled', function(){ removeInstallBar(); toast('✅ Aplikasi terpasang'); });
}
function showInstallBar(){
  if(document.getElementById('installBar')) return;
  var bar=document.createElement('div'); bar.id='installBar'; bar.className='install-bar';
  bar.innerHTML='<span class="ib-txt">📲 Pasang D Pinjam ke layar utama?</span><button class="ib-yes" id="ibYes">Pasang</button><button class="ib-no" id="ibNo">Nanti</button>';
  document.body.appendChild(bar);
  document.getElementById('ibYes').onclick=async function(){ if(!deferredPrompt)return; deferredPrompt.prompt(); try{ await deferredPrompt.userChoice; }catch(e){} deferredPrompt=null; removeInstallBar(); };
  document.getElementById('ibNo').onclick=removeInstallBar;
}
function removeInstallBar(){ var b=document.getElementById('installBar'); if(b) b.remove(); }

/* ====================== MOCK BACKEND (mode demo) ====================== */
var MOCK = (function(){
  if(!USE_MOCK) return function(){ return Promise.resolve({ok:false,error:'mock off'}); };
  var KAT_PINJAM='Pinjam Tabung', KAT_TURUN='Turun Tabung', LS='dpinjam_pwa_demo';
  function dayAgo(n){ var d=new Date(); d.setDate(d.getDate()-n); var o=d.getTimezoneOffset(); return new Date(d.getTime()-o*60000).toISOString().slice(0,10); }
  function nowTs(){ return new Date().toISOString().slice(0,19).replace('T',' '); }
  function uuid(){ return 'id-'+Math.random().toString(36).slice(2)+Date.now().toString(36); }
  function tr(p,k,j,u,nm,np,tg,c){ return {id:uuid(),tanggal:tg,nama_supir:nm,nopol:np,nama_pangkalan:p,kategori:k,jumlah_tabung:j,catatan:c||'',foto_url:'',username:u,created_at:tg+' 08:00:00'}; }
  function seed(){ return {
    users:[{nama:'Administrator',nopol:'-',username:'admin',password:'admin123',role:'admin'},{nama:'Budi Santoso',nopol:'B 1234 XX',username:'budi',password:'budi',role:'supir'},{nama:'Andi Wijaya',nopol:'B 5678 YY',username:'andi',password:'andi',role:'supir'}],
    pangkalan:["AHMAD AULIA RIZKY","AIRIANTY","ANUGERAH","ANUGERAH UTAMA","ARYO JAYA","AZKA","BALINGA HATUE TUNGGAL","BERKAT JAYA","CAKRAWALA","CV NORAIDAH","CV NORAIDAH UTAMA","CV. CEMARA","CV. HINTANKANUAH EU","CV.MITRA USAHA SEJATI","DWI PUTRA","IMA","JAYA BERSAMA","KANZ ABADI SEJAHTERA","KIOS ARETHA EFFENDI","KIOS BAROKAH","KIOS DARA","KIOS FADHLI","KIOS REZEKY ADIT","KIOS TIGA PUTRA","LUTFI ALBI","MAJU BERSAMA KERAMAT","MEKAR INDAH","PANAH JAYA","PRATAMA","PUTRI MAHYA","SUMBER BERSAMA","Surya Mandiri","TIGA BERSAUDARA","TIGA SAUDARA","TOKO DZAKI","TOKO ELITA","TOKO YULIA NINGSIH","TUTA ELPIJI","UD BUMI SUBUR","UD CAHAYA KAMEL","UD FERRY JAYA","UD HANGA MANDIRI","UD HINTAN UTAMA","UD KARYA JAYA MANDIRI","UD MAJU BERSAMA EL","UD MAJU LESTARI","UD MUARA KATINGAN","UD PUTRA TUNGGAL","UD REJEKI BERSAMA","UD RESTU","UD SEJAHTERA","UD SELAT JAYA","UD TEWANG RANGKANG","UD. BAROKAH","UD. BERKAT SABAR","UD. BERKAT SAUDARA","UD. CAHAYA BARU","UD. HAMDANI BERSAUDARA","UD. KAI JUMRAN GROUP","UD. LISNA","UD. MITRA BERSAMA","UD. MITRA JAYA","UD. MITRA KENCANA","UD. TIGA BERSAUDARA","UD. USAHA BERSAMA","UD.FAUZAN UTAMA","UD.FEBRI JAYA","UD.GLORIA","UD.LANCAR JAYA","UD.MADINA DITA L","UD.SINAR REZEKI"],
    transaksi:[ tr('JAYA BERSAMA',KAT_PINJAM,200,'budi','Budi Santoso','B 1234 XX',dayAgo(3),'Pengiriman pagi'), tr('JAYA BERSAMA',KAT_PINJAM,100,'andi','Andi Wijaya','B 5678 YY',dayAgo(1),''), tr('JAYA BERSAMA',KAT_TURUN,140,'budi','Budi Santoso','B 1234 XX',todayISO(),'Kembali sebagian'), tr('Surya Mandiri',KAT_PINJAM,200,'budi','Budi Santoso','B 1234 XX',dayAgo(2),''), tr('Surya Mandiri',KAT_TURUN,200,'andi','Andi Wijaya','B 5678 YY',todayISO(),'Lunas'), tr('BERKAT JAYA',KAT_PINJAM,80,'andi','Andi Wijaya','B 5678 YY',todayISO(),''), tr('ANUGERAH',KAT_PINJAM,60,'budi','Budi Santoso','B 1234 XX',dayAgo(5),''), tr('ANUGERAH',KAT_TURUN,60,'budi','Budi Santoso','B 1234 XX',dayAgo(1),'') ]
  }; }
  var DB; try{ DB=JSON.parse(localStorage.getItem(LS)); }catch(e){} if(!DB||!DB.users){ DB=seed(); save(); }
  function save(){ localStorage.setItem(LS, JSON.stringify(DB)); }
  function names(){ return DB.pangkalan.slice().sort(function(a,b){return a.localeCompare(b);}); }
  function pub(u){ return {nama:u.nama,nopol:u.nopol,username:u.username,role:String(u.role).toLowerCase()}; }
  function userByToken(tk){ if(!tk)return null; var un=String(tk).split('|')[1]; return DB.users.filter(function(u){return u.username===un;})[0]||null; }
  function dash(){ var today=todayISO(),P=0,T=0,N=0,s={}; DB.transaksi.forEach(function(x){ if(x.tanggal===today){N++; if(x.kategori===KAT_PINJAM)P+=x.jumlah_tabung; if(x.kategori===KAT_TURUN)T+=x.jumlah_tabung; s[x.username]=1; } }); var rec=DB.transaksi.slice().sort(function(a,b){return (b.created_at||'').localeCompare(a.created_at||'');}).slice(0,15); return {tanggal:today,total_pinjam:P,total_turun:T,total_transaksi:N,supir_aktif:Object.keys(s).length,terbaru:rec}; }
  function fn(action, token, p){
    switch(action){
      case 'login': { var u=DB.users.filter(function(x){return x.username.toLowerCase()===String(p.username).trim().toLowerCase()&&String(x.password)===String(p.password);})[0]; return u?{ok:true,token:'mock|'+u.username,user:pub(u)}:{ok:false,error:'Username atau password salah.'}; }
      case 'bootstrap': { var u=userByToken(token); return u?{ok:true,user:pub(u),pangkalan:names(),dashboard:dash(),kategori:[KAT_PINJAM,KAT_TURUN]}:{ok:false,error:'SESSION_EXPIRED'}; }
      case 'dashboard': return userByToken(token)?{ok:true,dashboard:dash()}:{ok:false,error:'SESSION_EXPIRED'};
      case 'changePassword': { var u=userByToken(token); if(!u)return{ok:false,error:'SESSION_EXPIRED'}; if(String(u.password)!==String(p.oldPass))return{ok:false,error:'Password lama salah.'}; if(!p.newPass||p.newPass.length<4)return{ok:false,error:'Password baru minimal 4 karakter.'}; u.password=p.newPass; save(); return{ok:true}; }
      case 'getPangkalan': return userByToken(token)?{ok:true,data:names()}:{ok:false,error:'SESSION_EXPIRED'};
      case 'addPangkalan': { var u=userByToken(token); if(!u||u.role!=='admin')return{ok:false,error:'Akses ditolak.'}; var n=String(p.nama||'').trim(); if(!n)return{ok:false,error:'Nama kosong.'}; if(DB.pangkalan.map(function(x){return x.toLowerCase();}).indexOf(n.toLowerCase())>=0)return{ok:false,error:'Pangkalan sudah ada.'}; DB.pangkalan.push(n); save(); return{ok:true,data:names()}; }
      case 'importPangkalan': { var u=userByToken(token); if(!u||u.role!=='admin')return{ok:false,error:'Akses ditolak.'}; var inc=String(p.text||'').split(/\r?\n/).map(function(s){return s.replace(/^\s*[\d.)\-•]+\s*/,'').trim();}).filter(Boolean); if(!inc.length)return{ok:false,error:'Tidak ada data.'}; var set={}; DB.pangkalan.forEach(function(n){set[n.toLowerCase()]=1;}); var add=0; inc.forEach(function(n){ if(!set[n.toLowerCase()]){set[n.toLowerCase()]=1;DB.pangkalan.push(n);add++;} }); save(); return{ok:true,ditambah:add,total:DB.pangkalan.length,data:names()}; }
      case 'deletePangkalan': { var u=userByToken(token); if(!u||u.role!=='admin')return{ok:false,error:'Akses ditolak.'}; DB.pangkalan=DB.pangkalan.filter(function(n){return n!==p.nama;}); save(); return{ok:true,data:names()}; }
      case 'addTransaksi': { var u=userByToken(token); if(!u)return{ok:false,error:'SESSION_EXPIRED'}; if(!String(p.nama_pangkalan||'').trim())return{ok:false,error:'Nama pangkalan wajib dipilih.'}; if(p.kategori!==KAT_PINJAM&&p.kategori!==KAT_TURUN)return{ok:false,error:'Kategori tidak valid.'}; var j=Number(p.jumlah_tabung); if(!(j>0))return{ok:false,error:'Jumlah tabung harus angka lebih dari 0.'}; DB.transaksi.push({id:uuid(),tanggal:p.tanggal||todayISO(),nama_supir:u.nama,nopol:u.nopol,nama_pangkalan:String(p.nama_pangkalan).trim(),kategori:p.kategori,jumlah_tabung:Math.round(j),catatan:String(p.catatan||''),foto_url:String(p.foto_url||''),username:u.username,created_at:nowTs()}); save(); return{ok:true,dashboard:dash()}; }
      case 'transaksi': { if(!userByToken(token))return{ok:false,error:'SESSION_EXPIRED'}; var f=p||{}; var d=DB.transaksi.map(function(x){return JSON.parse(JSON.stringify(x));}).filter(function(t){ if(f.q&&t.nama_pangkalan.toLowerCase().indexOf(String(f.q).toLowerCase())<0)return false; if(f.kategori&&t.kategori!==f.kategori)return false; if(f.supir){var s=String(f.supir).toLowerCase(); if(t.username.toLowerCase()!==s&&t.nama_supir.toLowerCase()!==s)return false;} if(f.tanggal_dari&&t.tanggal<f.tanggal_dari)return false; if(f.tanggal_sampai&&t.tanggal>f.tanggal_sampai)return false; return true; }); d.sort(function(a,b){return (b.created_at||'').localeCompare(a.created_at||'');}); var lim=f.limit?Number(f.limit):0; return{ok:true,data:lim?d.slice(0,lim):d,total:d.length}; }
      case 'deleteTransaksi': { var u=userByToken(token); if(!u||u.role!=='admin')return{ok:false,error:'Akses ditolak.'}; DB.transaksi=DB.transaksi.filter(function(t){return t.id!==p.id;}); save(); return{ok:true,dashboard:dash()}; }
      case 'monitoring': { if(!userByToken(token))return{ok:false,error:'SESSION_EXPIRED'}; var agg={}; DB.transaksi.forEach(function(t){ if(!agg[t.nama_pangkalan])agg[t.nama_pangkalan]={nama_pangkalan:t.nama_pangkalan,pinjam:0,turun:0}; if(t.kategori===KAT_PINJAM)agg[t.nama_pangkalan].pinjam+=t.jumlah_tabung; if(t.kategori===KAT_TURUN)agg[t.nama_pangkalan].turun+=t.jumlah_tabung; }); var list=Object.keys(agg).map(function(k){var a=agg[k];a.selisih=a.pinjam-a.turun;return a;}); if(p.q)list=list.filter(function(a){return a.nama_pangkalan.toLowerCase().indexOf(String(p.q).toLowerCase())>=0;}); list.sort(function(a,b){return b.selisih-a.selisih||a.nama_pangkalan.localeCompare(b.nama_pangkalan);}); var tot=list.reduce(function(s,a){return s+(a.selisih>0?a.selisih:0);},0),bl=list.filter(function(a){return a.selisih>0;}).length; return{ok:true,data:list,ringkasan:{total_pinjaman:tot,belum_lunas:bl,pangkalan:list.length}}; }
      case 'getUsers': { var u=userByToken(token); if(!u||u.role!=='admin')return{ok:false,error:'Akses ditolak.'}; return{ok:true,data:DB.users.map(pub)}; }
      case 'addSupir': { var u=userByToken(token); if(!u||u.role!=='admin')return{ok:false,error:'Akses ditolak.'}; if(!p.nama||!p.username||!p.password)return{ok:false,error:'Nama, username, dan password wajib diisi.'}; if(DB.users.filter(function(x){return x.username.toLowerCase()===String(p.username).toLowerCase();})[0])return{ok:false,error:'Username sudah dipakai.'}; DB.users.push({nama:p.nama,nopol:p.nopol||'',username:p.username,password:p.password,role:p.role==='admin'?'admin':'supir'}); save(); return{ok:true}; }
      case 'deleteUser': { var u=userByToken(token); if(!u||u.role!=='admin')return{ok:false,error:'Akses ditolak.'}; if(u.username.toLowerCase()===String(p.username).toLowerCase())return{ok:false,error:'Tidak bisa menghapus akun sendiri.'}; DB.users=DB.users.filter(function(x){return x.username!==p.username;}); save(); return{ok:true}; }
      case 'uploadFoto': return userByToken(token)?{ok:true,url:(p&&p.data?('data:'+(p.mimeType||'image/jpeg')+';base64,'+p.data):'')}:{ok:false,error:'SESSION_EXPIRED'};
    }
    return {ok:false,error:'Aksi tidak dikenal.'};
  }
  return function(action,p){ return new Promise(function(res){ setTimeout(function(){ res(fn(action, TOKEN, p||{})); }, 70); }); };
})();
