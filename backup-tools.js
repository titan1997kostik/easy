(function () {
'use strict';
var PAGE='backup', page=null, staged=[], selectedBackup=null, selectedBackupVerified=false;
function el(id){return document.getElementById(id);}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function user(){return window.currentUser||null;}
function admin(){return !!(user()&&user().role==='admin');}
function rootAdmin(){return admin()&&typeof window.isSuperAdmin==='function'&&window.isSuperAdmin(user());}
function status(id,msg,bad){var n=el(id);if(n){n.textContent=msg||'';n.style.color=bad?'var(--danger)':'var(--text-light)';}}
function db(){if(!window.db||typeof window.db.ref!=='function')throw Error('Firebase не подключён.');return window.db;}
function storeKeys(){var s=window.STORES||{};return Object.keys(s).filter(function(k){return s[k]&&!(window.isStoreDeleted&&window.isStoreDeleted(k))&&(!window.isStoreVisibleForUser||window.isStoreVisibleForUser(k));});}
function fillStores(){var n=el('historyImportStore');if(!n)return;var old=n.value;n.innerHTML='<option value="">Выберите магазин / город</option>';storeKeys().forEach(function(k){var o=document.createElement('option');o.value=k;o.textContent=String(window.STORES[k]);n.appendChild(o);});if(old&&storeKeys().indexOf(old)>=0)n.value=old;}
function openPage(){if(!rootAdmin())return;document.querySelectorAll('#workspaceShell .workspace-page').forEach(function(n){n.classList.remove('active');});document.querySelectorAll('#workspaceShell .nav-link').forEach(function(n){n.classList.toggle('active',n.getAttribute('data-page')===PAGE);});page.classList.add('active');try{sessionStorage.setItem('easyAppSync_activePage',PAGE);}catch(e){}fillStores();}
function addNav(){if(!rootAdmin())return true;var side=document.querySelector('#workspaceShell .side-nav'),mobile=document.querySelector('#mainApp .mobile-nav');if(!side)return false;
 if(!side.querySelector('[data-page="'+PAGE+'"]')){var h=document.createElement('div');h.className='side-nav-label';h.textContent='БЕЗОПАСНОСТЬ';side.appendChild(h);var b=document.createElement('button');b.type='button';b.className='nav-link';b.dataset.page=PAGE;b.innerHTML='<span class="nav-icon">⛨</span><span>Резервные копии</span>';b.addEventListener('click',openPage);side.appendChild(b);}
 if(mobile&&!mobile.querySelector('[data-page="'+PAGE+'"]')){var m=document.createElement('button');m.type='button';m.className='nav-link';m.dataset.page=PAGE;m.innerHTML='<span class="nav-icon">⛨</span><span>Копии</span>';m.addEventListener('click',openPage);mobile.appendChild(m);}
 document.querySelectorAll('#workspaceShell .nav-link:not([data-page="'+PAGE+'"]), #mainApp .mobile-nav .nav-link:not([data-page="'+PAGE+'"])').forEach(function(b){b.addEventListener('click',function(){if(page)page.classList.remove('active');});});
 return true;}
function build(){if(!rootAdmin())return true;var host=document.querySelector('#workspaceShell .workspace-content');if(!host)return false;if(el('workspacePage-backup')){page=el('workspacePage-backup');return true;}
 page=document.createElement('section');page.id='workspacePage-backup';page.className='workspace-page';
 page.innerHTML='<div class="page-heading"><div><h2>Автономные резервные копии</h2><p>Полный переносимый архив EASY: база данных и оригинальные файлы фотографий</p></div></div>'+
 '<section class="card"><h3>Создать полный архив</h3><p class="analytics-help">Один файл .easybackup содержит полный снимок Firebase Realtime Database и сами файлы фотографий, а не только ссылки на облако. Архив не требует пароля и открывается как обычный ZIP-файл.</p>'+
 '<button class="btn btn-success" id="backupDownloadButton" type="button">↓ Скачать автономный архив</button>'+
 '<div id="backupProgressPanel" hidden style="margin:12px 0;padding:12px;border:1px solid var(--border);border-radius:10px"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><strong id="backupProgressTitle">Подготовка</strong><span id="backupProgressPercent">0%</span></div><progress id="backupProgressBar" max="100" value="0" style="width:100%;height:12px;margin:9px 0"></progress><p id="backupProgressText" class="analytics-help" style="margin:0">Ожидание запуска</p></div><p class="analytics-help">В архив входят полный снимок Firebase и оригиналы фотографий. Фотографии скачиваются партиями по 20 файлов, одновременно обрабатываются не более 4 файлов. При временной ошибке выполняются повторные попытки.</p>'+
 '<hr style="border:0;border-top:1px solid var(--border);margin:18px 0">'+
 '<h3>Восстановить из архива</h3><p class="analytics-help">Выберите ранее созданный .easybackup-файл. Сначала EASY проверит целостность архива и фотографии. При восстановлении фотографии будут загружены в Yandex Object Storage, затем будет заменена база Firebase. Перед этим скачивается отдельная страховочная копия.</p>'+
 '<div class="form-group"><label for="backupFileInput">Файл архива</label><input id="backupFileInput" type="file" accept=".easybackup,.zip,.json,application/zip,application/json"></div>'+
 '<p id="backupFileLabel" class="analytics-help"></p>'+
 '<div id="backupRestorePanel" hidden style="gap:8px;flex-wrap:wrap"><button class="btn btn-secondary" id="backupVerifyButton" type="button">Проверить архив и фотографии</button><button class="btn btn-danger" id="backupRestoreButton" type="button" disabled>Восстановить данные и фотографии</button></div>'+
 '<p id="backupStatus" class="analytics-help" role="status" aria-live="polite"></p>'+
 '<div style="margin-top:14px;padding:12px;border-radius:10px;background:var(--bg);font-size:13px"><strong>Важно перед созданием копии</strong><ul style="margin:7px 0 0 18px"><li>Все устройства пользователей должны быть онлайн и завершить синхронизацию.</li><li>Локальные изменения, которые ещё не отправлены в Firebase, не входят в общий снимок.</li><li>Не выключайте приложение и не закрывайте вкладку до сообщения об окончании.</li></ul></div></section>';
 host.appendChild(page);el('backupDownloadButton').addEventListener('click',downloadBackup);el('backupFileInput').addEventListener('change',selectBackup);el('backupVerifyButton').addEventListener('click',verifyBackup);el('backupRestoreButton').addEventListener('click',restoreBackup);return true;}function buildImport(){if(!admin())return true;var sale=document.querySelector('#workspacePage-sale .sale-entry-card');if(!sale)return false;if(el('historyImportCard'))return true;
 var card=document.createElement('section');card.id='historyImportCard';card.className='card';card.style.marginTop='18px';card.innerHTML='<h3>Дозагрузка исторических продаж</h3><p class="analytics-help">Вставьте переписку за несколько дней. Имена и ссылки авторов не привязываются к сотрудникам. Выберите магазин, к которому относятся продажи.</p><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px"><div class="form-group"><label for="historyImportStore">Город / магазин</label><select id="historyImportStore"><option value="">Выберите магазин</option></select></div><div class="form-group"><label for="historyImportYear">Год, если в сообщении его нет</label><input id="historyImportYear" type="number" min="2000" max="2100"></div></div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-top:10px"><div class="form-group"><label for="historyImportSalaryDate">Дата смены для учёта зарплаты</label><select id="historyImportSalaryDate"><option value="">Сначала распознайте продажи</option></select></div><div class="form-group"><label for="historyImportSalary">Зарплата, выплаченная за смену, ₽</label><input id="historyImportSalary" type="number" min="0" max="1000000" step="0.01" value="0"></div></div><div class="form-group" style="margin-top:10px"><label style="display:flex;align-items:flex-start;gap:8px"><input id="historyImportCashInclude" type="checkbox" style="margin-top:3px"><span>Учитывать продажи и выплату зарплаты в кассе</span></label><small class="analytics-help">Выручка всегда учитывается в аналитике. Указанная зарплата всегда уменьшает прибыль в аналитике. Флажок управляет только движением денег в кассе: включает выручку и списание зарплаты одновременно.</small></div><div class="form-group"><label for="historyImportText">Текст сообщений</label><textarea id="historyImportText" rows="9" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--border);border-radius:8px" placeholder="19.10&#10;1) кроссовки Nike 38 3800&#10;Перевод&#10;2) носки 200&#10;Нал без чека"></textarea></div><button class="btn btn-success" id="historyImportParseButton" type="button">Распознать продажи</button><p id="historyImportStatus" class="analytics-help" role="status"></p><div id="historyImportPreview" style="margin-top:12px"></div><button class="btn btn-success" id="historyImportSaveButton" type="button" hidden>Загрузить проверенные продажи</button>';
 var responsive=document.createElement('style');responsive.textContent='#historyImportCard{width:100%;max-width:100%;min-width:0;overflow:hidden}#historyImportCard *{box-sizing:border-box}#historyImportCard .grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))!important;min-width:0}#historyImportCard .form-group{min-width:0}#historyImportCard input,#historyImportCard select,#historyImportCard textarea{max-width:100%;min-width:0}#historyImportCard #historyImportPreview{width:100%;max-width:100%;min-width:0;overflow:hidden}#historyImportCard .table-responsive{width:100%;max-width:100%;min-width:0;overflow-x:auto;overscroll-behavior-x:contain}#historyImportCard table{max-width:none}#historyImportCard button{max-width:100%;white-space:normal}@media(max-width:600px){#historyImportCard{padding:12px}#historyImportCard .grid{grid-template-columns:minmax(0,1fr)!important}#historyImportCard textarea{font-size:16px}#historyImportCard #historyImportSaveButton,#historyImportCard #historyImportParseButton{width:100%}}';card.appendChild(responsive);sale.appendChild(card);el('historyImportYear').value=String(new Date().getFullYear());el('historyImportParseButton').addEventListener('click',parseImport);el('historyImportSaveButton').addEventListener('click',saveImport);fillStores();return true;}
function b64(bytes){var s='';for(var i=0;i<bytes.length;i++)s+=String.fromCharCode(bytes[i]);return btoa(s);}
function unb64(s){var x=atob(s),a=new Uint8Array(x.length);for(var i=0;i<x.length;i++)a[i]=x.charCodeAt(i);return a;}
async function keyFor(pass,salt){var m=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt:salt,iterations:310000,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
async function encrypt(data,pass){if(!window.crypto||!crypto.subtle)throw Error('Безопасное шифрование недоступно. Откройте приложение через HTTPS.');var salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await keyFor(pass,salt),plain=new TextEncoder().encode(JSON.stringify(data)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv},key,plain);return {format:'easy-app-sync-backup',version:1,createdAt:new Date().toISOString(),encryption:{algorithm:'AES-GCM',kdf:'PBKDF2-SHA256',iterations:310000,salt:b64(salt),iv:b64(iv)},payload:b64(new Uint8Array(cipher))};}
async function decrypt(file,pass){if(!file||file.format!=='easy-app-sync-backup'||file.version!==1||!file.encryption||!file.payload)throw Error('Формат резервной копии не распознан.');var key=await keyFor(pass,unb64(file.encryption.salt)),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(file.encryption.iv)},key,unb64(file.payload)),data=JSON.parse(new TextDecoder().decode(plain));if(!data||typeof data!=='object'||Array.isArray(data))throw Error('В файле нет корректного снимка базы.');return data;}
function pass(id){var p=String(el(id).value||'');if(p.length<12)throw Error('Пароль должен содержать не менее 12 символов.');return p;}
function saveBlob(blob,name){var url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},60000);}
function nowName(prefix){return prefix+new Date().toISOString().replace(/[:.]/g,'-')+'.easybackup';}
async function snapshot(){var snap=await db().ref('/').once('value'),v=snap.val();if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Firebase вернул пустую или некорректную базу.');return v;}

function countPendingLocalStorage(){
 var count=0;
 try{
  for(var i=0;i<localStorage.length;i++){
   var key=localStorage.key(i);
   if(!key||!/(outbox|pending)/i.test(key))continue;
   var raw=localStorage.getItem(key);if(!raw)continue;
   try{
    var value=JSON.parse(raw);
    if(Array.isArray(value))count+=value.length;
    else if(value&&typeof value==='object')count+=Object.keys(value).length;
    else if(value===true||Number(value)>0)count++;
   }catch(e){count++;}
  }
 }catch(e){throw Error('Не удалось проверить локальные очереди браузера. Разрешите доступ к хранилищу и повторите.');}
 return count;
}
async function countIndexedOutbox(){
 if(!window.indexedDB)return 0;
 return new Promise(function(resolve,reject){
  var request;
  try{request=indexedDB.open('EasyAppSyncOfflineQueue');}catch(e){reject(e);return;}
  var created=false;
  request.onupgradeneeded=function(){created=true;};
  request.onerror=function(){reject(request.error||new Error('Не удалось проверить IndexedDB.'));};
  request.onblocked=function(){reject(new Error('Локальная очередь занята другой вкладкой. Закройте другие вкладки EASY и повторите.'));};
  request.onsuccess=function(){
   var database=request.result;
   if(created||!database.objectStoreNames.contains('outbox')){
    database.close();
    if(created){try{indexedDB.deleteDatabase('EasyAppSyncOfflineQueue');}catch(e){}}
    resolve(0);return;
   }
   try{
    var tx=database.transaction(['outbox'],'readonly'),get=tx.objectStore('outbox').getAll();
    get.onsuccess=function(){var count=Array.isArray(get.result)?get.result.filter(function(row){return row&&row.serverAck!==true;}).length:0;database.close();resolve(count);};
    get.onerror=function(){database.close();reject(get.error||new Error('Не удалось прочитать локальную очередь.'));};
    tx.onabort=function(){database.close();reject(tx.error||new Error('Не удалось проверить локальную очередь.'));};
   }catch(e){database.close();reject(e);}
  };
 });
}
async function countGeneralPendingQueues(){
 var local=countPendingLocalStorage(),indexed=await countIndexedOutbox();
 return Math.max(local,indexed);
}

function zipCrc32(bytes){var crc=0xffffffff;for(var i=0;i<bytes.length;i++){crc=zipCrcTable[(crc^bytes[i])&255]^(crc>>>8);}return (crc^0xffffffff)>>>0;}
var zipCrcTable=(function(){var t=new Uint32Array(256);for(var n=0;n<256;n++){var c=n;for(var k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);t[n]=c>>>0;}return t;})();
function zipPut16(v,o,n){v.setUint16(o,n,true);}
function zipPut32(v,o,n){v.setUint32(o,n>>>0,true);}
function zipStore(entries){
 var locals=[],centrals=[],offset=0;
 entries.forEach(function(entry){
  var name=new TextEncoder().encode(entry.name),data=entry.data instanceof Uint8Array?entry.data:new Uint8Array(entry.data),crc=zipCrc32(data);
  if(name.length>65535||data.length>0xffffffff||offset>0xffffffff)throw Error('Архив слишком велик для текущего формата ZIP (максимум 4 ГБ).');
  var local=new Uint8Array(30+name.length),lv=new DataView(local.buffer);
  zipPut32(lv,0,0x04034b50);zipPut16(lv,4,20);zipPut16(lv,6,0x0800);zipPut16(lv,8,0);zipPut16(lv,10,0);zipPut16(lv,12,0x21);
  zipPut32(lv,14,crc);zipPut32(lv,18,data.length);zipPut32(lv,22,data.length);zipPut16(lv,26,name.length);zipPut16(lv,28,0);local.set(name,30);
  locals.push(local,data);
  var central=new Uint8Array(46+name.length),cv=new DataView(central.buffer);
  zipPut32(cv,0,0x02014b50);zipPut16(cv,4,20);zipPut16(cv,6,20);zipPut16(cv,8,0x0800);zipPut16(cv,10,0);zipPut16(cv,12,0);zipPut16(cv,14,0x21);
  zipPut32(cv,16,crc);zipPut32(cv,20,data.length);zipPut32(cv,24,data.length);zipPut16(cv,28,name.length);zipPut16(cv,30,0);zipPut16(cv,32,0);zipPut16(cv,34,0);zipPut16(cv,36,0);zipPut32(cv,38,0);zipPut32(cv,42,offset);central.set(name,46);
  centrals.push(central);offset+=local.length+data.length;
 });
 var centralSize=centrals.reduce(function(n,x){return n+x.length;},0),end=new Uint8Array(22),ev=new DataView(end.buffer);
 if(entries.length>65535||centralSize>0xffffffff||offset>0xffffffff)throw Error('Архив превышает ограничения ZIP.');
 zipPut32(ev,0,0x06054b50);zipPut16(ev,4,0);zipPut16(ev,6,0);zipPut16(ev,8,entries.length);zipPut16(ev,10,entries.length);zipPut32(ev,12,centralSize);zipPut32(ev,16,offset);zipPut16(ev,20,0);
 return new Blob(locals.concat(centrals,[end]),{type:'application/vnd.easy-backup'});
}
async function unzipStore(file){
 var buffer=await file.arrayBuffer(),bytes=new Uint8Array(buffer),view=new DataView(buffer),out=Object.create(null),offset=0,files=0;
 while(offset+4<=bytes.length){
  var sig=view.getUint32(offset,true);if(sig===0x02014b50||sig===0x06054b50)break;
  if(sig!==0x04034b50||offset+30>bytes.length)throw Error('Структура ZIP-архива повреждена.');
  var flags=view.getUint16(offset+6,true),method=view.getUint16(offset+8,true),crc=view.getUint32(offset+14,true),size=view.getUint32(offset+18,true),rawSize=view.getUint32(offset+22,true),nameLen=view.getUint16(offset+26,true),extraLen=view.getUint16(offset+28,true);
  if((flags&0x0008)!==0||method!==0||size!==rawSize)throw Error('Поддерживается только ZIP-архив EASY без стороннего сжатия.');
  var nameStart=offset+30,nameEnd=nameStart+nameLen,dataStart=nameEnd+extraLen,dataEnd=dataStart+size;
  if(dataEnd>bytes.length||nameEnd>bytes.length)throw Error('Файл архива обрезан.');
  var name=new TextDecoder().decode(bytes.slice(nameStart,nameEnd));
  if(!name||name.indexOf('..')>=0||name.charAt(0)==='/')throw Error('В архиве найден недопустимый путь файла.');
  if(Object.prototype.hasOwnProperty.call(out,name))throw Error('В архиве повторяется имя файла.');
  var data=bytes.slice(dataStart,dataEnd);if(zipCrc32(data)!==crc)throw Error('Контрольная сумма файла '+name+' не совпала.');
  out[name]=data;offset=dataEnd;files++;if(files>10000)throw Error('В архиве слишком много файлов.');
 }
 if(!out['meta.json']||!out['manifest.json'])throw Error('Это не полный архив EASY Backup.');
 return out;
}
async function encryptArchiveEntry(bytes,key,name){var iv=crypto.getRandomValues(new Uint8Array(12)),aad=new TextEncoder().encode(name),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv,additionalData:aad},key,bytes),out=new Uint8Array(12+cipher.byteLength);out.set(iv,0);out.set(new Uint8Array(cipher),12);return out;}
async function decryptArchiveEntry(envelope,key,name){if(!envelope||envelope.length<28)throw Error('Зашифрованный файл '+name+' повреждён.');var iv=envelope.slice(0,12),cipher=envelope.slice(12),aad=new TextEncoder().encode(name);try{return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:iv,additionalData:aad},key,cipher));}catch(e){throw Error('Не удалось расшифровать '+name+'. Проверьте пароль и целостность архива.');}}
function currentCredentials(){var u=user();if(!u||!u.username||!u.password)throw Error('Не найдены данные текущего входа. Выйдите и войдите в EASY заново.');return {username:String(u.username),password:String(u.password)};}
function photoApiUrl(){return String(window.EASY_PHOTO_API_URL||'').trim().replace(/\/+$/,'');}
function photoRefKey(url){try{return decodeURIComponent(new URL(url).pathname.replace(/^\/+/,''));}catch(e){return '';}}
function collectPhotoRefs(data){
 var refs=Object.create(null),bucketHost='easy-stock-product-photos-titan1997.storage.yandexcloud.net';
 function walk(node){
  if(!node||typeof node!=='object')return;
  Object.keys(node).forEach(function(k){
   var value=node[k];
   if(typeof value==='string'&&/^https?:\/\//i.test(value)&&/(photo|image)/i.test(k)){
    var u;try{u=new URL(value);}catch(e){throw Error('Невозможно разобрать адрес изображения в поле '+k+'.');}
    var key=String(node.photoKey||'')||photoRefKey(value),parts=key.split('/'),org=String(node.org||node.productOrg||node.stockOrg||node.organization||''),productId=String(node.id||node.productId||node.stockProductId||'');
    if(u.hostname===bucketHost&&parts[0]==='stock-products'){org=parts[1]||org;productId=parts[2]||productId;}
    var id=value+'|'+org;
    if(!refs[id])refs[id]={url:value,key:key,org:org,productId:productId,field:k};
   }else if(value&&typeof value==='object')walk(value);
  });
 }
 walk(data);return Object.keys(refs).map(function(k){return refs[k];});
}
async function getPhotoBytes(ref,credentials){
 var bucketHost='easy-stock-product-photos-titan1997.storage.yandexcloud.net',u;
 try{u=new URL(ref.url);}catch(e){throw Error('Некорректная ссылка на фотографию: '+ref.url);}
 if(u.hostname===bucketHost){
  if(!ref.key||!ref.org)throw Error('Для фотографии '+ref.url+' не удалось определить ключ или организацию.');
  var api=photoApiUrl();if(!api)throw Error('Не настроен EASY Photo API для чтения фотографий.');
  var result=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'download',username:credentials.username,password:credentials.password,org:ref.org,key:ref.key})});
  var json={};try{json=await result.json();}catch(e){}
  if(!result.ok||!json.fileBase64)throw Error(json.error||('Не удалось скачать фото из Yandex Object Storage (HTTP '+result.status+').'));
  var bytes=unb64(json.fileBase64);return {bytes:bytes,contentType:String(json.contentType||'image/jpeg'),size:Number(json.size)||bytes.length};
 }
 var response=await fetch(ref.url,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store'});
 if(!response.ok||response.type==='opaque')throw Error('Фото недоступно для чтения: '+ref.url);
 var type=String(response.headers.get('content-type')||'').split(';')[0].toLowerCase(),data=new Uint8Array(await response.arrayBuffer());
 if(!/^image\/(jpeg|png|webp)$/.test(type))throw Error('Неизвестный формат изображения: '+ref.url);
 if(!data.length||data.length>2*1024*1024)throw Error('Фото превышает 2 МБ или пустое: '+ref.url);
 if(!ref.org)throw Error('Не удалось определить организацию для фотографии '+ref.url+'.');
 return {bytes:data,contentType:type,size:data.length};
}
async function retryPhotoTask(task,label){
 var lastError=null;
 for(var attempt=1;attempt<=3;attempt++){
  try{return await task();}catch(e){lastError=e;if(attempt<3)await new Promise(function(resolve){setTimeout(resolve,500*attempt);});}
 }
 throw Error('Не удалось обработать фото после 3 попыток: '+label+'. '+(lastError&&lastError.message||'Неизвестная ошибка'));
}
async function createArchive(onProgress){
 if(window.syncConnected!==true)throw Error('Firebase не подтвердил подключение. Дождитесь статуса «Онлайн» и повторите.');
 if(typeof window.stockPrepareForBackup!=='function')throw Error('Не удалось проверить локальную очередь склада. Обновите EASY и повторите.');
 var queue=await window.stockPrepareForBackup();
 if(queue&&(queue.stockPending||queue.stockConflicts||queue.movePending))throw Error('Есть несинхронизированные изменения склада: ожидают синхронизации '+queue.stockPending+', конфликтов '+queue.stockConflicts+', в очереди перемещений '+queue.movePending+'. Сначала синхронизируйте или разрешите их.');
 var otherPending=await countGeneralPendingQueues();
 if(otherPending>0)throw Error('На этом устройстве обнаружено '+otherPending+' записей в локальных очередях EASY. Дождитесь синхронизации продаж, смен, закупок и других изменений, затем повторите.');
 if(typeof onProgress==='function')onProgress(0,0,{phase:'database',message:'Получаем полный снимок Firebase…'});
 var data=await snapshot(),refs=collectPhotoRefs(data),credentials=currentCredentials(),entries=[],photoManifest=new Array(refs.length);
 var batchSize=20,concurrency=4,total=refs.length,done=0,batchCount=Math.ceil(total/batchSize);
 for(var batch=0;batch<batchCount;batch++){
  var first=batch*batchSize,last=Math.min(first+batchSize,total),tasks=[];
  for(var i=first;i<last;i++)(function(index){
   tasks.push(function(){return retryPhotoTask(async function(){
    var ref=refs[index],photo=await getPhotoBytes(ref,credentials),extension=photo.contentType==='image/png'?'png':photo.contentType==='image/webp'?'webp':'jpg';
    var fileName='photos/'+String(index+1).padStart(6,'0')+'.'+extension;
    return {name:fileName,data:photo.bytes,manifest:{url:ref.url,key:ref.key,org:ref.org,productId:ref.productId,archivePath:fileName,contentType:photo.contentType,size:photo.size}};
   },refs[index].url).then(function(result){
    photoManifest[index]=result.manifest;entries.push({name:result.name,data:result.data});done++;
    if(typeof onProgress==='function')onProgress(done,total,{phase:'photos',batch:batch+1,batches:batchCount,photo:refs[index]});
   });});
  })(i);
  for(var offset=0;offset<tasks.length;offset+=concurrency)await Promise.all(tasks.slice(offset,offset+concurrency).map(function(run){return run();}));
 }
 var manifest={format:'easy-app-sync-backup',version:4,createdAt:new Date().toISOString(),database:data,photos:photoManifest};
 var manifestBytes=new TextEncoder().encode(JSON.stringify(manifest));
 entries.unshift({name:'manifest.json',data:manifestBytes});
 var meta={format:'easy-app-sync-backup',version:4,createdAt:manifest.createdAt,encrypted:false,integrity:'ZIP-CRC32',databaseScope:'firebase-root',photoCount:photoManifest.length};
 entries.unshift({name:'meta.json',data:new TextEncoder().encode(JSON.stringify(meta))});
 if(typeof onProgress==='function')onProgress(total,total,{phase:'archive',message:'Фотографии скачаны. Собираем ZIP-архив…'});
 var blob=zipStore(entries);
 return {blob:blob,photos:photoManifest.length,databaseBytes:manifestBytes.length,size:blob.size};
}
async function downloadBackup(){
 if(!rootAdmin()){status('backupStatus','Создавать архивы может только главный администратор.',true);return;}
 var b=el('backupDownloadButton'),panel=el('backupProgressPanel'),bar=el('backupProgressBar'),pct=el('backupProgressPercent'),title=el('backupProgressTitle'),detail=el('backupProgressText');
 try{
  b.disabled=true;b.textContent='Собираем данные и фотографии…';
  if(panel)panel.hidden=false;if(bar)bar.value=0;if(pct)pct.textContent='0%';if(title)title.textContent='Подготовка копии';if(detail)detail.textContent='Проверяем синхронизацию и получаем полный снимок Firebase…';
  status('backupStatus','Подготавливаем полную резервную копию…',false);
  var result=await createArchive(function(done,total,info){
   if(info&&info.phase==='database'){if(title)title.textContent='Снимок базы данных';if(detail)detail.textContent=info.message;return;}
   if(info&&info.phase==='archive'){if(title)title.textContent='Формирование архива';if(detail)detail.textContent=info.message;if(bar)bar.value=100;if(pct)pct.textContent='100%';return;}
   var percent=total?Math.round(done/total*100):100;
   if(bar)bar.value=percent;if(pct)pct.textContent=percent+'%';
   if(title)title.textContent='Скачивание фотографий';
   if(detail)detail.textContent='Партия '+(info&&info.batch||0)+' из '+(info&&info.batches||0)+' · успешно скачано '+done+' из '+total+(info&&info.photo?' · последняя: '+String(info.photo.productId||'товар'):'');
   status('backupStatus','Скачиваем фотографии: '+done+' из '+total+'.',false);
  });
  saveBlob(result.blob,nowName('EASY-полная-копия-'));
  if(title)title.textContent='Копия готова';if(detail)detail.textContent='В архив включены все данные Firebase и '+result.photos+' файлов фотографий.';
  if(bar)bar.value=100;if(pct)pct.textContent='100%';
  status('backupStatus','Готово. В архив включены все данные Firebase и '+result.photos+' файлов фотографий. Размер: '+(result.size/1024/1024).toFixed(1)+' МБ.',false);
 }catch(e){if(title)title.textContent='Не удалось создать копию';if(detail)detail.textContent=e.message||'Ошибка создания архива.';status('backupStatus',e.message||'Ошибка создания архива.',true);}
 finally{if(b){b.disabled=false;b.textContent='↓ Скачать автономный архив';}}
}
function selectBackup(e){selectedBackup=e.target.files&&e.target.files[0]||null;selectedBackupVerified=false;el('backupRestorePanel').hidden=!selectedBackup;el('backupRestoreButton').disabled=true;el('backupFileLabel').textContent=selectedBackup?(selectedBackup.name+' · '+(selectedBackup.size/1024/1024).toFixed(2)+' МБ'):'';status('backupStatus',selectedBackup?'Файл выбран. Сначала проверьте архив и его фотографии.':'',false);}
async function verifyBackup(){
 if(!selectedBackup){status('backupStatus','Сначала выберите файл.',true);return;}
 var verifyButton=el('backupVerifyButton'),restoreButton=el('backupRestoreButton');
 try{
  selectedBackupVerified=false;restoreButton.disabled=true;verifyButton.disabled=true;verifyButton.textContent='Проверяем…';
  var prefixBuffer=await selectedBackup.slice(0,4).arrayBuffer(),prefix=new Uint8Array(prefixBuffer);
  if(prefix.length===4&&prefix[0]===0x50&&prefix[1]===0x4b){
   var archive=await decodeArchive(selectedBackup),photos=archive.manifest.photos;
   for(var i=0;i<photos.length;i++){
    var p=photos[i],bytes=archive.entries[p.archivePath];
    if(bytes.length!==Number(p.size)||!bytes.length||bytes.length>2*1024*1024)throw Error('Размер или содержимое фотографии не совпадает: '+p.url);
    if(!/^image\/(jpeg|png|webp)$/.test(String(p.contentType||'')))throw Error('Неподдерживаемый тип фотографии в архиве: '+p.contentType);
    if(typeof onImageBytesValid==='function'&&!onImageBytesValid(bytes,p.contentType))throw Error('Файл фотографии повреждён: '+p.url);
    status('backupStatus','Проверяем фотографии: '+(i+1)+' из '+photos.length+'…',false);
   }
   selectedBackupVerified=true;restoreButton.disabled=false;
   status('backupStatus','Архив исправен. База Firebase и '+photos.length+' файлов фотографий успешно проверены. Ничего в EASY не изменено.',false);
  }else{
   var parsed=JSON.parse(await selectedBackup.text());
   if(parsed&&parsed.format==='easy-app-sync-backup'&&parsed.version===2&&parsed.encrypted===false&&parsed.data&&typeof parsed.data==='object'&&!Array.isArray(parsed.data)){
    selectedBackupVerified=true;restoreButton.disabled=false;
    status('backupStatus','Старый JSON-архив базы проверен. В нём нет встроенных фотографий; восстановление зависит от прежних ссылок.',false);
   }else if(parsed&&parsed.format==='easy-app-sync-backup'&&parsed.version===1&&parsed.encryption){
    var legacyPass=window.prompt('Это старая зашифрованная копия. Введите прежний пароль архива:');
    if(!legacyPass)throw Error('Проверка отменена.');
    await decrypt(parsed,legacyPass);selectedBackupVerified=true;restoreButton.disabled=false;
    status('backupStatus','Старый зашифрованный JSON-архив проверен. В нём нет встроенных фотографий.',false);
   }else throw Error('Формат резервной копии не распознан.');
  }
 }catch(e){selectedBackupVerified=false;restoreButton.disabled=true;status('backupStatus',e.message||'Проверка архива не удалась.',true);}
 finally{verifyButton.disabled=false;verifyButton.textContent='Проверить архив и фотографии';}
}
async function decodeArchive(file){
 var entries=await unzipStore(file),meta;
 try{meta=JSON.parse(new TextDecoder().decode(entries['meta.json']));}catch(e){throw Error('Не удалось прочитать метаданные архива.');}
 if(!meta||meta.format!=='easy-app-sync-backup'||meta.version!==4||meta.encrypted!==false||meta.integrity!=='ZIP-CRC32')throw Error('Версия или формат архива не поддерживаются.');
 var manifest;
 try{manifest=JSON.parse(new TextDecoder().decode(entries['manifest.json']));}catch(e){throw Error('Содержимое архива повреждено.');}
 if(!manifest||manifest.format!=='easy-app-sync-backup'||manifest.version!==4||!manifest.database||typeof manifest.database!=='object'||Array.isArray(manifest.database)||!Array.isArray(manifest.photos))throw Error('Архив не содержит полного снимка EASY.');
 manifest.photos.forEach(function(p){if(!p||!p.archivePath||!entries[p.archivePath]||!p.url||!p.org||!p.productId)throw Error('В архиве отсутствует файл одной из фотографий.');});
 return {manifest:manifest,entries:entries};
}

