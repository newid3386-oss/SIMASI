/** SMART ABSENSI SDN TANGERANG 6
 * Google Apps Script backend. Run setupSmartAbsensi() once.
 * IMPORTANT: Set SCHOOL_LAT, SCHOOL_LNG and SCHOOL_RADIUS_M in CONFIG sheet.
 */
const APP = { NAME:"SMART ABSENSI", VERSION:"1.0.0" };
const SHEETS = {
  CONFIG:["KEY","VALUE"], USERS:["USER_ID","USERNAME","PASSWORD_HASH","PASSWORD_SALT","PEGAWAI_ID","NAMA","NIP_NIK","ROLE","STATUS","FAILED_ATTEMPTS","LOCK_UNTIL","CREATED_AT"],
  PEGAWAI:["PEGAWAI_ID","USER_ID","NAMA","NIP_NIK","JABATAN","UNIT","EMAIL","TELEPON","STATUS","CREATED_AT"],
  ABSENSI:["ABSEN_ID","TANGGAL","USER_ID","NAMA","JENIS","WAKTU_SERVER","LAT","LNG","AKURASI_M","JARAK_M","STATUS_LOKASI","FOTO_FILE_ID","TTD_FILE_ID","CATATAN","DEVICE","CREATED_AT"],
  PENGAJUAN:["PENGAJUAN_ID","USER_ID","NAMA","JENIS","TANGGAL_MULAI","TANGGAL_SELESAI","ALASAN","FILE_ID","STATUS","CATATAN_ADMIN","DIPROSES_OLEH","CREATED_AT","UPDATED_AT"],
  JADWAL:["HARI","JAM_MASUK","JAM_PULANG","TOLERANSI_MENIT","AKTIF"],
  LIBUR:["TANGGAL","KETERANGAN"],
  LOG_AKTIVITAS:["LOG_ID","WAKTU","USER_ID","AKSI","DETAIL"]
};
function doGet(){
  return HtmlService.createTemplateFromFile("Index").evaluate()
    .setTitle(APP.NAME+" - SD Negeri Tangerang 6")
    .addMetaTag("viewport","width=device-width, initial-scale=1, maximum-scale=1");
}
function include(name){ return HtmlService.createHtmlOutputFromFile(name).getContent(); }

