/* Easy App Sync — shared stock module. Separate from the sales product catalogue. */
(function () {
  'use strict';
  var PRODUCTS_PATH = 'stock_products_data';
  var BALANCES_PATH = 'stock_balances_data';
  var MOVEMENTS_PATH = 'stock_movements_data';
  var DIRECTIONS_PATH = 'store_directions_data';
  var products = {};
  var balances = {};
  var movements = {};
  var storeDirections = {};
  var loaded = { products:false, balances:false, movements:false, directions:false };
  var stockLoadErrors = { products:'', balances:Object.create(null), movements:'', directions:'' };
  var activeFilter = 'all';
  var adminTab = 'shops';
  var selectedStoreId = '';
  var selectedStoreOrg = '';
  function selectedStoreStorageKey(){ return 'easy_stock_selected_store_'+encodeURIComponent(org()); }
  function restoreSelectedStore(){
    if(!isAdmin())return;
    var currentOrg=org();
    if(selectedStoreOrg===currentOrg)return;
    selectedStoreOrg=currentOrg;
    try{selectedStoreId=String(localStorage.getItem(selectedStoreStorageKey())||'');}catch(e){selectedStoreId='';}
  }
  function persistSelectedStore(){
    if(!isAdmin())return;
    try{localStorage.setItem(selectedStoreStorageKey(),String(selectedStoreId||''));}catch(e){}
  }
  var advisorCategoryFilter = 'all';
  var searchText = '';
  var editingId = '';
  var selectedPhoto = null;
  var mergeSelectingId = '';
  var mergeSelectingStoreId = '';
  var formSizes = [];
  var refs = {};
  var refListeners = {};
  var balanceRefs = Object.create(null);
  var balanceListeners = Object.create(null);
  var balanceLoadedById = Object.create(null);
  var productScope = '';
  var movementScope = '';
  var productsQueryFallback = false;
  var movementsQueryFallback = false;
  var replenishmentCache = Object.create(null);
  var replenishmentCacheRevision = 0;
  var moveQueueItems = [], moveQueueRemoteBaseItems = [], moveQueuePendingOps = [], moveQueuePendingScope = '';
  var moveQueueRef = null, moveQueueListener = null, moveQueueScope = '', moveQueueRemoteReady = false, moveQueueFlushInProgress = false, moveQueueError = '';
  var stockLocalCacheScope = '', stockLocalCacheLoaded = false, stockCacheSavedAt = 0;
  var stockRenderTimer = null;
  var stockViewDirty = true;
  var stockSubscriptionScope = '';
  var stockOfflineOps = Object.create(null), stockOfflineOpsReady = false, stockOfflineDbPromise = null, stockOfflineFlushInProgress = false;
  var sizeReviewRequests = Object.create(null), sizeReviewCacheScope = '', sizeReviewLoadError = '';
  var STOCK_CACHE_VERSION = 1, STOCK_CACHE_PREFIX = 'easy_stock_cache_v1_', STOCK_OPS_KEY = 'easy_stock_offline_ops_v1';
  function moveQueuePath(scope){return 'stock_move_queue_data/'+String(scope||'').replace(/[.#$\/\[\]]/g,'_');}
  function moveQueueItemKey(item){return [item.productId,item.sourceId,item.targetId].map(function(value){return encodeURIComponent(String(value||'')).replace(/\./g,'%2E');}).join('__');}
  function moveQueueCacheKey(scope){return 'easy_stock_move_queue_v1_'+encodeURIComponent(String(scope||org()));}
  function moveQueueOutboxKey(scope){return 'easy_stock_move_queue_outbox_v1_'+encodeURIComponent(String(scope||org()));}
  function loadMoveQueueLocal(scope){
    scope=String(scope||org());
    if(moveQueuePendingScope!==scope){
      moveQueuePendingScope=scope;moveQueuePendingOps=[];
      try{var cached=JSON.parse(localStorage.getItem(moveQueueCacheKey(scope))||'[]');moveQueueRemoteBaseItems=Array.isArray(cached)?cached.filter(Boolean):[];}catch(e){moveQueueRemoteBaseItems=[];}
      try{var pending=JSON.parse(localStorage.getItem(moveQueueOutboxKey(scope))||'[]');moveQueuePendingOps=Array.isArray(pending)?pending.filter(function(op){return op&&op.id&&op.type;}):[];}catch(e){moveQueuePendingOps=[];}
    }
    moveQueueItems=applyMoveQueueOps(moveQueueRemoteBaseItems,moveQueuePendingOps);
    return moveQueueItems;
  }
  function applyMoveQueueOps(base,ops){
    var result=(Array.isArray(base)?base:[]).slice();
    (ops||[]).slice().sort(function(a,b){return Number(a.createdAt||0)-Number(b.createdAt||0);}).forEach(function(op){
      if(op.type==='set'&&op.item){
        result=result.filter(function(item){return String(item.id)!==String(op.item.id);});
        result.push(op.item);
      }else if(op.type==='remove'){
        result=result.filter(function(item){return String(item.id)!==String(op.itemId);});
      }else if(op.type==='clear'){
        result=result.filter(function(item){return Number(item.addedAt||0)>Number(op.cutoffAt||0);});
      }
    });
    result.sort(function(a,b){return Number(a.addedAt||0)-Number(b.addedAt||0);});
    return result;
  }
  function saveMoveQueueLocal(scope){
    scope=String(scope||org());
    moveQueueItems=applyMoveQueueOps(moveQueueRemoteBaseItems,moveQueuePendingOps);
    // The outbox is authoritative: write it before the convenience cache so a quota
    // error cannot leave a visible optimistic change without a durable operation.
    try{
      localStorage.setItem(moveQueueOutboxKey(scope),JSON.stringify(moveQueuePendingOps));
    }catch(error){console.warn('Не удалось сохранить очередь списка «К перемещению»:',error);return false;}
    try{localStorage.setItem(moveQueueCacheKey(scope),JSON.stringify(moveQueueItems));}
    catch(cacheError){console.warn('Не удалось обновить отображаемый кэш списка «К перемещению»; он восстановится из очереди:',cacheError);}
    return true;
  }
  function moveQueueStatusText(){
    var count=moveQueuePendingOps.length;
    if(count)return 'Сохранено на этом устройстве · ожидает синхронизации: '+count;
    return moveQueueRemoteReady?'Список синхронизирован с Firebase.':'Локальная копия списка. Новые изменения сохраняются на устройстве.';
  }
  function moveQueueCanEditLocally(){
    return !!(isAdmin()&&window.deletionLedgersVerifiedOnce===true&&stockCacheReady()&&loaded.products&&loaded.balances&&loaded.directions);
  }
  function enqueueMoveQueueOp(op){
    var scope=org();
    loadMoveQueueLocal(scope);
    op=Object.assign({},op,{id:uid('moveq'),org:scope,createdAt:Date.now()});
    moveQueuePendingOps.push(op);
    if(!saveMoveQueueLocal(scope)){
      moveQueuePendingOps=moveQueuePendingOps.filter(function(item){return item.id!==op.id;});
      moveQueueItems=applyMoveQueueOps(moveQueueRemoteBaseItems,moveQueuePendingOps);
      render();
      alert('Не удалось надёжно сохранить список на устройстве. Проверьте свободное место и повторите.');
      return false;
    }
    moveQueueError='';render();flushMoveQueuePendingOps();return true;
  }
  function flushMoveQueuePendingOps(){
    var scope=org();
    if(moveQueueFlushInProgress||!isAdmin()||!canWriteOnline()||!moveQueueRemoteReady||moveQueueScope!==scope)return Promise.resolve(false);
    if(!moveQueuePendingOps.length)return Promise.resolve(true);
    moveQueueFlushInProgress=true;
    var queue=moveQueuePendingOps.slice().sort(function(a,b){return Number(a.createdAt||0)-Number(b.createdAt||0);});
    var chain=Promise.resolve(true);
    queue.forEach(function(op){
      chain=chain.then(function(previous){
        if(previous===false||!canWriteOnline()||scope!==org())return false;
        var ref=db.ref(moveQueuePath(scope)),write;
        if(op.type==='set')write=ref.child(String(op.item.id)).set(op.item);
        else if(op.type==='remove')write=ref.child(String(op.itemId)).remove();
        else if(op.type==='clear'){
          write=ref.transaction(function(current){
            current=current&&typeof current==='object'?current:{};
            var next={};
            Object.keys(current).forEach(function(key){var item=current[key];if(item&&Number(item.addedAt||0)>Number(op.cutoffAt||0))next[key]=item;});
            return next;
          },undefined,false).then(function(result){if(!result||!result.committed)throw new Error('Не удалось подтвердить очистку списка.');return true;});
        }else return true;
        return Promise.resolve(write).then(function(){
          var index=moveQueuePendingOps.findIndex(function(item){return item&&item.id===op.id;});
          if(index>=0)moveQueuePendingOps.splice(index,1);
          if(op.type==='set'){
            moveQueueRemoteBaseItems=moveQueueRemoteBaseItems.filter(function(item){return String(item.id)!==String(op.item.id);});
            moveQueueRemoteBaseItems.push(op.item);
          }else if(op.type==='remove'){
            moveQueueRemoteBaseItems=moveQueueRemoteBaseItems.filter(function(item){return String(item.id)!==String(op.itemId);});
          }else if(op.type==='clear'){
            moveQueueRemoteBaseItems=moveQueueRemoteBaseItems.filter(function(item){return Number(item.addedAt||0)>Number(op.cutoffAt||0);});
          }
          if(!saveMoveQueueLocal(scope))console.warn('Изменение списка уже принято Firebase, локальная очередь будет очищена при следующем сохранении.');
          return true;
        }).catch(function(error){moveQueueError='Список сохранён на устройстве и ожидает синхронизации: '+String(error&&error.message||error);return false;});
      });
    });
    return chain.then(function(result){moveQueueFlushInProgress=false;moveQueueItems=applyMoveQueueOps(moveQueueRemoteBaseItems,moveQueuePendingOps);render();return result;},function(error){moveQueueFlushInProgress=false;moveQueueError=String(error&&error.message||error);render();return false;});
  }
  function stopMoveQueueSync(){if(moveQueueRef&&moveQueueListener)moveQueueRef.off('value',moveQueueListener);moveQueueRef=null;moveQueueListener=null;moveQueueScope='';moveQueueRemoteReady=false;}
  function startMoveQueueSync(){
    if(!isAdmin()){stopMoveQueueSync();moveQueueItems=[];render();return;}
    var scope=org();loadMoveQueueLocal(scope);
    if(moveQueueRef&&moveQueueScope===scope&&!moveQueueError){flushMoveQueuePendingOps();render();return;}
    stopMoveQueueSync();moveQueueScope=scope;moveQueueError='';moveQueueRemoteReady=false;
    if(!db||typeof db.ref!=='function'){render();return;}
    var ref=db.ref(moveQueuePath(scope));moveQueueRef=ref;
    moveQueueListener=function(snapshot){
      if(moveQueueScope!==scope||moveQueueRef!==ref)return;
      var value=snapshot&&snapshot.val?snapshot.val()||{}:{};
      moveQueueRemoteBaseItems=Object.keys(value).map(function(key){var item=value[key];return item&&typeof item==='object'?Object.assign({id:key},item):null;}).filter(Boolean);
      moveQueueRemoteReady=true;moveQueueError='';saveMoveQueueLocal(scope);flushMoveQueuePendingOps();render();
    };
    ref.on('value',moveQueueListener,function(error){
      if(moveQueueScope!==scope||moveQueueRef!==ref)return;
      moveQueueError='Общий список не загрузился. Локальные изменения сохранены: '+String(error&&error.message||error||'ошибка Firebase');
      moveQueueRemoteReady=false;render();
    });
    render();
  }
  function addMoveQueueItem(item){
    if(!moveQueueCanEditLocally()){if(!isAdmin())return;alert('Для первого использования помощника перемещений загрузите каталог и остатки при подключении к интернету.');return;}
    if(!item||!item.productId||!item.sourceId||!item.targetId)return;
    var record={id:moveQueueItemKey(item),productId:String(item.productId),productName:String(item.productName||'Без названия'),category:String(item.category||''),photoUrl:String(item.photoUrl||''),sourceId:String(item.sourceId),sourceName:String(item.sourceName||''),sourceSizes:Array.isArray(item.sourceSizes)?item.sourceSizes.slice():[],targetId:String(item.targetId),targetName:String(item.targetName||''),targetSizes:Array.isArray(item.targetSizes)?item.targetSizes.slice():[],targetStock:Number(item.targetStock)||0,targetSummary:String(item.targetSummary||''),afterSizes:Array.isArray(item.afterSizes)?item.afterSizes.slice():[],afterSummary:String(item.afterSummary||''),quantity:Number(item.quantity)||0,sizeSummary:String(item.sizeSummary||''),actionLabel:String(item.actionLabel||''),reason:String(item.reason||''),addedAt:Date.now(),addedBy:String(user().username||user().name||user().id||'')};
    var added=enqueueMoveQueueOp({type:'set',item:record});
    if(added)addAuditSafe('stock_move_queue_add','Добавлено в список «К перемещению»: '+record.productName+' ('+record.sourceName+' → '+record.targetName+')');
  }
  function removeMoveQueueItem(id){if(!moveQueueCanEditLocally()||!id)return;enqueueMoveQueueOp({type:'remove',itemId:String(id)});}
  function clearMoveQueue(){if(!moveQueueCanEditLocally()||!moveQueueItems.length)return;if(!confirm('Очистить весь список «К перемещению»?'))return;enqueueMoveQueueOp({type:'clear',cutoffAt:Date.now()});}
  function invalidateReplenishmentCache(skipRender){ replenishmentCache = Object.create(null); replenishmentCacheRevision++; if(adminTab==='advisor'&&!skipRender)render(); }
  function scheduleStockRender(){if(stockRenderTimer!==null)clearTimeout(stockRenderTimer);stockRenderTimer=setTimeout(function(){stockRenderTimer=null;render();},120);}
  function user(){ return window.currentUser || null; }
  function isAdmin(){ return !!(user() && user().role === 'admin'); }
  function isSeller(){ return !!(user() && user().role === 'seller'); }
  function org(){ var u=user(); if(u && typeof isSuperAdmin==='function' && isSuperAdmin(u)) return String(window.currentOrgFilter || 'mine'); if(u && u.role==='seller' && u.store && typeof getStoreOrg==='function') return String(getStoreOrg(u.store) || u.org || 'mine'); return String((u && u.org) || 'mine'); }
  function uid(prefix){ return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,9); }
  function esc(v){ return String(v == null ? '' : v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function norm(v){ return String(v || '').toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/g,' ').trim().replace(/\s+/g,' '); }
  function stockSearchMatches(query,values){
    var queryTokens=norm(query).split(' ').filter(Boolean);
    if(!queryTokens.length)return true;
    var candidateTokens=norm((Array.isArray(values)?values:[values]).join(' ')).split(' ').filter(Boolean);
    return queryTokens.every(function(q){
      return candidateTokens.some(function(c){
        if(/^\d+$/.test(q)||/^\d+$/.test(c))return q===c;
        return c===q||c.indexOf(q)===0;
      });
    });
  }
  function storeId(){ return isSeller() ? String(user().store || '') : ''; }
  function warehouseId(){ return 'warehouse__' + org(); }
  function stockLocationIds(){
    // Sellers only need their own store balance. Admins retain the full organization view.
    if(isSeller())return storeId()?[storeId()]:[];
    return visibleStoreIds().concat([warehouseId()]);
  }
  function stockLocationName(id){ return String(id)===warehouseId() ? 'Склад хранения' : String(window.STORES[id]||id); }
  function storeDirection(id){ return String(storeDirections[String(id)] || ''); }
  function visibleStoreIds(){
    var ids=typeof getVisibleStoreKeys==='function'?getVisibleStoreKeys().map(String):Object.keys(window.STORES||{});
    return ids.filter(function(id){
      return !!(window.STORES||{})[id]&&!(typeof isStoreDeleted==='function'&&isStoreDeleted(id));
    });
  }

  function canUse(){return !!(user()&&window.deletionLedgersVerifiedOnce===true&&window.STORES&&Object.keys(window.STORES).length>0);}
  function canWriteOnline(){return !!(user()&&navigator.onLine!==false&&window.db&&db.ref&&typeof syncConnected!=='undefined'&&syncConnected===true&&typeof canUseStoreData==='function'&&canUseStoreData());}
  function stockOfflineNow(){return navigator.onLine===false||(typeof syncConnected!=='undefined'&&syncConnected!==true);}
  function stockObj(v){return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}
  function stockCacheKey(scope){return STOCK_CACHE_PREFIX+encodeURIComponent(String(scope||'mine'));}
  function stockCacheReady(){return stockLocalCacheLoaded&&stockLocalCacheScope===org();}
  function saveStockCache(){
    if(!stockCacheReady())return false;
    var data={version:STOCK_CACHE_VERSION,org:org(),savedAt:Date.now(),products:products,balances:balances,movements:movements,directions:storeDirections,loaded:{products:!!loaded.products,balances:!!loaded.balances,directions:!!loaded.directions,movements:!!loaded.movements},balanceLoadedIds:Object.keys(balanceLoadedById).filter(function(k){return balanceLoadedById[k]===true;})};
    try{localStorage.setItem(stockCacheKey(org()),JSON.stringify(data));stockCacheSavedAt=data.savedAt;return true;}
    catch(e){try{data.movements={};data.loaded.movements=false;localStorage.setItem(stockCacheKey(org()),JSON.stringify(data));stockCacheSavedAt=data.savedAt;return true;}catch(e2){console.warn('Кэш склада не сохранён:',e2);return false;}}
  }
  function restoreStockCache(){
    var scope=org();if(stockLocalCacheScope===scope&&stockLocalCacheLoaded)return true;
    if(stockLocalCacheScope!==scope){products={};balances={};movements={};storeDirections={};loaded={products:false,balances:false,movements:false,directions:false};balanceLoadedById=Object.create(null);stockLocalCacheLoaded=false;stockCacheSavedAt=0;}
    stockLocalCacheScope=scope;var data=null;
    try{data=JSON.parse(localStorage.getItem(stockCacheKey(scope))||'null');}catch(e){}
    if(!data||data.version!==STOCK_CACHE_VERSION||String(data.org)!==String(scope))return false;
    products=stockObj(data.products);balances=stockObj(data.balances);movements=stockObj(data.movements);storeDirections=stockObj(data.directions);
    loaded={products:!!(data.loaded&&data.loaded.products),balances:!!(data.loaded&&data.loaded.balances),directions:!!(data.loaded&&data.loaded.directions),movements:!!(data.loaded&&data.loaded.movements)};
    balanceLoadedById=Object.create(null);(Array.isArray(data.balanceLoadedIds)?data.balanceLoadedIds:[]).forEach(function(id){balanceLoadedById[String(id)]=true;});
    stockCacheSavedAt=Number(data.savedAt)||0;stockLocalCacheLoaded=true;applyStockOpsLocally();return true;
  }
  function stockOpsFallbackSave(){try{localStorage.setItem(STOCK_OPS_KEY,JSON.stringify(Object.keys(stockOfflineOps).map(function(k){return stockOfflineOps[k];})));return true;}catch(e){console.warn('Резервная очередь склада не сохранена:',e);return false;}}
  function openStockOpsDb(){
    if(stockOfflineDbPromise)return stockOfflineDbPromise;
    stockOfflineDbPromise=new Promise(function(resolve,reject){
      if(!window.indexedDB){reject(new Error('IndexedDB недоступен'));return;}
      var req;try{req=indexedDB.open('EasyStockOfflineOperations',1);}catch(e){reject(e);return;}
      req.onupgradeneeded=function(){var dbx=req.result;if(!dbx.objectStoreNames.contains('operations'))dbx.createObjectStore('operations',{keyPath:'id'});};
      req.onsuccess=function(){resolve(req.result);};req.onerror=function(){reject(req.error||new Error('Не удалось открыть очередь склада'));};req.onblocked=function(){reject(new Error('Очередь склада занята другой вкладкой'));};
    }).catch(function(e){stockOfflineDbPromise=null;throw e;});return stockOfflineDbPromise;
  }
  function persistStockOp(op){
    stockOfflineOps[String(op.id)]=op;var fallback=stockOpsFallbackSave();
    return openStockOpsDb().then(function(dbx){return new Promise(function(resolve){try{var tx=dbx.transaction(['operations'],'readwrite');tx.objectStore('operations').put(op);tx.oncomplete=function(){resolve(true);};tx.onerror=tx.onabort=function(){resolve(!!fallback);};}catch(e){resolve(!!fallback);}});}).catch(function(){return !!fallback;}).then(function(ok){if(!ok)delete stockOfflineOps[String(op.id)];return !!ok;});
  }
  function restoreQueuedStockSalesLocally(){
    var localSales=window.sales;
    if(!Array.isArray(localSales))return;
    var changed=false;
    Object.keys(stockOfflineOps||{}).forEach(function(key){
      var op=stockOfflineOps[key];
      if(!op||op.type!=='stock_sale'||!op.sale||!op.sale.id||String(op.org)!==String(org()))return;
      if(String(op.createdById||'')!==String(user()&&user().id||''))return;
      if((typeof isStoreDeleted==='function'&&isStoreDeleted(op.storeId))||(typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset({storeId:op.storeId,createdAt:op.createdAt,timestamp:op.createdAt})))return;
      var existing=localSales.find(function(row){return row&&String(row.id)===String(op.sale.id);});
      if(existing)Object.assign(existing,op.sale,{_pendingSync:true});
      else localSales.push(Object.assign({},op.sale,{_pendingSync:true}));
      changed=true;
    });
    if(changed&&typeof window.saveAllToLocal==='function')window.saveAllToLocal();
    if(changed&&typeof window.updatePendingSalesNotice==='function')window.updatePendingSalesNotice();
  }
  function restoreStockOps(){
    if(stockOfflineOpsReady){restoreQueuedStockSalesLocally();return Promise.resolve(true);}
    try{var fallback=JSON.parse(localStorage.getItem(STOCK_OPS_KEY)||'[]');if(Array.isArray(fallback))fallback.forEach(function(op){if(op&&op.id)stockOfflineOps[String(op.id)]=op;});}catch(e){}
    return openStockOpsDb().then(function(dbx){return new Promise(function(resolve){try{var tx=dbx.transaction(['operations'],'readonly'),req=tx.objectStore('operations').getAll();req.onsuccess=function(){(req.result||[]).forEach(function(op){if(op&&op.id)stockOfflineOps[String(op.id)]=op;});resolve(true);};req.onerror=function(){resolve(false);};}catch(e){resolve(false);}});}).catch(function(){return false;}).then(function(){stockOfflineOpsReady=true;stockOpsFallbackSave();applyStockOpsLocally();restoreQueuedStockSalesLocally();return true;});
  }
  function removeStockOp(id){
    delete stockOfflineOps[String(id)];stockOpsFallbackSave();
    return openStockOpsDb().then(function(dbx){return new Promise(function(resolve){try{var tx=dbx.transaction(['operations'],'readwrite');tx.objectStore('operations').delete(String(id));tx.oncomplete=tx.onerror=tx.onabort=function(){resolve(true);};}catch(e){resolve(false);}});}).catch(function(){return false;});
  }
  function stockApplied(balance,id){return !!(balance&&balance._appliedOfflineOps&&balance._appliedOfflineOps[String(id)]);}
  function markStockApplied(balance,id,at){var marks=stockObj(balance._appliedOfflineOps);marks[String(id)]=Number(at)||Date.now();var keys=Object.keys(marks).sort(function(a,b){return Number(marks[a]||0)-Number(marks[b]||0);});while(keys.length>250)delete marks[keys.shift()];balance._appliedOfflineOps=marks;return balance;}
  function sizeReviewCacheKey(scope){return 'easy_stock_size_review_cache_v1_'+encodeURIComponent(String(scope||org()));}
  function loadSizeReviewRequestsLocal(scope){
    scope=String(scope||org());
    if(sizeReviewCacheScope!==scope){
      sizeReviewCacheScope=scope;sizeReviewRequests=Object.create(null);
      try{var cached=JSON.parse(localStorage.getItem(sizeReviewCacheKey(scope))||'{}');if(cached&&typeof cached==='object'&&!Array.isArray(cached))sizeReviewRequests=cached;}catch(e){sizeReviewRequests=Object.create(null);}
    }
    return sizeReviewRequests;
  }
  function saveSizeReviewRequestsLocal(scope){
    scope=String(scope||org());
    try{localStorage.setItem(sizeReviewCacheKey(scope),JSON.stringify(sizeReviewRequests));return true;}
    catch(e){console.warn('Не удалось сохранить локальные заявки на проверку размеров:',e);return false;}
  }
  function pendingSizeReviewRequest(productId,store){
    loadSizeReviewRequestsLocal(org());
    var found=Object.keys(sizeReviewRequests).map(function(key){return sizeReviewRequests[key];}).filter(function(request){
      return request&&String(request.org||org())===String(org())&&String(request.productId)===String(productId)&&String(request.storeId)===String(store)&&['pending','needs_update','approved_pending_log'].indexOf(String(request.status||'pending'))!==-1;
    }).sort(function(a,b){return Number(b.createdAt||0)-Number(a.createdAt||0);});
    if(found.length)return found[0];
    return Object.keys(stockOfflineOps||{}).map(function(key){return stockOfflineOps[key];}).filter(function(op){
      var request=op&&op.request;
      return op&&op.type==='size_review_request'&&request&&String(op.org)===String(org())&&String(request.productId)===String(productId)&&String(request.storeId)===String(store)&&op.state!=='conflict';
    }).map(function(op){return Object.assign({},op.request,{_pendingSync:true});})[0]||null;
  }
  function countPendingSizeReviewRequests(){
    loadSizeReviewRequestsLocal(org());
    return Object.keys(sizeReviewRequests).filter(function(key){var request=sizeReviewRequests[key];return request&&String(request.org||org())===String(org())&&['pending','needs_update','sync_conflict','approved_pending_log'].indexOf(String(request.status||''))!==-1;}).length;
  }
  function applyQueuedSizeReviewRequests(){
    if(!user())return;
    Object.keys(stockOfflineOps||{}).forEach(function(key){
      var op=stockOfflineOps[key],request=op&&op.request;
      if(!op||op.type!=='size_review_request'||!request||String(op.org)!==String(org())||String(op.createdById)!==String(user().id))return;
      sizeReviewRequests[String(request.id)]=Object.assign({},request,{
        status:op.state==='conflict'?'sync_conflict':String(request.status||'pending'),
        syncError:op.state==='conflict'?String(op.error||'Не удалось отправить заявку'):String(request.syncError||''),
        _pendingSync:true
      });
    });
    saveSizeReviewRequestsLocal(org());
  }
  function stopSizeReviewSync(){sizeReviewCacheScope='';}
  function syncSizeReviewRequestsFromBalances(){
    if(!user())return;
    var scope=org();loadSizeReviewRequestsLocal(scope);
    var next=Object.create(null);
    // Keep cached requests until their store has a fresh balance snapshot containing
    // the matching approval/rejection marker. This avoids hiding requests during startup.
    Object.keys(sizeReviewRequests).forEach(function(key){
      var old=sizeReviewRequests[key];if(!old||String(old.org||scope)!==scope)return;
      var store=String(old.storeId||''),balance=balances[store]&&balances[store][String(old.productId)]||{};
      var resolved=balance.lastSizeReview&&String(balance.lastSizeReview.requestToken||'')===String(old.requestToken||'')&&['approved','rejected'].indexOf(String(balance.lastSizeReview.status||''))!==-1;
      if(!resolved)next[key]=old;
    });
    Object.keys(balances||{}).forEach(function(store){
      Object.keys(balances[store]||{}).forEach(function(productId){
        var balance=balances[store][productId]||{},request=balance.pendingSizeReview;
        if(request&&request.id&&String(request.org||scope)===scope){
          next[String(request.id)]=Object.assign({},request,{_pendingSync:false});
        }
      });
    });
    sizeReviewRequests=next;
    applyQueuedSizeReviewRequests();saveSizeReviewRequestsLocal(scope);
  }
  function listenForSizeReviewRequests(){
    if(!user())return;
    loadSizeReviewRequestsLocal(org());
    syncSizeReviewRequestsFromBalances();
  }
  function stockBalanceHasPending(storeId,productId){return Object.keys(stockOfflineOps).some(function(id){var op=stockOfflineOps[id];return op&&op.state!=='conflict'&&String(op.storeId)===String(storeId)&&String(op.productId)===String(productId)&&(op.type==='balance_append'||op.type==='balance_replace'||op.type==='size_review_request'||op.type==='stock_sale');})||!!pendingSizeReviewRequest(productId,storeId);}
  function applyStockOpsLocally(){
    if(!stockCacheReady())return;
    Object.keys(stockOfflineOps).map(function(id){return stockOfflineOps[id];}).filter(Boolean).sort(function(a,b){return Number(a.createdAt||0)-Number(b.createdAt||0);}).forEach(function(op){
      var id=String(op.id);if((op.state==='conflict'&&op.type!=='size_review_request')||String(op.org)!==String(org())||String(op.createdById)!==String(user()&&user().id))return;
      if(op.type==='size_review_request'&&op.request){
        sizeReviewRequests[String(op.request.id)]=Object.assign({},op.request,{
          status:op.state==='conflict'?'sync_conflict':String(op.request.status||'pending'),
          syncError:op.state==='conflict'?String(op.error||'Не удалось отправить заявку'):String(op.request.syncError||''),
          _pendingSync:true
        });
        saveSizeReviewRequestsLocal(org());return;
      }
      if(op.type==='product_create'&&op.product){
        if(!products[String(op.product.id)])products[String(op.product.id)]=op.product;
        if(op.initialBalance){var sid=String(op.initialBalance.storeId),pid=String(op.product.id);balances[sid]=stockObj(balances[sid]);var curr=stockObj(balances[sid][pid]);if(!stockApplied(curr,id)&&!(curr._localOps&&curr._localOps[id])){var initial=Object.assign({},op.initialBalance.balance||{});initial._localOps=Object.assign({},curr._localOps||{});initial._localOps[id]=true;balances[sid][pid]=initial;}}
        if(op.movement)movements[String(op.movement.id)]=op.movement;return;
      }
      if(op.type==='balance_append'||op.type==='balance_replace'){
        var store=String(op.storeId),pid=String(op.productId);balances[store]=stockObj(balances[store]);var curr=stockObj(balances[store][pid]);
        if(stockApplied(curr,id)||(curr._localOps&&curr._localOps[id]))return;
        var updated=Number(curr.updatedAt)||0;
        if(op.type==='balance_replace'&&updated!==Number(op.expectedUpdatedAt||0)){op.state='conflict';op.error='Остаток изменился на другом устройстве; проверьте актуальные данные и повторите пересчёт.';persistStockOp(op);return;}
        var sizes=Array.isArray(curr.sizes)?curr.sizes.map(String):[];sizes=op.type==='balance_append'?sizes.concat((op.sizes||[]).map(String)):(op.sizes||[]).map(String);
        var next=Object.assign({},curr,{sizes:sizes,quantity:sizes.length,updatedAt:Math.max(updated,Number(op.createdAt)||Date.now())+1,_localOps:Object.assign({},curr._localOps||{})});next._localOps[id]=true;balances[store][pid]=next;
        if(op.movement)movements[String(op.movement.id)]=op.movement;
      }
    });
  }
  function enqueueStockOp(op){
    return restoreStockOps().then(function(){
      if(!stockCacheReady()||!loaded.products||!loaded.balances||!loaded.directions)throw new Error('Для офлайн-изменений склада сначала загрузите полный каталог, остатки и направления магазинов при подключении к интернету.');
      op.id=String(op.id||uid('stockop'));op.org=String(op.org||org());op.createdAt=Number(op.createdAt)||Date.now();op.createdById=String(op.createdById||(user()&&user().id)||'');op.state='pending';
      return persistStockOp(op).then(function(saved){if(!saved)throw new Error('Не удалось надёжно сохранить операцию склада на устройстве. Изменение не применено.');applyStockOpsLocally();saveStockCache();render();if(canWriteOnline())flushStockOps();return op;});
    });
  }
  function stockConflict(message){var e=new Error(message);e.stockConflict=true;return e;}
  function applyStockOpRemote(op){
    if(!op||String(op.org)!==String(org())||!canWriteOnline())return Promise.resolve(false);
    if(String(op.createdById)!==String(user().id))return Promise.resolve(false);
    if(op.storeId&&typeof isStoreDeleted==='function'&&isStoreDeleted(op.storeId))return Promise.reject(stockConflict('Магазин удалён; операция не отправлена.'));
    if(op.storeId&&typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset({storeId:op.storeId,createdAt:op.createdAt,timestamp:op.createdAt}))return Promise.reject(stockConflict('Магазин был сброшен после создания операции; старый остаток не восстановлен.'));
    if(op.type==='size_review_request'){
      if(!op.request||!op.request.id||!op.request.productId||!op.request.storeId)return Promise.reject(stockConflict('В заявке на проверку размеров отсутствуют обязательные данные.'));
      if(isSeller()&&String(op.request.storeId)!==String(storeId()))return Promise.reject(stockConflict('Продавец может отправлять заявки только по своему магазину.'));
      var request=Object.assign({},op.request);delete request._pendingSync;delete request.syncError;
      var requestBalanceRef=db.ref(BALANCES_PATH+'/'+String(request.storeId)+'/'+String(request.productId));
      return requestBalanceRef.transaction(function(currentValue){
        var current=stockObj(currentValue),existing=current.pendingSizeReview;
        if(existing&&String(existing.requestToken||'')===String(request.requestToken||''))return current;
        if(existing&&['pending','needs_update'].indexOf(String(existing.status||''))!==-1)return;
        var liveSizes=Array.isArray(current.sizes)?current.sizes.map(function(value){return String(value).toUpperCase();}):[];
        var expectedSizes=Array.isArray(request.beforeSizes)?request.beforeSizes.map(function(value){return String(value).toUpperCase();}):[];
        var updatedAt=Number(current.updatedAt)||0;
        var matches=updatedAt===Number(request.expectedUpdatedAt||0)&&JSON.stringify(liveSizes)===JSON.stringify(expectedSizes);
        var savedRequest=Object.assign({},request);
        if(!matches){
          savedRequest.status='needs_update';
          savedRequest.reviewError='Остаток изменился до отправки заявки (например, прошла продажа). Администратор увидит заявку, но должен попросить продавца сверить фактические размеры и отправить новое изменение.';
          savedRequest.reviewCheckedAt=Date.now();
        }
        current.pendingSizeReview=savedRequest;return current;
      },undefined,false).then(function(result){
        if(!result||!result.committed)return Promise.reject(stockConflict('По этой карточке уже есть другая заявка на проверку. Обновите список.'));
        op.resultRequest=result.snapshot&&result.snapshot.val?result.snapshot.val().pendingSizeReview||request:request;
        return true;
      });
    }
    if(op.type==='stock_sale'){
      if(!op.sale||!op.sale.id)return Promise.reject(new Error('В очереди склада отсутствуют данные продажи.'));
      return completeSaleFromStock(Object.assign({},op.sale,{_pendingSync:false})).then(function(result){
        op.resultSale=Object.assign({},result.sale||op.sale,{_pendingSync:false});
        return true;
      }).catch(function(error){
        var message=String(error&&error.message||error||'');
        if(/товар больше недоступен|карточка товара|направлени|остатк|размер|нет доступа|магазин удалён|с таким идентификатором уже существует/i.test(message)){
          return Promise.reject(stockConflict(message));
        }
        return Promise.reject(error);
      });
    }
    if(op.type==='product_create'){
      return db.ref(PRODUCTS_PATH+'/'+String(op.product.id)).once('value').then(function(snap){
        var remote=snap.val();
        if(remote){var same=String(remote.createdById||'')===String(op.product.createdById||'')&&Number(remote.createdAt||0)===Number(op.product.createdAt||0)&&String(remote.article||'')===String(op.product.article||'')&&Number(remote.updatedAt||0)===Number(op.product.updatedAt||0);if(same)return true;throw stockConflict('Карточка с таким ID уже существует и отличается от локальной. Проверьте её вручную.');}
        var patch={};patch[PRODUCTS_PATH+'/'+String(op.product.id)]=op.product;
        if(op.initialBalance){
          var sid=String(op.initialBalance.storeId);
          if(isSeller()&&sid!==String(storeId()))throw stockConflict('Продавец может создать начальный остаток только в своём магазине.');
          if(isStoreDeleted&&isStoreDeleted(sid))throw stockConflict('Магазин удалён; начальный остаток не отправлен.');
          if(isRecordBeforeStoreReset&&isRecordBeforeStoreReset({storeId:sid,createdAt:op.createdAt,timestamp:op.createdAt}))throw stockConflict('Магазин был сброшен после создания карточки; начальный остаток не отправлен.');
          patch[BALANCES_PATH+'/'+sid+'/'+String(op.product.id)]=op.initialBalance.balance;
        }
        if(op.movement)patch[MOVEMENTS_PATH+'/'+String(op.movement.id)]=op.movement;
        return db.ref().update(patch).then(function(){return true;});
      });
    }
    if(op.type==='balance_append'||op.type==='balance_replace'){
      if(isSeller()&&String(op.storeId)!==String(storeId()))return Promise.reject(stockConflict('Продавец может менять остатки только своего магазина.'));
      return db.ref(PRODUCTS_PATH+'/'+String(op.productId)).once('value').then(function(ps){
        var p=ps.val();if(!p||String(p.org)!==String(op.org))throw stockConflict('Карточка товара больше недоступна в этой организации.');
        if(op.type==='balance_append'&&isSeller()&&p.status!=='active')throw stockConflict('Карточка больше не активна для добавления размеров.');
        var ref=db.ref(BALANCES_PATH+'/'+String(op.storeId)+'/'+String(op.productId));
        return ref.once('value').then(function(currentSnap){
          var current=currentSnap.val()||{};
          var applyTransaction=stockApplied(current,op.id)?Promise.resolve({committed:true,snapshot:currentSnap}):ref.transaction(function(curr){
            curr=curr||{};if(stockApplied(curr,op.id))return curr;
            var version=Number(curr.updatedAt)||0;if(op.type==='balance_replace'&&version!==Number(op.expectedUpdatedAt||0))return;
            var sizes=Array.isArray(curr.sizes)?curr.sizes.map(String):[];sizes=op.type==='balance_append'?sizes.concat((op.sizes||[]).map(String)):(op.sizes||[]).map(String);
            var next=Object.assign({},curr,{sizes:sizes,quantity:sizes.length,updatedAt:Math.max(version,Number(op.createdAt)||Date.now())+1});markStockApplied(next,op.id,op.createdAt);return next;
          },undefined,false);
          return applyTransaction.then(function(tx){
            if(!tx.committed)throw stockConflict('Остаток изменился на другом устройстве. Операция сохранена локально для проверки.');
            var saved=tx.snapshot&&tx.snapshot.val?tx.snapshot.val()||{}:{},movement=Object.assign({},op.movement||{}),added=(op.sizes||[]).length;
            movement.before=op.type==='balance_append'?Math.max(0,(saved.sizes||[]).length-added):Number(op.expectedBefore||0);
            movement.after=Array.isArray(saved.sizes)?saved.sizes.length:Number(saved.quantity||0);movement.quantityDelta=movement.after-movement.before;
            return db.ref(MOVEMENTS_PATH+'/'+String(movement.id)).set(movement).then(function(){balances[String(op.storeId)]=stockObj(balances[String(op.storeId)]);balances[String(op.storeId)][String(op.productId)]=saved;movements[String(movement.id)]=movement;return true;});
          });
        });
      });
    }
    return Promise.reject(stockConflict('Неизвестная операция склада.'));
  }
  function flushStockOps(){
    if(stockOfflineFlushInProgress||!canWriteOnline())return Promise.resolve(false);
    stockOfflineFlushInProgress=true;
    return restoreStockOps().then(function(){
      var list=Object.keys(stockOfflineOps).map(function(k){return stockOfflineOps[k];}).filter(function(op){return op&&op.state!=='conflict'&&String(op.org)===String(org())&&String(op.createdById)===String(user().id);}).sort(function(a,b){return Number(a.createdAt||0)-Number(b.createdAt||0);});
      var chain=Promise.resolve();list.forEach(function(op){chain=chain.then(function(){if(!canWriteOnline())return false;return applyStockOpRemote(op).then(function(done){return done?removeStockOp(op.id).then(function(){
        if(op.type==='stock_sale'){
          var localSales=window.sales;
          var localSale=Array.isArray(localSales)?localSales.find(function(row){return row&&String(row.id)===String(op.sale&&op.sale.id||'');}):null;
          if(localSale)Object.assign(localSale,op.resultSale||op.sale||{},{_pendingSync:false});
          if(typeof window.saveAllToLocal==='function')window.saveAllToLocal();
          if(typeof window.updatePendingSalesNotice==='function')window.updatePendingSalesNotice();
        }
        if(op.type==='size_review_request'&&op.request&&sizeReviewRequests[String(op.request.id)]){
          sizeReviewRequests[String(op.request.id)]._pendingSync=false;
          sizeReviewRequests[String(op.request.id)].syncError='';
          saveSizeReviewRequestsLocal(org());
        }
        applyStockOpsLocally();saveStockCache();
      }):false;}).catch(function(e){if(e&&e.stockConflict){op.state='conflict';op.error=String(e.message||e);persistStockOp(op);if(op.type==='size_review_request'&&op.request){
        sizeReviewRequests[String(op.request.id)]=Object.assign({},op.request,{status:'sync_conflict',syncError:op.error,_pendingSync:true});saveSizeReviewRequestsLocal(org());
      }if(op.type==='stock_sale'&&typeof window.updatePendingSalesNotice==='function')window.updatePendingSalesNotice();}else{op.lastError=String(e&&e.message||e);op.lastAttemptAt=Date.now();persistStockOp(op);console.warn('Операция склада ожидает повторной отправки:',e);}return false;});});});
      return chain;
    }).then(function(){applyStockOpsLocally();saveStockCache();render();return true;}).catch(function(e){console.warn('Не удалось синхронизировать склад:',e);return false;}).then(function(result){stockOfflineFlushInProgress=false;return result;});
  }
  function stockOfflineBanner(){
    var pending=Object.keys(stockOfflineOps).map(function(k){return stockOfflineOps[k];}).filter(function(op){return op&&String(op.org)===String(org())&&String(op.createdById)===String(user()&&user().id);});
    if(!pending.length&&!stockOfflineNow())return '';
    var conflicts=pending.filter(function(op){return op.state==='conflict';}).length;
    var label=conflicts?conflicts+' операция требуют проверки':pending.length?pending.length+' изменение ожидает синхронизации':'открыт локальный снимок';
    if(stockOfflineNow())label='Офлайн-режим · '+label;
    if(stockCacheSavedAt)label+=' · кэш от '+new Date(stockCacheSavedAt).toLocaleString();
    return '<div class="card" style="margin-bottom:12px;border-left:4px solid var(--warning,#d99a28);font-size:13px;">'+esc(label)+'</div>';
  }

  function stockLoadErrorMessage(error){ return String(error&&error.message||error||'ошибка Firebase'); }
  function stockLoadErrorMessages(){
    var errors=[];
    if(stockLoadErrors.products)errors.push('Каталог товаров: '+stockLoadErrors.products);
    if(stockLoadErrors.directions)errors.push('Направления магазинов: '+stockLoadErrors.directions);
    Object.keys(stockLoadErrors.balances).forEach(function(id){
      errors.push('Остатки («'+stockLocationName(id)+'»): '+stockLoadErrors.balances[id]);
    });
    if(isAdmin()&&adminTab==='history'&&stockLoadErrors.movements)errors.push('История операций: '+stockLoadErrors.movements);
    return errors;
  }
  function hasStockLoadErrors(){ return stockLoadErrorMessages().length>0; }
  function statusText(){
    var errors=stockLoadErrorMessages();
    if(errors.length&&!stockLocalCacheLoaded)return 'Не удалось загрузить часть данных склада. '+errors.join(' | ');
    if(loaded.products&&loaded.balances&&loaded.directions)return '';
    return stockLocalCacheLoaded?'':'Загружаем складские данные из Firebase…';
  }
  function retryFailedLoads(){
    if(stockLoadErrors.products){
      if(refs.products&&refListeners.products)refs.products.off('value',refListeners.products);
      delete refs.products;delete refListeners.products;
      loaded.products=false;productScope='';productsQueryFallback=false;stockLoadErrors.products='';
    }
    if(stockLoadErrors.directions){
      if(refs.directions&&refListeners.directions)refs.directions.off('value',refListeners.directions);
      delete refs.directions;delete refListeners.directions;
      loaded.directions=false;stockLoadErrors.directions='';
    }
    Object.keys(stockLoadErrors.balances).forEach(function(id){
      if(balanceRefs[id]&&balanceListeners[id])balanceRefs[id].off('value',balanceListeners[id]);
      delete balanceRefs[id];delete balanceListeners[id];delete balanceLoadedById[id];delete balances[id];
      delete stockLoadErrors.balances[id];
    });
    if(stockLoadErrors.movements){
      if(refs.movements&&refListeners.movements)refs.movements.off('value',refListeners.movements);
      delete refs.movements;delete refListeners.movements;
      loaded.movements=false;movementScope='';movementsQueryFallback=false;stockLoadErrors.movements='';
    }
    syncStockSubscriptions();
    render();
  }
  function allProducts(){ return Object.keys(products).map(function(k){return products[k];}).filter(function(p){return p && p.org === org() && !p.mergedInto;}); }
  function sellerCanSee(p){
    if (!p || p.org !== org()) return false;
    if (p.status === 'pending') return isSeller() && String(p.createdById) === String(user().id);
    if (p.status !== 'active') return false;
    var d = storeDirection(storeId());
    return !!d && (d === 'mixed' || d === p.direction);
  }
  function qty(pId,sId){ return Number(balances[String(sId)] && balances[String(sId)][String(pId)] && balances[String(sId)][String(pId)].quantity || 0); }
  // Match the product detail card: use the larger of stored quantity and explicit size count.
  // This keeps legacy balances visible while making stock totals and financial valuation consistent.
  function stockBalanceUnits(productId,locationId){
    var balance=balances[String(locationId)]&&balances[String(locationId)][String(productId)]||{};
    var sizeCount=Array.isArray(balance.sizes)?balance.sizes.length:0;
    return Math.max(qty(productId,locationId),sizeCount);
  }
  function saleOptionIssue(product,locationId){
    var sid=String(locationId||'');
    if(visibleStoreIds().map(String).indexOf(sid)===-1)return '';
    var units=stockBalanceUnits(product&&product.id,sid);
    if(units<=0)return '';
    if(!product||product.org!==org())return '';
    var issues=[];
    var direction=storeDirection(sid);
    if(direction&&direction!=='mixed'&&String(product.direction||'')!==direction)issues.push('Направление карточки не совпадает с направлением магазина');
    if(!String(product.category||'').trim())issues.push('Не указана категория товара');
    var purchaseCost=product.purchaseCost;
    if(purchaseCost===undefined||purchaseCost===null||String(purchaseCost).trim()===''||!isFinite(Number(purchaseCost))||Number(purchaseCost)<0)issues.push('Не указана закупочная стоимость');
    return issues.join('; ');
  }
  function getSaleOptionIssues(product,locationFilter){
    var locations=visibleStoreIds().map(String);
    if(locationFilter&&locationFilter!=='all'){
      locationFilter=String(locationFilter);
      if(locations.indexOf(locationFilter)===-1)return [];
      locations=[locationFilter];
    }
    return locations.map(function(location){
      var reason=saleOptionIssue(product,location);
      return reason?{location:location,reason:reason,quantity:stockBalanceUnits(product.id,location)}:null;
    }).filter(Boolean);
  }
  function sizeLabel(sizes){
    var counts={}; (Array.isArray(sizes)?sizes:[]).forEach(function(s){var k=String(s);counts[k]=(counts[k]||0)+1;});
    var letters=['XXS','XS','S','M','L','XL','2XL','3XL','4XL','5XL'];
    return Object.keys(counts).sort(function(a,b){
      var an=/^\d+$/.test(a), bn=/^\d+$/.test(b);
      if(an&&bn)return Number(a)-Number(b);
      if(an)return -1;if(bn)return 1;
      return letters.indexOf(a)-letters.indexOf(b);
    }).map(function(k){return k+(counts[k]>1?' × '+counts[k]:'');}).join(', ');
  }
  function canEditCard(p){ return isAdmin() && !!p; }
  function addAuditSafe(action,details){ try { if(typeof addAudit === 'function') addAudit(action,details); } catch(e) { console.warn(e); } }
  function setStatus(msg,isError){ var el=document.getElementById('stockStatus'); if(el){el.textContent=msg || '';el.style.color=isError?'#b42318':'var(--text-light)';} }

  function stockPhotoApiUrl(){
    var url=String(window.EASY_PHOTO_API_URL||'').trim();while(url.charAt(url.length-1)==='/')url=url.slice(0,-1);return url;
  }
  function uploadStockPhotoToYandex(file,record,onProgress){
    var apiUrl=stockPhotoApiUrl(),activeUser=user();
    if(!apiUrl)return Promise.reject(new Error('Сервер фотографий ещё не подключён: проверьте photo-config.js.'));
    if(!activeUser||!activeUser.username||!activeUser.password)return Promise.reject(new Error('Не удалось подтвердить пользователя для загрузки фото. Выйдите и войдите в приложение заново.'));
    if(!file)return Promise.reject(new Error('Файл фотографии не выбран.'));
    return prepareStockPhoto(file).then(function(preparedFile){
      if(!preparedFile||!preparedFile.size)return Promise.reject(new Error('Не удалось подготовить фотографию.'));
      if(preparedFile.size>2*1024*1024)return Promise.reject(new Error('После сжатия фотография должна быть не больше 2 МБ. Выберите другое фото или уменьшите изображение.'));
      return new Promise(function(resolve,reject){
        var reader=new FileReader();
        reader.onerror=function(){reject(new Error('Не удалось прочитать подготовленную фотографию.'));};
        reader.onload=function(){
          var dataUrl=String(reader.result||''),comma=dataUrl.indexOf(',');
          if(comma<0){reject(new Error('Не удалось подготовить данные фотографии.'));return;}
          var payload={
            username:String(activeUser.username),
            password:String(activeUser.password),
            org:String(record&&record.org||org()||'mine'),
            productId:String(record&&record.id||'product'),
            fileName:String(preparedFile.name||file.name||'product-photo.jpg'),
            contentType:String(preparedFile.type||file.type||'').toLowerCase(),
            fileBase64:dataUrl.slice(comma+1)
          };
          var body;
          try{body=JSON.stringify(payload);}catch(error){reject(error);return;}
          var xhr=new XMLHttpRequest();
          xhr.open('POST',apiUrl,true);
          xhr.setRequestHeader('Content-Type','application/json');
          xhr.timeout=60000;
          xhr.upload.onprogress=function(event){
            if(event.lengthComputable&&typeof onProgress==='function')onProgress(Math.round(event.loaded/event.total*100));
          };
          xhr.onload=function(){
            var result={};
            try{result=JSON.parse(xhr.responseText||'{}');}catch(e){}
            if(xhr.status>=200&&xhr.status<300&&result.url&&result.key){
              record.photoUrl=result.url;
              record.photoKey=result.key;
              record.photoStorage='yandex';
              delete record.photoPublicId;
              delete record.photoPath;
              resolve(result);
            }else{
              reject(new Error(result.error||'Yandex Cloud вернул ошибку загрузки (HTTP '+xhr.status+').'));
            }
          };
          xhr.onerror=function(){reject(new Error('Не удалось связаться с сервером фотографий Yandex Cloud. Проверьте интернет и адрес API.'));};
          xhr.ontimeout=function(){reject(new Error('Загрузка фотографии не завершилась за 60 секунд.'));};
          xhr.onabort=function(){reject(new Error('Загрузка фотографии отменена.'));};
          try{xhr.send(body);}catch(error){reject(error);}
        };
        try{reader.readAsDataURL(preparedFile);}catch(error){reject(error);}
      });
    });
  }
  function cardPhotoUrl(url){
    // Yandex Object Storage serves the prepared image directly from the bucket.
    return String(url||'');
  }
  function initPage(){
    var shell=document.getElementById('workspaceShell');
    var content=shell && shell.querySelector('.workspace-content');
    if(!shell || !content) return false;
    if(!document.getElementById('workspacePage-stock')){
      var page=document.createElement('section'); page.id='workspacePage-stock'; page.className='workspace-page';
      page.innerHTML='<div class="page-heading"><div><h2>Склад</h2><p>Карточки товаров и остатки магазина</p></div></div><div id="stockRoot"></div>';
      content.appendChild(page);
    }
    ['.side-nav','.mobile-nav'].forEach(function(sel){
      var nav=document.querySelector(sel);
      if(nav && !nav.querySelector('[data-page="stock"]')){
        var b=document.createElement('button'); b.type='button'; b.className='nav-link'; b.dataset.page='stock';
        b.innerHTML='<span class="nav-icon">📦</span><span>Склад</span>';
        b.addEventListener('click',function(){window.easyAppSyncShowPage && window.easyAppSyncShowPage('stock');});
        nav.appendChild(b);
      }
    });
    return true;
  }
  function show(){
    if(!initPage()) return;
    var page=document.getElementById('workspacePage-stock');
    document.querySelectorAll('#workspaceShell .workspace-page').forEach(function(p){p.classList.toggle('active',p===page);});
    document.querySelectorAll('#workspaceShell .nav-link,.mobile-nav .nav-link').forEach(function(b){b.classList.toggle('active',b.dataset.page==='stock');});
    try { sessionStorage.setItem('easyAppSync_activePage','stock'); } catch(e){}
    var root=document.getElementById('stockRoot');
    if(stockViewDirty||!root||!root.innerHTML.trim())render();
  }
  function stockDataChanged(name){
    if(name==='products'){loaded.products=true;stockLoadErrors.products='';}
    else if(name==='directions'){loaded.directions=true;stockLoadErrors.directions='';}
    else if(name==='movements'){loaded.movements=true;stockLoadErrors.movements='';}
    applyStockOpsLocally();
    if(name==='balances')syncSizeReviewRequestsFromBalances();
    // Let the stock page use the catalog and directions as soon as they arrive.
    // Balance listeners continue syncing in the background; waiting for every store
    // here can leave the whole page behind the loading screen indefinitely.
    if(loaded.products&&loaded.directions){
      stockLocalCacheScope=org();
      stockLocalCacheLoaded=true;
      // Persist an initial usable snapshot once, then persist again when all balances
      // have arrived so the cache is eventually fully synchronized.
      if(loaded.balances||!stockCacheSavedAt)saveStockCache();
    }
    startMoveQueueSync();
    // Firebase emits one initial balance snapshot per location. Coalesce those
    // updates so a large catalog is not rebuilt repeatedly during first load.
    invalidateReplenishmentCache(true);
    scheduleStockRender();
    var analyticsPage=document.getElementById('workspacePage-analytics'),rankingPane=document.getElementById('analyticsProductRankingPane');
    if(typeof window.renderPurchaseCardRanking==='function'&&analyticsPage&&analyticsPage.classList.contains('active')&&rankingPane&&rankingPane.style.display!=='none')window.renderPurchaseCardRanking();
    if(typeof window.drawChart==='function'&&document.getElementById('workspacePage-analytics')&&document.getElementById('workspacePage-analytics').classList.contains('active'))window.drawChart();
    if(typeof window.renderPurchaseRecommendations==='function'&&document.getElementById('workspacePage-purchase')&&document.getElementById('workspacePage-purchase').classList.contains('active'))window.renderPurchaseRecommendations();
    if(name==='directions'&&typeof window.renderStoresManagement==='function')window.renderStoresManagement();
    if(window.refreshStockSaleProducts && document.getElementById('stockSaleEnabled') && document.getElementById('stockSaleEnabled').checked) window.refreshStockSaleProducts();
  }
  function listenForProducts(){
    if(refs.products||!user()||!window.db||!db.ref)return;
    var scope=org();
    productScope=scope;
    productsQueryFallback=false;
    refs.products=db.ref(PRODUCTS_PATH).orderByChild('org').equalTo(scope);
    refListeners.products=function(snap){products=snap.val()||{};stockLoadErrors.products='';stockDataChanged('products');};
    refs.products.on('value',refListeners.products,function(error){
      console.warn('Не удалось загрузить каталог склада по организации; используем совместимый режим:',error);
      if(refs.products&&refListeners.products)refs.products.off('value',refListeners.products);
      if(productsQueryFallback){stockLoadErrors.products=stockLoadErrorMessage(error);loaded.products=false;render();return;}
      productsQueryFallback=true;
      refs.products=db.ref(PRODUCTS_PATH);
      refs.products.on('value',refListeners.products,function(fallbackError){
        console.error('Stock products sync',fallbackError);
        stockLoadErrors.products=stockLoadErrorMessage(fallbackError);
        loaded.products=false;render();
      });
    });
  }
  function balanceLocationIds(){
    return stockLocationIds().map(String).filter(Boolean);
  }
  function updateBalancesLoaded(){
    var ids=balanceLocationIds();
    loaded.balances=ids.every(function(id){return balanceLoadedById[id]===true;});
  }
  function syncBalanceListeners(){
    if(!user()||!window.db||!db.ref)return;
    var wanted=Object.create(null);
    balanceLocationIds().forEach(function(id){wanted[id]=true;});
    Object.keys(balanceRefs).forEach(function(id){
      if(wanted[id])return;
      if(balanceRefs[id]&&balanceListeners[id])balanceRefs[id].off('value',balanceListeners[id]);
      delete balanceRefs[id];delete balanceListeners[id];delete balanceLoadedById[id];delete balances[id];delete stockLoadErrors.balances[id];
    });
    Object.keys(wanted).forEach(function(id){
      if(balanceRefs[id])return;
      balanceRefs[id]=db.ref(BALANCES_PATH+'/'+id);
      balanceListeners[id]=function(snapshot){
        balances[id]=snapshot.val()||{};
        delete stockLoadErrors.balances[id];
        balanceLoadedById[id]=true;
        updateBalancesLoaded();
        stockDataChanged('balances');
      };
      balanceRefs[id].on('value',balanceListeners[id],function(error){
        console.error('Stock balance sync '+id,error);
        stockLoadErrors.balances[id]=stockLoadErrorMessage(error);
        delete balanceLoadedById[id];
        updateBalancesLoaded();
        render();
      });
    });
    updateBalancesLoaded();
  }
  function load(){
    if(!user())return;
    restoreStockCache();
    loadSizeReviewRequestsLocal(org());
    listenForSizeReviewRequests();
    restoreStockOps().then(function(){applyStockOpsLocally();applyQueuedSizeReviewRequests();render();if(canWriteOnline())flushStockOps();});
    if(!window.db||!db.ref){applyQueuedSizeReviewRequests();render();return;}
    listenForProducts();
    if(!refs.directions){
      refs.directions=db.ref(DIRECTIONS_PATH);
      refListeners.directions=function(snap){storeDirections=snap.val()||{};stockLoadErrors.directions='';stockDataChanged('directions');};
      refs.directions.on('value',refListeners.directions,function(err){
        console.error('Stock directions sync',err);
        stockLoadErrors.directions=stockLoadErrorMessage(err);loaded.directions=false;render();
      });
    }
    syncBalanceListeners();
  }
  function loadMovements(){
    if(!user()||!window.db||!db.ref)return;
    var scope=org();
    if(refs.movements&&movementScope===scope)return;
    if(refs.movements&&refListeners.movements)refs.movements.off('value',refListeners.movements);
    refs.movements=db.ref(MOVEMENTS_PATH).orderByChild('org').equalTo(scope);
    movementScope=scope;movementsQueryFallback=false;
    refListeners.movements=function(snap){movements=snap.val()||{};stockLoadErrors.movements='';stockDataChanged('movements');};
    refs.movements.on('value',refListeners.movements,function(error){
      console.warn('Не удалось загрузить историю склада по организации; используем совместимый режим:',error);
      if(refs.movements&&refListeners.movements)refs.movements.off('value',refListeners.movements);
      if(movementsQueryFallback){stockLoadErrors.movements=stockLoadErrorMessage(error);loaded.movements=false;render();return;}
      movementsQueryFallback=true;
      refs.movements=db.ref(MOVEMENTS_PATH);
      refs.movements.on('value',refListeners.movements,function(fallbackError){
        console.error('Stock history sync',fallbackError);
        stockLoadErrors.movements=stockLoadErrorMessage(fallbackError);loaded.movements=false;render();
      });
    });
  }
  function syncStockSubscriptions(){
    if(!user())return;
    var scope=org();
    // Organization-scoped listeners must be recreated after changing the
    // super-admin organization. Resetting loaded flags while keeping old
    // listeners leaves balances/directions permanently marked as not loaded.
    if(stockSubscriptionScope!==scope){
      stopSizeReviewSync();
      Object.keys(refs).forEach(function(name){
        if(refs[name]&&refListeners[name])refs[name].off('value',refListeners[name]);
      });
      Object.keys(balanceRefs).forEach(function(id){
        if(balanceRefs[id]&&balanceListeners[id])balanceRefs[id].off('value',balanceListeners[id]);
      });
      refs={};refListeners={};
      balanceRefs=Object.create(null);balanceListeners=Object.create(null);balanceLoadedById=Object.create(null);
      products={};balances={};movements={};storeDirections={};
      productScope='';movementScope='';productsQueryFallback=false;movementsQueryFallback=false;
      loaded={products:false,balances:false,movements:false,directions:false};
      stockLoadErrors={products:'',balances:Object.create(null),movements:'',directions:''};
      stockSubscriptionScope=scope;
      stockViewDirty=true;
      replenishmentCache=Object.create(null);replenishmentCacheRevision++;
    }
    restoreStockCache();
    if(!window.db||!db.ref){render();return;}
    if(refs.products&&productScope!==scope){
      refs.products.off('value',refListeners.products);
      delete refs.products;delete refListeners.products;
      products={};loaded.products=false;productScope='';productsQueryFallback=false;stockLoadErrors.products='';
    }
    if(refs.movements&&movementScope!==scope){
      refs.movements.off('value',refListeners.movements);
      delete refs.movements;delete refListeners.movements;
      movements={};loaded.movements=false;movementScope='';movementsQueryFallback=false;stockLoadErrors.movements='';
    }
    load();
    if(isAdmin()&&adminTab==='history'&&!stockOfflineNow())loadMovements();
    restoreStockOps().then(function(){if(canWriteOnline())flushStockOps();});
  }
  function stopStockSync(){
    stopSizeReviewSync();
    Object.keys(refs).forEach(function(name){
      if(refs[name]&&refListeners[name])refs[name].off('value',refListeners[name]);
    });
    Object.keys(balanceRefs).forEach(function(id){
      if(balanceRefs[id]&&balanceListeners[id])balanceRefs[id].off('value',balanceListeners[id]);
    });
    refs={};refListeners={};
    balanceRefs=Object.create(null);balanceListeners=Object.create(null);balanceLoadedById=Object.create(null);
    stockSubscriptionScope='';
    products={};balances={};movements={};storeDirections={};
    productScope='';movementScope='';productsQueryFallback=false;movementsQueryFallback=false;
    loaded.products=false;loaded.balances=false;loaded.movements=false;loaded.directions=false;
    stockLoadErrors={products:'',balances:Object.create(null),movements:'',directions:''};
    // Keep the disk snapshot, but force a fresh in-memory restore on the next account session.
    stockLocalCacheLoaded=false;stockLocalCacheScope='';stockCacheSavedAt=0;
    replenishmentCache=Object.create(null);replenishmentCacheRevision++;
  }
  function getStoreDirectionSetting(storeKey){return String(storeDirections[String(storeKey)]||'');}
  function saveStoreDirectionSetting(storeKey,direction){
    var key=String(storeKey||''),value=String(direction||'');
    if(!key||['krossy','easy','mixed'].indexOf(value)===-1)return Promise.reject(new Error('Выберите корректное направление магазина.'));
    if(!isAdmin()||typeof isSuperAdmin!=='function'||!isSuperAdmin(user()))return Promise.reject(new Error('Недостаточно прав для изменения направления.'));
    if(!canWriteOnline())return Promise.reject(new Error('Изменение направления требует проверки актуальной общей базы.'));
    return db.ref(DIRECTIONS_PATH+'/'+key).set(value).then(function(){storeDirections[key]=value;addAuditSafe('stock_store_direction','Изменено направление магазина «'+(STORES[key]||key)+'»: '+value);return value;});
  }

  function ensureStockActionStyles(){
    if(document.getElementById('stockActionResponsiveStyles'))return;
    var style=document.createElement('style');style.id='stockActionResponsiveStyles';
    style.textContent='@media(max-width:600px){.stock-card-actions{display:flex!important;flex-wrap:nowrap!important;gap:3px!important;width:100%;min-width:0;}.stock-card-actions .btn{flex:1 1 0;min-width:0;padding:6px 4px!important;font-size:10px!important;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}}';
    document.head.appendChild(style);
  }


  function stockAdvisorCategoryKey(value){
    var category=String(value||'').trim();
    return category || '__uncategorized__';
  }
  function stockAdvisorCategoryLabel(value){
    return String(value||'').trim() || 'Без категории';
  }
  function stockAdvisorIsFootwear(product){
    var category=norm(product&&product.category||'');
    return /обув|крос|ботин|сандал|туфл|shoe|sneaker/.test(category);
  }
  function getStockConsolidationRecommendations(){
    if(!isAdmin()||!loaded.products||!loaded.balances)return {ready:false,moves:[],message:'Складские данные ещё загружаются.'};
    var stores=visibleStoreIds().map(String),warehouse=warehouseId(),allLocations=stores.concat([warehouse]),storeSet=Object.create(null),salesByProductStore=Object.create(null),productsList=allProducts().filter(function(p){return p.status==='active'&&!p.mergedInto;}),moves=[];
    stores.forEach(function(storeId){storeSet[storeId]=true;});
    (window.sales||[]).forEach(function(sale){
      if(!sale||!sale.stockProductId||!sale.id||sale.returned)return;
      if(sale.stockOrg&&String(sale.stockOrg)!==String(org()))return;
      var sid=String(sale.stockStoreId||sale.storeId||'');
      if(!storeSet[sid])return;
      if(typeof isSaleRecordDeleted==='function'&&isSaleRecordDeleted(sale.id))return;
      if(typeof isStoreDeleted==='function'&&isStoreDeleted(sid))return;
      var resetCheckRecord=sale.storeId?sale:Object.assign({},sale,{storeId:sid});
      if(typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset(resetCheckRecord))return;
      var pid=stockResolvedId(sale.stockProductId),units=Number(sale.stockQuantity);
      if(!isFinite(units)||units<=0)units=1;
      if(!salesByProductStore[pid])salesByProductStore[pid]=Object.create(null);
      salesByProductStore[pid][sid]=(salesByProductStore[pid][sid]||0)+units;
    });
    productsList.forEach(function(product){
      var pid=String(product.id),locations=[];
      allLocations.forEach(function(sid){
        var balance=balances[sid]&&balances[sid][pid]||{},sizes=Array.isArray(balance.sizes)?balance.sizes.map(String):[];
        if(!sizes.length||stockBalanceUnits(pid,sid)<=0)return;
        var unique={};sizes.forEach(function(size){unique[size]=(unique[size]||0)+1;});
        locations.push({storeId:sid,sizes:sizes,quantity:sizes.length,sizeCount:Object.keys(unique).length,sizeSummary:sizeLabel(sizes)});
      });
      if(!locations.length)return;
      var shopLocations=locations.filter(function(location){return location.storeId!==warehouse;});
      if(!shopLocations.length)return;
      var recommendations=[];
      if(stockAdvisorIsFootwear(product)){
        var footwearTarget=shopLocations.slice().sort(function(a,b){return b.quantity-a.quantity||stockLocationName(a.storeId).localeCompare(stockLocationName(b.storeId),'ru');})[0];
        locations.filter(function(source){return source.sizeCount<=2&&source.storeId!==footwearTarget.storeId;}).forEach(function(source){
          recommendations.push({
            source:source,
            target:footwearTarget,
            actionLabel:'Переместить все размеры',
            reason:'Переносится весь остаток карточки из локации-донора. Склад хранения может быть донором, но получателем выбирается только магазин с наибольшим текущим остатком этой карточки.'
          });
        });
      }else{
        var productSales=salesByProductStore[pid]||Object.create(null);
        var allShopLocations=stores.map(function(sid){
          var balance=balances[sid]&&balances[sid][pid]||{},sizes=Array.isArray(balance.sizes)?balance.sizes.map(String):[];
          var unique={};sizes.forEach(function(size){unique[size]=(unique[size]||0)+1;});
          return {storeId:sid,sizes:sizes,quantity:stockBalanceUnits(pid,sid),sizeCount:Object.keys(unique).length,sizeSummary:sizeLabel(sizes)};
        });
        allShopLocations.filter(function(source){return source.quantity===1&&source.sizes.length===1;}).forEach(function(source){
          var sourceSales=Number(productSales[source.storeId]||0);
          var betterTargets=allShopLocations.filter(function(candidate){
            return candidate.storeId!==source.storeId&&Number(productSales[candidate.storeId]||0)>sourceSales;
          }).sort(function(a,b){
            return Number(productSales[b.storeId]||0)-Number(productSales[a.storeId]||0)
              ||a.quantity-b.quantity
              ||stockLocationName(a.storeId).localeCompare(stockLocationName(b.storeId),'ru');
          });
          if(!betterTargets.length)return;
          var target=betterTargets[0],targetSales=Number(productSales[target.storeId]||0);
          recommendations.push({
            source:source,
            target:target,
            actionLabel:'Переместить 1 шт.',
            reason:'В магазине «'+stockLocationName(target.storeId)+'» продано '+targetSales+' шт. этой карточки, а в исходном магазине — '+sourceSales+' шт. По доступной истории продаж спрос выше.'
          });
        });
      }
      recommendations.forEach(function(recommendation){
        var source=recommendation.source,target=recommendation.target,after=target.sizes.concat(source.sizes);
        var inventory=allLocations.filter(function(location){return location!==source.storeId&&location!==target.storeId;}).map(function(location){
          var balance=balances[location]&&balances[location][pid]||{};
          var sizes=Array.isArray(balance.sizes)?balance.sizes.map(String):[];
          return {locationId:location,locationName:stockLocationName(location),quantity:stockBalanceUnits(pid,location),sizes:sizes,sizeSummary:sizeLabel(sizes)};
        });
        moves.push({
          productId:pid,productName:String(product.name||'Без названия'),
          category:String(product.category||'').trim(),categoryKey:stockAdvisorCategoryKey(product.category),
          photoUrl:String(product.photoUrl||''),sourceId:source.storeId,sourceName:stockLocationName(source.storeId),
          sourceSizes:source.sizes.slice(),quantity:source.quantity,sizeCount:source.sizeCount,sizeSummary:source.sizeSummary,
          targetId:target.storeId,targetName:stockLocationName(target.storeId),targetSizes:target.sizes.slice(),
          targetSummary:sizeLabel(target.sizes),targetStock:target.quantity,afterSizes:after,afterSummary:sizeLabel(after),
          inventory:inventory,actionLabel:recommendation.actionLabel,reason:recommendation.reason
        });
      });
    });
    moves.sort(function(a,b){return a.category.localeCompare(b.category,'ru')||b.quantity-a.quantity||a.productName.localeCompare(b.productName,'ru');});
    return {ready:true,moves:moves};
  }
  function renderStockAdvisorHtml(){
    var result=getStockConsolidationRecommendations();
    if(!result.ready)return '<div class="card">'+esc(result.message||'Загрузка рекомендаций…')+'</div>';
    var categoryMap=Object.create(null);
    allProducts().filter(function(p){return p.status==='active'&&!p.mergedInto;}).forEach(function(p){
      var key=stockAdvisorCategoryKey(p.category);categoryMap[key]=stockAdvisorCategoryLabel(p.category);
    });
    if(advisorCategoryFilter!=='all'&&!Object.prototype.hasOwnProperty.call(categoryMap,advisorCategoryFilter))advisorCategoryFilter='all';
    var categoryKeys=Object.keys(categoryMap).sort(function(a,b){return categoryMap[a].localeCompare(categoryMap[b],'ru');});
    var queueHtml='<section class="card" style="margin-bottom:14px;border:1px solid var(--primary);"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;"><div><h3 style="margin:0 0 4px;border:0;padding:0;">К перемещению · '+moveQueueItems.length+'</h3><div style="font-size:12px;color:var(--text-light);">Отобранные вами предложения. Добавление сюда не выполняет складское перемещение.</div></div>'+(moveQueueItems.length?'<button type="button" class="btn btn-secondary" data-stock-move-queue-clear="1">Очистить список</button>':'')+'</div><p style="font-size:12px;color:var(--text-light);margin-top:8px;">'+esc(moveQueueStatusText())+'</p>';
    if(moveQueueError)queueHtml+='<p style="font-size:12px;color:#b42318;margin-top:8px;">'+esc(moveQueueError)+'</p>';
    if(moveQueueItems.length){
      queueHtml+='<div style="display:grid;gap:12px;margin-top:12px;">';
      moveQueueItems.forEach(function(item){
        var product=allProducts().filter(function(p){return String(p.id)===String(item.productId);})[0]||{};
        var liveLocations=stockLocationIds().map(function(locationId){
          var balance=balances[String(locationId)]&&balances[String(locationId)][String(item.productId)]||{};
          var sizes=Array.isArray(balance.sizes)?balance.sizes.map(String):[];
          return {locationId:String(locationId),locationName:stockLocationName(locationId),quantity:stockBalanceUnits(item.productId,locationId),sizes:sizes,sizeSummary:sizeLabel(sizes)};
        }).filter(function(location){return location.quantity>0;});
        var inventoryHtml='<div style="margin-top:12px;padding:11px;border:1px solid var(--border);border-radius:9px;"><b style="font-size:13px;">Остатки и размеры во всех магазинах и на складе</b><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:7px;margin-top:9px;">';
        liveLocations.forEach(function(location){
          inventoryHtml+='<div style="padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--card,#fff);"><div style="font-size:12px;font-weight:700;">'+esc(location.locationName)+'</div><div style="font-size:12px;margin-top:4px;">Остаток: <b>'+location.quantity+' шт.</b></div><div style="font-size:12px;color:var(--text-light);margin-top:3px;">Размеры: '+(location.sizes.length?'<span style="color:var(--text);">'+esc(location.sizeSummary)+'</span>':'нет')+'</div></div>';
        });
        if(!liveLocations.length)inventoryHtml+='<div style="font-size:12px;color:var(--text-light);">Текущих остатков по этой карточке нет.</div>';
        inventoryHtml+='</div></div>';
        queueHtml+='<div class="card" style="margin-bottom:0;">'
          +(item.photoUrl?'<img src="'+esc(cardPhotoUrl(item.photoUrl))+'" alt="" loading="lazy" style="width:56px;height:56px;object-fit:cover;border-radius:9px;float:left;margin:0 10px 8px 0;">':'')
          +'<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;"><div style="min-width:0;flex:1;"><b>'+esc(item.productName)+'</b><div style="font-size:12px;color:var(--text-light);margin-top:3px;">'+esc(item.category||product.category||'Без категории')+'</div></div><button type="button" class="btn btn-danger" data-stock-move-queue-remove="'+esc(item.id)+'" style="padding:7px 9px;flex:0 0 auto;">Убрать</button></div>'
          +'<div style="font-size:13px;margin:8px 0 10px;clear:both;">'+esc(item.sourceName)+' → <b>'+esc(item.targetName)+'</b></div>'
          +'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:9px;">'
          +'<div style="padding:10px;border:1px solid var(--border);border-radius:9px;"><b style="font-size:12px;">Забираем полностью · '+esc(item.quantity)+' шт.</b><div style="font-size:13px;margin-top:5px;">'+esc(item.sizeSummary||sizeLabel(item.sourceSizes||[]))+'</div></div>'
          +'<div style="padding:10px;border:1px solid var(--border);border-radius:9px;"><b style="font-size:12px;">В магазине назначения сейчас · '+esc(item.targetStock||0)+' шт.</b><div style="font-size:13px;margin-top:5px;">'+esc(item.targetSummary||sizeLabel(item.targetSizes||[])||'Нет размеров')+'</div></div>'
          +'<div style="padding:10px;border:1px solid var(--border);border-radius:9px;"><b style="font-size:12px;">Будет после переноса · '+esc((item.afterSizes||[]).length)+' шт.</b><div style="font-size:13px;margin-top:5px;">'+esc(item.afterSummary||sizeLabel(item.afterSizes||[]))+'</div></div></div>'
          +inventoryHtml
          +'<div style="font-size:12px;color:var(--text-light);margin-top:9px;">'+esc(item.reason||'')+'</div></div>';
      });
      queueHtml+='</div>';
    }
    else queueHtml+='<p style="font-size:12px;color:var(--text-light);margin-top:10px;">Пока ничего не выбрано. Добавляйте сюда только те предложения, которые действительно планируете рассмотреть для переноса.</p>';
    queueHtml+='</section>';
    var visibleMoves=result.moves.filter(function(item){return advisorCategoryFilter==='all'||item.categoryKey===advisorCategoryFilter;});
    var html='<div class="card" style="margin-bottom:14px;"><h3>Помощник склада</h3><p style="font-size:13px;color:var(--text-light);">Для обуви сохранён прежний алгоритм: локация с не более чем двумя разными размерами может стать донором, а получателем выбирается магазин с наибольшим остатком. Для остальных товаров при остатке 1 шт. в магазине предлагается перемещение туда, где по доступной истории продаж эту карточку покупают чаще.</p>'
      +'<div style="margin-top:12px;"><label for="stockAdvisorCategory" style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;">Категория товара</label><select id="stockAdvisorCategory" style="width:100%;max-width:360px;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--card,#fff);color:var(--text);"><option value="all" '+(advisorCategoryFilter==='all'?'selected':'')+'>Все категории</option>'
      +categoryKeys.map(function(key){return '<option value="'+esc(key)+'" '+(advisorCategoryFilter===key?'selected':'')+'>'+esc(categoryMap[key])+'</option>';}).join('')
      +'</select><div style="font-size:12px;color:var(--text-light);margin-top:5px;">Рекомендации сгруппированы по категориям. Можно выбрать одну категорию для отдельного анализа.</div></div></div>';
    html+=queueHtml;
    html+='<div class="card" style="margin-bottom:14px;"><b style="font-size:22px;">'+visibleMoves.length+'</b><div style="font-size:12px;color:var(--text-light);">предложений перемещения'+(advisorCategoryFilter==='all'?'':' в категории «'+esc(categoryMap[advisorCategoryFilter]||'')+'»')+'</div>'
      +(advisorCategoryFilter==='all'?'':'<div style="font-size:12px;color:var(--text-light);margin-top:4px;">Всего по всем категориям: '+result.moves.length+'</div>')+'</div>';
    if(visibleMoves.length){
      var grouped=Object.create(null);
      visibleMoves.forEach(function(item){if(!grouped[item.categoryKey])grouped[item.categoryKey]=[];grouped[item.categoryKey].push(item);});
      Object.keys(grouped).sort(function(a,b){return (categoryMap[a]||'Без категории').localeCompare(categoryMap[b]||'Без категории','ru');}).forEach(function(categoryKey){
        var groupItems=grouped[categoryKey],categoryName=categoryMap[categoryKey]||'Без категории';
        html+='<h3 style="margin:18px 0 10px;">'+esc(categoryName)+' <span style="font-size:12px;font-weight:400;color:var(--text-light);">· '+groupItems.length+'</span></h3>';
        groupItems.forEach(function(item){
          var inventoryHtml='<div style="margin-top:12px;padding:11px;border:1px solid var(--border);border-radius:9px;"><b style="font-size:13px;">Остатки и размеры в других магазинах и на складе</b><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:7px;margin-top:9px;">';
          item.inventory.filter(function(location){return Number(location.quantity)>0;}).forEach(function(location){
            inventoryHtml+='<div style="padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--card,#fff);">'
              +'<div style="font-size:12px;font-weight:700;">'+esc(location.locationName)+'</div>'
              +'<div style="font-size:12px;margin-top:4px;">Остаток: <b>'+location.quantity+' шт.</b></div>'
              +'<div style="font-size:12px;color:var(--text-light);margin-top:3px;">Размеры: '+(location.sizes.length?'<span style="color:var(--text);">'+esc(location.sizeSummary)+'</span>':'нет')+'</div></div>';
          });
          inventoryHtml+='</div></div>';
          html+='<div class="card" style="margin-bottom:12px;">'
            +(item.photoUrl?'<img src="'+esc(cardPhotoUrl(item.photoUrl))+'" alt="" loading="lazy" style="width:56px;height:56px;object-fit:cover;border-radius:9px;float:left;margin:0 10px 8px 0;">':'')
            +'<b>'+esc(item.productName)+'</b><div style="font-size:12px;color:var(--text-light);margin-top:3px;">'+esc(categoryName)+'</div>'
            +'<div style="font-size:13px;margin:6px 0 10px;clear:both;">'+esc(item.sourceName)+' → <b>'+esc(item.targetName)+'</b></div>'
            +'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:9px;">'
            +'<div style="padding:10px;border:1px solid var(--border);border-radius:9px;"><b style="font-size:12px;">Забираем полностью · '+item.quantity+' шт.</b><div style="font-size:13px;margin-top:5px;">'+esc(item.sizeSummary)+'</div></div>'
            +'<div style="padding:10px;border:1px solid var(--border);border-radius:9px;"><b style="font-size:12px;">В магазине назначения сейчас · '+item.targetStock+' шт.</b><div style="font-size:13px;margin-top:5px;">'+esc(item.targetSummary||'Нет размеров')+'</div></div>'
            +'<div style="padding:10px;border:1px solid var(--border);border-radius:9px;"><b style="font-size:12px;">Будет после переноса · '+item.afterSizes.length+' шт.</b><div style="font-size:13px;margin-top:5px;">'+esc(item.afterSummary)+'</div></div></div>'
            +inventoryHtml
            +'<div style="font-size:12px;color:var(--text-light);margin-top:9px;">'+esc(item.reason)+'</div>'
            +'<button class="btn btn-primary" style="margin-top:10px;" type="button" data-stock-advisor-select="1" data-product-id="'+esc(item.productId)+'" data-source-id="'+esc(item.sourceId)+'" data-target-id="'+esc(item.targetId)+'">＋ В список «К перемещению»</button></div>';
        });
      });
    }else{
      html+='<div class="card" style="color:var(--text-light);">'+(advisorCategoryFilter==='all'?'Подходящих перемещений пока нет. Для товаров, кроме обуви, рекомендация появится, когда в магазине останется 1 шт. и найдётся магазин с более высокими продажами этой карточки.':'В выбранной категории пока нет предложений перемещения.')+'</div>';
    }
    return html;
  }
  function getPendingSizeReviewRequests(){
    loadSizeReviewRequestsLocal(org());
    return Object.keys(sizeReviewRequests).map(function(key){return sizeReviewRequests[key];}).filter(function(request){
      return request&&String(request.org||org())===String(org())&&['pending','needs_update','approved_pending_log'].indexOf(String(request.status||''))!==-1;
    }).sort(function(a,b){return Number(b.createdAt||0)-Number(a.createdAt||0);});
  }
  function renderSizeReviewRequestsHtml(){
    var requests=getPendingSizeReviewRequests();
    var html='<div class="card" style="margin-bottom:14px;"><h3 style="margin:0 0 5px;">Запросы на изменение · '+requests.length+'</h3><p style="font-size:13px;color:var(--text-light);margin:0;">Продавец может предложить любое изменение остатка. Новые размеры и количество станут действующими только после подтверждения администратором. Если остаток успел измениться после отправки, заявка потребует повторной сверки.</p>';
    if(sizeReviewLoadError)html+='<p style="font-size:12px;color:#b42318;margin-top:8px;">Не удалось обновить общий список заявок: '+esc(sizeReviewLoadError)+'. Показана сохранённая копия.</p>';
    html+='</div>';
    if(!requests.length)return html+'<div class="card" style="text-align:center;color:var(--text-light);">Заявок на изменение размеров сейчас нет.</div>';
    requests.forEach(function(request){
      var product=products[String(request.productId)]||{};
      var balance=balances[String(request.storeId)]&&balances[String(request.storeId)][String(request.productId)]||{};
      var current=Array.isArray(balance.sizes)?balance.sizes.map(String):[];
      var currentLabel=current.length?sizeLabel(current):'Нет размеров';
      var beforeLabel=Array.isArray(request.beforeSizes)&&request.beforeSizes.length?sizeLabel(request.beforeSizes):'Нет размеров';
      var wantedLabel=Array.isArray(request.requestedSizes)&&request.requestedSizes.length?sizeLabel(request.requestedSizes):'Нулевой остаток';
      var removedLabel=Array.isArray(request.removedSizes)&&request.removedSizes.length?sizeLabel(request.removedSizes):'—';
      var addedLabel=Array.isArray(request.addedSizes)&&request.addedSizes.length?sizeLabel(request.addedSizes):'—';
      var stale=String(request.status)==='needs_update',historyPending=String(request.status)==='approved_pending_log';
      html+='<article class="card" style="margin-bottom:12px;border-left:4px solid '+(stale?'var(--warning,#d99a28)':'var(--primary)')+';">'
        +'<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;"><div style="min-width:0;"><b>'+esc(request.productName||product.name||'Товар')+'</b><div style="font-size:12px;color:var(--text-light);margin-top:3px;">'+esc(request.storeName||STORES[request.storeId]||request.storeId)+' · продавец: '+esc(request.requestedByName||request.requestedById||'—')+'</div><div style="font-size:12px;color:var(--text-light);margin-top:3px;">Заявка от '+esc(request.createdAt?new Date(Number(request.createdAt)).toLocaleString('ru-RU'):'—')+'</div></div><span style="font-size:12px;font-weight:700;color:'+(stale||historyPending?'#9a6700':'var(--primary)')+';">'+(stale?'Нужна повторная сверка':historyPending?'Подтверждено · завершается запись в историю':'Ожидает проверки')+'</span></div>'
        +'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-top:12px;">'
        +'<div style="padding:9px;border:1px solid var(--border);border-radius:8px;"><div style="font-size:11px;color:var(--text-light);">Было по заявке</div><b style="font-size:13px;">'+esc(beforeLabel)+'</b></div>'
        +'<div style="padding:9px;border:1px solid var(--border);border-radius:8px;"><div style="font-size:11px;color:var(--text-light);">Предлагается</div><b style="font-size:13px;">'+esc(wantedLabel)+'</b></div>'
        +'<div style="padding:9px;border:1px solid var(--border);border-radius:8px;"><div style="font-size:11px;color:var(--text-light);">Удалить</div><b style="font-size:13px;">'+esc(removedLabel)+'</b></div>'
        +'<div style="padding:9px;border:1px solid var(--border);border-radius:8px;"><div style="font-size:11px;color:var(--text-light);">Добавить</div><b style="font-size:13px;">'+esc(addedLabel)+'</b></div></div>'
        +'<div style="font-size:12px;color:var(--text-light);margin-top:9px;">Сейчас в локальном снимке склада: <b style="color:var(--text);">'+esc(currentLabel)+'</b>. Применение заявки изменит остаток с '+Number(request.beforeQuantity||0)+' до '+Number(request.requestedQuantity||0)+' шт.</div>';
      if(request.reviewError)html+='<div style="font-size:12px;color:#9a6700;background:#fff8e6;border-radius:8px;padding:9px;margin-top:9px;">'+esc(request.reviewError)+'</div>';
      html+='<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">';
      if(!stale)html+='<button type="button" class="btn btn-success" data-stock-size-review-action="approve" data-request-id="'+esc(request.id)+'">'+(historyPending?'Завершить запись в истории':'Подтвердить изменение')+'</button>';
      if(!historyPending)html+='<button type="button" class="btn btn-secondary" data-stock-size-review-action="reject" data-request-id="'+esc(request.id)+'">Отклонить</button>';
      html+='</div></article>';
    });
    return html;
  }

  function renderLoadState(root,message,canRetry){
    root.innerHTML='<div class="card" style="white-space:pre-line;">'+esc(message)+
      (canRetry?'<div style="margin-top:12px;"><button type="button" class="btn btn-secondary" data-stock-retry>Повторить загрузку</button></div>':'')+
      '</div>';
    var retryButton=root.querySelector('[data-stock-retry]');
    if(retryButton)retryButton.addEventListener('click',retryFailedLoads);
  }
  function render(){
    ensureStockActionStyles();
    if(!initPage()) return;
    var page=document.getElementById('workspacePage-stock');
    if(!page) return;
    if(!page.classList.contains('active')){stockViewDirty=true;return;}
    var root=document.getElementById('stockRoot'); if(!root) return;
    stockViewDirty=false;
    if(!user()){root.innerHTML='<div class="card">Войдите в приложение, чтобы открыть склад.</div>';return;}
    if(!canUse()){root.innerHTML='<div class="card">На этом устройстве ещё нет сохранённого подтверждённого списка магазинов. Подключитесь к интернету и откройте приложение один раз, чтобы подготовить офлайн-данные.</div>';return;}
    if(!stockLocalCacheLoaded&&stockOfflineNow()&&(!loaded.products||!loaded.balances||!loaded.directions)){renderLoadState(root,'На этом устройстве ещё нет сохранённых данных склада. Подключитесь к интернету один раз, чтобы загрузить их для офлайн-работы.',false);return;}
    var loading=statusText(); if(loading){renderLoadState(root,loading,hasStockLoadErrors());return;} if(isAdmin()&&adminTab==='history'&&!loaded.movements&&!stockOfflineNow()){renderLoadState(root,'Загружаем историю складских операций…',false);loadMovements();return;}
    if(isSeller() && (!storeId() || !storeDirection(storeId()))){
      root.innerHTML='<div class="card"><b>Склад ещё не настроен.</b><p>Попросите администратора назначить направление вашего магазина в разделе «Управление магазинами».</p></div>';return;
    }
    restoreSelectedStore();
    var stores=visibleStoreIds();
    var locations=stockLocationIds();
    if(isAdmin() && selectedStoreId!=='all' && locations.length && locations.indexOf(String(selectedStoreId))===-1){ selectedStoreId=String(stores[0]||warehouseId()); persistSelectedStore(); }
    var list=allProducts().filter(function(p){
      if(!isAdmin())return sellerCanSee(p);
      if(activeFilter==='error')return getSaleOptionIssues(p,selectedStoreId).length>0;
      if(activeFilter==='empty')return locations.reduce(function(sum,locationId){return sum+stockBalanceUnits(p.id,locationId);},0)===0;
      if(activeFilter==='all')return true;
      if(activeFilter==='pending')return p.status==='pending'||getPendingSizeReviewRequests().some(function(request){return String(request.productId)===String(p.id)&&(selectedStoreId==='all'||String(request.storeId)===String(selectedStoreId));});
      if(activeFilter==='active')return p.status==='active';
      return p.direction===activeFilter;
    });
    if(isAdmin() && adminTab==='shops' && selectedStoreId!=='all' && activeFilter!=='error' && activeFilter!=='empty') list=list.filter(function(p){
      return stockBalanceUnits(p.id,selectedStoreId)>0||getPendingSizeReviewRequests().some(function(request){return String(request.productId)===String(p.id)&&String(request.storeId)===String(selectedStoreId);});
    });
    if(searchText) list=list.filter(function(p){return stockSearchMatches(searchText,[p.name,p.article,p.category,p.color,p.size,p.brand,p.model]);});
    list.sort(function(a,b){return Number(b.updatedAt||b.createdAt||0)-Number(a.updatedAt||a.createdAt||0);});
    var html=stockOfflineBanner();
    if(isAdmin()){
      if(['shops','history','advisor','review'].indexOf(adminTab)===-1)adminTab='shops';var pendingSizeReviewCount=getPendingSizeReviewRequests().length;html+='<div class="card" style="margin-bottom:14px;"><div style="display:flex;gap:7px;flex-wrap:wrap;"><button class="btn '+(adminTab==='shops'?'btn-primary':'btn-secondary')+'" data-stock-tab="shops" type="button">Магазины</button><button class="btn '+(adminTab==='review'?'btn-primary':'btn-secondary')+'" data-stock-tab="review" type="button">Запросы на изменение · '+pendingSizeReviewCount+'</button><button class="btn '+(adminTab==='advisor'?'btn-primary':'btn-secondary')+'" data-stock-tab="advisor" type="button">Помощник склада</button><button class="btn '+(adminTab==='history'?'btn-primary':'btn-secondary')+'" data-stock-tab="history" type="button">История</button></div></div>';
      if(adminTab==='shops'){
        var activeProducts=allProducts().filter(function(p){return p.status==='active'&&!p.mergedInto;}),activeProductIds=Object.create(null);
        activeProducts.forEach(function(p){activeProductIds[String(p.id)]=true;});
        var totalUnits=0,totalProducts=activeProducts.length,stockedProductIds=Object.create(null);
        locations.forEach(function(locationId){
          Object.keys(balances[locationId]||{}).forEach(function(pid){
            pid=String(pid);if(!activeProductIds[pid])return;
            var units=stockBalanceUnits(pid,locationId);
            if(units<=0)return;
            totalUnits+=units;stockedProductIds[pid]=true;
          });
        });
        var productsWithStock=Object.keys(stockedProductIds).length;
        html+='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:14px;"><div class="card"><div style="font-size:12px;color:var(--text-light);">Магазинов</div><b style="font-size:24px;">'+stores.length+'</b></div><div class="card"><div style="font-size:12px;color:var(--text-light);">Активных карточек</div><b style="font-size:24px;">'+totalProducts+'</b></div><div class="card"><div style="font-size:12px;color:var(--text-light);">Товаров с остатком</div><b style="font-size:24px;">'+productsWithStock+'</b></div><div class="card"><div style="font-size:12px;color:var(--text-light);">Всего единиц</div><b style="font-size:24px;">'+totalUnits+'</b></div></div>';
        html+='<div class="card" style="margin-bottom:14px;"><h3>Выберите магазин или склад хранения</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;"><button type="button" data-stock-select-store="all" class="card" style="text-align:left;cursor:pointer;border:2px solid '+(selectedStoreId==='all'?'var(--primary)':'var(--border)')+';background:'+(selectedStoreId==='all'?'#fff0f5':'var(--card)')+';"><b>📋 Все товары</b><div style="font-size:12px;color:var(--text-light);margin-top:6px;">Полный каталог организации</div><div style="font-size:12px;color:var(--primary);margin-top:8px;">'+(selectedStoreId==='all'?'Выбрано':'Показать все карточки →')+'</div></button>';
        locations.forEach(function(k){
          var units=Object.keys(balances[k]||{}).reduce(function(sum,pid){return sum+(activeProductIds[String(pid)]?stockBalanceUnits(pid,k):0);},0);
          var count=Object.keys(balances[k]||{}).filter(function(pid){return activeProductIds[String(pid)]&&stockBalanceUnits(pid,k)>0;}).length;
          html+='<button type="button" data-stock-select-store="'+esc(k)+'" class="card" style="text-align:left;cursor:pointer;border:2px solid '+(String(k)===String(selectedStoreId)?'var(--primary)':'var(--border)')+';background:'+(String(k)===String(selectedStoreId)?'#fff0f5':'var(--card)')+';"><b>'+(String(k)===warehouseId()?'📦 ':'🏬 ')+esc(stockLocationName(k))+'</b><div style="font-size:12px;color:var(--text-light);margin-top:6px;">'+count+' товаров · '+units+' единиц</div><div style="font-size:12px;color:var(--primary);margin-top:8px;">'+(String(k)===String(selectedStoreId)?'Выбран':'Открыть магазин →')+'</div></button>';
        });
        if(!stores.length) html+='<div style="color:var(--text-light);">Сначала добавьте магазины в разделе «Магазины».</div>';
        html+='</div></div>';
      }
      if(adminTab==='advisor') html+=renderStockAdvisorHtml();
      if(adminTab==='review') html+=renderSizeReviewRequestsHtml();
    }
    if(!isAdmin() || adminTab==='shops'){
    html+='<div class="card" style="margin-bottom:14px;"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;"><div><h3 style="margin:0 0 4px;">'+(isAdmin()?(selectedStoreId==='all'?'Все товары':'Товары: «'+esc(stockLocationName(selectedStoreId))+'»'):'Товары')+'</h3><div style="font-size:12px;color:var(--text-light);">'+(isAdmin()?'Общий каталог организации':'Каталог вашего магазина')+'</div></div>'+(isAdmin()&&selectedStoreId!=='all'?'<button class="btn btn-secondary" type="button" id="stockOpenCatalog">＋ Из общего каталога</button>':'')+'<button class="btn btn-primary" type="button" onclick="stockOpenForm()">＋ Новая карточка</button>'+'</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;"><input id="stockSearch" type="search" placeholder="Поиск по названию, артикулу, цвету…" value="'+esc(searchText)+'" oninput="stockSetSearch(this.value)" style="flex:1;min-width:180px;">';
    if(isAdmin()) html+='<select id="stockFilter" onchange="stockSetFilter(this.value)" style="min-width:150px;"><option value="all" '+(activeFilter==='all'?'selected':'')+'>Все карточки</option><option value="pending" '+(activeFilter==='pending'?'selected':'')+'>Ожидают проверки</option><option value="active" '+(activeFilter==='active'?'selected':'')+'>Опубликованные</option><option value="krossy" '+(activeFilter==='krossy'?'selected':'')+'>Кроссы</option><option value="easy" '+(activeFilter==='easy'?'selected':'')+'>Изи</option><option value="error" '+(activeFilter==='error'?'selected':'')+'>С ошибкой</option><option value="empty" '+(activeFilter==='empty'?'selected':'')+'>Закончились</option></select>';
    html+='</div><div id="stockStatus" style="font-size:12px;margin-top:8px;color:var(--text-light);"></div></div>';
    if(isAdmin()&&mergeSelectingId){
      var selectedMain=products[mergeSelectingId];
      html+='<div class="card" style="margin-bottom:12px;border:1px solid var(--warning);"><b>Выбрана главная карточка:</b> '+esc(selectedMain&&selectedMain.name||'Товар')+'<div style="font-size:12px;color:var(--text-light);margin-top:4px;">'+(mergeSelectingStoreId==='all'?'Теперь выберите вторую карточку. Остатки и размеры объединятся отдельно во всех магазинах и на складе хранения.':'Теперь выберите вторую карточку. Если у обеих карточек есть остатки в одной локации, размеры и количество будут сложены без потери товара.')+'</div></div>';
    }
    if(!list.length) html+='<div class="card" style="text-align:center;color:var(--text-light);">'+(activeFilter==='error'?'Карточек с остатками и ошибками направления, категории или закупочной стоимости не найдено.':'В выбранном магазине или на складе пока нет товаров с остатком.')+'</div>';
    list.forEach(function(p){
      var balanceStoreId=isAdmin()?String(selectedStoreId):String(storeId());
      var currentBalance=balances[balanceStoreId]&&balances[balanceStoreId][String(p.id)]||{};
      var q=isAdmin()?(selectedStoreId==='all'?locations.reduce(function(sum,loc){return sum+stockBalanceUnits(p.id,loc);},0):stockBalanceUnits(p.id,selectedStoreId)):stockBalanceUnits(p.id,storeId());
      var shownSizes=selectedStoreId==='all'&&isAdmin()?locations.reduce(function(all,loc){var b=balances[loc]&&balances[loc][String(p.id)];return all.concat(b&&Array.isArray(b.sizes)?b.sizes:[]);},[]):(Array.isArray(currentBalance.sizes)?currentBalance.sizes:[]);
      var sizesHtml=shownSizes.length?'<div style="font-size:13px;margin-top:6px;"><span style="color:var(--text-light);">Размеры:</span> <b>'+esc(sizeLabel(shownSizes))+'</b></div>':'<div style="font-size:12px;color:var(--text-light);margin-top:6px;">Размеры пока не добавлены</div>';
      var state=p.status==='pending'?'Ожидает проверки':p.status==='active'?'Опубликован':'Архив';
      var sellerSizeRequest=isSeller()?pendingSizeReviewRequest(p.id,storeId()):null;
      var sellerSizeRequestMessage=sellerSizeRequest
        ?(sellerSizeRequest.status==='needs_update'?'Остаток изменился. Администратору нужна повторная сверка; дождитесь решения и отправьте актуальные размеры.'
          :sellerSizeRequest.status==='approved_pending_log'?'Администратор подтвердил изменение. Завершается запись в истории.'
          :sellerSizeRequest._pendingSync===true?'Заявка сохранена на устройстве и ожидает отправки. Администратор увидит её после восстановления синхронизации.'
          :'Заявка отправлена администратору на проверку. Текущий остаток пока не изменён.')
        :'';
      var sellerSizeRequestHtml=sellerSizeRequest?'<div style="font-size:12px;color:#9a6700;background:#fff8e6;border-radius:8px;padding:7px 9px;margin-top:7px;">'+esc(sellerSizeRequestMessage)+'</div>':'';
      var adminSizeRequestsForProduct=isAdmin()?getPendingSizeReviewRequests().filter(function(request){return String(request.productId)===String(p.id)&&(selectedStoreId==='all'||String(request.storeId)===String(selectedStoreId));}):[];
      if(isAdmin()&&adminSizeRequestsForProduct.length&&p.status==='active')state='Изменение размеров ожидает проверки';
      var adminSizeReviewHtml=adminSizeRequestsForProduct.map(function(request){
        var historyPending=String(request.status)==='approved_pending_log',needsUpdate=String(request.status)==='needs_update';
        var beforeText=Array.isArray(request.beforeSizes)?sizeLabel(request.beforeSizes):'';
        var proposedText=Array.isArray(request.requestedSizes)?sizeLabel(request.requestedSizes):'';
        return '<div style="flex-basis:100%;font-size:12px;line-height:1.45;color:#9a6700;background:#fff8e6;border-radius:8px;padding:9px;margin-top:8px;">'
          +'<b>Изменение размеров · '+esc(request.storeName||STORES[request.storeId]||request.storeId)+'</b>'
          +'<div style="margin-top:4px;">Было: '+esc(beforeText||'нет')+' → предлагается: '+esc(proposedText||'ноль')+'</div>'
          +(request.reviewError?'<div style="margin-top:4px;">'+esc(request.reviewError)+'</div>':'')
          +'<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:7px;">'
          +(!needsUpdate?'<button type="button" class="btn btn-success" data-stock-size-review-action="approve" data-request-id="'+esc(request.id)+'">'+(historyPending?'Завершить запись в истории':'Проверить и подтвердить')+'</button>':'')
          +(!historyPending?'<button type="button" class="btn btn-secondary" data-stock-size-review-action="reject" data-request-id="'+esc(request.id)+'">Отклонить</button>':'')
          +'</div></div>';
      }).join('');
      var costHtml=isAdmin()&&p.purchaseCost!=null?'<div style="font-size:13px;margin-top:5px;">Закупка: <b>'+esc(p.purchaseCost)+'</b></div>':'';
      var saleIssues=isAdmin()&&activeFilter==='error'?getSaleOptionIssues(p,selectedStoreId):[];
      var saleIssueHtml=saleIssues.length?'<div style="font-size:12px;line-height:1.45;color:#b42336;margin-top:7px;padding:7px 9px;border:1px solid #efc1c8;border-radius:8px;background:#fff7f7;"><b>Ошибки карточки:</b> '+esc(saleIssues.map(function(item){return stockLocationName(item.location)+': '+item.reason;}).join(' · '))+'</div>':'';
      html+='<div class="card" style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;"><div '+(p.photoUrl?'data-stock-preview="'+esc(p.id)+'" role="button" tabindex="0" aria-label="Увеличить фото товара" title="Нажмите, чтобы увеличить фото"':'')+' style="width:76px;height:76px;position:relative;border-radius:10px;background:#f7f2f4;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;'+(p.photoUrl?'cursor:zoom-in;':'')+'">'+(p.photoUrl?'<img src="'+esc(cardPhotoUrl(p.photoUrl))+'" alt="" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;">':'<span style="font-size:25px;">📦</span>')+(isSeller()&&p.status==='active'?'<button type="button" data-stock-photo="'+esc(p.id)+'" aria-label="'+(p.photoUrl?'Заменить фотографию':'Добавить фотографию')+'" title="'+(p.photoUrl?'Заменить фото':'Добавить фото')+'" style="position:absolute;right:4px;bottom:4px;width:30px;height:30px;padding:0;border:1px solid rgba(255,255,255,.7);border-radius:8px;background:rgba(20,20,20,.78);color:#fff;font-size:16px;line-height:28px;cursor:pointer;">📷</button>':'')+'</div><div style="flex:1;min-width:160px;"><b '+(isSeller()&&p.status==='active'?'data-stock-rename="'+esc(p.id)+'" title="Нажмите, чтобы изменить название" style="cursor:pointer;border-bottom:1px dashed var(--primary);"':'')+'>'+esc(p.name||'Без названия')+'</b><div style="font-size:12px;color:var(--text-light);margin-top:3px;">'+esc([p.article,p.category,p.color].filter(Boolean).join(' · '))+'</div>'+sizesHtml+sellerSizeRequestHtml+adminSizeReviewHtml+'<div style="font-size:12px;margin-top:5px;">'+(isAdmin()?esc(p.direction==='krossy'?'Кроссы':p.direction==='easy'?'Изи':'Не назначено')+' · ':'')+esc(state)+'</div>'+costHtml+(isAdmin()&&selectedStoreId==='all'?'<div style="font-size:13px;margin-top:7px;"><span style="color:var(--text-light);">Остатки по локациям:</span><div style="font-weight:600;margin-top:3px;">'+esc(locations.filter(function(location){return stockBalanceUnits(p.id,location)>0;}).map(function(location){return stockLocationName(location)+': '+stockBalanceUnits(p.id,location)+' шт.';}).join(' · ')||'Нет остатков')+'</div></div>':'<div style="font-size:13px;margin-top:5px;"><b>Остаток: '+q+'</b>'+(isAdmin()?' шт. в этом магазине':' шт.')+'</div>')+saleIssueHtml+'</div><div class="stock-card-actions" style="display:flex;gap:5px;flex-wrap:wrap;">';
      if(canEditCard(p)) html+='<button class="btn btn-secondary" type="button" onclick="stockOpenForm(\''+esc(p.id)+'\')">Изменить</button>';
      if(isAdmin() && selectedStoreId!=='all' && p.status==='active') html+='<button class="btn btn-primary" type="button" onclick="stockMove(\''+esc(p.id)+'\',\''+esc(balanceStoreId)+'\')">Переместить</button>';
      if(isAdmin() && p.status==='active'){
        if(!mergeSelectingId) html+='<button class="btn btn-warning" type="button" data-stock-merge-start="'+esc(p.id)+'">Объединить</button>';
        else if(String(mergeSelectingId)!==String(p.id)){
          var eligibility=mergeEligibility(mergeSelectingId,p.id,mergeSelectingStoreId,selectedStoreId);
          html+='<button class="btn '+(eligibility.ok?'btn-warning':'btn-secondary')+'" type="button" data-stock-merge-finish="'+esc(p.id)+'" '+(eligibility.ok?'':'disabled title="'+esc(eligibility.reason)+'"')+'>Объединить</button>';
          if(!eligibility.ok)html+='<div style="flex-basis:100%;font-size:11px;color:var(--danger,#b42318);margin-top:3px;">'+esc(eligibility.reason)+'</div>';
        } else html+='<button class="btn btn-secondary" type="button" data-stock-merge-cancel="1">Отменить выбор</button>';
      }
      if(isAdmin() && p.status==='pending') html+='<button class="btn btn-success" type="button" onclick="stockReview(\''+esc(p.id)+'\')">Проверить</button>';
      if(isSeller() && p.status==='active') html+='<button class="btn btn-secondary" type="button" onclick="stockEditSizes(\''+esc(p.id)+'\')" '+(sellerSizeRequest?'disabled title="Изменение размеров ожидает проверки администратора"':'')+'>'+(sellerSizeRequest?'Ожидает проверки':'Редактировать размеры')+'</button>';
      if(isAdmin()) html+='<button class="btn btn-warning" type="button" onclick="stockDelete(\''+esc(p.id)+'\')">Удалить</button>';
      html+='</div></div>';
    });
    }
    if(isAdmin() && adminTab==='all'){
      html+='<div class="card"><h3>Все остатки по магазинам</h3><p style="font-size:12px;color:var(--text-light);">Остатки каждого товара отдельно по каждому магазину.</p><div style="overflow-x:auto;"><table style="width:100%;min-width:480px;"><thead><tr><th>Товар</th><th>Магазин</th><th>Остаток</th><th></th></tr></thead><tbody>';
      allProducts().filter(function(p){return p.status==='active'&&!p.mergedInto;}).forEach(function(p){visibleStoreIds().forEach(function(s){html+='<tr><td>'+esc(p.name)+'</td><td>'+esc(window.STORES[s]||s)+'</td><td>'+stockBalanceUnits(p.id,s)+'</td><td><button class="btn btn-secondary" type="button" onclick="stockAdjust(\''+esc(p.id)+'\',\''+esc(s)+'\')">Изменить</button></td></tr>';});});
      html+='</tbody></table></div></div>';
    }
    if(isAdmin() && adminTab==='history'){
      var recent=Object.keys(movements).map(function(k){return movements[k];}).filter(function(m){return m && m.org===org() && stockLocationIds().indexOf(String(m.storeId))!==-1;}).sort(function(a,b){return Number(b.createdAt||0)-Number(a.createdAt||0);}).slice(0,100);
      html+='<div class="card"><h3>История складских операций</h3><div style="overflow-x:auto;"><table style="width:100%;min-width:620px;"><thead><tr><th>Дата</th><th>Товар</th><th>Магазин</th><th>Операция</th><th>Изменение</th><th>Остаток после</th></tr></thead><tbody>';
      recent.forEach(function(m){var prod=products[m.productId]||{};var label=m.type==='receipt'?'Поступление':m.type==='sale'?'Продажа':m.type==='return'?'Возврат':m.type==='sale_return_cancel'?'Отмена возврата':m.type==='writeoff'?'Списание':m.type==='merge'?'Объединение':m.type==='transfer'?'Перемещение':'Корректировка';html+='<tr><td>'+esc(new Date(Number(m.createdAt||0)).toLocaleString('ru-RU'))+'</td><td>'+esc(prod.name||m.productName||m.productId||'—')+'</td><td>'+esc(stockLocationName(m.storeId)||'—')+'</td><td>'+label+'</td><td>'+(Number(m.quantityDelta)>0?'+':'')+Number(m.quantityDelta||0)+'</td><td>'+(m.after==null?'—':Number(m.after))+'</td></tr>';});
      if(!recent.length) html+='<tr><td colspan="6" style="color:var(--text-light);">Операций пока нет.</td></tr>';
      html+='</tbody></table></div></div>';
    }
    if(isAdmin() && adminTab==='sales'){
      var stockSales=(window.sales||[]).filter(function(s){
        if(!s||!s.stockProductId||!s.stockStoreId||visibleStoreIds().indexOf(String(s.stockStoreId))===-1)return false;
        if(s.stockOrg&&s.stockOrg!==org())return false;
        if(typeof isSaleRecordDeleted==='function'&&isSaleRecordDeleted(s.id))return false;
        if(typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset(s))return false;
        return true;
      });
      var activeStockSales=stockSales.filter(function(s){return !s.returned;});
      var returnedStockSales=stockSales.filter(function(s){return !!s.returned;});
      var netRevenue=activeStockSales.reduce(function(sum,s){return sum+(Number(s.price)||0);},0);
      var returnedRevenue=returnedStockSales.reduce(function(sum,s){return sum+(Number(s.price)||0);},0);
      var netUnits=activeStockSales.reduce(function(sum,s){return sum+(Number(s.stockQuantity)||1);},0);
      var groups={},sizesSummary={};
      stockSales.forEach(function(s){
        var pid=String(s.stockProductId),name=String(s.stockProductName||s.name||'Без названия');
        if(!groups[pid])groups[pid]={name:name,sales:0,returned:0,units:0,revenue:0,returnedRevenue:0};
        var g=groups[pid],q=Number(s.stockQuantity)||1;g.sales++;
        if(s.returned){g.returned++;g.returnedRevenue+=Number(s.price)||0;}else{g.units+=q;g.revenue+=Number(s.price)||0;}
        var sk=pid+'|'+String(s.stockSize||'—');
        if(!sizesSummary[sk])sizesSummary[sk]={name:name,size:String(s.stockSize||'—'),units:0,returned:0};
        if(s.returned)sizesSummary[sk].returned+=q;else sizesSummary[sk].units+=q;
      });
      html+='<div class="card" style="margin-bottom:14px;"><h3>Складские продажи</h3><p style="font-size:12px;color:var(--text-light);">Здесь учитываются только продажи с привязкой к карточке склада. Старые продажи без складской привязки остаются в общей аналитике.</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;"><div class="card"><div style="font-size:12px;color:var(--text-light);">Продаж без возврата</div><b style="font-size:22px;">'+activeStockSales.length+'</b></div><div class="card"><div style="font-size:12px;color:var(--text-light);">Продано единиц</div><b style="font-size:22px;">'+netUnits+'</b></div><div class="card"><div style="font-size:12px;color:var(--text-light);">Выручка без возвратов</div><b style="font-size:22px;">'+netRevenue.toLocaleString('ru-RU')+' ₽</b></div><div class="card"><div style="font-size:12px;color:var(--text-light);">Возвраты</div><b style="font-size:22px;">'+returnedStockSales.length+' · '+returnedRevenue.toLocaleString('ru-RU')+' ₽</b></div></div></div>';
      html+='<div class="card" style="margin-bottom:14px;"><h3>Товары</h3><div style="overflow-x:auto;"><table style="width:100%;min-width:540px;"><thead><tr><th>Карточка склада</th><th>Продаж</th><th>Единиц без возврата</th><th>Возвратов</th><th>Выручка</th></tr></thead><tbody>';
      Object.keys(groups).sort(function(a,b){return groups[b].units-groups[a].units;}).forEach(function(pid){var g=groups[pid];html+='<tr><td>'+esc(g.name)+'</td><td>'+g.sales+'</td><td>'+g.units+'</td><td>'+g.returned+'</td><td>'+g.revenue.toLocaleString('ru-RU')+' ₽</td></tr>';});
      if(!Object.keys(groups).length)html+='<tr><td colspan="5" style="color:var(--text-light);">Складских продаж пока нет.</td></tr>';
      html+='</tbody></table></div></div>';
      html+='<div class="card"><h3>Продажи по размерам</h3><div style="overflow-x:auto;"><table style="width:100%;min-width:420px;"><thead><tr><th>Товар</th><th>Размер</th><th>Продано</th><th>Возвращено</th></tr></thead><tbody>';
      Object.keys(sizesSummary).sort(function(a,b){return sizesSummary[b].units-sizesSummary[a].units;}).forEach(function(k){var z=sizesSummary[k];html+='<tr><td>'+esc(z.name)+'</td><td>'+esc(z.size)+'</td><td>'+z.units+'</td><td>'+z.returned+'</td></tr>';});
      if(!Object.keys(sizesSummary).length)html+='<tr><td colspan="4" style="color:var(--text-light);">Данных по размерам пока нет.</td></tr>';
      html+='</tbody></table></div></div>';
    }
    root.innerHTML=html;
    var catalogButton=root.querySelector('#stockOpenCatalog');if(catalogButton)catalogButton.addEventListener('click',openCatalog);
    var advisorCategorySelect=root.querySelector('#stockAdvisorCategory');if(advisorCategorySelect)advisorCategorySelect.addEventListener('change',function(){advisorCategoryFilter=String(this.value||'all');render();});
    root.querySelectorAll('[data-stock-tab]').forEach(function(b){b.addEventListener('click',function(){adminTab=b.getAttribute('data-stock-tab');render();});});
    root.querySelectorAll('[data-stock-size-review-action]').forEach(function(b){b.addEventListener('click',function(){stockReviewSizeChange(b.getAttribute('data-request-id'),b.getAttribute('data-stock-size-review-action'));});});
    root.querySelectorAll('[data-stock-advisor-select]').forEach(function(b){b.addEventListener('click',function(){var productId=String(b.getAttribute('data-product-id')||''),sourceId=String(b.getAttribute('data-source-id')||''),targetId=String(b.getAttribute('data-target-id')||'');var item=getStockConsolidationRecommendations().moves.filter(function(move){return String(move.productId)===productId&&String(move.sourceId)===sourceId&&String(move.targetId)===targetId;})[0];if(item)addMoveQueueItem(item);});});
    root.querySelectorAll('[data-stock-move-queue-remove]').forEach(function(b){b.addEventListener('click',function(){removeMoveQueueItem(b.getAttribute('data-stock-move-queue-remove'));});});
    var clearMoveQueueButton=root.querySelector('[data-stock-move-queue-clear]');if(clearMoveQueueButton)clearMoveQueueButton.addEventListener('click',clearMoveQueue);
    root.querySelectorAll('[data-stock-select-store]').forEach(function(b){b.addEventListener('click',function(){selectedStoreId=b.getAttribute('data-stock-select-store');persistSelectedStore();render();});});
    root.querySelectorAll('[data-stock-rename]').forEach(function(el){el.addEventListener('click',function(){renameProduct(el.getAttribute('data-stock-rename'));});});
    root.querySelectorAll('[data-stock-preview]').forEach(function(el){
      el.addEventListener('click',function(event){
        if(event.target&&event.target.closest&&event.target.closest('[data-stock-photo]'))return;
        showProductPhotoPreview(el.getAttribute('data-stock-preview'),el);
      });
      el.addEventListener('keydown',function(event){
        if(event.key==='Enter'||event.key===' '){event.preventDefault();showProductPhotoPreview(el.getAttribute('data-stock-preview'),el);}
      });
    });
    root.querySelectorAll('[data-stock-photo]').forEach(function(el){
      el.addEventListener('click',function(event){
        event.preventDefault();event.stopPropagation();
        chooseProductPhoto(el.getAttribute('data-stock-photo'));
      });
    });
    root.querySelectorAll('[data-stock-merge-start]').forEach(function(b){b.addEventListener('click',function(){
      var origin=String(selectedStoreId||'');
      var productId=String(b.getAttribute('data-stock-merge-start')||'');
      if(origin==='all'){
        mergeSelectingId=productId;mergeSelectingStoreId='all';render();return;
      }
      if(!origin||stockLocationIds().map(String).indexOf(origin)===-1){alert('Сначала откройте конкретный магазин или склад и выберите карточку в нём.');return;}
      if(stockBalanceUnits(productId,origin)<=0){alert('У этой карточки нет остатка в выбранной локации.');return;}
      mergeSelectingId=productId;mergeSelectingStoreId=origin;render();
    });});
    root.querySelectorAll('[data-stock-merge-cancel]').forEach(function(b){b.addEventListener('click',function(){mergeSelectingId='';mergeSelectingStoreId='';render();});});
    root.querySelectorAll('[data-stock-merge-finish]').forEach(function(b){b.addEventListener('click',function(){merge(mergeSelectingId,b.getAttribute('data-stock-merge-finish'),mergeSelectingStoreId,selectedStoreId);});});
  }

  function openCatalog(){
    if(!isAdmin() || !canWriteOnline()){alert('Общий каталог и добавление из него требуют проверки актуального подключения к Firebase.');return;}
    var targetId=String(selectedStoreId||'');
    var locations=stockLocationIds().map(String);
    if(!targetId || targetId==='all' || locations.indexOf(targetId)===-1){
      alert('Сначала выберите конкретный магазин или склад хранения.');
      return;
    }
    var candidates=allProducts().filter(function(p){return p && p.status==='active' && !p.mergedInto;});
    if(!candidates.length){alert('В общем каталоге пока нет опубликованных карточек.');return;}
    var oldModal=document.getElementById('stockCatalogModal');if(oldModal)oldModal.remove();
    var modal=document.createElement('div');modal.id='stockCatalogModal';
    modal.style.cssText='position:fixed;inset:0;z-index:10020;background:rgba(20,10,16,.58);display:flex;align-items:center;justify-content:center;padding:12px;';
    modal.innerHTML='<div role="dialog" aria-modal="true" aria-labelledby="stockCatalogTitle" style="width:100%;max-width:760px;max-height:92vh;overflow:hidden;display:flex;flex-direction:column;background:var(--card,#fff);color:var(--text);border-radius:14px;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.25);">'
      +'<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;"><div><h3 id="stockCatalogTitle" style="margin:0;">Общий каталог товаров</h3><div style="font-size:13px;color:var(--text-light);margin-top:4px;">Добавление в место хранения: <b>'+esc(stockLocationName(targetId))+'</b></div></div><button type="button" data-catalog-close="1" aria-label="Закрыть" style="border:0;background:transparent;font-size:25px;cursor:pointer;color:inherit;">×</button></div>'
      +'<input id="stockCatalogSearch" type="search" placeholder="Поиск по названию, артикулу, категории…" style="width:100%;margin:14px 0 10px;padding:11px;border:1px solid var(--border);border-radius:9px;background:var(--card,#fff);color:var(--text);">'
      +'<div style="font-size:12px;color:var(--text-light);margin-bottom:9px;">Выберите существующую карточку. Новая карточка товара не создаётся.</div>'
      +'<div id="stockCatalogItems" style="overflow:auto;min-height:100px;padding:1px 2px 4px;"></div></div>';
    document.body.appendChild(modal);
    var search=modal.querySelector('#stockCatalogSearch'),results=modal.querySelector('#stockCatalogItems');
    function close(){if(modal&&modal.parentNode)modal.parentNode.removeChild(modal);}
    function renderItems(){
      var term=norm(search.value);
      var matches=candidates.filter(function(p){
        return !term || norm([p.name,p.article,p.category,p.color,p.brand,p.model].join(' ')).indexOf(term)!==-1;
      }).sort(function(a,b){return String(a.name||'').localeCompare(String(b.name||''),'ru');});
      if(!matches.length){results.innerHTML='<div style="padding:24px 10px;text-align:center;color:var(--text-light);">По вашему запросу ничего не найдено.</div>';return;}
      results.innerHTML=matches.map(function(p){
        var pid=String(p.id),currentQty=stockBalanceUnits(pid,targetId);
        var currentBalance=balances[targetId]&&balances[targetId][pid]||{};
        var currentSizes=Array.isArray(currentBalance.sizes)?currentBalance.sizes:[];
        var sourceLocations=locations.filter(function(sid){return sid!==targetId && stockBalanceUnits(pid,sid)>0;});
        var sourceText=sourceLocations.length?sourceLocations.map(function(sid){
          var sourceBalance=balances[sid]&&balances[sid][pid]||{};
          var sourceSizes=Array.isArray(sourceBalance.sizes)?sourceBalance.sizes:[];
          return stockLocationName(sid)+': '+stockBalanceUnits(pid,sid)+' шт.'+(sourceSizes.length?' ('+sizeLabel(sourceSizes)+')':'');
        }).join(' · '):'Нет остатков в других магазинах/на складе';
        var moveButtons=sourceLocations.map(function(sid){
          return '<button type="button" class="btn btn-secondary" data-catalog-move="'+esc(pid)+'" data-catalog-source="'+esc(sid)+'" style="font-size:12px;padding:7px 9px;">Переместить из '+esc(stockLocationName(sid))+' · '+stockBalanceUnits(pid,sid)+' шт.</button>';
        }).join('');
        return '<div style="display:flex;gap:12px;align-items:flex-start;padding:12px 8px;border-bottom:1px solid var(--border);">'
          +'<div style="width:60px;height:60px;flex:0 0 60px;border-radius:9px;background:#f7f2f4;display:flex;align-items:center;justify-content:center;overflow:hidden;">'
          +(p.photoUrl?'<img src="'+esc(cardPhotoUrl(p.photoUrl))+'" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;">':'<span style="font-size:23px;">📦</span>')+'</div>'
          +'<div style="flex:1;min-width:0;"><b>'+esc(p.name||'Без названия')+'</b>'
          +'<div style="font-size:12px;color:var(--text-light);margin-top:3px;">'+esc([p.article,p.category,p.color].filter(Boolean).join(' · '))+'</div>'
          +'<div style="font-size:12px;margin-top:6px;">'+(currentQty>0?'<span style="color:var(--primary);font-weight:600;">Уже есть здесь: '+currentQty+' шт.</span>'+(currentSizes.length?' · '+esc(sizeLabel(currentSizes)):''):'<span style="color:var(--text-light);">В выбранном месте пока нет остатка</span>')+'</div>'
          +'<div style="font-size:12px;color:var(--text-light);margin-top:4px;">В других локациях: '+esc(sourceText)+'</div>'
          +'<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:9px;">'
          +'<button type="button" class="btn btn-primary" data-catalog-add="'+esc(pid)+'" style="font-size:12px;padding:7px 9px;">'+(currentQty>0?'Добавить / изменить размеры':'Добавить в этот магазин')+'</button>'
          +moveButtons+'</div></div></div>';
      }).join('');
    }
    modal.querySelectorAll('[data-catalog-close]').forEach(function(button){button.addEventListener('click',close);});
    modal.addEventListener('click',function(event){if(event.target===modal)close();});
    search.addEventListener('input',renderItems);
    results.addEventListener('click',function(event){
      var addButton=event.target.closest('[data-catalog-add]');
      if(addButton){
        var productId=String(addButton.getAttribute('data-catalog-add')||'');
        close();
        openForm(productId);
        return;
      }
      var moveButton=event.target.closest('[data-catalog-move]');
      if(moveButton){
        var productIdToMove=String(moveButton.getAttribute('data-catalog-move')||'');
        var sourceId=String(moveButton.getAttribute('data-catalog-source')||'');
        close();
        moveProduct(productIdToMove,sourceId,{targetId:targetId});
      }
    });
    renderItems();
    search.focus();
  }

  function openForm(id){
    if(!isAdmin()&&!isSeller()){alert('Нет доступа к созданию карточек.');return;}
    if(id&&!isAdmin()){alert('Продавцы не могут редактировать существующие карточки.');return;}
    if(!canUse()){alert('Нет сохранённого подтверждённого списка магазинов для офлайн-работы.');return;}
    if(id&&!canWriteOnline()){alert('Редактирование существующей карточки требует проверки актуальных данных сервера.');return;}
    var p=id?products[id]:null;
    if(p && !canEditCard(p)){alert('Эту карточку нельзя редактировать.');return;}
    editingId=id||'';
    var ownStoreBalance=p&&isSeller()&&balances[String(storeId())]?balances[String(storeId())][String(p.id)]||{}:{};
    var editStoreIds=p&&isAdmin()?stockLocationIds():[];
    var editStoreId=p&&isAdmin()?(editStoreIds.indexOf(String(selectedStoreId))>=0?String(selectedStoreId):(editStoreIds[0]||'')):'';
    var editStoreBalance=p&&isAdmin()&&editStoreId&&balances[editStoreId]?balances[editStoreId][String(p.id)]||{}:{};
    formSizes=p?(isSeller()?(Array.isArray(ownStoreBalance.sizes)?ownStoreBalance.sizes.map(String):[]):(isAdmin()?(Array.isArray(editStoreBalance.sizes)?editStoreBalance.sizes.map(String):[]):(Array.isArray(p.sizes)?p.sizes.map(String):(p.size?[String(p.size)]:[])))):[];
    var combinedName=p?[p.name,p.model].filter(Boolean).join(' '):'';
    var html='<div id="stockModal" style="position:fixed;inset:0;background:rgba(20,10,16,.55);z-index:1000;display:flex;align-items:center;justify-content:center;padding:14px;"><div class="card" style="width:min(620px,100%);max-height:90vh;overflow:auto;"><div style="display:flex;justify-content:space-between;gap:10px;"><h3>'+(p?'Редактирование карточки':'Новая карточка товара')+'</h3><button class="btn btn-secondary" onclick="stockCloseForm()">✕</button></div><div class="form-group"><label>Название товара / бренд / модель *</label><input id="stockName" value="'+esc(combinedName)+'" maxlength="180" placeholder="Например: Nike Air Max 90"></div><div class="form-group"><label>Категория товара</label><select id="stockCategory"><option value="">Выберите товар из списка…</option></select><div style="font-size:12px;color:var(--text-light);margin-top:5px;">Категория выбирается из общего списка товаров.</div></div><div class="form-group"><label>Артикул</label><input id="stockArticle" value="'+esc(p&&p.article)+'" placeholder="Будет создан автоматически" '+(isSeller()?'readonly':'')+'></div><div class="form-group"><label>Цвет</label><input id="stockColor" value="'+esc(p&&p.color)+'"></div><div class="form-group">'+(p&&isAdmin()?'<label>Остатки какого магазина показать</label><select id="stockEditStore" style="width:100%;margin-bottom:10px;">'+editStoreIds.map(function(k){return '<option value="'+esc(k)+'" '+(String(k)===editStoreId?'selected':'')+'>'+esc(stockLocationName(k))+'</option>';}).join('')+'</select>':'')+'<label>Размеры</label><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;"><button class="btn btn-secondary" type="button" data-size-mode="numeric" aria-pressed="true">Цифры 25–54</button><button class="btn btn-secondary" type="button" data-size-mode="letters" aria-pressed="false">Буквы</button></div><div id="stockSizeGrid" style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;"></div><div style="font-size:12px;color:var(--text-light);margin-top:8px;">Нажмите на размер — каждое нажатие добавляет ещё одну штуку. Повторные размеры учитываются отдельно.</div><div id="stockSelectedSizes" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;"></div><div id="stockLiveCount" style="font-weight:700;margin-top:10px;">Остаток: 0 шт.</div></div><div class="form-group"><label>Фотография товара (необязательно)</label><div style="display:flex;gap:8px;flex-wrap:wrap;"><label class="btn btn-secondary" for="stockPhotoCamera">📷 Сделать фото</label><label class="btn btn-secondary" for="stockPhotoGallery">Выбрать из галереи</label></div><input id="stockPhotoCamera" type="file" accept="image/*" capture="environment" style="display:none;"><input id="stockPhotoGallery" type="file" accept="image/*" style="display:none;"><div id="stockPhotoName" style="font-size:12px;color:var(--text-light);margin-top:7px;">'+(p&&p.photoUrl?'Фото уже прикреплено. Можно сделать новое или выбрать другое.':'Фото можно добавить с камеры или из галереи.')+'</div>'+(p&&p.photoUrl?'<label style="display:block;margin-top:6px;"><input id="stockRemovePhoto" type="checkbox"> Удалить текущее фото</label>':'')+'</div>';
    if(isAdmin()&&!p){var stockStores=stockLocationIds();html+='<div class="form-group"><label>Место хранения для начального остатка</label><select id="stockInitialStore"><option value="">Выбрать место…</option>'+stockStores.map(function(k){return '<option value="'+esc(k)+'" '+(String(k)===String(selectedStoreId)?'selected':'')+'>'+esc(stockLocationName(k))+'</option>';}).join('')+'</select><div style="font-size:12px;color:var(--text-light);margin-top:5px;">Размеры при создании будут записаны как остаток выбранного магазина.</div></div>';}
    if(isAdmin()) html+='<div class="form-group"><label>Закупочная стоимость</label><input id="stockPurchaseCost" type="number" min="0" step="0.01" value="'+esc(p&&p.purchaseCost!=null?p.purchaseCost:'')+'" placeholder="Например, 2500"></div><div class="form-group"><label>Направление</label><select id="stockDirection"><option value="">Выбрать…</option><option value="krossy" '+(p&&p.direction==='krossy'?'selected':'')+'>Кроссы</option><option value="easy" '+(p&&p.direction==='easy'?'selected':'')+'>Изи</option></select></div>';
    html+='<div id="stockSaveError" style="color:#b42318;font-size:13px;margin:8px 0;"></div><div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;"><button class="btn btn-secondary" onclick="stockCloseForm()">Отмена</button><button class="btn btn-primary" onclick="stockSave()">Сохранить</button></div></div></div>';
    document.body.insertAdjacentHTML('beforeend',html);
    var categorySelect=document.getElementById('stockCategory');
    var catalogItems=[];
    try {
      catalogItems=typeof getVisibleProductCatalog==='function' ? getVisibleProductCatalog(false) : (Array.isArray(window.productCatalog)?window.productCatalog:[]);
    } catch(e) { catalogItems=Array.isArray(window.productCatalog)?window.productCatalog:[]; }
    catalogItems=catalogItems.filter(function(item){return item && item.active!==false && String(item.name||'').trim();}).sort(function(a,b){return String(a.name).localeCompare(String(b.name),'ru');});
    var categoryNames=[];
    catalogItems.forEach(function(item){var name=String(item.name||'').trim();if(name && categoryNames.indexOf(name)===-1)categoryNames.push(name);});
    if(p&&p.category&&categoryNames.indexOf(String(p.category))===-1)categoryNames.unshift(String(p.category));
    categoryNames.forEach(function(name){var option=document.createElement('option');option.value=name;option.textContent=name;categorySelect.appendChild(option);});
    categorySelect.value=p&&p.category?String(p.category):'';
    if(!categoryNames.length){categorySelect.options[0].textContent='Список товаров пока пуст';categorySelect.disabled=true;}
    var grid=document.getElementById('stockSizeGrid'), selected=document.getElementById('stockSelectedSizes');
    var editStoreSelect=document.getElementById('stockEditStore');
    if(editStoreSelect)editStoreSelect.addEventListener('change',function(){selectedStoreId=String(this.value||'');persistSelectedStore();var balance=balances[selectedStoreId]&&balances[selectedStoreId][String(p.id)]||{};formSizes=Array.isArray(balance.sizes)?balance.sizes.map(String):[];drawSizes();});
    var sizeMode='numeric', letters=['XXS','XS','S','M','L','XL','2XL','3XL','4XL','5XL'];
    function currentSizes(){return sizeMode==='numeric'?Array.from({length:30},function(_,i){return String(i+25);}):letters.slice();}
    function countSizes(){var counts={};formSizes.forEach(function(v){counts[v]=(counts[v]||0)+1;});return counts;}
    function drawSizes(){
      var counts=countSizes();grid.innerHTML='';
      currentSizes().forEach(function(v){
        var button=document.createElement('button');button.type='button';button.textContent=v+(counts[v]?'  × '+counts[v]:'');
        button.style.cssText='min-height:42px;border:1px solid '+(counts[v]?'var(--accent,#7c3aed)':'var(--border)')+';border-radius:9px;background:'+(counts[v]?'rgba(124,58,237,.10)':'var(--card-bg,#fff)')+';font-weight:600;cursor:pointer;';
        button.addEventListener('click',function(){formSizes.push(v);drawSizes();});
        grid.appendChild(button);
      });
      document.querySelectorAll('[data-size-mode]').forEach(function(button){
        var active=button.getAttribute('data-size-mode')===sizeMode;
        button.style.opacity=active?'1':'.65';button.setAttribute('aria-pressed',active?'true':'false');
      });
      selected.innerHTML='';
      var ordered=Object.keys(counts).sort(function(a,b){
        var an=/^\d+$/.test(a),bn=/^\d+$/.test(b);
        if(an&&bn)return Number(a)-Number(b);if(an)return -1;if(bn)return 1;
        return letters.indexOf(a)-letters.indexOf(b);
      });
      ordered.forEach(function(v){
        var chip=document.createElement('span');chip.style.cssText='display:inline-flex;align-items:center;gap:5px;padding:5px 7px;border:1px solid var(--border);border-radius:8px;background:var(--card-bg,#fff);';
        var label=document.createElement('b');label.textContent=v+' × '+counts[v];chip.appendChild(label);
        if(isAdmin()){var minus=document.createElement('button');minus.type='button';minus.textContent='−';minus.title='Уменьшить количество';minus.style.cssText='border:0;background:transparent;font-size:18px;cursor:pointer;padding:0 3px;';
        minus.addEventListener('click',function(){var i=formSizes.indexOf(v);if(i>=0)formSizes.splice(i,1);drawSizes();});chip.appendChild(minus);}
        var plus=document.createElement('button');plus.type='button';plus.textContent='+';plus.title='Увеличить количество';plus.style.cssText='border:0;background:transparent;font-size:17px;cursor:pointer;padding:0 3px;';
        plus.addEventListener('click',function(){formSizes.push(v);drawSizes();});
        chip.appendChild(plus);selected.appendChild(chip);
      });
      if(!formSizes.length)selected.textContent='Размеры пока не добавлены';
      var liveCount=document.getElementById('stockLiveCount');if(liveCount)liveCount.textContent='Остаток: '+formSizes.length+' шт.';
    }
    document.querySelectorAll('[data-size-mode]').forEach(function(button){button.addEventListener('click',function(){sizeMode=button.getAttribute('data-size-mode');drawSizes();});});
    drawSizes();
    var cameraInput=document.getElementById('stockPhotoCamera'),galleryInput=document.getElementById('stockPhotoGallery'),photoName=document.getElementById('stockPhotoName');
    function showChosenPhoto(input,other){
      if(input.files&&input.files[0]){if(other)other.value='';photoName.textContent='Выбрано: '+input.files[0].name;}
      else if(!(galleryInput.files&&galleryInput.files[0])&&!(cameraInput.files&&cameraInput.files[0]))photoName.textContent="Фото можно добавить с камеры или из галереи.";
    }
    cameraInput.addEventListener('change',function(){showChosenPhoto(cameraInput,galleryInput);});
    galleryInput.addEventListener('change',function(){showChosenPhoto(galleryInput,cameraInput);});
  }
  function closeForm(){var el=document.getElementById('stockModal');if(el)el.remove();}
  // Подготавливает фото товара перед отправкой: уменьшает размер и сжимает JPEG на устройстве.
  function prepareStockPhoto(file){
    return new Promise(function(resolve){
      if(!file || !/^image\//i.test(file.type||'')){resolve(file);return;}
      function compress(source,width,height){
        var maxSide=1600,scale=Math.min(1,maxSide/Math.max(width,height));
        var w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
        var canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
        if(!ctx){resolve(file);return;}
        canvas.width=w;canvas.height=h;
        ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);
        ctx.drawImage(source,0,0,w,h);
        function encode(){
          var qualities=[0.82,0.76,0.70],index=0;
          function attempt(){
            canvas.toBlob(function(blob){
              if(!blob){resolve(file);return;}
              if(blob.size<=450*1024 || index>=qualities.length-1 || Math.max(canvas.width,canvas.height)<=1000){
                if(blob.size>450*1024 && Math.max(canvas.width,canvas.height)>1000){
                  var nw=Math.max(1,Math.round(canvas.width*0.85)),nh=Math.max(1,Math.round(canvas.height*0.85));
                  var smaller=document.createElement('canvas'),sctx=smaller.getContext('2d');
                  if(!sctx){finish(blob);return;}
                  smaller.width=nw;smaller.height=nh;sctx.fillStyle='#fff';sctx.fillRect(0,0,nw,nh);sctx.drawImage(canvas,0,0,nw,nh);
                  canvas=smaller;index=0;attempt();return;
                }
                finish(blob);return;
              }
              index++;attempt();
            },'image/jpeg',qualities[index]);
          }
          function finish(blob){
            if(blob.size>=file.size){resolve(file);return;}
            var name=(file.name||'photo').replace(/\\.[^.]+$/,'')+'.jpg';
            try{resolve(new File([blob],name,{type:'image/jpeg',lastModified:Date.now()}));}
            catch(e){blob.name=name;resolve(blob);}
          }
          attempt();
        }
        encode();
      }
      if(typeof createImageBitmap==='function'){
        createImageBitmap(file).then(function(bitmap){
          try{compress(bitmap,bitmap.width,bitmap.height);}finally{if(bitmap.close)bitmap.close();}
        }).catch(function(){resolve(file);});
        return;
      }
      var objectUrl=URL.createObjectURL(file),img=new Image();
      img.onload=function(){try{compress(img,img.naturalWidth||img.width,img.naturalHeight||img.height);}catch(e){resolve(file);}finally{URL.revokeObjectURL(objectUrl);}};
      img.onerror=function(){URL.revokeObjectURL(objectUrl);resolve(file);};
      img.src=objectUrl;
    });
  }

  function save(skipPhoto){
    if(!isAdmin()&&!isSeller()){alert('Нет доступа к созданию карточек.');return;}
    if(isSeller()&&editingId){alert('Продавцы не могут редактировать существующие карточки.');return;}
    var old=editingId?products[editingId]:null;
    if(old&&!canWriteOnline()){var editMessage='Редактирование существующей карточки требует подключения и проверки актуальных данных сервера.';var editBox=document.getElementById('stockSaveError');if(editBox)editBox.textContent=editMessage;else alert(editMessage);return;}
    if(!canUse()) {
      var syncDiagnostic=String(window.easyAppSyncFirebaseError||'').trim();
      var message='Карточка не сохранена: '+(syncDiagnostic
        ? syncDiagnostic
        : (!navigator.onLine
          ? 'нет подключения к интернету.'
          : 'Firebase ещё не завершил проверку актуальности данных.'));
      var diagnosticBox=document.getElementById('stockSaveError');
      if(diagnosticBox) diagnosticBox.textContent=message;
      alert(message);
      return;
    }
    var name=(document.getElementById('stockName').value||'').trim(); if(!name){alert('Введите название товара, бренд или модель.');return;}
    var old=editingId?products[editingId]:null, id=editingId||uid('sp');
    var record=Object.assign({},old||{},{id:id,org:old?old.org:org(),name:name,
      category:(document.getElementById('stockCategory').value||'').trim(),
      article:(document.getElementById('stockArticle').value||'').trim() || (old&&old.article) || ('ST-'+Date.now().toString(36).toUpperCase()),
      model:'',color:(document.getElementById('stockColor').value||'').trim(),
      size:isSeller()&&old?(old.size||''):(isAdmin()&&old?(old.size||''):(formSizes.length?formSizes[0]:'')),sizes:isSeller()&&old?(Array.isArray(old.sizes)?old.sizes.slice():(old.size?[old.size]:[])):(isAdmin()&&old?(Array.isArray(old.sizes)?old.sizes.slice():(old.size?[old.size]:[])):formSizes.slice()),
      status:old?old.status:'pending',createdAt:old?old.createdAt:Date.now(),
      createdById:old?old.createdById:String(user().id),
      createdByName:old?old.createdByName:(user().name||user().username||''),
      updatedAt:Date.now(),updatedById:String(user().id)});
    delete record.description;
    if(isAdmin()){
      var costInput=document.getElementById('stockPurchaseCost'),costRaw=costInput?String(costInput.value||'').trim():'';
      if(costRaw!==''&&(!Number.isFinite(Number(costRaw))||Number(costRaw)<0)){alert('Введите корректную закупочную стоимость — ноль или больше.');return;}
      record.purchaseCost=costRaw===''?null:Number(costRaw);
      var d=document.getElementById('stockDirection');if(d&&d.value)record.direction=d.value;
    }
    if(isAdmin()&&old&&old.status==='pending'&&record.direction)record.status='active';
    var removePhoto=document.getElementById('stockRemovePhoto');if(removePhoto&&removePhoto.checked){delete record.photoUrl;delete record.photoPath;delete record.photoPublicId;delete record.photoKey;delete record.photoStorage;}
    var camera=document.getElementById('stockPhotoCamera'),gallery=document.getElementById('stockPhotoGallery');
    var file=!skipPhoto&&((camera&&camera.files&&camera.files[0])||(gallery&&gallery.files&&gallery.files[0]));
    var offlinePhotoSkipped=!!(file&&!canWriteOnline());if(offlinePhotoSkipped)file=null;
    var saveButton=document.querySelector('#stockModal button.btn-primary'),errorBox=document.getElementById('stockSaveError');
    function showError(message,offerNoPhoto){
      if(saveButton){saveButton.disabled=false;saveButton.textContent='Сохранить';}
      if(errorBox){errorBox.textContent=message;if(offerNoPhoto){var fallback=document.createElement('button');fallback.type='button';fallback.className='btn btn-secondary';fallback.style.marginTop='7px';fallback.textContent='Сохранить карточку без фото';fallback.onclick=function(){fallback.remove();save(true);};errorBox.appendChild(document.createElement('br'));errorBox.appendChild(fallback);}}
      else alert(message);
    }
    if(file&&file.size>8*1024*1024){showError('Фото должно быть не больше 8 МБ.',false);return;}
    if(saveButton){saveButton.disabled=true;saveButton.textContent=file?'Загружаем фото…':'Сохраняем…';}
    var upload=Promise.resolve();
    if(file){
      upload=uploadStockPhotoToYandex(file,record,function(percent){
        if(saveButton)saveButton.textContent='Загружаем фото в Yandex Cloud… '+percent+'%';
      });
      if(saveButton)saveButton.textContent='Подготавливаем фото для Yandex Cloud…';
    }
    var initialStore='';if(!old&&isAdmin()&&formSizes.length){var initialStoreEl=document.getElementById('stockInitialStore');initialStore=initialStoreEl?String(initialStoreEl.value||''):'';if(!initialStore||stockLocationIds().indexOf(initialStore)<0){showError('Выберите магазин для начального остатка.');return;}}
    upload.then(function(){var patch={};patch[PRODUCTS_PATH+'/'+id]=record;if(isSeller()&&old){var sid=String(storeId()),before=qty(id,sid),after=formSizes.length,now=Date.now();patch[BALANCES_PATH+'/'+sid+'/'+id]={quantity:after,sizes:formSizes.slice(),updatedAt:now};if(after!==before){var mid=uid('sm');patch[MOVEMENTS_PATH+'/'+mid]={id:mid,org:org(),productId:id,productName:record.name,storeId:sid,type:after>before?'receipt':'adjustment',quantityDelta:after-before,before:before,after:after,note:'Изменение размеров при редактировании карточки',createdAt:now,createdById:String(user().id),createdByName:user().name||''};}}if(isAdmin()&&old){var editStoreEl=document.getElementById('stockEditStore'),adminSid=String(editStoreEl?editStoreEl.value:(selectedStoreId||'')),adminBefore=qty(id,adminSid),adminAfter=formSizes.length,adminNow=Date.now();if(!adminSid||stockLocationIds().indexOf(adminSid)<0)throw new Error('Выберите магазин для обновления остатков.');selectedStoreId=adminSid;patch[BALANCES_PATH+'/'+adminSid+'/'+id]={quantity:adminAfter,sizes:formSizes.slice(),updatedAt:adminNow};if(adminAfter!==adminBefore){var adminMid=uid('sm');patch[MOVEMENTS_PATH+'/'+adminMid]={id:adminMid,org:org(),productId:id,productName:record.name,storeId:adminSid,type:adminAfter>adminBefore?'receipt':'adjustment',quantityDelta:adminAfter-adminBefore,before:adminBefore,after:adminAfter,note:'Изменение размеров при редактировании карточки администратором',createdAt:adminNow,createdById:String(user().id),createdByName:user().name||''};}}if(!old&&formSizes.length&&(isSeller()||isAdmin())){var initialQty=formSizes.length,initialNow=Date.now(),initialMid=uid('sm'),sid=isSeller()?String(storeId()):initialStore;patch[BALANCES_PATH+'/'+sid+'/'+id]={quantity:initialQty,sizes:formSizes.slice(),updatedAt:initialNow};patch[MOVEMENTS_PATH+'/'+initialMid]={id:initialMid,org:org(),productId:id,productName:record.name,storeId:sid,type:'receipt',quantityDelta:initialQty,before:0,after:initialQty,note:isSeller()?'Новая карточка и начальные размеры от продавца':'Начальный остаток по выбранным размерам',createdAt:initialNow,createdById:String(user().id),createdByName:user().name||''};}if(canWriteOnline())return db.ref().update(patch);
      var initialBalance=null,movement=null;
      Object.keys(patch).forEach(function(path){var parts=path.split('/');if(parts[0]===BALANCES_PATH&&String(parts[2]||'')===String(id))initialBalance={storeId:String(parts[1]),balance:patch[path]};if(parts[0]===MOVEMENTS_PATH)movement=patch[path];});
      return enqueueStockOp({id:uid('stockop'),type:'product_create',org:record.org,product:record,initialBalance:initialBalance,movement:movement,createdAt:Date.now(),createdById:String(user().id)});}).then(function(){
      products[id]=record;stockLocalCacheScope=org();stockLocalCacheLoaded=true;saveStockCache();
      closeForm();addAuditSafe(old?'stock_product_edit':'stock_product_create',(old?'Изменена':'Создана')+' карточка склада: '+record.name);render();
      if(offlinePhotoSkipped)alert('Карточка сохранена на устройстве без фотографии. Фото можно добавить после восстановления интернета.');
    }).catch(function(e){
      console.error('Stock card/photo save failed:',e);
      var code=e&&e.code?' ('+e.code+')':'',detail=e&&e.message?e.message:String(e);
      showError((file?'Не удалось загрузить фотографию или сохранить карточку: ':'Не удалось сохранить карточку: ')+detail+code,file&&!skipPhoto);
    });
  }
  function review(id){
    if(!isAdmin() || !canWriteOnline())return;
    var p=products[id]; if(!p || p.status!=='pending')return;
    var d=prompt('Направление карточки: введите «Кроссы» или «Изи».','Кроссы'); if(!d)return;
    var direction=/^крос/i.test(d.trim())?'krossy':/^изи/i.test(d.trim())?'easy':'';
    if(!direction){alert('Введите «Кроссы» или «Изи».');return;}
    db.ref(PRODUCTS_PATH+'/'+id).update({direction:direction,status:'active',reviewedAt:Date.now(),reviewedById:String(user().id),updatedAt:Date.now()}).then(function(){addAuditSafe('stock_product_approve','Проверена и опубликована карточка: '+p.name+' ('+direction+')');});
  }
  function adjust(id,sid){
    if(!isAdmin()||!canUse())return;
    var p=products[id];if(!p)return;
    var stores=visibleStoreIds();if(!stores.length){alert('Сначала добавьте магазины.');return;}
    var menu=stores.map(function(k,n){return (n+1)+'. '+(STORES[k]||k)+' ['+k+']';}).join('\n');
    var chosen=prompt('Выберите магазин — введите его номер или ID:\n'+menu,sid||'1');
    if(chosen===null)return;
    var store=String(chosen).trim();
    if(/^\d+$/.test(store)&&Number(store)>=1&&Number(store)<=stores.length)store=stores[Number(store)-1];
    if(stores.indexOf(store)<0){alert('Магазин не найден.');return;}
    var current=balances[String(store)]&&balances[String(store)][String(id)]||{};
    var defaults=Array.isArray(current.sizes)?current.sizes:(p.sizes&&p.sizes.length?p.sizes:(p.size?[p.size]:[]));
    var raw=prompt('Размеры и остаток для магазина «'+(STORES[store]||store)+'». Введите размеры через запятую. Каждый размер — одна штука, повторения учитываются. Например: 36, 37, 38, 38, 39',defaults.join(', '));
    if(raw===null)return;
    var sizes=raw.split(',').map(function(x){return x.trim().toUpperCase();}).filter(Boolean);
    if(sizes.some(function(x){return !/^(2[5-9]|[3-4][0-9]|5[0-4]|XXS|XS|S|M|L|XL|2XL|3XL|4XL|5XL)$/.test(x);})){alert('Допустимы цифры 25–54 и буквенные размеры от XXS до 5XL.');return;}
    if(stockBalanceHasPending(store,id)){alert('По этому остатку уже есть несинхронизированные изменения. Дождитесь их отправки перед пересчётом.');return;}
    var currentUpdated=Number(current.updatedAt)||0,before=qty(id,store),after=sizes.length,now=Date.now(),mid=uid('sm');
    var movement={id:mid,org:org(),productId:id,productName:p.name,storeId:String(store),type:after>before?'receipt':'adjustment',quantityDelta:after-before,before:before,after:after,note:'Пересчёт остатка по размерам',createdAt:now,createdById:String(user().id),createdByName:user().name||''};
    enqueueStockOp({id:uid('stockop'),type:'balance_replace',org:org(),storeId:String(store),productId:String(id),expectedUpdatedAt:currentUpdated,expectedBefore:before,sizes:sizes,movement:movement,createdAt:now,createdById:String(user().id)})
      .then(function(){addAuditSafe('stock_sizes_adjustment','Размеры и остаток «'+p.name+'» в магазине «'+(STORES[store]||store)+'»: '+before+' → '+after);render();})
      .catch(function(e){alert('Не удалось сохранить размеры и остаток: '+e.message);});
  }
  function getStockSizeDelta(before,after){
    var available=Object.create(null),removed=[],added=[];
    (Array.isArray(before)?before:[]).forEach(function(value){var key=String(value);available[key]=(available[key]||0)+1;});
    (Array.isArray(after)?after:[]).forEach(function(value){var key=String(value);if(available[key])available[key]--;else added.push(key);});
    Object.keys(available).forEach(function(key){for(var i=0;i<available[key];i++)removed.push(key);});
    return {added:added,removed:removed};
  }
  function stockSizeReviewRequestId(productId,store){
    return 'size_review_'+encodeURIComponent(String(store)+'__'+String(productId)).replace(/\./g,'%2E');
  }
  function editSizes(id){
    if(!isSeller()||!canUse())return;
    var p=products[id];if(!p||!sellerCanSee(p)||p.status!=='active')return;
    var sid=String(storeId()),current=balances[sid]&&balances[sid][String(id)]||{};
    var existing=Array.isArray(current.sizes)?current.sizes.map(function(x){return String(x).toUpperCase();}):[];
    var pendingRequest=pendingSizeReviewRequest(id,sid);
    if(pendingRequest){
      alert('По этой карточке уже отправлено изменение размеров. Дождитесь проверки администратора, прежде чем создавать следующую заявку.');
      return;
    }
    var reviewKey=stockSizeReviewRequestId(id,sid),staleReview=sizeReviewRequests[reviewKey];
    if(staleReview&&String(staleReview.status||'')==='sync_conflict'){
      Object.keys(stockOfflineOps||{}).forEach(function(key){
        var oldOp=stockOfflineOps[key];
        if(oldOp&&oldOp.type==='size_review_request'&&oldOp.request&&String(oldOp.request.id)===reviewKey&&oldOp.state==='conflict')removeStockOp(oldOp.id);
      });
      delete sizeReviewRequests[reviewKey];saveSizeReviewRequestsLocal(org());
      alert('Предыдущую заявку не удалось отправить: остаток изменился или другая заявка уже ожидала проверки. Старый черновик удалён из очереди. Проверьте фактические размеры и создайте новое изменение.');
    }
    if(stockBalanceHasPending(sid,id)){
      alert('По этому остатку уже есть несинхронизированное изменение. Дождитесь его отправки и повторите.');
      return;
    }
    var proposed=existing.slice(),modal=document.getElementById('stockAddSizesModal');
    if(modal)modal.remove();
    var letters=['XXS','XS','S','M','L','XL','2XL','3XL','4XL','5XL'],sizeMode='numeric';
    var html='<div id="stockAddSizesModal" style="position:fixed;inset:0;background:rgba(20,10,16,.55);z-index:1000;display:flex;align-items:center;justify-content:center;padding:14px;"><div class="card" style="width:min(560px,100%);max-height:90vh;overflow:auto;">'
      +'<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;"><div><h3 style="margin:0 0 4px;">Редактировать размеры</h3><div style="font-size:13px;color:var(--text-light);">'+esc(p.name)+'</div></div><button class="btn btn-secondary" type="button" id="stockAddSizesClose">✕</button></div>'
      +'<div style="margin-top:14px;padding:10px;border-radius:9px;background:var(--bg-secondary,#f7f7f7);"><b style="font-size:13px;">Размеры после изменений</b><div id="stockEditSizesCurrent" style="display:flex;gap:7px;flex-wrap:wrap;margin-top:9px;"></div><div style="font-size:12px;color:var(--text-light);margin-top:7px;">Кнопка «− 1» убирает одну пару выбранного размера. Уменьшение остатка отправляется администратору на проверку и не меняет склад до подтверждения.</div></div>'
      +'<div class="form-group" style="margin-top:14px;"><label>Добавить новые размеры</label><div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 10px;"><button class="btn btn-secondary" type="button" data-add-size-mode="numeric">Цифры 25–54</button><button class="btn btn-secondary" type="button" data-add-size-mode="letters">Буквы</button></div><div id="stockAddSizeGrid" style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;"></div><div style="font-size:12px;color:var(--text-light);margin-top:8px;">Каждое нажатие добавляет одну пару. Повторные нажатия увеличивают количество выбранного размера.</div></div>'
      +'<div id="stockEditSizesSummary" style="font-weight:700;margin-top:12px;">Без изменений</div>'
      +'<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px;"><button class="btn btn-secondary" type="button" id="stockAddSizesCancel">Отмена</button><button class="btn btn-primary" type="button" id="stockAddSizesSave" disabled>Сохранить размеры</button></div></div></div>';
    document.body.insertAdjacentHTML('beforeend',html);
    var grid=document.getElementById('stockAddSizeGrid'),currentHost=document.getElementById('stockEditSizesCurrent'),
      summary=document.getElementById('stockEditSizesSummary'),saveButton=document.getElementById('stockAddSizesSave');
    function sortSizes(values){
      return values.slice().sort(function(a,b){
        var an=/^\d+$/.test(a),bn=/^\d+$/.test(b);
        if(an&&bn)return Number(a)-Number(b);
        if(an)return -1;if(bn)return 1;
        var ai=letters.indexOf(a),bi=letters.indexOf(b);
        if(ai>=0&&bi>=0)return ai-bi;
        if(ai>=0)return -1;if(bi>=0)return 1;
        return a.localeCompare(b,'ru');
      });
    }
    function sameSizes(a,b){
      var left=sortSizes(a),right=sortSizes(b);
      return left.length===right.length&&left.every(function(value,index){return value===right[index];});
    }
    function draw(){
      var delta=getStockSizeDelta(existing,proposed),counts=Object.create(null);
      proposed.forEach(function(value){counts[value]=(counts[value]||0)+1;});
      currentHost.innerHTML='';
      sortSizes(Object.keys(counts)).forEach(function(value){
        var chip=document.createElement('div');
        chip.style.cssText='display:flex;align-items:center;gap:7px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--card-bg,#fff);font-weight:600;';
        var label=document.createElement('span');label.textContent=value+' × '+counts[value];
        var remove=document.createElement('button');remove.type='button';remove.textContent='− 1';remove.setAttribute('aria-label','Убрать одну пару размера '+value);
        remove.style.cssText='border:0;border-radius:6px;padding:5px 7px;background:#fff0f0;color:#b42318;font-weight:700;cursor:pointer;';
        remove.addEventListener('click',function(){var index=proposed.lastIndexOf(value);if(index>=0)proposed.splice(index,1);draw();});
        chip.appendChild(label);chip.appendChild(remove);currentHost.appendChild(chip);
      });
      if(!proposed.length)currentHost.textContent='После изменения остаток будет нулевым.';
      grid.innerHTML='';
      var values=sizeMode==='numeric'?Array.from({length:30},function(_,i){return String(i+25);}):letters;
      values.forEach(function(value){
        var button=document.createElement('button'),currentCount=existing.filter(function(size){return size===value;}).length,
          proposedCount=proposed.filter(function(size){return size===value;}).length;
        button.type='button';
        button.innerHTML='<span>'+esc(value)+'</span>'+(currentCount?'<span style="display:block;font-size:10px;font-weight:500;color:var(--text-light);">есть: '+currentCount+'</span>':'')+(proposedCount!==currentCount?'<span style="display:block;font-size:10px;font-weight:700;color:var(--primary);">выбрано: '+proposedCount+'</span>':'');
        button.style.cssText='min-height:48px;padding:5px 3px;border:2px solid '+(proposedCount?'var(--primary)':'var(--border)')+';border-radius:9px;background:'+(currentCount?'var(--bg-secondary,#f7f7f7)':'var(--card-bg,#fff)')+';font-weight:600;cursor:pointer;';
        button.setAttribute('aria-label',value+(currentCount?': уже есть '+currentCount:'')+', выбрано '+proposedCount);
        button.addEventListener('click',function(){proposed.push(value);draw();});grid.appendChild(button);
      });
      document.querySelectorAll('[data-add-size-mode]').forEach(function(button){
        var active=button.getAttribute('data-add-size-mode')===sizeMode;
        button.style.opacity=active?'1':'.65';button.setAttribute('aria-pressed',active?'true':'false');
      });
      summary.textContent='Итого: '+proposed.length+' шт. · добавить: '+delta.added.length+' · убрать: '+delta.removed.length;
      saveButton.disabled=sameSizes(existing,proposed);
      saveButton.textContent='Отправить на проверку';
    }
    function close(){var element=document.getElementById('stockAddSizesModal');if(element)element.remove();}
    document.getElementById('stockAddSizesClose').addEventListener('click',close);
    document.getElementById('stockAddSizesCancel').addEventListener('click',close);
    document.querySelectorAll('[data-add-size-mode]').forEach(function(button){
      button.addEventListener('click',function(){sizeMode=button.getAttribute('data-add-size-mode');draw();});
    });
    saveButton.addEventListener('click',function(){
      var delta=getStockSizeDelta(existing,proposed);
      if(!delta.added.length&&!delta.removed.length){close();return;}
      if(stockBalanceHasPending(sid,id)){
        alert('По этому остатку уже есть несинхронизированное изменение. Дождитесь его отправки и повторите.');
        return;
      }
      saveButton.disabled=true;saveButton.textContent='Сохраняем…';
      var now=Date.now(),before=existing.length,after=proposed.length;
      if(delta.removed.length||delta.added.length){
        var requestId=stockSizeReviewRequestId(id,sid);
        var request={
          id:requestId,requestToken:uid('review'),org:org(),productId:String(id),productName:String(p.name||'Без названия'),
          storeId:sid,storeName:String(STORES[sid]||sid),requestedById:String(user().id),
          requestedByName:String(user().name||user().username||''),beforeSizes:existing.slice(),requestedSizes:proposed.slice(),
          removedSizes:delta.removed.slice(),addedSizes:delta.added.slice(),expectedUpdatedAt:Number(current.updatedAt)||0,
          beforeQuantity:before,requestedQuantity:after,createdAt:now,status:'pending'
        };
        enqueueStockOp({id:uid('stockop'),type:'size_review_request',org:org(),storeId:sid,productId:String(id),request:request,createdAt:now,createdById:String(user().id)})
          .then(function(){
            addAuditSafe('stock_sizes_review_requested','Продавец отправил размеры товара «'+p.name+'» в магазине «'+(STORES[sid]||sid)+'» на проверку администратору. Было: '+sizeLabel(existing)+'. Предлагается: '+sizeLabel(proposed)+'.');
            close();render();
          }).catch(function(error){
            saveButton.disabled=false;saveButton.textContent='Отправить на проверку';
            alert('Не удалось сохранить заявку на проверку размеров: '+String(error&&error.message||error));
          });
        return;
      }
      var movementId=uid('sm');
      var movement={id:movementId,org:org(),productId:String(id),productName:p.name,storeId:sid,type:'receipt',
        quantityDelta:delta.added.length,before:before,after:after,note:'Добавлены размеры в магазине',
        createdAt:now,createdById:String(user().id),createdByName:user().name||''};
      enqueueStockOp({id:uid('stockop'),type:'balance_append',org:org(),storeId:sid,productId:String(id),sizes:delta.added.slice(),movement:movement,createdAt:now,createdById:String(user().id)})
        .then(function(){
          addAuditSafe('stock_store_sizes_added','Добавлены размеры товара «'+p.name+'» в магазине «'+(STORES[sid]||sid)+'»: '+delta.added.join(', '));
          close();render();
        }).catch(function(error){
          saveButton.disabled=false;saveButton.textContent='Сохранить размеры';
          alert('Не удалось сохранить новые размеры: '+String(error&&error.message||error));
        });
    });
    draw();
  }
  function finishApprovedSizeReview(request,store,productId,balanceSnapshot){
    var saved=balanceSnapshot&&balanceSnapshot.val?balanceSnapshot.val()||{}:{};
    var product=products[String(productId)]||{};
    var before=Array.isArray(request.beforeSizes)?request.beforeSizes.length:Number(request.beforeQuantity)||0;
    var after=Array.isArray(saved.sizes)?saved.sizes.length:Number(saved.quantity)||0;
    var token=String(request.requestToken||request.id);
    var movementId='sm_review_'+token;
    var movement={id:movementId,org:org(),productId:String(productId),productName:String(request.productName||product.name||''),storeId:String(store),type:'adjustment',quantityDelta:after-before,before:before,after:after,note:'Изменение размеров после проверки администратора',createdAt:Number(request.reviewedAt)||Date.now(),createdById:String(request.requestedById||''),createdByName:String(request.requestedByName||''),reviewedById:String(request.reviewedById||user().id),reviewedByName:String(request.reviewedByName||user().name||user().username||''),reviewRequestId:String(request.id)};
    // Keep the approved request in the balance until its movement is recorded.
    // Re-running this function is safe because the movement ID is stable.
    return db.ref(MOVEMENTS_PATH+'/'+movementId).set(movement).then(function(){
      var balanceRef=db.ref(BALANCES_PATH+'/'+String(store)+'/'+String(productId));
      return balanceRef.transaction(function(currentValue){
        var current=stockObj(currentValue),last=current.lastSizeReview||{};
        if(String(last.requestToken||'')!==token||String(last.status||'')!=='approved')return;
        if(!current.pendingSizeReview||String(current.pendingSizeReview.requestToken||'')!==token)return current;
        var next=Object.assign({},current,{lastSizeReview:Object.assign({},last,{reviewMovementPending:false})});
        delete next.pendingSizeReview;
        return next;
      },undefined,false).then(function(cleanup){
        var finalBalance=cleanup&&cleanup.snapshot&&cleanup.snapshot.val?cleanup.snapshot.val()||{}:saved;
        balances[String(store)]=stockObj(balances[String(store)]);
        balances[String(store)][String(productId)]=finalBalance;
        movements[movementId]=movement;
        syncSizeReviewRequestsFromBalances();
        saveStockCache();saveSizeReviewRequestsLocal(org());
        addAuditSafe('stock_sizes_review_approved','Подтверждено изменение размеров товара «'+request.productName+'» в магазине «'+request.storeName+'»: '+before+' → '+after+'.');
        render();
        return true;
      });
    });
  }
  function reconcileSizeReviewRequestFromSnapshot(requestId,cachedRequest,store,productId,snapshot){
    var fresh=snapshot&&snapshot.val?snapshot.val()||{}:{};
    balances[String(store)]=stockObj(balances[String(store)]);
    balances[String(store)][String(productId)]=fresh;
    // The Firebase snapshot is authoritative. Drop the stale cached row first;
    // syncSizeReviewRequestsFromBalances will re-add any genuinely pending request.
    delete sizeReviewRequests[String(requestId)];
    syncSizeReviewRequestsFromBalances();
    saveStockCache();saveSizeReviewRequestsLocal(org());render();
    return fresh;
  }
  function stockReviewSizeChange(requestId,action){
    if(!isAdmin()){alert('Проверять изменения размеров может только администратор.');return;}
    if(!canWriteOnline()){alert('Для подтверждения изменения размеров подключитесь к Firebase и дождитесь проверки актуальных данных.');return;}
    loadSizeReviewRequestsLocal(org());
    var cachedRequest=sizeReviewRequests[String(requestId)];
    if(!cachedRequest||String(cachedRequest.org||org())!==String(org()))return;
    var store=String(cachedRequest.storeId),productId=String(cachedRequest.productId);
    if(!store||!productId)return;
    if(isStoreDeleted(store)||(typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset({storeId:store,createdAt:cachedRequest.createdAt,timestamp:cachedRequest.createdAt}))){
      alert('Магазин удалён или был сброшен после заявки. Изменение размеров не применяется; проверьте остатки вручную.');
      return;
    }
    var product=products[productId];
    if(!product||String(product.org)!==String(org())){alert('Карточка товара больше недоступна в этой организации.');return;}
    var balanceRef=db.ref(BALANCES_PATH+'/'+store+'/'+productId);
    balanceRef.once('value').then(function(snapshot){
      var current=snapshot&&snapshot.val?snapshot.val()||{}:{};
      var request=current.pendingSizeReview;
      if(!request||String(request.id)!==String(requestId)||String(request.org||org())!==String(org())){
        var last=current.lastSizeReview||{};
        if(String(last.requestToken||'')===String(cachedRequest.requestToken||'')&&String(last.status||'')==='approved'&&last.reviewMovementPending===true&&action==='approve'){
          return finishApprovedSizeReview(cachedRequest,store,productId,snapshot);
        }
        reconcileSizeReviewRequestFromSnapshot(requestId,cachedRequest,store,productId,snapshot);
        alert('Заявка уже обработана или больше не актуальна. Список обновлён по данным Firebase.');
        return false;
      }
      if(action==='reject'){
        if(['pending','needs_update'].indexOf(String(request.status||''))===-1)throw new Error('Эта заявка уже подтверждена или обработана.');
        if(!confirm('Отклонить изменение размеров товара «'+String(request.productName||product.name||'')+'» в магазине «'+String(request.storeName||STORES[store]||store)+'»? Остаток останется без изменений.'))return false;
        var rejectedAt=Date.now(),reviewer={id:String(user().id),name:String(user().name||user().username||'')};
        return balanceRef.transaction(function(value){
          var live=stockObj(value),pending=live.pendingSizeReview;
          if(!pending||String(pending.requestToken||'')!==String(request.requestToken||''))return;
          if(live.lastSizeReview&&String(live.lastSizeReview.requestToken||'')===String(request.requestToken||'')&&String(live.lastSizeReview.status||'')==='approved')return;
          var rejected=Object.assign({},pending,{status:'rejected',reviewedAt:rejectedAt,reviewedById:reviewer.id,reviewedByName:reviewer.name,reviewError:''});
          var next=Object.assign({},live,{lastSizeReview:rejected});
          delete next.pendingSizeReview;
          return next;
        },undefined,false).then(function(result){
          if(!result||!result.committed){
            reconcileSizeReviewRequestFromSnapshot(requestId,cachedRequest,store,productId,result&&result.snapshot);
            alert('Заявка изменилась на другом устройстве. Список обновлён по актуальным данным.');
            return false;
          }
          var saved=result.snapshot&&result.snapshot.val?result.snapshot.val()||{}:{};
          balances[store]=stockObj(balances[store]);balances[store][productId]=saved;
          syncSizeReviewRequestsFromBalances();saveStockCache();
          addAuditSafe('stock_sizes_review_rejected','Отклонено изменение размеров товара «'+request.productName+'» в магазине «'+request.storeName+'».');
          render();return true;
        });
      }
      if(action!=='approve')return false;
      if(String(request.status||'')==='needs_update')throw new Error('Заявка требует повторной сверки. Попросите продавца обновить размеры после проверки фактического остатка.');
      if(String(request.status||'')==='approved_pending_log')return finishApprovedSizeReview(request,store,productId,snapshot);
      if(String(request.status||'')!=='pending')throw new Error('Заявка уже обработана.');
      // Нажатие «Подтвердить изменение» уже является явным действием администратора.
      // Не показываем второе системное окно подтверждения.
      var reviewedAt=Date.now(),reviewerId=String(user().id),reviewerName=String(user().name||user().username||'');
      return balanceRef.transaction(function(value){
        var live=stockObj(value),pending=live.pendingSizeReview,token=String(request.requestToken||request.id);
        if(live.lastSizeReview&&String(live.lastSizeReview.requestToken||'')===token&&String(live.lastSizeReview.status||'')==='approved')return live;
        if(!pending||String(pending.requestToken||'')!==token||String(pending.status||'')!=='pending')return;
        var liveSizes=Array.isArray(live.sizes)?live.sizes.map(function(size){return String(size).toUpperCase();}):[];
        var beforeSizes=Array.isArray(request.beforeSizes)?request.beforeSizes.map(function(size){return String(size).toUpperCase();}):[];
        if(Number(live.updatedAt||0)!==Number(request.expectedUpdatedAt||0)||JSON.stringify(liveSizes)!==JSON.stringify(beforeSizes)){
          var stale=Object.assign({},pending,{status:'needs_update',reviewError:'Остаток изменился после отправки заявки (например, прошла продажа). Сверьте фактические размеры и попросите продавца отправить новое изменение.',reviewCheckedAt:reviewedAt,reviewedById:reviewerId});
          return Object.assign({},live,{pendingSizeReview:stale});
        }
        var wanted=Array.isArray(request.requestedSizes)?request.requestedSizes.map(function(size){return String(size).toUpperCase();}):[];
        if(wanted.some(function(size){return !/^(2[5-9]|[3-4][0-9]|5[0-4]|XXS|XS|S|M|L|XL|2XL|3XL|4XL|5XL)$/.test(size);}))return;
        var next=Object.assign({},live,{sizes:wanted,quantity:wanted.length,updatedAt:Math.max(Number(live.updatedAt)||0,reviewedAt)+1});
        var approved=Object.assign({},pending,{status:'approved_pending_log',reviewedAt:reviewedAt,reviewedById:reviewerId,reviewedByName:reviewerName,reviewError:'',reviewMovementPending:true});
        markStockApplied(next,'size_review_'+token,request.createdAt);
        next.pendingSizeReview=approved;
        next.lastSizeReview=Object.assign({},approved,{status:'approved',reviewMovementPending:true});
        return next;
      },undefined,false).then(function(result){
        if(!result||!result.committed){
          reconcileSizeReviewRequestFromSnapshot(requestId,cachedRequest,store,productId,result&&result.snapshot);
          alert('Заявка изменилась на другом устройстве. Список обновлён по актуальным данным.');
          return false;
        }
        var saved=result.snapshot&&result.snapshot.val?result.snapshot.val()||{}:{};
        var approvedRequest=saved.pendingSizeReview;
        if(approvedRequest&&String(approvedRequest.status||'')==='needs_update'){
          balances[store]=stockObj(balances[store]);balances[store][productId]=saved;
          syncSizeReviewRequestsFromBalances();saveStockCache();render();
          alert(String(approvedRequest.reviewError||'Остаток изменился. Заявка требует повторной сверки.'));
          return false;
        }
        if(saved.lastSizeReview&&String(saved.lastSizeReview.requestToken||'')===String(request.requestToken||'')&&String(saved.lastSizeReview.status||'')==='approved'){
          balances[store]=stockObj(balances[store]);balances[store][productId]=saved;
          syncSizeReviewRequestsFromBalances();saveStockCache();render();
          return finishApprovedSizeReview(saved.pendingSizeReview||request,store,productId,result.snapshot);
        }
        throw new Error('Firebase не подтвердил применение изменения размеров.');
      });
    }).catch(function(error){
      console.error('Не удалось обработать проверку размеров:',error);
      alert('Не удалось завершить обработку заявки: '+String(error&&error.message||error)+'. Проверьте статус заявки. Если отображается «Подтверждено · завершается запись в историю», остаток уже применён; нажмите «Завершить запись в истории», чтобы повторить запись журнала.');
      return false;
    });
  }
  function productDeletionLocationIds(scope){
    // Include archived/hidden stores too: visibleStoreIds() deliberately excludes them.
    var ids=Object.keys(window.STORES||{}).concat(Object.keys(window.STORE_ORGS||{}));
    ids=ids.filter(function(sid){
      var storeOrg=typeof getStoreOrg==='function'?String(getStoreOrg(sid)||'mine'):'mine';
      return storeOrg===String(scope);
    });
    ids.push('warehouse__'+String(scope));
    var seen=Object.create(null);
    return ids.map(String).filter(function(sid){
      if(!sid||seen[sid])return false;
      seen[sid]=true;return true;
    });
  }
  function deleteProduct(id){
    if(!isAdmin()||!canWriteOnline())return;
    id=String(id);var p=products[id],scope=org();
    if(!p||String(p.org||'mine')!==String(scope)){
      alert('Карточка не относится к выбранной организации. Обновите склад и повторите.');
      return;
    }
    var name=String(p.name||id);
    if(!confirm('Полностью удалить карточку «'+name+'» и её остатки во всех магазинах, включая скрытые и удалённые, и на складе хранения этой организации? История операций останется для учёта. Фотография во внешнем хранилище автоматически не удаляется.'))return;
    var locationIds=productDeletionLocationIds(scope);
    var productRef=db.ref(PRODUCTS_PATH+'/'+id);
    Promise.all([
      productRef.once('value'),
      Promise.all(locationIds.map(function(sid){
        return db.ref(BALANCES_PATH+'/'+sid+'/'+id).once('value').then(function(snapshot){
          return snapshot&&snapshot.exists&&snapshot.exists()?sid:'';
        });
      }))
    ]).then(function(results){
      var liveProduct=results[0]&&results[0].val?results[0].val():null;
      if(!liveProduct||String(liveProduct.org||'mine')!==String(scope)){
        throw new Error('Карточка уже удалена или принадлежит другой организации.');
      }
      var patch={};patch[PRODUCTS_PATH+'/'+id]=null;
      results[1].forEach(function(sid){if(sid)patch[BALANCES_PATH+'/'+sid+'/'+id]=null;});
      // Preserve the movement ledger; retain a stable product name for old entries.
      Object.keys(movements).forEach(function(mid){
        var m=movements[mid];
        if(m&&String(m.productId)===id&&String(m.org||'mine')===String(scope)&&!m.productName){
          patch[MOVEMENTS_PATH+'/'+mid+'/productName']=name;
        }
      });
      return db.ref().update(patch).then(function(){
        delete products[id];
        locationIds.forEach(function(sid){if(balances[sid])delete balances[sid][id];});
        saveStockCache();
        stockDataChanged('products');
        addAuditSafe('stock_product_delete','Удалена карточка склада «'+name+'» и остатки в '+locationIds.length+' локациях организации '+scope+'. История операций сохранена; внешняя фотография не удалялась.');
      });
    }).catch(function(e){
      alert('Не удалось полностью удалить карточку и её остатки: '+String(e&&e.message||e));
    });
  }
  function moveProduct(id,sourceId,moveOptions){
    if(!isAdmin()||!canWriteOnline())return;
    moveOptions=moveOptions||{};
    var p=products[String(id)];if(!p)return;
    var locations=stockLocationIds().map(String),source=String(sourceId);
    var targets=locations.filter(function(k){return k!==source;});
    if(moveOptions.storesOnly)targets=targets.filter(function(k){return visibleStoreIds().map(String).indexOf(k)!==-1;});
    var preferredTarget=String(moveOptions.targetId||'');
    if(moveOptions.storesOnly)targets=targets.filter(function(k){return visibleStoreIds().map(String).indexOf(k)!==-1;});
    if(!targets.length){alert('Нет другого магазина для перемещения.');return;}
    var sourceBalance=balances[source]&&balances[source][String(id)]||{};
    var sourceSizes=Array.isArray(sourceBalance.sizes)?sourceBalance.sizes.map(String):[];
    if(!sourceSizes.length){alert('В выбранном месте нет размеров для перемещения.');return;}
    var counts={};
    sourceSizes.forEach(function(size){counts[size]=(counts[size]||0)+1;});
    var sortedSizes=Object.keys(counts).sort(function(a,b){
      var an=/^\d+$/.test(a),bn=/^\d+$/.test(b);
      if(an&&bn)return Number(a)-Number(b);
      if(an)return -1;if(bn)return 1;
      var letters=['XXS','XS','S','M','L','XL','2XL','3XL','4XL','5XL'];
      return letters.indexOf(a.toUpperCase())-letters.indexOf(b.toUpperCase());
    });
    var modal=document.getElementById('stockMoveModal');if(modal)modal.remove();
    modal=document.createElement('div');modal.id='stockMoveModal';
    modal.style.cssText='position:fixed;inset:0;z-index:10080;background:rgba(20,20,25,.55);display:flex;align-items:center;justify-content:center;padding:14px;overflow-y:auto;';
    if(preferredTarget&&targets.indexOf(preferredTarget)===-1)preferredTarget='';
    var options=targets.map(function(k){return '<option value="'+esc(k)+'" '+(preferredTarget===k?'selected':'')+'>'+esc(stockLocationName(k))+'</option>';}).join('');
    var rows=sortedSizes.map(function(size){
      return '<label style="display:grid;grid-template-columns:minmax(0,1fr) 90px 72px;gap:8px;align-items:center;padding:9px 0;border-bottom:1px solid var(--border);"><span style="font-weight:600;">'+esc(size)+' <small style="font-weight:400;color:var(--text-light);">доступно '+counts[size]+'</small></span><input type="number" min="0" max="'+counts[size]+'" step="1" value="0" data-move-size="'+esc(size)+'" style="width:100%;min-width:0;padding:8px;border:1px solid var(--border);border-radius:8px;"><button type="button" class="btn btn-secondary" data-move-all-size="'+esc(size)+'" style="padding:6px;">Все</button></label>';
    }).join('');
    modal.innerHTML='<div role="dialog" aria-modal="true" aria-labelledby="stockMoveTitle" style="width:100%;max-width:480px;max-height:90vh;overflow:auto;background:var(--card,#fff);color:var(--text);border-radius:14px;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.25);">'
      +'<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;"><h3 id="stockMoveTitle" style="margin:0;">Перемещение товара</h3><button type="button" data-move-close="1" aria-label="Закрыть" style="border:0;background:transparent;font-size:24px;cursor:pointer;">×</button></div>'
      +'<p style="margin:8px 0 14px;font-weight:600;">'+esc(p.name||'Товар')+'</p>'
      +'<div style="font-size:13px;color:var(--text-light);margin-bottom:5px;">Откуда</div><div style="padding:10px;border:1px solid var(--border);border-radius:8px;margin-bottom:12px;">'+esc(stockLocationName(source))+'</div>'
      +'<label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;" for="stockMoveTarget">Куда переместить</label><select id="stockMoveTarget" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--card,#fff);color:var(--text);">'+options+'</select>'
      +'<div style="font-size:13px;font-weight:600;margin:16px 0 7px;">Количество</div>'
      +'<label style="display:flex;gap:8px;align-items:center;padding:10px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px;"><input type="radio" name="stockMoveMode" value="all" checked> <span>Переместить весь остаток — '+sourceSizes.length+' шт.</span></label>'
      +(moveOptions.forceAll?'':'<label style="display:flex;gap:8px;align-items:center;padding:10px;border:1px solid var(--border);border-radius:8px;"><input type="radio" name="stockMoveMode" value="partial"> <span>Выбрать размеры и количество</span></label><div id="stockMoveSizes" style="display:none;margin-top:8px;">'+rows+'</div>')
      +'<div id="stockMoveSummary" style="font-size:13px;color:var(--text-light);margin-top:12px;">Будет перемещено: '+sourceSizes.length+' шт.</div>'
      +'<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px;"><button type="button" class="btn btn-secondary" data-move-close="1">Отмена</button><button type="button" class="btn btn-primary" id="stockMoveConfirm">Переместить</button></div>'
      +'</div>';
    document.body.appendChild(modal);
    function close(){if(modal&&modal.parentNode)modal.parentNode.removeChild(modal);}
    function selectedSizes(){
      var mode=modal.querySelector('input[name="stockMoveMode"]:checked');
      if(!mode||mode.value==='all')return sourceSizes.slice();
      var wanted=[];
      modal.querySelectorAll('[data-move-size]').forEach(function(input){
        var n=Number(input.value),max=Number(input.max);
        if(!Number.isInteger(n)||n<0||n>max)throw new Error('Проверьте количество для размера '+input.getAttribute('data-move-size')+'.');
        for(var j=0;j<n;j++)wanted.push(String(input.getAttribute('data-move-size')));
      });
      return wanted;
    }
    function updateSummary(){
      try{
        var n=selectedSizes().length,summary=modal.querySelector('#stockMoveSummary');
        if(summary)summary.textContent='Будет перемещено: '+n+' шт.';
        var confirmButton=modal.querySelector('#stockMoveConfirm');
        if(confirmButton)confirmButton.disabled=n===0;
      }catch(e){
        var summaryError=modal.querySelector('#stockMoveSummary');
        if(summaryError)summaryError.textContent=e.message;
        var confirmError=modal.querySelector('#stockMoveConfirm');if(confirmError)confirmError.disabled=true;
      }
    }
    modal.querySelectorAll('[data-move-close]').forEach(function(b){b.addEventListener('click',close);});
    modal.querySelectorAll('input[name="stockMoveMode"]').forEach(function(r){
      r.addEventListener('change',function(){
        modal.querySelector('#stockMoveSizes').style.display=r.value==='partial'&&r.checked?'block':'none';
        updateSummary();
      });
    });
    modal.querySelectorAll('[data-move-size]').forEach(function(input){input.addEventListener('input',updateSummary);});
    modal.querySelectorAll('[data-move-all-size]').forEach(function(button){
      button.addEventListener('click',function(){
        var size=button.getAttribute('data-move-all-size'),input=modal.querySelector('[data-move-size="'+size.replace(/"/g,'\\"')+'"]');
        if(input){input.value=input.max;var partial=modal.querySelector('input[name="stockMoveMode"][value="partial"]');partial.checked=true;modal.querySelector('#stockMoveSizes').style.display='block';updateSummary();}
      });
    });
    modal.querySelector('#stockMoveConfirm').addEventListener('click',function(){
      var button=modal.querySelector('#stockMoveConfirm');
      try{
        var mode=modal.querySelector('input[name="stockMoveMode"]:checked');
        var moveAll=!mode||mode.value==='all';
        var moving=moveAll?[]:selectedSizes();
        var target=String(modal.querySelector('#stockMoveTarget').value||'');
        if(!targets.includes(target))throw new Error('Выберите корректное место назначения.');
        if(!moveAll&&!moving.length)throw new Error('Укажите количество для перемещения.');
        button.disabled=true;button.textContent='Перемещаем…';
        var transferError=null,transferTime=Date.now();
        // The UI listens to each location separately. Prime the parent cache before
        // transacting on the whole balances tree, otherwise RTDB may invoke the
        // transaction updater with null even though individual locations are loaded.
        db.ref(BALANCES_PATH).once('value').then(function(initialSnapshot){
          var initialBalances=initialSnapshot&&initialSnapshot.val?initialSnapshot.val():null;
          if(!initialBalances||!initialBalances[source]||!initialBalances[source][String(id)]){
            throw new Error('Не удалось загрузить остаток выбранного магазина из Firebase. Обновите страницу и повторите перемещение.');
          }
          // Firebase may call the updater once with an empty local cache even
          // after the preceding once('value') has fetched the parent node. Seed only
          // that first local attempt from the fetched snapshot. RTDB's transaction
          // hash check will reject a stale seed and rerun the updater with server data.
          var transactionFirstAttempt=true;
          var transactionPromise=db.ref(BALANCES_PATH).transaction(function(allBalances){
            transferError=null;
            var isFirstAttempt=transactionFirstAttempt;
            transactionFirstAttempt=false;
            if(isFirstAttempt&&(!allBalances||!allBalances[source]||!allBalances[source][String(id)])){
              allBalances=initialBalances;
            }
            if(!allBalances||!allBalances[source]||!allBalances[source][String(id)]){
              transferError='В транзакции Firebase отсутствует выбранный магазин или карточка товара. Обновите страницу; если ошибка повторится, проверьте структуру stock_balances_data.';
              return;
            }
            var liveSource=allBalances[source][String(id)]||{};
            var liveSourceSizes=Array.isArray(liveSource.sizes)?liveSource.sizes.map(String):[];
            // "Весь остаток" определяется внутри транзакции, а не по снимку при открытии окна.
            var movingNow=moveAll?liveSourceSizes.slice():moving.slice();
            if(!movingNow.length){
              transferError='В Firebase у выбранного магазина нет списка размеров (sizes), хотя карточка показывает остаток. Обновите страницу; если ошибка повторится, нужна проверка структуры данных и правил доступа.';
              return;
            }
            var liveRemaining=liveSourceSizes.slice();
            for(var moveIndex=0;moveIndex<movingNow.length;moveIndex++){
              var liveIndex=liveRemaining.indexOf(movingNow[moveIndex]);
              if(liveIndex<0){
                transferError='Выбранного количества уже нет в остатке. Обновите карточку и повторите перемещение.';
                return;
              }
              liveRemaining.splice(liveIndex,1);
            }
            var liveTarget=allBalances[target]&&allBalances[target][String(id)]||{};
            var liveTargetSizes=Array.isArray(liveTarget.sizes)?liveTarget.sizes.map(String):[];
            var nextBalances=Object.assign({},allBalances);
            nextBalances[source]=Object.assign({},allBalances[source]||{});
            nextBalances[target]=Object.assign({},allBalances[target]||{});
            nextBalances[source][String(id)]=Object.assign({},liveSource,{quantity:liveRemaining.length,sizes:liveRemaining,updatedAt:transferTime});
            var nextTargetSizes=liveTargetSizes.concat(movingNow);
            nextBalances[target][String(id)]=Object.assign({},liveTarget,{quantity:nextTargetSizes.length,sizes:nextTargetSizes,updatedAt:transferTime});
            return nextBalances;
          },undefined,false);
          return transactionPromise.then(function(result){
            if(!result.committed)throw new Error(transferError||'Перемещение не выполнено. Остатки не изменены.');
            close();render();alert('Перемещение выполнено. Остатки в обоих местах обновлены.');
          });
        }).catch(function(error){
          button.disabled=false;button.textContent='Переместить';
          alert('Не удалось переместить товар: '+(error&&error.message||error));
        });
      }catch(error){alert(error&&error.message||String(error));}
    });
    modal.addEventListener('click',function(event){if(event.target===modal)close();});
  }
  function activeStockLocations(productId){
    // Include retail stores and the organization's warehouse, even if the quantity field is stale
    // but the size list still contains physical units.
    return stockLocationIds().filter(function(location){return stockBalanceUnits(productId,location)>0;}).map(String);
  }
  function mergeEligibility(mainId,sourceId,mainOrigin,sourceOrigin){
    var main=products[String(mainId)],source=products[String(sourceId)];
    if(!main||!source)return {ok:false,reason:'Карточка не найдена.'};
    if(String(mainId)===String(sourceId))return {ok:false,reason:'Нельзя объединить карточку саму с собой.'};
    if(main.status!=='active'||source.status!=='active'||main.mergedInto||source.mergedInto)return {ok:false,reason:'Можно объединять только активные карточки.'};
    if(main.org!==source.org || (main.direction&&source.direction&&main.direction!==source.direction))return {ok:false,reason:'Карточки должны относиться к одной организации и направлению.'};
    var locations=stockLocationIds().map(String);
    mainOrigin=String(mainOrigin||'');sourceOrigin=String(sourceOrigin||'');
    var allLocations=mainOrigin==='all'&&sourceOrigin==='all';
    if(!allLocations){
      if(!mainOrigin||!sourceOrigin||mainOrigin==='all'||sourceOrigin==='all'||locations.indexOf(mainOrigin)===-1||locations.indexOf(sourceOrigin)===-1)return {ok:false,reason:'Выберите для каждой карточки отдельный магазин или склад хранения.'};
      if(mainOrigin===sourceOrigin)return {ok:false,reason:'Нельзя объединять две карточки из одного магазина или склада. Выберите другую локацию.'};
      if(stockBalanceUnits(mainId,mainOrigin)<=0)return {ok:false,reason:'У первой карточки нет остатка в выбранной локации: '+stockLocationName(mainOrigin)+'.'};
      if(stockBalanceUnits(sourceId,sourceOrigin)<=0)return {ok:false,reason:'У второй карточки нет остатка в выбранной локации: '+stockLocationName(sourceOrigin)+'.'};
    }
    var mainLocations=activeStockLocations(mainId),sourceLocations=activeStockLocations(sourceId);
    return {ok:true,mainLocations:mainLocations,sourceLocations:sourceLocations,mainOrigin:mainOrigin,sourceOrigin:sourceOrigin,allLocations:allLocations};
  }
  function mergeCompareCardHtml(product,role,locations){
    var total=locations.reduce(function(sum,location){return sum+stockBalanceUnits(product.id,location);},0);
    var direction=product.direction==='krossy'?'Кроссы':product.direction==='easy'?'Изи':'Не назначено';
    var html='<div style="min-width:0;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--card,#fff);">';
    html+='<div style="font-size:11px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px;">'+esc(role)+'</div>';
    html+='<div style="display:flex;gap:9px;align-items:flex-start;min-width:0;">';
    if(product.photoUrl)html+='<img src="'+esc(cardPhotoUrl(product.photoUrl))+'" alt="" loading="lazy" style="width:64px;height:64px;object-fit:cover;border-radius:9px;flex:0 0 64px;">';
    html+='<div style="min-width:0;"><div style="font-size:15px;font-weight:700;overflow-wrap:anywhere;">'+esc(product.name||'Без названия')+'</div>';
    html+='<div style="font-size:12px;color:var(--text-light);margin-top:4px;overflow-wrap:anywhere;">'+esc([product.article,product.category,product.color].filter(Boolean).join(' · ')||'Без дополнительных данных')+'</div>';
    html+='<div style="font-size:12px;color:var(--text-light);margin-top:4px;">'+esc(direction)+'</div></div></div>';
    html+='<div style="margin-top:10px;padding:9px;border-radius:8px;background:var(--bg,#f7f7f8);"><div style="font-size:11px;color:var(--text-light);">Всего по всем локациям</div><div style="font-size:20px;font-weight:800;">'+total+' шт.</div></div>';
    html+='<div style="font-size:12px;font-weight:700;margin:11px 0 6px;">Остатки по магазинам и складу</div>';
    html+='<div style="display:grid;gap:6px;">';
    locations.forEach(function(location){
      var balance=balances[location]&&balances[location][String(product.id)]||{};
      var sizes=Array.isArray(balance.sizes)?balance.sizes.map(String):[];
      var quantity=stockBalanceUnits(product.id,location);
      html+='<div style="padding:7px 8px;border:1px solid var(--border);border-radius:8px;min-width:0;">';
      html+='<div style="display:flex;justify-content:space-between;gap:6px;align-items:baseline;"><span style="font-size:12px;font-weight:600;overflow-wrap:anywhere;">'+esc(stockLocationName(location))+'</span><b style="font-size:12px;white-space:nowrap;">'+quantity+' шт.</b></div>';
      html+='<div style="font-size:11px;color:var(--text-light);margin-top:3px;overflow-wrap:anywhere;">Размеры: '+(quantity>0?(sizes.length?esc(sizeLabel(sizes)):'не указаны'):'нет остатка')+'</div></div>';
    });
    html+='</div></div>';
    return html;
  }

  function merge(mainId,sourceId,mainOrigin,sourceOrigin){
    if(!isAdmin()||!canWriteOnline())return;
    mainId=String(mainId||'');sourceId=String(sourceId||'');
    var eligibility=mergeEligibility(mainId,sourceId,mainOrigin,sourceOrigin);
    if(!eligibility.ok){alert(eligibility.reason);return;}
    var main=products[mainId],source=products[sourceId];
    var locations=stockLocationIds().map(String);
    var oldModal=document.getElementById('stockMergeConfirmModal');if(oldModal)oldModal.remove();
    var modal=document.createElement('div');modal.id='stockMergeConfirmModal';
    modal.style.cssText='position:fixed;inset:0;z-index:10060;background:rgba(20,10,16,.62);display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;';
    modal.innerHTML='<div style="width:min(980px,100%);max-height:94vh;overflow:auto;background:var(--card,#fff);color:var(--text);border-radius:16px;padding:16px;box-shadow:0 20px 70px rgba(0,0,0,.28);">'
      +'<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">'
      +'<div><h3 style="margin:0;font-size:19px;">Сравнение карточек перед объединением</h3>'
      +'<p style="font-size:13px;color:var(--text-light);margin:6px 0 0;">Проверьте названия, характеристики, размеры и остатки в каждой локации.</p></div>'
      +'<button type="button" data-merge-close aria-label="Закрыть" style="border:0;background:transparent;color:var(--text);font-size:25px;line-height:1;cursor:pointer;padding:0 4px;">×</button></div>'
      +'<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px;">'
      +mergeCompareCardHtml(main,'Главная карточка · останется',locations)
      +mergeCompareCardHtml(source,'Объединяемая карточка · будет закрыта',locations)
      +'</div>'
      +'<div style="margin-top:12px;padding:11px;border:1px solid var(--border);border-radius:9px;font-size:13px;">'
      +'<b>Что произойдёт:</b> остатки и размеры второй карточки будут перенесены в первую '
      +(eligibility.allLocations?'во всех магазинах и на складе хранения.':'в локациях: <b>'+esc(eligibility.sourceLocations.map(function(location){return stockLocationName(location);}).join(', '))+'</b>.')+' '
      +(eligibility.allLocations?'Главная карточка останется основной, а вторая карточка будет объединена с ней.':'Первая карточка из «'+esc(stockLocationName(mainOrigin))+'» останется основной. Вторая карточка из «'+esc(stockLocationName(sourceOrigin))+'» будет объединена с ней.')+'</div>'
      +'<div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:14px;">'
      +'<button type="button" class="btn btn-secondary" data-merge-close>Отмена</button>'
      +'<button type="button" class="btn btn-warning" data-merge-confirm>Подтвердить объединение</button>'
      +'</div></div>';
    document.body.appendChild(modal);

    var closed=false;
    function closeModal(){
      if(closed)return;
      closed=true;
      modal.remove();
      document.removeEventListener('keydown',onKeydown);
    }
    function onKeydown(event){if(event.key==='Escape')closeModal();}
    modal.querySelectorAll('[data-merge-close]').forEach(function(button){button.addEventListener('click',closeModal);});
    modal.addEventListener('click',function(event){if(event.target===modal)closeModal();});
    document.addEventListener('keydown',onKeydown);

    var confirmButton=modal.querySelector('[data-merge-confirm]');
    confirmButton.addEventListener('click',function(){
      if(!isAdmin()||!canWriteOnline()){closeModal();alert('Нет проверки актуальной общей базы. Объединение не выполнено.');return;}
      var currentEligibility=mergeEligibility(mainId,sourceId,mainOrigin,sourceOrigin);
      if(!currentEligibility.ok){closeModal();alert('Остатки изменились. Проверьте карточки ещё раз: '+currentEligibility.reason);render();return;}
      var currentMain=products[mainId],currentSource=products[sourceId];
      if(!currentMain||!currentSource){closeModal();alert('Одна из карточек больше недоступна. Объединение не выполнено.');render();return;}
      confirmButton.disabled=true;
      confirmButton.textContent='Объединяем...';
      var sourceLocationNames=currentEligibility.sourceLocations.map(function(location){return stockLocationName(location);}).join(', ');
      var patch={},now=Date.now();
      currentEligibility.sourceLocations.forEach(function(location){
        var sourceBalance=balances[location]&&balances[location][sourceId]||{};
        var mainBalance=balances[location]&&balances[location][mainId]||{};
        var sourceSizes=Array.isArray(sourceBalance.sizes)?sourceBalance.sizes.map(String):[];
        var mainSizes=Array.isArray(mainBalance.sizes)?mainBalance.sizes.map(String):[];
        var sourceQuantity=Math.max(Number(sourceBalance.quantity||0),sourceSizes.length);
        if(sourceQuantity<=0)return;
        var mainQuantity=Math.max(Number(mainBalance.quantity||0),mainSizes.length);
        var combinedBalance=Object.assign({},sourceBalance,mainBalance,{
          quantity:mainQuantity+sourceQuantity,
          updatedAt:now
        });
        if(Array.isArray(sourceBalance.sizes)||Array.isArray(mainBalance.sizes)){
          combinedBalance.sizes=mainSizes.concat(sourceSizes);
        }
        patch[BALANCES_PATH+'/'+location+'/'+mainId]=combinedBalance;
        patch[BALANCES_PATH+'/'+location+'/'+sourceId]=null;
      });
      // Remove any zero-only balance records from the source in stores and in the warehouse.
      stockLocationIds().forEach(function(location){
        if(currentEligibility.sourceLocations.indexOf(String(location))===-1 && balances[String(location)] && balances[String(location)][sourceId]){
          patch[BALANCES_PATH+'/'+location+'/'+sourceId]=null;
        }
      });
      var movementId=uid('sm');
      patch[MOVEMENTS_PATH+'/'+movementId]={id:movementId,org:org(),productId:mainId,mergedProductId:sourceId,type:'merge',createdAt:now,createdById:String(user().id),createdByName:String(user().name||''),note:'Объединение «'+currentSource.name+'» в главную карточку «'+currentMain.name+'». Локации: '+sourceLocationNames};
      patch[PRODUCTS_PATH+'/'+sourceId+'/status']='merged';
      patch[PRODUCTS_PATH+'/'+sourceId+'/mergedInto']=mainId;
      patch[PRODUCTS_PATH+'/'+sourceId+'/mergedAt']=now;
      patch[PRODUCTS_PATH+'/'+sourceId+'/mergedById']=String(user().id);
      patch[PRODUCTS_PATH+'/'+sourceId+'/mergedByName']=String(user().name||'');
      patch[PRODUCTS_PATH+'/'+mainId+'/updatedAt']=now;
      db.ref().update(patch).then(function(){
        closeModal();
        mergeSelectingId='';
        mergeSelectingStoreId='';
        addAuditSafe('stock_product_merge','Объединена карточка «'+currentSource.name+'» в главную карточку «'+currentMain.name+'». Перенесены локации: '+sourceLocationNames);
        render();
      }).catch(function(error){
        confirmButton.disabled=false;
        confirmButton.textContent='Подтвердить объединение';
        alert('Не удалось объединить карточки: '+(error&&error.message||error));
      });
    });
  }
  function renameProduct(id){
    if(!isSeller()||!canWriteOnline())return;
    var p=products[String(id)];
    if(!p||!sellerCanSee(p)||p.status!=='active')return;
    var next=window.prompt('Новое наименование товара:',String(p.name||''));
    if(next===null)return;
    next=next.trim();
    if(!next){alert('Наименование не может быть пустым.');return;}
    if(next.length>180){alert('Наименование должно быть не длиннее 180 символов.');return;}
    if(next===String(p.name||''))return;
    var patch={};patch[PRODUCTS_PATH+'/'+id+'/name']=next;patch[PRODUCTS_PATH+'/'+id+'/updatedAt']=Date.now();patch[PRODUCTS_PATH+'/'+id+'/updatedById']=String(user().id);
    db.ref().update(patch).then(function(){p.name=next;p.updatedAt=Date.now();addAuditSafe('stock_product_rename','Продавец изменил наименование товара: '+next);render();}).catch(function(e){alert('Не удалось изменить наименование: '+(e&&e.message||e));});
  }
  function showProductPhotoPreview(id,trigger){
    var p=products[String(id)];
    if(!p||!p.photoUrl)return;
    var existing=document.getElementById('stockPhotoPreviewOverlay');
    if(existing&&typeof existing._stockClose==='function')existing._stockClose();
    else if(existing)existing.remove();

    var previousOverflow=document.body.style.overflow;
    var overlay=document.createElement('div');
    overlay.id='stockPhotoPreviewOverlay';
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');
    overlay.setAttribute('aria-label','Увеличенная фотография товара');
    overlay.style.cssText='position:fixed;inset:0;z-index:12000;box-sizing:border-box;padding:16px;background:rgba(0,0,0,.9);display:flex;align-items:center;justify-content:center;';

    var panel=document.createElement('div');
    panel.style.cssText='width:min(1100px,100%);max-height:100%;display:flex;flex-direction:column;gap:12px;color:#fff;';

    var header=document.createElement('div');
    header.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;';
    var title=document.createElement('div');
    title.textContent=String(p.name||'Фото товара');
    title.style.cssText='font-size:18px;font-weight:650;line-height:1.35;overflow-wrap:anywhere;';
    var closeButton=document.createElement('button');
    closeButton.type='button';
    closeButton.setAttribute('aria-label','Закрыть увеличенное фото');
    closeButton.title='Закрыть';
    closeButton.textContent='×';
    closeButton.style.cssText='flex:0 0 42px;width:42px;height:42px;border:1px solid rgba(255,255,255,.35);border-radius:50%;background:rgba(255,255,255,.12);color:#fff;font-size:30px;line-height:1;cursor:pointer;';
    header.appendChild(title);
    header.appendChild(closeButton);

    var stage=document.createElement('div');
    stage.style.cssText='min-height:0;flex:1;display:flex;align-items:center;justify-content:center;overflow:auto;';
    var image=document.createElement('img');
    image.src=cardPhotoUrl(p.photoUrl);
    image.alt=String(p.name||'Фотография товара');
    image.draggable=false;
    image.style.cssText='display:block;max-width:100%;max-height:80vh;object-fit:contain;border-radius:10px;box-shadow:0 8px 36px rgba(0,0,0,.35);';
    stage.appendChild(image);

    var hint=document.createElement('div');
    hint.textContent='Нажмите вне изображения или Esc, чтобы закрыть';
    hint.style.cssText='text-align:center;font-size:12px;color:rgba(255,255,255,.72);';

    panel.appendChild(header);
    panel.appendChild(stage);
    panel.appendChild(hint);
    overlay.appendChild(panel);

    function closePreview(){
      document.removeEventListener('keydown',onKeyDown);
      if(overlay.parentNode)overlay.parentNode.removeChild(overlay);
      document.body.style.overflow=previousOverflow;
      if(trigger&&trigger.isConnected)trigger.focus();
    }
    function onKeyDown(event){
      if(event.key==='Escape'){event.preventDefault();closePreview();}
      else if(event.key==='Tab'){event.preventDefault();closeButton.focus();}
    }
    overlay._stockClose=closePreview;
    closeButton.addEventListener('click',closePreview);
    overlay.addEventListener('click',function(event){if(event.target===overlay)closePreview();});
    document.addEventListener('keydown',onKeyDown);
    document.body.style.overflow='hidden';
    document.body.appendChild(overlay);
    closeButton.focus();
  }

  function chooseProductPhoto(id){
    if(!isSeller()||!canWriteOnline())return;
    var p=products[String(id)];
    if(!p||!sellerCanSee(p)||p.status!=='active')return;
    var input=document.createElement('input');input.type='file';input.accept='image/*';input.capture='environment';input.style.display='none';
    document.body.appendChild(input);
    input.addEventListener('change',function(){
      var file=input.files&&input.files[0];input.remove();if(!file)return;
      if(!/^image\\//i.test(file.type)){alert('Выберите файл изображения.');return;}
      if(file.size>8*1024*1024){alert('Фото должно быть не больше 8 МБ.');return;}
      setStatus('Подготавливаем фотографию для Yandex Object Storage…');
      uploadStockPhotoToYandex(file,p,function(percent){setStatus('Загружаем фото в Yandex Cloud… '+percent+'%');}).then(function(result){
        var patch={};
        patch[PRODUCTS_PATH+'/'+id+'/photoUrl']=result.url;
        patch[PRODUCTS_PATH+'/'+id+'/photoKey']=result.key;
        patch[PRODUCTS_PATH+'/'+id+'/photoStorage']='yandex';
        patch[PRODUCTS_PATH+'/'+id+'/photoPublicId']=null;
        patch[PRODUCTS_PATH+'/'+id+'/updatedAt']=Date.now();
        patch[PRODUCTS_PATH+'/'+id+'/updatedById']=String(user().id);
        db.ref().update(patch).then(function(){
          p.photoUrl=result.url;p.photoKey=result.key;p.photoStorage='yandex';delete p.photoPublicId;p.updatedAt=Date.now();
          addAuditSafe('stock_product_photo','Продавец обновил фото товара: '+(p.name||id));
          setStatus('Фотография сохранена в Yandex Object Storage.');render();
        }).catch(function(e){setStatus('');alert('Фото уже загружено в Yandex Object Storage, но не удалось сохранить карточку: '+(e&&e.message||e));});
      }).catch(function(error){setStatus('');console.error('Yandex photo upload failed:',error);alert(error&&error.message||'Не удалось загрузить фотографию в Yandex Object Storage.');});
    },{once:true});
    input.click();
  }
  function setSearch(v){
    var input=document.getElementById('stockSearch'),start=null,end=null;
    if(input){try{start=input.selectionStart;end=input.selectionEnd;}catch(e){}}
    searchText=v||'';render();
    var next=document.getElementById('stockSearch');
    if(next){next.focus();try{if(start!==null)next.setSelectionRange(start,end);}catch(e){}}
  }
  function setFilter(v){activeFilter=v||'all';render();}
  function getSaleOptions(sid){
    sid=String(sid||'');if(!canUse()||!sid||visibleStoreIds().map(String).indexOf(sid)===-1||(isSeller()&&sid!==storeId()))return [];
    var direction=storeDirection(sid);
    return allProducts().filter(function(p){if(p.status!=='active'||p.org!==org())return false;if(isSeller()&&!sellerCanSee(p))return false;if(isAdmin()&&direction&&direction!=='mixed'&&p.direction!==direction)return false;var b=balances[sid]&&balances[sid][String(p.id)]||{},sizes=Array.isArray(b.sizes)?b.sizes.map(function(x){return String(x).toUpperCase();}):[];return sizes.length>0;}).map(function(p){var b=balances[sid][String(p.id)]||{},sizes=Array.isArray(b.sizes)?b.sizes.map(function(x){return String(x).toUpperCase();}):[],counts={};sizes.forEach(function(x){counts[x]=(counts[x]||0)+1;});return {id:String(p.id),name:String(p.name||''),category:String(p.category||''),article:String(p.article||''),brand:String(p.brand||''),model:String(p.model||''),color:String(p.color||''),photoUrl:String(p.photoUrl||''),purchaseCost:p.purchaseCost==null?null:Number(p.purchaseCost),sizes:counts,quantity:sizes.length};}).sort(function(a,b){return a.name.localeCompare(b.name,'ru');});
  }
  function getPendingStockSaleReservationCount(storeId,productId,size){
    var targetSize=String(size||'').trim().toUpperCase();
    if(!targetSize)return 0;
    return Object.keys(stockOfflineOps||{}).reduce(function(total,id){
      var op=stockOfflineOps[id];
      if(!op||op.type!=='stock_sale'||String(op.org)!==String(org()))return total;
      if(String(op.storeId||'')!==String(storeId||'')||String(op.productId||'')!==String(productId||'')||String(op.size||'').toUpperCase()!==targetSize)return total;
      // Even a conflicted sale keeps its size reserved locally until an admin resolves it.
      // This prevents a second cashier from accidentally recording the same stale-cache size.
      return total+Math.max(1,Number(op.quantity)||1);
    },0);
  }
  function getPendingStockSaleSyncConflictCount(){
    return Object.keys(stockOfflineOps||{}).reduce(function(total,id){
      var op=stockOfflineOps[id];
      if(op&&op.type==='stock_sale'&&op.state==='conflict'&&String(op.org)===String(org())&&String(op.createdById||'')===String(user()&&user().id||''))return total+1;
      return total;
    },0);
  }
  function queueStockSaleFromStock(sale){
    if(!sale||!sale.id||!sale.stockProductId||!sale.stockSize)return Promise.reject(new Error('Не заполнены данные складской продажи.'));
    return restoreStockOps().then(function(){
      if(!canUse()||!stockCacheReady()||!loaded.products||!loaded.balances||!loaded.directions)throw new Error('Для продажи со склада нужна ранее загруженная локальная копия каталога и остатков. Подключитесь к интернету для первой загрузки.');
      var sid=String(sale.stockStoreId||sale.storeId),pid=String(sale.stockProductId),size=String(sale.stockSize).trim().toUpperCase(),saleId=String(sale.id),quantity=Number(sale.stockQuantity||1);
      if(!sid||sid!==String(sale.storeId)||visibleStoreIds().map(String).indexOf(sid)===-1||(isSeller()&&sid!==storeId()))throw new Error('Нет доступа к остаткам выбранного магазина.');
      if(!Number.isInteger(quantity)||quantity<1)throw new Error('Количество должно быть целым числом больше нуля.');
      var product=products[pid],balance=balances[sid]&&balances[sid][pid]||{};
      if(!product||product.status!=='active'||String(product.org)!==String(org()))throw new Error('Карточка товара больше недоступна для продажи.');
      var direction=storeDirection(sid);
      if(direction&&direction!=='mixed'&&product.direction!==direction)throw new Error('Товар не относится к направлению выбранного магазина.');
      var sizes=Array.isArray(balance.sizes)?balance.sizes.map(function(item){return String(item).toUpperCase();}):[];
      var queued=getPendingStockSaleReservationCount(sid,pid,size);
      var alreadyExists=stockOfflineOps['stock_sale_'+saleId];
      if(alreadyExists)return {queued:true,sale:Object.assign({},alreadyExists.sale||sale,{_pendingSync:true})};
      var available=sizes.filter(function(item){return item===size;}).length-queued;
      if(available<quantity)throw new Error('В локальной копии склада недостаточно доступного количества этого размера. Обновите склад при подключении к интернету и повторите продажу.');
      var unitCost=product.purchaseCost==null||product.purchaseCost===''?null:Number(product.purchaseCost);
      var persisted=Object.assign({},sale,{
        stockProductName:String(product.name||sale.stockProductName||''),
        stockPurchaseCost:isFinite(unitCost)&&unitCost>=0?unitCost:null,
        stockOrg:String(product.org||''),stockQuantity:quantity,stockStoreId:sid,
        stockMovementId:'stock_sale_'+saleId,stockSize:size,stockManualSize:false,_pendingSync:true
      });
      var op={id:'stock_sale_'+saleId,type:'stock_sale',sale:persisted,storeId:sid,productId:pid,size:size,quantity:quantity,org:String(product.org||org()),createdById:String(user().id),createdAt:Number(sale.createdAt)||Date.now(),state:'pending'};
      return persistStockOp(op).then(function(saved){
        if(!saved)throw new Error('Не удалось надёжно записать продажу и резерв размера на устройстве. Проверьте свободное место и повторите.');
        saveStockCache();render();
        if(canWriteOnline())flushStockOps();
        return {queued:true,sale:persisted};
      });
    });
  }
  function completeSaleFromStock(sale){
    if(!sale||!sale.id||!sale.stockProductId||!sale.stockSize)return Promise.reject(new Error('Не заполнены данные складской продажи.'));
    if(!canWriteOnline())return Promise.reject(new Error('Продажа со склада требует свежей проверки общей базы.'));
    var sid=String(sale.stockStoreId||sale.storeId),pid=String(sale.stockProductId),size=String(sale.stockSize).toUpperCase(),saleId=String(sale.id),quantity=Number(sale.stockQuantity||1);
    if(sid!==String(sale.storeId)||visibleStoreIds().map(String).indexOf(sid)===-1||(isSeller()&&sid!==storeId()))return Promise.reject(new Error('Нет доступа к остаткам выбранного магазина.'));
    if(!Number.isInteger(quantity)||quantity<1)return Promise.reject(new Error('Количество должно быть целым числом больше нуля.'));
    var lockRef=db.ref('stock_sale_locks/'+saleId),lock={saleId:saleId,actorId:String(user().id),startedAt:Date.now(),expiresAt:Date.now()+120000};
    return db.ref('sales_data/'+saleId).once('value').then(function(existing){
      if(existing.exists()){var old=existing.val()||{};if(String(old.stockProductId||'')===pid&&String(old.stockSize||'').toUpperCase()===size)return {alreadySaved:true,sale:old};throw new Error('Продажа с таким идентификатором уже существует.');}
      return lockRef.transaction(function(current){if(current&&Number(current.expiresAt||0)>Date.now())return;return lock;},undefined,false).then(function(lockResult){
        if(!lockResult.committed)throw new Error('Продажа уже обрабатывается на другом устройстве.');
        return Promise.all([db.ref(PRODUCTS_PATH+'/'+pid).once('value'),db.ref(BALANCES_PATH+'/'+sid+'/'+pid).once('value'),db.ref(DIRECTIONS_PATH+'/'+sid).once('value')]);
      }).then(function(snaps){
        var product=snaps[0].val(),balance=snaps[1].val()||{},direction=snaps[2].val()||'';
        if(!product||product.status!=='active'||product.org!==org())throw new Error('Карточка товара больше недоступна для продажи.');
        if(direction&&direction!=='mixed'&&product.direction!==direction)throw new Error('Товар не относится к направлению выбранного магазина.');
        var balanceRef=db.ref(BALANCES_PATH+'/'+sid+'/'+pid),before=Number(balance.quantity||0),nextBalance,manualSize=false;
        return balanceRef.transaction(function(current){
          current=current||{};var sizes=Array.isArray(current.sizes)?current.sizes.map(function(x){return String(x).toUpperCase();}):[],removed=0,filtered=sizes.filter(function(x){if(x===size&&removed<quantity){removed++;return false;}return true;});
          if(removed!==quantity){manualSize=true;nextBalance=current;return current;}
          nextBalance=Object.assign({},current,{sizes:filtered,quantity:filtered.length,updatedAt:Date.now()});return nextBalance;
        },undefined,false).then(function(tx){
          if(!tx.committed)throw new Error('Не удалось проверить остатки товара. Повторите попытку.');
          nextBalance=tx.snapshot.val()||nextBalance;
          var now=Date.now(),movementId='stock_sale_'+saleId,unitPurchaseCost=product.purchaseCost==null||product.purchaseCost===''?null:Number(product.purchaseCost),persisted=Object.assign({},sale,{stockProductName:String(product.name||sale.stockProductName||''),stockPurchaseCost:isFinite(unitPurchaseCost)&&unitPurchaseCost>=0?unitPurchaseCost:null,stockOrg:String(product.org||''),stockQuantity:quantity,stockStoreId:sid,stockMovementId:manualSize?'':movementId,stockSize:size,stockManualSize:manualSize,syncUpdatedAt:now,_pendingSync:false});
          var movement={id:movementId,org:product.org,productId:pid,productName:persisted.stockProductName,storeId:sid,type:'sale',size:size,quantityDelta:-quantity,before:before,after:Number(nextBalance.quantity||0),saleId:saleId,createdAt:now,createdById:String(user().id),createdByName:String(user().name||'')};
          var patch={};patch['sales_data/'+saleId]=Object.assign({},persisted,{syncUpdatedAt:firebase.database.ServerValue.TIMESTAMP});if(!manualSize)patch[MOVEMENTS_PATH+'/'+movementId]=movement;
          return db.ref().update(patch).then(function(){return {sale:persisted,movement:movement};}).catch(function(writeError){
            return db.ref('sales_data/'+saleId).once('value').then(function(check){if(check.exists())return {sale:check.val(),movement:movement,alreadySaved:true};return balanceRef.transaction(function(current){current=current||{};var restored=Array.isArray(current.sizes)?current.sizes.slice():[];for(var n=0;n<quantity;n++)restored.push(size);return Object.assign({},current,{sizes:restored,quantity:restored.length,updatedAt:Date.now()});},undefined,false).then(function(){throw writeError;});});
          });
        });
      }).finally(function(){lockRef.transaction(function(current){if(current&&String(current.saleId)===saleId)return null;return current;},undefined,false);});
    });
  }
  function resolveCurrentProductId(productId){
    var id=String(productId||''),seen={};
    while(products[id]&&products[id].mergedInto&&!seen[id]){
      seen[id]=true;
      id=String(products[id].mergedInto);
    }
    return id;
  }
  function prepareSaleReturn(sale,nextReturned,eventId){
    if(!sale||!sale.stockProductId)return Promise.resolve(null);
    if(!canWriteOnline())return Promise.reject(new Error('Возврат складской продажи требует свежей проверки общей базы.'));
    var sid=String(sale.stockStoreId||sale.storeId),originalPid=String(sale.stockProductId),pid=resolveCurrentProductId(originalPid),size=String(sale.stockSize||'').toUpperCase(),quantity=Number(sale.stockQuantity||1);
    if(!sid||!pid||!size||!Number.isInteger(quantity)||quantity<1)return Promise.reject(new Error('В складской продаже отсутствуют корректные данные товара и размера.'));
    var ref=db.ref(BALANCES_PATH+'/'+sid+'/'+pid),before=0,after=0,delta=nextReturned?quantity:-quantity;
    return ref.transaction(function(current){
      current=current||{};var sizes=Array.isArray(current.sizes)?current.sizes.map(function(x){return String(x).toUpperCase();}):[];before=sizes.length;
      if(nextReturned){for(var i=0;i<quantity;i++)sizes.push(size);}else{var removed=0;sizes=sizes.filter(function(x){if(x===size&&removed<quantity){removed++;return false;}return true;});if(removed!==quantity)return;}
      after=sizes.length;return Object.assign({},current,{sizes:sizes,quantity:after,updatedAt:Date.now()});
    },undefined,false).then(function(tx){
      if(!tx.committed)throw new Error(nextReturned?'Не удалось восстановить товар на складе.':'Нельзя отменить возврат: нужного размера больше нет в остатках.');
      var movementId='stock_'+(nextReturned?'return_':'return_cancel_')+String(eventId),movement={id:movementId,org:org(),productId:pid,productName:String(sale.stockProductName||sale.name||''),storeId:sid,type:nextReturned?'return':'sale_return_cancel',size:size,quantityDelta:delta,before:before,after:after,saleId:String(sale.id||''),returnEventId:String(eventId),createdAt:Date.now(),createdById:String(user().id),createdByName:String(user().name||'')};
      function rollback(){return ref.transaction(function(current){current=current||{};var sizes=Array.isArray(current.sizes)?current.sizes.slice():[];if(nextReturned){var removed=0;sizes=sizes.filter(function(x){if(String(x).toUpperCase()===size&&removed<quantity){removed++;return false;}return true;});if(removed!==quantity)return;}else{for(var n=0;n<quantity;n++)sizes.push(size);}return Object.assign({},current,{sizes:sizes,quantity:sizes.length,updatedAt:Date.now()});},undefined,false).then(function(result){if(!result.committed)throw new Error('Не удалось автоматически откатить изменение складского остатка.');});}
      return {movement:movement,rollback:rollback};
    });
  }

  function prepareSaleDelete(sale){
    if(!sale||!sale.stockProductId||sale.returned)return Promise.resolve(null);
    if(!canWriteOnline())return Promise.reject(new Error('Удаление складской продажи требует свежей проверки общей базы.'));
    var sid=String(sale.stockStoreId||sale.storeId),originalPid=String(sale.stockProductId),pid=String((products[originalPid]&&products[originalPid].mergedInto)||originalPid),size=String(sale.stockSize||'').toUpperCase(),quantity=Number(sale.stockQuantity||1);
    if(!sid||!pid||!size||!Number.isInteger(quantity)||quantity<1)return Promise.reject(new Error('В продаже отсутствуют корректные данные склада.'));
    var ref=db.ref(BALANCES_PATH+'/'+sid+'/'+pid),before=0,after=0;
    return ref.transaction(function(current){current=current||{};var sizes=Array.isArray(current.sizes)?current.sizes.slice():[];before=sizes.length;for(var i=0;i<quantity;i++)sizes.push(size);after=sizes.length;return Object.assign({},current,{sizes:sizes,quantity:after,updatedAt:Date.now()});},undefined,false).then(function(tx){
      if(!tx.committed)throw new Error('Не удалось восстановить товар на складе.');
      var movementId='stock_delete_restore_'+String(sale.id),movement={id:movementId,org:String(sale.stockOrg||org()),productId:pid,productName:String(sale.stockProductName||sale.name||''),storeId:sid,type:'delete_sale_restore',size:size,quantityDelta:quantity,before:before,after:after,saleId:String(sale.id),createdAt:Date.now(),createdById:String(user().id),createdByName:String(user().name||'')};
      function rollback(){return ref.transaction(function(current){current=current||{};var sizes=Array.isArray(current.sizes)?current.sizes.slice():[],removed=0;sizes=sizes.filter(function(x){if(String(x).toUpperCase()===size&&removed<quantity){removed++;return false;}return true;});if(removed!==quantity)return;return Object.assign({},current,{sizes:sizes,quantity:sizes.length,updatedAt:Date.now()});},undefined,false).then(function(result){if(!result.committed)throw new Error('Не удалось отменить восстановление остатков после ошибки удаления.');});}
      return {movement:movement,rollback:rollback};
    });
  }
  function stockDateMs(value){
    if(value===undefined||value===null||value==='')return 0;
    if(typeof value==='number'&&isFinite(value))return value<1000000000000?value*1000:value;
    var raw=String(value);
    if(/^\\d{10,13}$/.test(raw)){var n=Number(raw);return raw.length<=10?n*1000:n;}
    var parsed=Date.parse(raw);return isFinite(parsed)?parsed:0;
  }
  function stockLocalDateMs(dateText,endOfDay){
    var parts=String(dateText||'').split('-').map(Number);
    if(parts.length!==3||!parts[0]||!parts[1]||!parts[2])return 0;
    return new Date(parts[0],parts[1]-1,parts[2],endOfDay?23:0,endOfDay?59:0,endOfDay?59:0,endOfDay?999:0).getTime();
  }
  function stockResolvedId(id){
    var current=String(id||''),seen={};
    while(products[current]&&products[current].mergedInto&&!seen[current]){seen[current]=true;current=String(products[current].mergedInto);}
    return current;
  }
  function getReplenishmentRecommendations(startDate,endDate,selectedStore,targetDays){
    if(!isAdmin()||!loaded.products||!loaded.balances)return {ready:false,rows:[],message:'Данные товаров и остатков ещё загружаются.'};
    var stores=visibleStoreIds().map(String).filter(function(id){return selectedStore==='all'||String(id)===String(selectedStore);});
    var cacheKey=[org(),String(selectedStore||'all'),stores.join(','),replenishmentCacheRevision].join('|');
    var cached=replenishmentCache[cacheKey];
    if(cached)return cached;
    var rows=[],active=allProducts().filter(function(product){return product.status==='active'&&!product.mergedInto;});
    function isFootwearProduct(product){
      // In stock cards the product direction is the authoritative shoe/clothing split.
      // Category and name checks cover older cards where direction/category metadata is incomplete.
      var classification=norm([product&&product.direction,product&&product.category,product&&product.name,product&&product.brand,product&&product.model].join(' '));
      return /krossy|обув|крос|ботин|сандал|туфл|shoe|sneaker/.test(classification);
    }
    active.forEach(function(product){
      var pid=String(product.id),footwear=isFootwearProduct(product);
      stores.forEach(function(sid){
        var balance=balances[String(sid)]&&balances[String(sid)][pid]||{};
        // For footwear the size list is the unit-level source of truth (duplicate sizes are separate pairs).
        var rawCurrent=stockBalanceUnits(pid,sid);
        var current=Math.max(0,Number(rawCurrent)||0);
        var priorityStatus;
        // Остатки с нулевым количеством не показываем в рекомендациях.
        if(current<=0)return;
        if(footwear){
          priorityStatus=current<=2?'urgent':current===3?'soon':'sufficient';
        }else{
          priorityStatus=current===1?'urgent':current===2?'soon':'sufficient';
        }
        rows.push({
          productId:pid,
          productName:String(product.name||'Без названия'),
          photoUrl:String(product.photoUrl||''),
          category:String(product.category||''),
          storeId:sid,
          storeName:stockLocationName(sid),
          currentStock:current,
          remainingSizes:Array.isArray(balance.sizes)?balance.sizes.map(function(size){return String(size);}):[],
          isFootwear:footwear,
          priorityStatus:priorityStatus
        });
      });
    });
    var priorityOrder={urgent:0,soon:1,sufficient:2};
    rows.sort(function(a,b){
      return priorityOrder[a.priorityStatus]-priorityOrder[b.priorityStatus]
        ||a.currentStock-b.currentStock
        ||a.productName.localeCompare(b.productName,'ru')
        ||a.storeName.localeCompare(b.storeName,'ru');
    });
    var counts={urgent:0,soon:0,sufficient:0};
    rows.forEach(function(row){counts[row.priorityStatus]++;});
    var result={ready:true,rows:rows,counts:counts,calculationMode:'stock_only'};
    replenishmentCache[cacheKey]=result;
    var cacheKeys=Object.keys(replenishmentCache);
    if(cacheKeys.length>12)delete replenishmentCache[cacheKeys[0]];
    return result;
  }
  function getStoreCategoryStockSummary(){
    if(!isAdmin()||!loaded.products||!loaded.balances)return {ready:false,stores:[],categories:[],rows:[],message:'Складские данные ещё загружаются.'};
    var stores=visibleStoreIds().map(String).filter(function(id){return window.STORES&&window.STORES[id]&&!(window.isStoreDeleted&&window.isStoreDeleted(id));});
    var active=allProducts().filter(function(product){return product.status==='active'&&!product.mergedInto;});
    var categoryMap=Object.create(null),totals=Object.create(null);
    active.forEach(function(product){
      var category=String(product.category||'').trim()||'Без категории',key=category;
      if(!categoryMap[key])categoryMap[key]={key:key,label:category};
      var classification=norm([product.direction,product.category,product.name,product.brand,product.model].join(' '));
      var footwear=/krossy|обuv|обув|крос|ботин|сандал|туфл|shoe|sneaker/.test(classification);
      stores.forEach(function(storeId){
        var balance=balances[storeId]&&balances[storeId][String(product.id)]||{};
        var raw=stockBalanceUnits(product.id,storeId);
        var count=Math.max(0,Number(raw)||0),slot=storeId+'|'+key;
        if(!totals[slot])totals[slot]={storeId:storeId,categoryKey:key,category:category,quantity:0,productCount:0};
        totals[slot].quantity+=count;
        if(count>0)totals[slot].productCount++;
      });
    });
    var categories=Object.keys(categoryMap).sort(function(a,b){return categoryMap[a].label.localeCompare(categoryMap[b].label,'ru');}).map(function(key){return categoryMap[key];});
    var rows=[];
    stores.forEach(function(storeId){categories.forEach(function(category){
      rows.push(totals[storeId+'|'+category.key]||{storeId:storeId,categoryKey:category.key,category:category.label,quantity:0,productCount:0});
    });});
    return {ready:true,stores:stores.map(function(id){return {id:id,name:stockLocationName(id)};}),categories:categories,rows:rows};
  }
  function getCardSalesRanking(startDate,endDate,selectedStore,previousStartDate,previousEndDate){
    if(!isAdmin()||!loaded.products||!loaded.balances)return {ready:false,rows:[],message:'Складские данные ещё загружаются.'};
    var now=Date.now(),salesRows=window.sales||[];
    var stores=visibleStoreIds().filter(function(id){return selectedStore==='all'||String(id)===String(selectedStore);});
    var storeSet={};stores.forEach(function(id){storeSet[String(id)]=true;});
    var active=allProducts().filter(function(p){return p.status!=='pending';}),productById={};
    active.forEach(function(product){productById[String(product.id)]=product;});
    var validSales=[],earliest=Infinity;
    salesRows.forEach(function(sale){
      if(!sale||!sale.stockProductId||!sale.id)return;
      if(sale.stockOrg&&String(sale.stockOrg)!==String(org()))return;
      var sid=String(sale.stockStoreId||sale.storeId||'');
      if(!storeSet[sid])return;
      if(sale.returned)return;
      if(typeof isSaleRecordDeleted==='function'&&isSaleRecordDeleted(sale.id))return;
      if(typeof isStoreDeleted==='function'&&isStoreDeleted(sid))return;
      var resetCheckRecord=sale.storeId?sale:Object.assign({},sale,{storeId:sid});
      if(typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset(resetCheckRecord))return;
      var at=stockDateMs(sale.timestamp||sale.createdAt);
      if(!at)return;
      var pid=stockResolvedId(sale.stockProductId);
      if(!productById[pid])return;
      validSales.push({sale:sale,at:at,pid:pid,sid:sid});
      if(at<earliest)earliest=at;
    });
    if(!isFinite(earliest))return {ready:true,rows:[],periodDays:0,message:'За выбранный период нет продаж, связанных с карточками склада.'};
    function dateFloor(ms){var d=new Date(ms);return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();}
    var startMs=startDate?stockLocalDateMs(startDate,false):dateFloor(earliest);
    var endMs=endDate?stockLocalDateMs(endDate,true):now;
    if(!startMs||!endMs||startMs>endMs)return {ready:true,rows:[],periodDays:0,message:'Проверьте выбранный период.'};
    var periodStartDate=new Date(startMs),periodEndDate=new Date(endMs);
    var periodDays=Math.max(1,Math.round((Date.UTC(periodEndDate.getFullYear(),periodEndDate.getMonth(),periodEndDate.getDate())-Date.UTC(periodStartDate.getFullYear(),periodStartDate.getMonth(),periodStartDate.getDate()))/86400000)+1);
    var prevStartMs=previousStartDate?stockLocalDateMs(previousStartDate,false):0;
    var prevEndMs=previousEndDate?stockLocalDateMs(previousEndDate,true):0;
    var hasPrevious=!!(prevStartMs&&prevEndMs&&prevStartMs<=prevEndMs);
    var totals={};
    active.forEach(function(product){
      var pid=String(product.id),stock=0;
      stores.forEach(function(sid){stock+=stockBalanceUnits(pid,sid);});
      totals[pid]={product:product,sold:0,revenue:0,shops:{},previous:0,stock:stock};
    });
    validSales.forEach(function(item){
      var sale=item.sale,record=totals[item.pid];
      if(!record)return;
      var units=Number(sale.stockQuantity)||1;
      if(!isFinite(units)||units<=0)units=1;
      if(item.at>=startMs&&item.at<=endMs){
        record.sold+=units;
        record.revenue+=Math.max(0,Number(sale.price)||0);
        record.shops[item.sid]=true;
      }else if(hasPrevious&&item.at>=prevStartMs&&item.at<=prevEndMs){
        record.previous+=units;
      }
    });
    var rows=[];
    Object.keys(totals).forEach(function(pid){
      var record=totals[pid];
      if(record.sold<=0)return;
      rows.push({
        productId:pid,
        productName:String(record.product.name||'Без названия'),
        photoUrl:String(record.product.photoUrl||''),
        soldUnits:record.sold,
        averageDailySales:record.sold/periodDays,
        storesWithSales:Object.keys(record.shops).length,
        currentStock:record.stock,
        revenue:record.revenue,
        previousSoldUnits:hasPrevious?record.previous:null,
        periodDays:periodDays
      });
    });
    rows.sort(function(a,b){return b.soldUnits-a.soldUnits||b.averageDailySales-a.averageDailySales||a.productName.localeCompare(b.productName,'ru');});
    return {ready:true,rows:rows,periodDays:periodDays,startDate:startDate||new Date(startMs).getFullYear()+'-'+String(new Date(startMs).getMonth()+1).padStart(2,'0')+'-'+String(new Date(startMs).getDate()).padStart(2,'0'),endDate:endDate||'',hasPrevious:hasPrevious};
  }
  function getCardSalesAntiRanking(startDate,endDate,selectedStore){
    if(!isAdmin()||!loaded.products||!loaded.balances||!loaded.movements)return {ready:false,rows:[],insufficientRows:[],message:'История остатков ещё загружается.'};
    var now=Date.now(),salesRows=window.sales||[],DAY=86400000;
    var stores=visibleStoreIds().filter(function(id){return selectedStore==='all'||String(id)===String(selectedStore);});
    if(!stores.length)return {ready:true,rows:[],insufficientRows:[],periodDays:0,message:'Нет доступных магазинов для выбранного фильтра.'};
    var storeSet={},active=allProducts().filter(function(p){return p.status==='active';}),movementByKey={},saleOutMovementIds={},saleReturnMovementIds={},salesByKey={},untrackedReturns={},earliest=Infinity,earliestBalance=Infinity;
    stores.forEach(function(id){storeSet[String(id)]=true;});
    Object.keys(movements).forEach(function(key){
      var m=movements[key];if(!m||String(m.org||'')!==String(org())||!m.storeId)return;
      var sid=String(m.storeId);if(!storeSet[sid]||(typeof isStoreDeleted==='function'&&isStoreDeleted(sid)))return;
      if(typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset(m))return;
      var pid=stockResolvedId(m.productId);if(!pid)return;
      var at=stockDateMs(m.createdAt||m.timestamp);if(!at)return;
      var key2=pid+'|'+sid;
      if(!movementByKey[key2])movementByKey[key2]=[];
      var before=m.before==null?null:Number(m.before),after=m.after==null?null:Number(m.after),delta=Number(m.quantityDelta);
      movementByKey[key2].push({at:at,delta:isFinite(delta)?delta:0,before:before,after:after,saleId:m.saleId?String(m.saleId):''});
      if(m.saleId&&String(m.type||'')==='sale')saleOutMovementIds[String(m.saleId)]=true;
      if(m.saleId&&String(m.type||'')==='return')saleReturnMovementIds[String(m.saleId)]=true;
      if(at<earliest)earliest=at;
    });
    salesRows.forEach(function(sale){
      if(!sale||!sale.stockProductId||!sale.id)return;
      if(sale.stockOrg&&String(sale.stockOrg)!==String(org()))return;
      var sid=String(sale.stockStoreId||sale.storeId||'');if(!storeSet[sid]||(typeof isStoreDeleted==='function'&&isStoreDeleted(sid)))return;
      if(typeof isSaleRecordDeleted==='function'&&isSaleRecordDeleted(sale.id))return;
      var resetRecord=sale.storeId?sale:Object.assign({},sale,{storeId:sid});
      if(typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset(resetRecord))return;
      var at=stockDateMs(sale.timestamp||sale.createdAt);if(!at)return;
      var pid=stockResolvedId(sale.stockProductId);if(!pid)return;
      var key2=pid+'|'+sid;
      if(at<earliest)earliest=at;
      var units=Number(sale.stockQuantity)||1;
      if(!isFinite(units)||units<=0)units=1;
      if(sale.returned&&!saleReturnMovementIds[String(sale.id)])untrackedReturns[key2]=true;
      if(!saleOutMovementIds[String(sale.id)]){
        if(!movementByKey[key2])movementByKey[key2]=[];
        movementByKey[key2].push({at:at,delta:-units,before:null,after:null,saleId:String(sale.id)});
      }
      if(sale.returned)return;
      if(!salesByKey[key2])salesByKey[key2]={units:0,revenue:0};
      salesByKey[key2].units+=units;
      salesByKey[key2].revenue+=Math.max(0,Number(sale.price)||0);
    });
    if(startDate){
      var startMs=stockLocalDateMs(startDate,false);
    }else{
      var startMs=earliest;
      if(!isFinite(startMs)){
        stores.forEach(function(sid){
          active.forEach(function(product){
            var balance=balances[sid]&&balances[sid][String(product.id)]||{},updated=stockDateMs(balance.updatedAt);
            if(updated&&updated<earliestBalance)earliestBalance=updated;
          });
        });
        startMs=isFinite(earliestBalance)?earliestBalance:now-29*DAY;
      }else{
        var earliestDate=new Date(startMs);
        startMs=new Date(earliestDate.getFullYear(),earliestDate.getMonth(),earliestDate.getDate()).getTime();
      }
    }
    var requestedEndMs=endDate?stockLocalDateMs(endDate,true):now;
    var endMs=Math.min(requestedEndMs||now,now);
    if(!startMs||!endMs||startMs>endMs)return {ready:true,rows:[],insufficientRows:[],periodDays:0,message:'Проверьте выбранный период.'};
    var startDay=new Date(startMs),endDay=new Date(endMs);
    var periodDays=Math.max(1,Math.round((Date.UTC(endDay.getFullYear(),endDay.getMonth(),endDay.getDate())-Date.UTC(startDay.getFullYear(),startDay.getMonth(),startDay.getDate()))/DAY)+1);
    var requiredDays=Math.max(7,periodDays*0.5),rows=[],insufficientRows=[];
    Object.keys(movementByKey).forEach(function(key){movementByKey[key].sort(function(a,b){return a.at-b.at;});});
    function getAvailability(pid,sid){
      var key2=pid+'|'+sid,events=movementByKey[key2]||[],current=stockBalanceUnits(pid,sid),balance=balances[sid]&&balances[sid][pid]||{};
      var first=null,deltaSinceStart=0,known=!untrackedReturns[key2];
      for(var i=0;i<events.length;i++){
        var event=events[i];
        if(event.at<startMs||event.at>now)continue;
        deltaSinceStart+=event.delta;
        if(!first)first=event;
      }
      var opening=current-deltaSinceStart;
      if(first&&first.before!==null&&isFinite(first.before))opening=first.before;
      else if(first)known=false;
      else{
        var updated=stockDateMs(balance.updatedAt);
        if(!updated||updated>startMs)known=false;
        else opening=current;
      }
      if(opening<0){known=false;opening=0;}
      var availableDays=0,level=opening,cursor=startMs;
      for(var j=0;j<events.length;j++){
        var periodEvent=events[j],at=periodEvent.at;
        if(at<startMs)continue;
        if(at>endMs)break;
        if(level>0&&at>cursor)availableDays+=(at-cursor)/DAY;
        if(periodEvent.before!==null&&isFinite(periodEvent.before)&&Math.abs(level-periodEvent.before)>0.001)known=false;
        level+=periodEvent.delta;
        if(periodEvent.after!==null&&isFinite(periodEvent.after)&&Math.abs(level-periodEvent.after)>0.001){known=false;level=periodEvent.after;}
        if(level<0){known=false;level=0;}
        cursor=at;
      }
      if(level>0&&endMs>cursor)availableDays+=(endMs-cursor)/DAY;
      var verified=opening;
      for(var k=0;k<events.length;k++){
        var verifyEvent=events[k];
        if(verifyEvent.at<startMs||verifyEvent.at>now)continue;
        if(verifyEvent.before!==null&&isFinite(verifyEvent.before)&&Math.abs(verified-verifyEvent.before)>0.001)known=false;
        verified+=verifyEvent.delta;
        if(verifyEvent.after!==null&&isFinite(verifyEvent.after)&&Math.abs(verified-verifyEvent.after)>0.001){known=false;verified=verifyEvent.after;}
        if(verified<0){known=false;verified=0;}
      }
      if(Math.abs(verified-current)>0.001)known=false;
      availableDays=Math.min(periodDays,Math.max(0,availableDays));
      var eligibilityDays=availableDays,nowDate=new Date(now),todayStart=new Date(nowDate.getFullYear(),nowDate.getMonth(),nowDate.getDate()).getTime();
      if(endMs>=todayStart&&current>0)eligibilityDays+=Math.max(0,1-(now-todayStart)/DAY);
      return {known:known,availableDays:availableDays,eligibilityDays:eligibilityDays,currentStock:current};
    }
    active.forEach(function(product){
      var pid=String(product.id),allSold=0,allRevenue=0,allCurrent=0,knownDays=0,knownStores=0,qualifiedStores=0,sold=0,revenue=0,currentStock=0,availableDays=0,shopsWithSales=0;
      stores.forEach(function(sid){
        var stats=getAvailability(pid,String(sid)),saleStats=salesByKey[pid+'|'+String(sid)]||{units:0,revenue:0};
        allSold+=saleStats.units;allRevenue+=saleStats.revenue;allCurrent+=stats.currentStock;
        if(stats.known){knownStores++;knownDays+=stats.availableDays;}
        if(stats.known&&stats.eligibilityDays+0.01>=requiredDays){
          qualifiedStores++;sold+=saleStats.units;revenue+=saleStats.revenue;currentStock+=stats.currentStock;availableDays+=stats.availableDays;
          if(saleStats.units>0)shopsWithSales++;
        }
      });
      if(qualifiedStores){
        rows.push({
          productId:pid,productName:String(product.name||'Без названия'),photoUrl:String(product.photoUrl||''),
          soldUnits:sold,averageDailySales:availableDays>0?sold/availableDays:0,availableDays:availableDays,
          expectedStoreDays:periodDays*qualifiedStores,storesWithData:qualifiedStores,storesTotal:stores.length,
          storesWithSales:shopsWithSales,currentStock:currentStock,revenue:revenue,periodDays:periodDays,
          excludedStoreCount:stores.length-qualifiedStores
        });
      }else{
        var reason=knownStores===0?'История остатков неполная':knownDays+0.01<7?'Менее 7 дней подтверждённого наличия':'Товар был в наличии менее половины периода';
        insufficientRows.push({
          productId:pid,productName:String(product.name||'Без названия'),photoUrl:String(product.photoUrl||''),
          soldUnits:allSold,revenue:allRevenue,availableDays:knownDays,expectedStoreDays:periodDays*stores.length,
          storesWithData:knownStores,storesTotal:stores.length,currentStock:allCurrent,periodDays:periodDays,
          requiredDays:requiredDays,reason:reason
        });
      }
    });
    rows.sort(function(a,b){return a.averageDailySales-b.averageDailySales||a.soldUnits-b.soldUnits||a.productName.localeCompare(b.productName,'ru');});
    insufficientRows.sort(function(a,b){return b.availableDays-a.availableDays||a.soldUnits-b.soldUnits||a.productName.localeCompare(b.productName,'ru');});
    return {ready:true,rows:rows,insufficientRows:insufficientRows,periodDays:periodDays,requiredDays:requiredDays,startDate:startDate||'',endDate:endDate||'',minimumDays:7,minimumShare:0.5};
  }
  function getFinancialSummary(averageMarkup){
    if(!isAdmin())return null;
    var active=allProducts().filter(function(p){return p.status==='active'&&!p.mergedInto;}),salesByProduct={};
    (window.sales||[]).forEach(function(sale){
      if(!sale||!sale.stockProductId||!sale.stockStoreId||sale.returned)return;
      if(sale.stockOrg&&String(sale.stockOrg)!==String(org()))return;
      if(stockLocationIds().indexOf(String(sale.stockStoreId))===-1)return;
      if(typeof isSaleRecordDeleted==='function'&&isSaleRecordDeleted(sale.id))return;
      if(typeof isRecordBeforeStoreReset==='function'&&isRecordBeforeStoreReset(sale))return;
      var pid=String(sale.stockProductId),seen={},resolved=pid;
      while(products[resolved]&&products[resolved].mergedInto&&!seen[resolved]){seen[resolved]=true;resolved=String(products[resolved].mergedInto);}
      var units=Number(sale.stockQuantity)||1,amount=Number(sale.price)||0;
      if(!Number.isFinite(units)||units<=0||!Number.isFinite(amount)||amount<0)return;
      if(!salesByProduct[resolved])salesByProduct[resolved]={units:0,revenue:0};
      salesByProduct[resolved].units+=units;salesByProduct[resolved].revenue+=amount;
    });
    var markup=averageMarkup!==null&&averageMarkup!==undefined&&Number.isFinite(Number(averageMarkup))?Number(averageMarkup):null;
    var result={units:0,purchase:0,purchaseKnownUnits:0,purchaseUnknownUnits:0,realization:0,realizationKnownUnits:0,realizationMarkupUnits:0,realizationUnknownUnits:0,markup:markup};
    active.forEach(function(p){
      var pid=String(p.id),units=stockLocationIds().reduce(function(sum,loc){return sum+stockBalanceUnits(pid,loc);},0);
      if(units<=0)return;
      result.units+=units;
      var hasCost=p.purchaseCost!==null&&p.purchaseCost!==undefined&&p.purchaseCost!==''&&Number.isFinite(Number(p.purchaseCost))&&Number(p.purchaseCost)>=0;
      if(hasCost){result.purchase+=units*Number(p.purchaseCost);result.purchaseKnownUnits+=units;}else result.purchaseUnknownUnits+=units;
      var history=salesByProduct[pid];
      if(history&&history.units>0){result.realization+=units*(history.revenue/history.units);result.realizationKnownUnits+=units;}
      else if(hasCost&&markup!==null&&markup>-100){result.realization+=units*Number(p.purchaseCost)*(1+markup/100);result.realizationMarkupUnits+=units;}
      else result.realizationUnknownUnits+=units;
    });
    return result;
  }
  function expose(){
    window.stockOpenForm=openForm;window.stockCloseForm=closeForm;window.stockSave=save;window.stockReview=review;
    window.stockAdjust=adjust;window.stockEditSizes=editSizes;window.stockAddSizes=editSizes;window.stockDelete=deleteProduct;window.stockMove=moveProduct;window.stockSetSearch=setSearch;window.stockSetFilter=setFilter;window.stockGetSaleOptions=getSaleOptions;window.stockGetPendingSaleReservationCount=getPendingStockSaleReservationCount;window.stockGetPendingSaleSyncConflictCount=getPendingStockSaleSyncConflictCount;window.stockQueueSale=queueStockSaleFromStock;window.stockGetStoreDirection=getStoreDirectionSetting;window.stockSaveStoreDirection=saveStoreDirectionSetting;window.stockCompleteSale=completeSaleFromStock;window.stockPrepareSaleReturn=prepareSaleReturn;window.stockPrepareSaleDelete=prepareSaleDelete;window.stockRefresh=render;window.stockGetFinancialSummary=getFinancialSummary;window.stockGetReplenishmentRecommendations=getReplenishmentRecommendations;window.stockGetStoreCategoryStockSummary=getStoreCategoryStockSummary;window.stockGetCardSalesRanking=getCardSalesRanking;window.stockGetCardSalesAntiRanking=getCardSalesAntiRanking;window.stockGetStockConsolidationRecommendations=getStockConsolidationRecommendations;window.stockInvalidateReplenishmentCache=invalidateReplenishmentCache;window.stockSyncSubscriptions=syncStockSubscriptions;window.stockRetryFailedLoads=retryFailedLoads;
  }
  function start(){
    expose();initPage();window.stockFlushOfflineOperations=flushStockOps;
    window.stockPrepareForBackup=function(){
      return Promise.all([flushStockOps(),flushMoveQueuePendingOps()]).then(function(){
        var scope=String(org());
        var stockItems=Object.keys(stockOfflineOps).map(function(k){return stockOfflineOps[k];}).filter(Boolean);
        loadMoveQueueLocal(scope);
        var moveIds=Object.create(null);
        moveQueuePendingOps.forEach(function(op){if(op&&op.id)moveIds[String(op.id)]=true;});
        try{
          for(var i=0;i<localStorage.length;i++){
            var storageKey=localStorage.key(i);
            if(!storageKey||storageKey.indexOf('easy_stock_move_queue_outbox_v1_')!==0)continue;
            var queued=JSON.parse(localStorage.getItem(storageKey)||'[]');
            if(Array.isArray(queued))queued.forEach(function(op){if(op&&op.id)moveIds[String(op.id)]=true;});
          }
        }catch(storageError){}
        return {
          stockPending:stockItems.length,
          stockConflicts:stockItems.filter(function(op){return op.state==='conflict';}).length,
          movePending:Object.keys(moveIds).length
        };
      });
    };
    restoreStockCache();restoreStockOps().then(function(){if(user()){restoreStockCache();applyStockOpsLocally();render();if(canWriteOnline())flushStockOps();}});
    if(user())load();startMoveQueueSync();
    // A browser 'online' event can fire before Firebase has re-established its
    // authenticated Realtime Database connection. Retry the durable outbox when
    // Firebase itself confirms connectivity, not only on the browser event.
    if(db&&db.ref)db.ref('.info/connected').on('value',function(snapshot){if(snapshot&&snapshot.val()===true&&user()){restoreStockOps().then(function(){if(canWriteOnline())flushStockOps();});}});
    window.addEventListener('online',function(){if(user()){syncStockSubscriptions();startMoveQueueSync();restoreStockOps().then(function(){if(canWriteOnline())flushStockOps();flushMoveQueuePendingOps();});}});
    document.addEventListener('visibilitychange',function(){if(!document.hidden&&user()){startMoveQueueSync();if(canWriteOnline()){flushStockOps();flushMoveQueuePendingOps();}}});
    if(typeof window.switchOrg==='function' && !window.switchOrg._stockWrapped){
      var originalSwitchOrg=window.switchOrg;
      var wrappedSwitchOrg=function(key){var result=originalSwitchOrg.apply(this,arguments);syncStockSubscriptions();startMoveQueueSync();render();return result;};
      wrappedSwitchOrg._stockWrapped=true;window.switchOrg=wrappedSwitchOrg;startMoveQueueSync();
    }
    var originalShow=window.easyAppSyncShowPage;
    if(typeof originalShow==='function'&&!originalShow._stockWrapped){
      var wrapped=function(id){if(id==='stock'){show();return;}var result=originalShow.apply(this,arguments);if(id==='stores'&&typeof window.renderStoresManagement==='function')window.renderStoresManagement();return result;};
      wrapped._stockWrapped=true;window.easyAppSyncShowPage=wrapped;
    }
    if(typeof window.enterApp==='function'&&!window.enterApp._stockMoveQueueWrapped){var originalEnterApp=window.enterApp;var wrappedEnterApp=function(){var result=originalEnterApp.apply(this,arguments);load();startMoveQueueSync();return result;};wrappedEnterApp._stockMoveQueueWrapped=true;window.enterApp=wrappedEnterApp;}
    if(typeof window.doLogout==='function'&&!window.doLogout._stockMoveQueueWrapped){var originalDoLogout=window.doLogout;var wrappedDoLogout=function(){var result=originalDoLogout.apply(this,arguments);stopMoveQueueSync();moveQueueItems=[];stopStockSync();return result;};wrappedDoLogout._stockMoveQueueWrapped=true;window.doLogout=wrappedDoLogout;}
    // Avoid observing stockRoot mutations: render() updates innerHTML and would retrigger itself.
    if(user())render();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