function onImageBytesValid(bytes,contentType){
 if(contentType==='image/jpeg')return bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
 if(contentType==='image/png')return bytes.length>=8&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47&&bytes[4]===0x0d&&bytes[5]===0x0a&&bytes[6]===0x1a&&bytes[7]===0x0a;
 if(contentType==='image/webp')return bytes.length>=12&&String.fromCharCode.apply(null,bytes.slice(0,4))==='RIFF'&&String.fromCharCode.apply(null,bytes.slice(8,12))==='WEBP';
 return false;
}
function replacePhotoReferences(value,urlMap,keyMap){
 if(!value||typeof value!=='object')return;
 Object.keys(value).forEach(function(k){
  var v=value[k];
  if(typeof v==='string'){
   if(Object.prototype.hasOwnProperty.call(urlMap,v))value[k]=urlMap[v];
   else if(k==='photoKey'&&Object.prototype.hasOwnProperty.call(keyMap,v))value[k]=keyMap[v];
  }else if(v&&typeof v==='object')replacePhotoReferences(v,urlMap,keyMap);
 });
}

async function clearRestoredDeviceCaches(){
 try{localStorage.clear();}catch(e){}
 try{sessionStorage.clear();}catch(e){}
 function clearDbStore(name,storeName){
  return new Promise(function(resolve){
   if(!window.indexedDB){resolve();return;}
   var request,created=false;
   try{request=indexedDB.open(name);}catch(e){resolve();return;}
   request.onupgradeneeded=function(){created=true;};
   request.onerror=request.onblocked=function(){resolve();};
   request.onsuccess=function(){
    var database=request.result;
    if(created||!database.objectStoreNames.contains(storeName)){
     database.close();if(created){try{indexedDB.deleteDatabase(name);}catch(e){}}resolve();return;
    }
    try{
     var tx=database.transaction([storeName],'readwrite');tx.objectStore(storeName).clear();
     tx.oncomplete=function(){database.close();resolve();};
     tx.onerror=tx.onabort=function(){database.close();resolve();};
    }catch(e){database.close();resolve();}
   };
  });
 }
 await Promise.all([clearDbStore('EasyAppSyncOfflineQueue','outbox'),clearDbStore('EasyStockOfflineOperations','operations')]);
 if(window.caches&&typeof caches.keys==='function'){
  try{var keys=await caches.keys();await Promise.all(keys.filter(function(k){return k.indexOf('easy-app-sync-')===0;}).map(function(k){return caches.delete(k);}));}catch(e){}
 }
}
async function uploadArchivePhoto(photo,bytes,credentials){
 var api=photoApiUrl();if(!api)throw Error('Не настроен EASY Photo API для восстановления фотографий.');
 var response=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:credentials.username,password:credentials.password,org:photo.org,productId:photo.productId,contentType:photo.contentType,fileBase64:b64(bytes)})});
 var result={};try{result=await response.json();}catch(e){}
 if(!response.ok||!result.url||!result.key)throw Error(result.error||('Не удалось восстановить фотографию (HTTP '+response.status+').'));
 return result;
}
async function restoreBackup(){
 if(!rootAdmin()){status('backupStatus','Восстановление доступно только главному администратору.',true);return;}
 if(!selectedBackup){status('backupStatus','Сначала выберите файл.',true);return;}
 if(!selectedBackupVerified){status('backupStatus','Сначала нажмите «Проверить архив и фотографии».',true);return;}
 if(window.syncConnected!==true){status('backupStatus','Нет подтверждённого подключения к Firebase.',true);return;}
 var b=el('backupRestoreButton');
 try{
  b.disabled=true;b.textContent='Проверяем архив…';
  var prefixBuffer=await selectedBackup.slice(0,4).arrayBuffer(),prefix=new Uint8Array(prefixBuffer),restored=null,photos=[],archive=null,legacy=false;
  if(prefix.length===4&&prefix[0]===0x50&&prefix[1]===0x4b){
   archive=await decodeArchive(selectedBackup);restored=archive.manifest.database;photos=archive.manifest.photos;
  }else{
   var parsed=JSON.parse(await selectedBackup.text());
   if(parsed&&parsed.format==='easy-app-sync-backup'&&parsed.version===2&&parsed.encrypted===false&&parsed.data&&typeof parsed.data==='object'&&!Array.isArray(parsed.data)){
    restored=parsed.data;legacy=true;
   }else if(parsed&&parsed.format==='easy-app-sync-backup'&&parsed.version===1&&parsed.encryption){
    var legacyPass=window.prompt('Это старая зашифрованная копия. Введите прежний пароль архива:');
    if(!legacyPass)throw Error('Восстановление отменено.');
    restored=await decrypt(parsed,legacyPass);legacy=true;
   }else throw Error('Формат резервной копии не распознан.');
  }
  if(legacy&&!confirm('Это старый архив базы данных без встроенных файлов фотографий. Фото останутся зависимыми от прежних ссылок на облако. Продолжить восстановление?'))return;
  if(!confirm('ВНИМАНИЕ: будет полностью заменена вся база Firebase. '+photos.length+' фотографий будут заново загружены в Yandex Object Storage. Текущая база и доступные фотографии сначала сохранятся в отдельный страховочный архив без пароля. Продолжить?'))return;
  b.textContent='Создаём страховочный архив…';
  var safety=await createArchive(function(done,total){status('backupStatus','Страховочная копия: фотографии '+done+' из '+total+'…',false);});
  saveBlob(safety.blob,nowName('EASY-перед-восстановлением-'));
  if(!confirm('Страховочный архив сформирован и отправлен на скачивание. Проверьте, что файл EASY-перед-восстановлением сохранён в загрузках. Только после проверки нажмите OK для продолжения восстановления.'))return;
  var urlMap=Object.create(null),keyMap=Object.create(null),credentials=currentCredentials();
  var restoreBatchSize=20,restoreConcurrency=3,restoreBatches=Math.ceil(photos.length/restoreBatchSize),restoredPhotos=0;
  for(var batch=0;batch<restoreBatches;batch++){
   var batchStart=batch*restoreBatchSize,batchEnd=Math.min(batchStart+restoreBatchSize,photos.length),restoreTasks=[];
   for(var i=batchStart;i<batchEnd;i++)(function(index){
    restoreTasks.push(function(){var p=photos[index],bytes=archive.entries[p.archivePath];return retryPhotoTask(async function(){
     if(bytes.length!==Number(p.size))throw Error('Размер фотографии в архиве не совпадает: '+p.url);
     if(bytes.length>2*1024*1024)throw Error('Фотография превышает 2 МБ: '+p.url);
     return await uploadArchivePhoto(p,bytes,credentials);
    },p.url).then(function(uploaded){urlMap[p.url]=uploaded.url;if(p.key)keyMap[p.key]=uploaded.key;restoredPhotos++;b.textContent='Восстанавливаем фотографии '+restoredPhotos+' из '+photos.length+'…';status('backupStatus','Партия '+(batch+1)+' из '+restoreBatches+'. Фотографии восстановлены: '+restoredPhotos+' из '+photos.length+'…',false);});});
   })(i);
   for(var offset=0;offset<restoreTasks.length;offset+=restoreConcurrency)await Promise.all(restoreTasks.slice(offset,offset+restoreConcurrency).map(function(run){return run();}));
  }
  replacePhotoReferences(restored,urlMap,keyMap);
  b.textContent='Восстанавливаем базу Firebase…';
  await db().ref('/').set(restored);
  try{await clearRestoredDeviceCaches();}catch(cacheError){console.warn('Не удалось полностью очистить локальные кэши после восстановления:',cacheError);}
  status('backupStatus','Восстановление завершено. Данные Firebase и '+photos.length+' фотографий возвращены. Для защиты от смешивания старых кэшей приложение сбросит локальную сессию; войдите снова.',false);
  setTimeout(function(){window.location.reload();},1800);
 }catch(e){status('backupStatus',e.message||'Восстановление не удалось.',true);}
 finally{b.disabled=false;b.textContent='Восстановить данные и фотографии';}
}
function dateHeader(s,y){s=String(s||'').trim().toLowerCase().replace(/[\\,;]+$/,'');var m=s.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?$/),d,mo,yr;if(m){d=+m[1];mo=+m[2];yr=m[3]?+m[3]:y;if(yr<100)yr+=2000;}else{m=s.match(/^(\d{1,2})\s+([а-яё]+)(?:\s+(\d{4}))?$/);if(!m||!months[m[2]])return '';d=+m[1];mo=months[m[2]];yr=m[3]?+m[3]:y;}var dt=new Date(yr,mo-1,d);return dt.getFullYear()===yr&&dt.getMonth()===mo-1&&dt.getDate()===d?yr+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0'):'';}
function paymentOf(s){s=String(s||'').toLowerCase();if(/нал.*без\s*чека/.test(s))return 'Наличные без чека';if(/нал.*с\s*чеком/.test(s))return 'Наличные с чеком';if(/перевод/.test(s))return 'Перевод';if(/сбп|\bqr\b|qr[- ]?код/.test(s))return 'СБП';if(/карт/.test(s))return 'Карта';return '';}
function saleFrom(lines,date,store){var all=lines.join(' ').replace(/\\+/g,' ').replace(/\s+/g,' ').trim(),pay=paymentOf(all),price=0,priceStart=-1,priceLength=0,re=/(?:^|[\s)])(-?\d{3,6})(?=\s|$|[,;])/g,m;while((m=re.exec(all))!==null){var n=Math.abs(Number(m[1]));if(n>=100&&n<=100000){price=n;priceStart=m.index+(m[0].length-m[1].length);priceLength=m[1].length;}}var desc=all;if(priceStart>=0)desc=desc.slice(0,priceStart)+' '+desc.slice(priceStart+priceLength);desc=desc.replace(/нал(?:ичные)?\s*(?:без|с)\s*чека/ig,' ').replace(/перевод|карт(?:а|ой|у)?|сбп|qr[- ]?код|qr/ig,' ').replace(/\b(?:последний|последняя|последнее)\b/ig,' ').replace(/[()]/g,' ').replace(/\bразмер\b/ig,' ').replace(/\bакция\b/ig,' ').replace(/\s+/g,' ').replace(/^[\s,;:-]+|[\s,;:-]+$/g,'').trim();return {date:date,storeId:String(store),name:desc||'Историческая продажа',price:price,payment:pay||'Не указан',promo:/акция/i.test(all),lastItem:/последн(ий|яя|ее)/i.test(all),priceNeedsReview:price===0};}
function parseText(text,year,store){var lines=String(text||'').replace(/\r/g,'').split('\n').map(function(x){return x.replace(/\\+$/,'').replace(/\*\*/g,'').trim();}),date='',rows=[],cur=null,warnings=[];function isReturn(s){return /возврат|возвратить|вернул(?:а|и)?|возвращён|возвращен/i.test(String(s||''));}function flush(){if(!cur)return;if(!cur.skip&&date)rows.push(saleFrom(cur.lines,date,store));else if(!cur.skip&&!date)warnings.push('Строка продажи без даты: '+cur.lines.join(' ').slice(0,70));cur=null;}lines.forEach(function(line){line=line.replace(/^\s*[-•]\s*/,'').trim();if(!line)return;var d=dateHeader(line,year);if(d){flush();date=d;return;}var start=line.match(/^\s*\d+\s*\\?\s*[).]\s*(.+)$/);var body=start?start[1]:line;var hasPrice=/(?:^|[\s)])\d{3,6}(?=\s|$|[,;])/.test(body);var hasPayment=/(?:нал|перевод|карт|сбп|\bqr\b)/i.test(body);if(start||(hasPrice&&hasPayment)){flush();cur={lines:[body],skip:isReturn(body)};return;}if(cur){if(isReturn(line)){cur.skip=true;return;}if(/^(https?:\/\/|vk\.ru\/|\[)/i.test(line))return;cur.lines.push(line);}});flush();return {rows:rows,warnings:warnings};}
function key(row){return [row.date,row.storeId,row.name.toLowerCase().replace(/\s+/g,' ').trim(),Number(row.price)||0,row.payment].join('|');}
function duplicates(rows){var keys=Object.create(null);rows.forEach(function(r){r.importKey=key(r);r.duplicate=!!keys[r.importKey];keys[r.importKey]=true;});}
function preview(result){var host=el('historyImportPreview'),save=el('historyImportSaveButton');if(!result.rows.length){host.innerHTML='<p class="analytics-help">Продажи не найдены. Проверьте даты и нумерацию 1), 2) и т. д.</p>';save.hidden=true;return;}var html='<div class="table-responsive" style="display:block;width:100%;max-width:100%;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch"><table style="min-width:850px;width:100%"><thead><tr><th>Дата</th><th>Товар</th><th>Цена, ₽</th><th>Оплата</th><th>Признаки</th><th>Проверка</th></tr></thead><tbody>';result.rows.forEach(function(r,i){html+='<tr data-row="'+i+'"><td>'+esc(r.date)+'</td><td><input data-f="name" value="'+esc(r.name)+'" style="min-width:190px"></td><td><input data-f="price" type="number" min="0" step="0.01" value="'+r.price+'" style="width:100px"></td><td><select data-f="payment">'+['Карта','Перевод','СБП','Наличные без чека','Наличные с чеком','Не указан'].map(function(p){return '<option'+(r.payment===p?' selected':'')+'>'+p+'</option>';}).join('')+'</select></td><td>'+(r.promo?'Акция ':'')+(r.lastItem?'Последняя':'')+'</td><td>'+(r.duplicate?'<strong style="color:var(--danger)">Возможный дубль</strong>':r.priceNeedsReview?'<strong style="color:var(--warning)">0 ₽ · указать цену</strong>':'Готово')+'</td></tr>';});html+='</tbody></table></div><p class="analytics-help">Найдено: '+result.rows.length+' · без цены: '+result.rows.filter(function(r){return r.priceNeedsReview;}).length+' · возможных дублей: '+result.rows.filter(function(r){return r.duplicate;}).length+'</p>';if(result.warnings.length)html+='<p class="analytics-help">'+result.warnings.map(esc).join('<br>')+'</p>';host.innerHTML=html;save.hidden=false;}
function parseImport(){if(!admin()){status('historyImportStatus','Импорт доступен только администраторам.',true);return;}var store=el('historyImportStore').value,year=Number(el('historyImportYear').value),txt=el('historyImportText').value;if(!store){status('historyImportStatus','Выберите магазин.',true);return;}if(!Number.isInteger(year)||year<2000||year>2100){status('historyImportStatus','Укажите год.',true);return;}if(!txt.trim()){status('historyImportStatus','Вставьте текст переписки.',true);return;}var result=parseText(txt,year,store);staged=result.rows;duplicates(staged);var salaryDate=el('historyImportSalaryDate');salaryDate.innerHTML='<option value="">Выберите дату смены</option>';Array.from(new Set(staged.map(function(r){return r.date;}))).sort().forEach(function(d){var o=document.createElement('option');o.value=d;o.textContent=d;salaryDate.appendChild(o);});if(new Set(staged.map(function(r){return r.date;})).size===1)salaryDate.value=staged[0].date;preview(result);status('historyImportStatus','Проверьте распознанные записи, цены и способы оплаты перед загрузкой.',false);}
async function saveImport(){if(!admin()){status('historyImportStatus','Импорт доступен только администраторам.',true);return;}if(!window.syncConnected||!window.db){status('historyImportStatus','Нет подтверждённого подключения к Firebase.',true);return;}if(window.canUseStoreData&&!window.canUseStoreData()){status('historyImportStatus','Дождитесь проверки актуальных данных Firebase.',true);return;}var store=el('historyImportStore').value;if(!store||!window.STORES||!window.STORES[store]){status('historyImportStatus','Выберите действующий магазин.',true);return;}var host=el('historyImportPreview');host.querySelectorAll('[data-row]').forEach(function(tr){var i=+tr.dataset.row,r=staged[i];if(!r)return;r.name=tr.querySelector('[data-f="name"]').value.trim();r.price=Number(tr.querySelector('[data-f="price"]').value);r.payment=tr.querySelector('[data-f="payment"]').value;r.priceNeedsReview=r.price===0;r.importKey=key(r);});if(!staged.length||staged.some(function(r){return !r.name||!isFinite(r.price)||r.price<0||r.price>15000;})){status('historyImportStatus','Исправьте названия и цены. Цена должна быть от 0 до 15 000 ₽; для неизвестной цены оставьте 0.',true);return;}var dup=staged.filter(function(r){return r.duplicate;});if(dup.length&&!confirm('В новом блоке найдены повторяющиеся строки: '+dup.length+'. Повторные строки будут пропущены. Продолжить?'))return;var rows=staged.filter(function(r){return !r.duplicate;});if(!rows.length){status('historyImportStatus','В блоке нет новых уникальных строк.',true);return;}var dates=Object.create(null);rows.forEach(function(r){dates[r.date]=true;});var dateList=Object.keys(dates),updates={},removed=[],newSales=[];var salaryAmount=Number(el('historyImportSalary').value||0),salaryDate=String(el('historyImportSalaryDate').value||''),includeCash=!!el('historyImportCashInclude').checked;if(!isFinite(salaryAmount)||salaryAmount<0||salaryAmount>1000000){status('historyImportStatus','Укажите корректную сумму зарплаты от 0 до 1 000 000 ₽.',true);return;}if(salaryAmount>0&&(!salaryDate||!dates[salaryDate])){status('historyImportStatus','Выберите дату смены, за которую выплачена зарплата.',true);return;}var b=el('historyImportSaveButton');b.disabled=true;b.textContent='Проверяем прежние записи…';try{var snap=await db().ref('sales_data').once('value'),all=snap.val()||{};Object.keys(all).forEach(function(id){var old=all[id];if(old&&(old.historicalImport||old.historicalImportToday)&&String(old.storeId)===String(store)&&dates[String(old.timestamp||'').slice(0,10)]){updates['sales_data/'+id]=null;removed.push(id);}});var salarySnap=await db().ref('salary_expenses_data').once('value'),allSalary=salarySnap.val()||{};if(salaryDate&&dates[salaryDate])Object.keys(allSalary).forEach(function(id){var old=allSalary[id];if(old&&old.historicalImportSalary&&String(old.storeId)===String(store)&&String(old.timestamp||'').slice(0,10)===salaryDate){updates['salary_expenses_data/'+id]=null;}});var expenseSnap=await db().ref('expenses_data').once('value'),allExpenses=expenseSnap.val()||{};if(salaryDate&&dates[salaryDate])Object.keys(allExpenses).forEach(function(id){var old=allExpenses[id];if(old&&old.historicalImportSalaryCash&&String(old.storeId)===String(store)&&String(old.timestamp||'').slice(0,10)===salaryDate){updates['expenses_data/'+id]=null;}});var now=Date.now();rows.forEach(function(r,i){var id='hist_'+now+'_'+i+'_'+Math.random().toString(36).slice(2,8),sale={id:id,name:r.name,itemDetails:r.name,productName:r.name,catalogProductName:r.name,productId:'',productOrg:String(window.currentOrgFilter||'mine'),gender:'',genderLabel:'Не указан',price:Math.round(r.price*100)/100,payment:r.payment,storeId:String(store),storeName:String(window.STORES[store]),seller:'Историческая загрузка',returned:false,timestamp:r.date+'T12:00:00',createdAt:now+i,backdated:r.date!==getTodayStr(),historicalImport:r.date!==getTodayStr(),historicalImportToday:r.date===getTodayStr(),cashIncludedInDrawer:includeCash,historicalImportKey:r.importKey,importedAt:now,importedBy:String((user()&&(user().name||user().username))||''),priceNeedsReview:r.price===0,promo:!!r.promo,lastItem:!!r.lastItem,org:typeof window.getStoreOrg==='function'?String(window.getStoreOrg(store)||window.currentOrgFilter||'mine'):String(window.currentOrgFilter||'mine')};updates['sales_data/'+id]=sale;newSales.push(sale);});var newSalary=null,newSalaryCashExpense=null;if(salaryAmount>0){var salaryId='hist_salary_'+now+'_'+Math.random().toString(36).slice(2,8);newSalary={id:salaryId,amount:Math.round(salaryAmount*100)/100,storeId:String(store),storeName:String(window.STORES[store]),employee:'Историческая зарплата',timestamp:salaryDate+'T12:00:00',createdAt:now,source:'historical_import_salary',historicalImportSalary:true,historicalImport:true,status:'paid',paid:true,org:typeof window.getStoreOrg==='function'?String(window.getStoreOrg(store)||window.currentOrgFilter||'mine'):String(window.currentOrgFilter||'mine')};updates['salary_expenses_data/'+salaryId]=newSalary;if(includeCash){var salaryCashId='hist_salary_cash_'+now+'_'+Math.random().toString(36).slice(2,8);newSalaryCashExpense={id:salaryCashId,amount:Math.round(salaryAmount*100)/100,reason:'Выплата исторической зарплаты наличными',storeId:String(store),storeName:String(window.STORES[store]),seller:'Историческая загрузка',timestamp:salaryDate+'T12:00:00',createdAt:now,source:'salary_payout',paymentMethod:'Наличные',cashOnly:true,historicalImportSalaryCash:true,org:typeof window.getStoreOrg==='function'?String(window.getStoreOrg(store)||window.currentOrgFilter||'mine'):String(window.currentOrgFilter||'mine')};updates['expenses_data/'+salaryCashId]=newSalaryCashExpense;}}b.textContent='Сохраняем замену…';await db().ref('/').update(updates);if(Array.isArray(window.sales)){window.sales=window.sales.filter(function(old){return !(old&&(old.historicalImport||old.historicalImportToday)&&String(old.storeId)===String(store)&&dates[String(old.timestamp||'').slice(0,10)]);});newSales.forEach(function(sale){window.sales.push(sale);});}if(Array.isArray(window.salaryExpenses)){if(salaryDate&&dates[salaryDate])window.salaryExpenses=window.salaryExpenses.filter(function(x){return !(x&&x.historicalImportSalary&&String(x.storeId)===String(store)&&String(x.timestamp||'').slice(0,10)===salaryDate);});if(newSalary)window.salaryExpenses.push(newSalary);}if(Array.isArray(window.expenses)){if(salaryDate&&dates[salaryDate])window.expenses=window.expenses.filter(function(x){return !(x&&x.historicalImportSalaryCash&&String(x.storeId)===String(store)&&String(x.timestamp||'').slice(0,10)===salaryDate);});if(newSalaryCashExpense)window.expenses.push(newSalaryCashExpense);}if(typeof window.saveAllToLocal==='function')window.saveAllToLocal();if(typeof window.addAudit==='function')window.addAudit('historical_sales_import','Заменены исторические продажи: '+rows.length+'; удалено прежних записей: '+removed.length+'; магазин: '+String(window.STORES[store])+'; даты: '+dateList.join(', '));if(typeof window.renderAll==='function')window.renderAll();if(typeof window.drawChart==='function')window.drawChart();status('historyImportStatus','Загружено: '+rows.length+'. Выручка в кассе: '+(includeCash?'да':'нет')+'. Зарплата в аналитике: '+(newSalary?newSalary.amount.toLocaleString('ru-RU')+' ₽':'нет')+'. Списание зарплаты из кассы: '+(newSalaryCashExpense?'да':'нет')+'. Предыдущие импортированные записи за выбранные даты заменены ('+removed.length+').',false);staged=[];b.hidden=true;host.innerHTML='<p class="analytics-help">Загрузка завершена.</p>';}catch(e){status('historyImportStatus','Firebase не подтвердил замену: '+(e.message||'ошибка')+'. Проверьте историю продаж перед повторной загрузкой.',true);}finally{b.disabled=false;b.textContent='Загрузить проверенные продажи';}}
function init(){if(!document.getElementById('workspaceShell'))return false;if(!addNav())return false;if(admin()&&!buildImport())return false;if(rootAdmin()&&!build())return false;if(!rootAdmin()){document.querySelectorAll('[data-page="'+PAGE+'"]').forEach(function(n){n.style.display='none';});}return true;}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){if(!init())setTimeout(init,350);},{once:true});else if(!init())setTimeout(init,350);
})();