function setupSmartAbsensi(){
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  if(!ss) throw new Error("Buka Apps Script dari Google Spreadsheet terlebih dahulu.");
  Object.keys(SHEETS).forEach(n=>{
    let sh=ss.getSheetByName(n);
    if(!sh) sh=ss.insertSheet(n);
    if(sh.getLastRow()===0) sh.appendRow(SHEETS[n]);
    else {
      const old=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);
      SHEETS[n].forEach(h=>{if(!old.includes(h)){sh.getRange(1,sh.getLastColumn()+1).setValue(h);}});
    }
    sh.setFrozenRows(1);
    sh.getRange(1,1,1,SHEETS[n].length).setFontWeight("bold").setBackground("#145c45").setFontColor("#ffffff");
  });
  const cfg=ss.getSheetByName("CONFIG");
  const defaults=[
    ["SCHOOL_NAME","SD Negeri Tangerang 6"],["SCHOOL_LAT",""],["SCHOOL_LNG",""],
    ["SCHOOL_RADIUS_M","100"],["MAX_GPS_ACCURACY_M","100"],["TIMEZONE","Asia/Jakarta"],
    ["DRIVE_FOLDER_ID",getOrCreateFolder_().getId()],["ALLOW_OUTSIDE_GEOFENCE","FALSE"]
  ];
  const existing=cfg.getLastRow()>1?cfg.getRange(2,1,cfg.getLastRow()-1,2).getValues().map(r=>r[0]):[];
  defaults.forEach(r=>{if(!existing.includes(r[0]))cfg.appendRow(r);});
  const jad=ss.getSheetByName("JADWAL");
  if(jad.getLastRow()===1){
    [["SENIN","07:00","15:00",10,true],["SELASA","07:00","15:00",10,true],["RABU","07:00","15:00",10,true],["KAMIS","07:00","15:00",10,true],["JUMAT","07:00","11:30",10,true],["SABTU","","",0,false],["MINGGU","","",0,false]].forEach(r=>jad.appendRow(r));
  }
  if(!getSheet_().getSheetByName("USERS").getLastRow() || getSheet_().getSheetByName("USERS").getLastRow()===1){
    const temp="AdminGanti123!";
    addUser_("admin",temp,"Administrator","-","SUPERADMIN");
    addLog_("SYSTEM","SETUP","Admin awal dibuat; segera ganti password.");
    return "Setup selesai. Login awal: admin / "+temp+" (WAJIB ganti password).";
  }
  return "Setup selesai. Sheet dan konfigurasi tersedia.";
}
function getSheet_(){return SpreadsheetApp.getActiveSpreadsheet();}
function sh_(name){return getSheet_().getSheetByName(name);}
function config_(){
  const rows=sh_("CONFIG").getDataRange().getValues(),o={};
  rows.slice(1).forEach(r=>o[r[0]]=r[1]);return o;
}
function getOrCreateFolder_(){
  const name="SMART ABSENSI SDN TANGERANG 6";
  const it=DriveApp.getFoldersByName(name);return it.hasNext()?it.next():DriveApp.createFolder(name);
}
function id_(){return Utilities.getUuid();}
function now_(){return new Date();}
function fmtDate_(d){return Utilities.formatDate(d,config_().TIMEZONE||"Asia/Jakarta","yyyy-MM-dd");}
function hash_(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8).map(b=>(b+256).toString(16).slice(-2)).join("");}
function rows_(name){
  const v=sh_(name).getDataRange().getValues();if(v.length<2)return [];
  const h=v[0];return v.slice(1).filter(r=>r.some(x=>x!=="")).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])));
}
function append_(name,obj){const sheet=sh_(name),h=sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(String);sheet.appendRow(h.map(k=>obj[k]===undefined?"":obj[k]));}
function addLog_(uid,aksi,detail){append_("LOG_AKTIVITAS",{LOG_ID:id_(),WAKTU:now_(),USER_ID:uid,AKSI:aksi,DETAIL:String(detail||"")});}
function addUser_(username,password,nama,nik,role,pegawaiId){
  const salt=id_()+id_();
  append_("USERS",{USER_ID:id_(),USERNAME:String(username).trim(),PASSWORD_HASH:hash_(salt+password),PASSWORD_SALT:salt,
    PEGAWAI_ID:pegawaiId||"",NAMA:nama,NIP_NIK:nik,ROLE:role,STATUS:"AKTIF",FAILED_ATTEMPTS:0,LOCK_UNTIL:"",CREATED_AT:now_()});
}
function login(username,password){
  const key="login_"+hash_(String(username||"").toLowerCase());
  const cache=CacheService.getScriptCache();
  const u=rows_("USERS").find(x=>String(x.USERNAME).toLowerCase()===String(username||"").toLowerCase());
  if(!u||u.STATUS!=="AKTIF") {cache.put(key,String(Number(cache.get(key)||0)+1),900);throw new Error("Username atau password salah.");}
  if(u.LOCK_UNTIL && new Date(u.LOCK_UNTIL)>now_()) throw new Error("Akun terkunci sementara. Hubungi administrator.");
  const valid=u.PASSWORD_SALT ? u.PASSWORD_HASH===hash_(u.PASSWORD_SALT+password) : u.PASSWORD_HASH===hash_(password);
  if(!valid){
    const n=Number(u.FAILED_ATTEMPTS||0)+1, sh=sh_("USERS"),v=sh.getDataRange().getValues();
    const row=v.findIndex((r,i)=>i>0&&r[0]===u.USER_ID)+1;
    if(row>1){const h=v[0];sh.getRange(row,h.indexOf("FAILED_ATTEMPTS")+1).setValue(n);
      if(n>=5)sh.getRange(row,h.indexOf("LOCK_UNTIL")+1).setValue(new Date(Date.now()+15*60000));}
    throw new Error(n>=5?"Terlalu banyak percobaan. Akun dikunci 15 menit.":"Username atau password salah.");
  }
  const sh=sh_("USERS"),v=sh.getDataRange().getValues(),row=v.findIndex((r,i)=>i>0&&r[0]===u.USER_ID)+1,h=v[0];
  if(row>1){
    sh.getRange(row,h.indexOf("FAILED_ATTEMPTS")+1).setValue(0);
    sh.getRange(row,h.indexOf("LOCK_UNTIL")+1).clearContent();
    if(!u.PASSWORD_SALT){const salt=id_()+id_();sh.getRange(row,h.indexOf("PASSWORD_SALT")+1).setValue(salt);sh.getRange(row,h.indexOf("PASSWORD_HASH")+1).setValue(hash_(salt+password));}
  }
  const token=id_()+id_();
  CacheService.getScriptCache().put("auth_"+token,JSON.stringify({id:u.USER_ID,nama:u.NAMA,role:u.ROLE,username:u.USERNAME,pegawaiId:u.PEGAWAI_ID||""}),21600);
  addLog_(u.USER_ID,"LOGIN","Login berhasil");
  return {token:token,user:{id:u.USER_ID,nama:u.NAMA,role:u.ROLE,username:u.USERNAME}};
}
function auth_(token){
  const s=CacheService.getScriptCache().get("auth_"+token);
  if(!s)throw new Error("Sesi berakhir. Silakan login kembali.");
  return JSON.parse(s);
}
function logout(token){const u=auth_(token);CacheService.getScriptCache().remove("auth_"+token);addLog_(u.id,"LOGOUT","Keluar");return true;}
function changePassword(token,oldPass,newPass){
  const u=auth_(token), sh=sh_("USERS"), data=sh.getDataRange().getValues();
  if(String(newPass).length<10)throw new Error("Password minimal 10 karakter.");
  for(let i=1;i<data.length;i++)if(data[i][0]===u.id){
    const h=data[0],oldSalt=data[i][h.indexOf("PASSWORD_SALT")];
    const oldHash=data[i][h.indexOf("PASSWORD_HASH")];
    if(oldSalt ? oldHash!==hash_(oldSalt+oldPass) : oldHash!==hash_(oldPass))throw new Error("Password lama salah.");
    const salt=id_()+id_();
    sh.getRange(i+1,h.indexOf("PASSWORD_SALT")+1).setValue(salt);
    sh.getRange(i+1,h.indexOf("PASSWORD_HASH")+1).setValue(hash_(salt+newPass));
    addLog_(u.id,"GANTI_PASSWORD","Password diperbarui");return true;
  }throw new Error("Akun tidak ditemukan.");
}
function haversine_(a,b,c,d){
  const R=6371000,rad=x=>x*Math.PI/180,dl=rad(c-a),dn=rad(d-b);
  const x=Math.sin(dl/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(dn/2)**2;
  return 2*R*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
function saveDataUrl_(dataUrl,prefix){
  if(!dataUrl||!/^data:image\/(png|jpeg|jpg);base64,/.test(dataUrl))throw new Error("Berkas gambar tidak valid.");
  if(dataUrl.length>1800000)throw new Error("Ukuran foto/tanda tangan terlalu besar. Kompres foto dan coba lagi.");
  const parts=dataUrl.split(","),mime=parts[0].match(/data:(.*);base64/)[1];
  const blob=Utilities.newBlob(Utilities.base64Decode(parts[1]),mime,prefix+"_"+Date.now()+".png");
  const folder=DriveApp.getFolderById(config_().DRIVE_FOLDER_ID);return folder.createFile(blob);
}
function submitAttendance(token,payload){
  const u=auth_(token), lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
    const cfg=config_(),lat=Number(payload.lat),lng=Number(payload.lng),acc=Number(payload.accuracy);
    if(cfg.SCHOOL_LAT===""||cfg.SCHOOL_LNG==="")throw new Error("Koordinat sekolah belum dikonfigurasi oleh admin.");
    if(!payload || !isFinite(lat)||!isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)throw new Error("Lokasi GPS tidak valid.");
    if(!isFinite(acc)||acc<=0)throw new Error("Akurasi GPS tidak valid.");
    if(!payload.foto||!payload.ttd)throw new Error("Foto selfie dan tanda tangan wajib dilampirkan.");
    if(acc>Number(cfg.MAX_GPS_ACCURACY_M||100))throw new Error("Akurasi GPS terlalu rendah. Coba di area terbuka.");
    const dist=haversine_(lat,lng,Number(cfg.SCHOOL_LAT),Number(cfg.SCHOOL_LNG));
    const radius=Number(cfg.SCHOOL_RADIUS_M||100);
    if(String(cfg.ALLOW_OUTSIDE_GEOFENCE).toUpperCase()!=="TRUE"&&dist>radius)throw new Error("Anda berada di luar area sekolah ("+Math.round(dist)+" m).");
    const today=fmtDate_(now_()),kind=payload.jenis;
    if(!["MASUK","PULANG"].includes(kind))throw new Error("Jenis absensi tidak valid.");
    const todays=rows_("ABSENSI").filter(r=>r.USER_ID===u.id&&r.TANGGAL===today);
    if(todays.some(r=>r.JENIS===kind))throw new Error("Absensi "+kind.toLowerCase()+" hari ini sudah tercatat.");
    if(kind==="PULANG"&&!todays.some(r=>r.JENIS==="MASUK"))throw new Error("Anda harus melakukan absen masuk terlebih dahulu.");
    const foto=saveDataUrl_(payload.foto,"FOTO"),ttd=saveDataUrl_(payload.ttd,"TTD");
    const emp=rows_("PEGAWAI").find(x=>x.PEGAWAI_ID===u.pegawaiId || x.USER_ID===u.id);
    append_("ABSENSI",{ABSEN_ID:id_(),TANGGAL:today,USER_ID:u.id,NAMA:emp?emp.NAMA:u.nama,JENIS:kind,WAKTU_SERVER:now_(),LAT:lat,LNG:lng,AKURASI_M:acc,JARAK_M:Math.round(dist),STATUS_LOKASI:"VALID",FOTO_FILE_ID:foto.getId(),TTD_FILE_ID:ttd.getId(),CATATAN:payload.catatan||"",DEVICE:payload.device||"",CREATED_AT:now_()});
    addLog_(u.id,"ABSEN_"+kind,"Jarak "+Math.round(dist)+" meter");
    return {ok:true,message:"Absensi "+kind.toLowerCase()+" berhasil.",waktu:Utilities.formatDate(now_(),cfg.TIMEZONE||"Asia/Jakarta","dd-MM-yyyy HH:mm:ss"),jarak:Math.round(dist)};
  }finally{lock.releaseLock();}
}
function getDashboard(token){
  const u=auth_(token),today=fmtDate_(now_()),all=rows_("ABSENSI");
  const mine=all.filter(r=>r.USER_ID===u.id&&r.TANGGAL===today);
  const admin=["SUPERADMIN","ADMIN","KEPALA_SEKOLAH"].includes(u.role);
  return {user:u,tanggal:today,masuk:mine.find(x=>x.JENIS==="MASUK")||null,pulang:mine.find(x=>x.JENIS==="PULANG")||null,
    stats:admin?{pegawai:rows_("PEGAWAI").filter(x=>x.STATUS==="AKTIF").length,masuk:all.filter(x=>x.TANGGAL===today&&x.JENIS==="MASUK").length,pulang:all.filter(x=>x.TANGGAL===today&&x.JENIS==="PULANG").length,pengajuan:rows_("PENGAJUAN").filter(x=>x.STATUS==="MENUNGGU").length}:null};
}
function submitRequest(token,p){
  const u=auth_(token);
  if(!["IZIN","SAKIT","CUTI","TUGAS_LUAR"].includes(p.jenis))throw new Error("Jenis pengajuan tidak valid.");
  if(!p.mulai||!p.selesai||!p.alasan||String(p.alasan).trim().length<5)throw new Error("Lengkapi tanggal dan alasan (minimal 5 karakter).");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(p.mulai)||!/^\d{4}-\d{2}-\d{2}$/.test(p.selesai)||p.selesai<p.mulai)throw new Error("Rentang tanggal tidak valid.");
  append_("PENGAJUAN",{PENGAJUAN_ID:id_(),USER_ID:u.id,NAMA:u.nama,JENIS:p.jenis,TANGGAL_MULAI:p.mulai,TANGGAL_SELESAI:p.selesai,ALASAN:p.alasan,FILE_ID:"",STATUS:"MENUNGGU",CATATAN_ADMIN:"",DIPROSES_OLEH:"",CREATED_AT:now_(),UPDATED_AT:now_()});
  addLog_(u.id,"AJUKAN_"+p.jenis,p.mulai+" s.d. "+p.selesai);return true;
}
function listRequests(token){
  const u=auth_(token),admin=["SUPERADMIN","ADMIN","KEPALA_SEKOLAH"].includes(u.role);
  return rows_("PENGAJUAN").filter(r=>admin||r.USER_ID===u.id).reverse().map(r=>({...r,TANGGAL_MULAI:String(r.TANGGAL_MULAI),TANGGAL_SELESAI:String(r.TANGGAL_SELESAI)}));
}
function processRequest(token,id,status,note){
  const u=auth_(token);if(!["SUPERADMIN","KEPALA_SEKOLAH"].includes(u.role))throw new Error("Persetujuan hanya dapat dilakukan Kepala Sekolah atau Super Admin.");
  if(!["DISETUJUI","DITOLAK"].includes(status))throw new Error("Status tidak valid.");
  const s=sh_("PENGAJUAN"),v=s.getDataRange().getValues();
  for(let i=1;i<v.length;i++)if(v[i][0]===id){
    if(v[i][8]!=="MENUNGGU")throw new Error("Pengajuan sudah pernah diproses.");
    s.getRange(i+1,9,1,5).setValues([[status,note||"",u.nama, v[i][11],now_()]]);
    addLog_(u.id,"PROSES_PENGAJUAN",id+" "+status);return true;
  }throw new Error("Pengajuan tidak ditemukan.");
}
function adminList(token,type){
  const u=auth_(token);if(!["SUPERADMIN","ADMIN","KEPALA_SEKOLAH"].includes(u.role))throw new Error("Akses ditolak.");
  if(!["PEGAWAI","ABSENSI","USERS","LOG_AKTIVITAS"].includes(type))throw new Error("Jenis data tidak diizinkan.");
  const out=rows_(type).reverse().slice(0,1000);
  if(type==="USERS") return out.map(({PASSWORD_HASH,PASSWORD_SALT,...safe})=>safe);
  return out;
}
function saveEmployee(token,p){
  const u=auth_(token);if(!["SUPERADMIN","ADMIN"].includes(u.role))throw new Error("Akses ditolak.");
  if(!p.nama)throw new Error("Nama wajib diisi.");
  const id=p.id||id_();
  if(p.id){
    const s=sh_("PEGAWAI"),v=s.getDataRange().getValues();
    for(let i=1;i<v.length;i++)if(v[i][0]===p.id){const h=v[0];const vals={NAMA:p.nama,NIP_NIK:p.nik||"",JABATAN:p.jabatan||"",UNIT:p.unit||"",EMAIL:p.email||"",TELEPON:p.telepon||"",STATUS:p.status||"AKTIF"};Object.keys(vals).forEach(k=>s.getRange(i+1,h.indexOf(k)+1).setValue(vals[k]));addLog_(u.id,"EDIT_PEGAWAI",p.nama);return id;}
  }
  append_("PEGAWAI",{PEGAWAI_ID:id,NAMA:p.nama,NIP_NIK:p.nik||"",JABATAN:p.jabatan||"",UNIT:p.unit||"",EMAIL:p.email||"",TELEPON:p.telepon||"",STATUS:p.status||"AKTIF",CREATED_AT:now_()});
  addLog_(u.id,"TAMBAH_PEGAWAI",p.nama);return id;
}
function createAccount(token,p){
  const u=auth_(token);if(u.role!=="SUPERADMIN"&&u.role!=="ADMIN")throw new Error("Akses ditolak.");
  if(!p.username||!p.password||p.password.length<10)throw new Error("Username dan password minimal 10 karakter wajib diisi.");
  const allowed=["PEGAWAI","KEPALA_SEKOLAH","ADMIN"];
  if(!allowed.includes(p.role||"PEGAWAI"))throw new Error("Role tidak diizinkan.");
  if(u.role!=="SUPERADMIN" && (p.role==="ADMIN"||p.role==="SUPERADMIN"))throw new Error("Hanya Super Admin yang dapat membuat Admin.");
  if(rows_("USERS").some(x=>x.USERNAME===p.username))throw new Error("Username sudah digunakan.");
  const emp=rows_("PEGAWAI").find(x=>String(x.NIP_NIK)===String(p.nik||""));
  if(!emp)throw new Error("Pegawai tidak ditemukan. Tambahkan data pegawai dan gunakan NIP/NIK yang sama.");
  addUser_(p.username,p.password,p.nama||emp.NAMA,p.nik,p.role||"PEGAWAI",emp.PEGAWAI_ID);
  const es=sh_("PEGAWAI"),ev=es.getDataRange().getValues(),eh=ev[0],er=ev.findIndex((r,i)=>i>0&&r[0]===emp.PEGAWAI_ID)+1;
  if(er>1)es.getRange(er,eh.indexOf("USER_ID")+1).setValue(rows_("USERS").slice(-1)[0].USER_ID);
  addLog_(u.id,"BUAT_AKUN",p.username);return true;
}
function getReport(token,from,to){
  const u=auth_(token);if(!["SUPERADMIN","ADMIN","KEPALA_SEKOLAH"].includes(u.role))throw new Error("Akses ditolak.");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||to<from)throw new Error("Filter tanggal tidak valid.");
  return rows_("ABSENSI").filter(r=>String(r.TANGGAL)>=from&&String(r.TANGGAL)<=to).slice(0,5000);
}
function exportCsv(token,from,to){
  const data=getReport(token,from,to),header=SHEETS.ABSENSI;
  const csv=[header.join(","),...data.map(r=>header.map(k=>'"'+String(r[k]??"").replace(/"/g,'""')+'"').join(","))].join("\n");
  return "data:text/csv;charset=utf-8,"+Utilities.base64Encode(csv,Utilities.Charset.UTF_8);
}

function validateSmartAbsensiConfig(){
  const c=config_(),issues=[];
  if(!c.SCHOOL_LAT||!c.SCHOOL_LNG)issues.push("Koordinat sekolah belum diisi.");
  if(!c.SCHOOL_RADIUS_M||Number(c.SCHOOL_RADIUS_M)<=0)issues.push("Radius sekolah harus lebih dari 0.");
  if(!c.DRIVE_FOLDER_ID)issues.push("Folder Drive belum tersedia.");
  return {ok:issues.length===0,issues:issues,school:c.SCHOOL_NAME,radius:c.SCHOOL_RADIUS_M};
}
function backupSmartAbsensi(){
  const ss=getSheet_(),folder=DriveApp.getFolderById(config_().DRIVE_FOLDER_ID);
  const copy=DriveApp.getFileById(ss.getId()).makeCopy("BACKUP_SMART_ABSENSI_"+Utilities.formatDate(now_(),config_().TIMEZONE||"Asia/Jakarta","yyyyMMdd_HHmmss"),folder);
  addLog_("SYSTEM","BACKUP",copy.getId());
  return {ok:true,fileId:copy.getId(),name:copy.getName()};
}


/* ========================= V2.1 CORE HARDENING =========================
 * Override fungsi mutasi untuk memastikan validasi dan penguncian transaksi.
 * Spreadsheet tetap bukan database transaksional; lock mengurangi race condition
 * pada satu project Apps Script, bukan menjamin transaksi lintas project.
 */
function withScriptLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error("Sistem sedang memproses permintaan lain. Silakan coba kembali.");
  try { return fn(); } finally { lock.releaseLock(); }
}
function validIsoDate_(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && Utilities.formatDate(d, "UTC", "yyyy-MM-dd") === s;
}
function cleanText_(v, max, label) {
  const s = String(v == null ? "" : v).trim();
  if (s.length > max) throw new Error(label + " terlalu panjang (maksimal " + max + " karakter).");
  return s;
}
function processRequest(token,id,status,note) {
  const u=auth_(token);
  if(!["SUPERADMIN","KEPALA_SEKOLAH"].includes(u.role)) throw new Error("Persetujuan hanya dapat dilakukan Kepala Sekolah atau Super Admin.");
  if(!["DISETUJUI","DITOLAK"].includes(status)) throw new Error("Status tidak valid.");
  return withScriptLock_(function(){
    const s=sh_("PENGAJUAN"),v=s.getDataRange().getValues(),h=v[0];
    const ix={id:h.indexOf("PENGAJUAN_ID"),status:h.indexOf("STATUS"),note:h.indexOf("CATATAN_ADMIN"),by:h.indexOf("DIPROSES_OLEH"),updated:h.indexOf("UPDATED_AT")};
    if(Object.values(ix).some(x=>x<0)) throw new Error("Struktur sheet PENGAJUAN tidak lengkap. Jalankan setupSmartAbsensi().");
    for(let i=1;i<v.length;i++) if(String(v[i][ix.id])===String(id)) {
      if(v[i][ix.status]!=="MENUNGGU") throw new Error("Pengajuan sudah pernah diproses.");
      s.getRange(i+1,ix.status+1,1,1).setValue(status);
      s.getRange(i+1,ix.note+1).setValue(cleanText_(note,500,"Catatan"));
      s.getRange(i+1,ix.by+1).setValue(u.nama);
      s.getRange(i+1,ix.updated+1).setValue(now_());
      addLog_(u.id,"PROSES_PENGAJUAN",id+" "+status);
      return true;
    }
    throw new Error("Pengajuan tidak ditemukan.");
  });
}
function submitRequest(token,p) {
  const u=auth_(token); p=p||{};
  const jenis=String(p.jenis||"");
  if(!["IZIN","SAKIT","CUTI","TUGAS_LUAR"].includes(jenis)) throw new Error("Jenis pengajuan tidak valid.");
  const mulai=String(p.mulai||""), selesai=String(p.selesai||"");
  const alasan=cleanText_(p.alasan,1000,"Alasan");
  if(!validIsoDate_(mulai)||!validIsoDate_(selesai)||selesai<mulai) throw new Error("Tanggal pengajuan tidak valid.");
  if(alasan.length<5) throw new Error("Alasan minimal 5 karakter.");
  return withScriptLock_(function(){
    const existing=rows_("PENGAJUAN").some(r=>r.USER_ID===u.id && r.JENIS===jenis && r.TANGGAL_MULAI===mulai && r.TANGGAL_SELESAI===selesai && r.STATUS==="MENUNGGU");
    if(existing) throw new Error("Pengajuan dengan jenis dan rentang tanggal tersebut masih menunggu persetujuan.");
    const id=id_(), t=now_();
    append_("PENGAJUAN",{PENGAJUAN_ID:id,USER_ID:u.id,NAMA:u.nama,JENIS:jenis,TANGGAL_MULAI:mulai,TANGGAL_SELESAI:selesai,ALASAN:alasan,FILE_ID:"",STATUS:"MENUNGGU",CATATAN_ADMIN:"",DIPROSES_OLEH:"",CREATED_AT:t,UPDATED_AT:t});
    addLog_(u.id,"AJUKAN_"+jenis,mulai+" s.d. "+selesai);
    return {ok:true,id:id};
  });
}
function createAccount(token,p) {
  const u=auth_(token); p=p||{};
  if(!["SUPERADMIN","ADMIN"].includes(u.role)) throw new Error("Akses ditolak.");
  const username=cleanText_(p.username,40,"Username");
  const password=String(p.password||"");
  const nik=cleanText_(p.nik,40,"NIP/NIK");
  const role=String(p.role||"PEGAWAI");
  if(!/^[a-zA-Z0-9._-]{4,40}$/.test(username)) throw new Error("Username harus 4–40 karakter dan hanya boleh berisi huruf, angka, titik, garis bawah, atau strip.");
  if(password.length<12) throw new Error("Password minimal 12 karakter.");
  if(!["PEGAWAI","KEPALA_SEKOLAH","ADMIN"].includes(role)) throw new Error("Role tidak diizinkan.");
  if(u.role!=="SUPERADMIN" && role!=="PEGAWAI" && role!=="KEPALA_SEKOLAH") throw new Error("Admin tidak dapat membuat akun Admin lain.");
  return withScriptLock_(function(){
    const users=rows_("USERS");
    if(users.some(x=>String(x.USERNAME).toLowerCase()===username.toLowerCase())) throw new Error("Username sudah digunakan.");
    const emp=rows_("PEGAWAI").find(x=>String(x.NIP_NIK)===nik && String(x.STATUS||"AKTIF").toUpperCase()==="AKTIF");
    if(!emp) throw new Error("Pegawai aktif tidak ditemukan. Pastikan NIP/NIK sesuai data master.");
    if(users.some(x=>String(x.PEGAWAI_ID||"")===String(emp.PEGAWAI_ID))) throw new Error("Pegawai ini sudah memiliki akun.");
    const nama=cleanText_(p.nama||emp.NAMA,120,"Nama");
    addUser_(username,password,nama,nik,role,emp.PEGAWAI_ID);
    const latest=rows_("USERS").slice(-1)[0];
    const es=sh_("PEGAWAI"),ev=es.getDataRange().getValues(),eh=ev[0];
    const er=ev.findIndex((r,i)=>i>0&&String(r[eh.indexOf("PEGAWAI_ID")])===String(emp.PEGAWAI_ID))+1;
    if(er>1) es.getRange(er,eh.indexOf("USER_ID")+1).setValue(latest.USER_ID);
    addLog_(u.id,"BUAT_AKUN",username+" / "+role);
    return {ok:true};
  });
}
function validateSmartAbsensiConfig() {
  const c=config_(),issues=[];
  const lat=Number(c.SCHOOL_LAT),lng=Number(c.SCHOOL_LNG),radius=Number(c.SCHOOL_RADIUS_M),acc=Number(c.MAX_GPS_ACCURACY_M);
  if(c.SCHOOL_LAT===""||c.SCHOOL_LAT==null||!isFinite(lat)||Math.abs(lat)>90) issues.push("SCHOOL_LAT belum diisi atau tidak valid.");
  if(c.SCHOOL_LNG===""||c.SCHOOL_LNG==null||!isFinite(lng)||Math.abs(lng)>180) issues.push("SCHOOL_LNG belum diisi atau tidak valid.");
  if(!isFinite(radius)||radius<20||radius>1000) issues.push("Radius geofence harus 20–1000 meter; sesuaikan dengan area sekolah.");
  if(!isFinite(acc)||acc<5||acc>250) issues.push("Batas akurasi GPS harus 5–250 meter.");
  if(!c.DRIVE_FOLDER_ID) issues.push("Folder Drive belum tersedia.");
  if(String(c.ALLOW_OUTSIDE_GEOFENCE).toUpperCase()==="TRUE") issues.push("PERINGATAN: ALLOW_OUTSIDE_GEOFENCE aktif; absensi luar area diizinkan.");
  const required={USERS:["USER_ID","USERNAME","PASSWORD_HASH","PASSWORD_SALT","ROLE","STATUS"],PEGAWAI:["PEGAWAI_ID","USER_ID","NAMA","NIP_NIK"],ABSENSI:["ABSEN_ID","TANGGAL","USER_ID","JENIS","WAKTU_SERVER"],PENGAJUAN:["PENGAJUAN_ID","STATUS","UPDATED_AT"]};
  Object.keys(required).forEach(n=>{const sh=sh_(n);if(!sh){issues.push("Sheet "+n+" tidak ditemukan.");return;}const h=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);required[n].forEach(k=>{if(!h.includes(k))issues.push("Kolom "+k+" hilang pada "+n+".");});});
  return {ok:issues.length===0,issues:issues,school:c.SCHOOL_NAME,radius:c.SCHOOL_RADIUS_M,timezone:c.TIMEZONE||"Asia/Jakarta"};
}
