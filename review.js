(() => {
  'use strict';
  const nativeFetch = window.fetch.bind(window);
  const groups = ['a','b','c','d','e','f'];
  const exampleMedia = window.AutoCutExampleMedia;
  const folder = key => '/评审示例/' + exampleMedia[key].folder;
  const retiredFolders = new Map(groups.map(key=>['/评审示例/素材组'+key.toUpperCase(),folder(key)]));
  const exampleFolders = Object.keys(exampleMedia).filter(key=>key!=='exports');
  const mediaByPath = new Map(exampleFolders.flatMap(key=>exampleMedia[key].files.map(file=>[folder(key)+'/'+file.name,file])));
  const actualExports = new Map((exampleMedia.exports?.files??[]).map(file=>[file.id,file]));
  const previewUrl = parts => './review-video.html?clips='+parts.map(file=>file.id).join(',');

  const output = '/评审示例/成片';
  const date = '2026-12-10T01:20:00.000Z';
  const preferences = {folders:{a:folder('a'),b:folder('b')},source_group_count:2,editor_initials:'AC'};
  const history = Object.fromEntries(groups.map(key => [key,[{name:'素材组'+key.toUpperCase(),path:folder(key),last_used_at:date}]]));
  const presetsKey='autocut.review.watermarkPresets';
  const watermarkPresets = {items:[],last_used:null};
  try {Object.assign(watermarkPresets,JSON.parse(localStorage.getItem(presetsKey)||'{}'));} catch {}
  function persistPresets() {
    try {localStorage.setItem(presetsKey,JSON.stringify(watermarkPresets));} catch {}
  }
  const privateStickers=[];
  const assetStore=new Promise(resolve=>{
    const req=indexedDB.open('AutoCutReviewAssets',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('assets');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=req.onblocked=()=>resolve(null);
  }).catch(()=>null);
  function loadSticker(entry) {
    const {file,...fields}=entry;
    const asset={...fields,preview_url:URL.createObjectURL(file)};
    privateStickers.push(asset);
    return asset;
  }
  const stickerReady=assetStore.then(db=>db&&new Promise(resolve=>{
    const read=db.transaction('assets').objectStore('assets').getAll();
    read.onsuccess=()=>{read.result.forEach(loadSticker);resolve();};
    read.onerror=()=>resolve();
  }));
  async function storeSticker(file) {
    const extension=file.name.split('.').at(-1).toLowerCase();
    const asset_type=['gif','apng'].includes(extension)?'animated':/\.(mp4|mov|webm|m4v)$/i.test(file.name)?'video':'image';
    const id=Date.now();
    const record={id,name:file.name,file,asset_type,file_path:'/本地贴纸/'+id+'/'+file.name,available:true};
    const db=await assetStore;
    if(db) {
      try {db.transaction('assets','readwrite').objectStore('assets').put(record,id);}
      catch {/* The asset is still available for this page. */}
    }
    return loadSticker(record);
  }
  const planRecords = new Map();
  const batches = new Map();
  const pushes = new Map();
  const receipts = new Map();
  let nextSequence = 101;
  let nextCombination = 1;
  let nextBatch = 1;
  let nextPlan = 1;
  const samples = key => exampleMedia[key].files.map((file,index)=>({
    ...file,id:index+1,label:key.toUpperCase()+String(index+1).padStart(2,'0'),
    file_name:file.name,display_name:file.name,file_path:folder(key)+'/'+file.name,
  }));
  const classify = {category_path:['面部护理','示例素颜霜'],video_type:'AI剧情'};
  const sourceGroup = key => ({key,folder:folder(key),selected_materials:samples(key).map(item=>item.file_path)});
  const allPairs = () => samples('a').flatMap(a=>samples('b').map(b=>({a_path:a.file_path,b_path:b.file_path})));
  const browserFolders = new Map();
  const browserMedia = new Map();
  const localPrefix = '/本地文件夹/';
  const memoryStore = new Promise(resolve => {
    const request = indexedDB.open('AutoCutBrowserFolders',1);
    request.onupgradeneeded = () => request.result.createObjectStore('folders');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  }).catch(() => null);

  async function fromHandle(handle) {
    const files = [];
    for await (const entry of handle.values()) {
      if (entry.kind==='file' && /\.(mp4|mov|webm|m4v|avi|mkv|mpeg|mpg|3gp)$/i.test(entry.name)) files.push(await entry.getFile());
    }
    return files;
  }

  const fileIsVideo = file => file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|avi|mkv|mpeg|mpg|3gp)$/i.test(file.name);

  function probeBrowserVideo(file, url) {
    return new Promise(resolve => {
      const media=document.createElement('video');
      media.preload='metadata';
      const finish=details=>{
        clearTimeout(timeout);
        media.onloadedmetadata=null;
        media.onerror=null;
        media.removeAttribute('src');
        media.load();
        resolve(details);
      };
      const timeout=setTimeout(()=>finish(null),8000);
      media.onloadedmetadata=()=>{
        const {duration,videoWidth,videoHeight}=media;
        finish(Number.isFinite(duration)&&duration>0&&videoWidth>0
          ? {duration,width:videoWidth,height:videoHeight} : null);
      };
      media.onerror=()=>finish(null);
      media.src=url;
    });
  }

  async function scanBrowserFolder(path, entry) {
    if(entry.scanning) return entry.scanning;
    const reading=(async()=>{
      const files=entry.handle ? await fromHandle(entry.handle) : entry.files;
      const sorted=files.filter(fileIsVideo).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
      const present=new Set(sorted.map(file=>path+'/'+file.name));
      for(const [key,media] of browserMedia) {
        if(key.startsWith(path+'/')&&!present.has(key)) {URL.revokeObjectURL(media.url);browserMedia.delete(key);}
      }
      const results=[];
      for(let index=0;index<sorted.length;index+=4) {
        results.push(...await Promise.all(sorted.slice(index,index+4).map(async (file,offset)=>{
          const fullPath=path+'/'+file.name;
          const key=file.size+':'+file.lastModified;
          let media=browserMedia.get(fullPath);
          if(media?.signature!==key) {
            if(media) URL.revokeObjectURL(media.url);
            const url=URL.createObjectURL(file);
            const details=await probeBrowserVideo(file,url);
            if(!details) {URL.revokeObjectURL(url);browserMedia.delete(fullPath);return null;}
            media={url,...details,signature:key};
            browserMedia.set(fullPath,media);
          }
          return {id:index+offset+1,file_name:file.name,display_name:file.name,file_path:fullPath,
            duration:media.duration,width:media.width,height:media.height,size:file.size};
        })));
      }
      return {folder:path,count:results.filter(Boolean).length,items:results.filter(Boolean)};
    })();
    entry.scanning=reading;
    try{return await reading;}finally{entry.scanning=null;}
  }

  async function saveHandle(path, handle) {
    const db=await memoryStore;
    if (!db) return;
    try {db.transaction('folders','readwrite').objectStore('folders').put({path,handle},path);}
    catch {/* The selected folder still works for the current page. */}
  }

  const ready=memoryStore.then(db=>{
    if(!db) return [];
    return new Promise(resolve=>{
      const request=db.transaction('folders').objectStore('folders').getAll();
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>resolve([]);
    });
  }).then(async entries=>{
    const granted=await Promise.all(entries.map(async ({path,handle})=>{
      try {
        if(await handle.queryPermission({mode:'read'})==='granted') browserFolders.set(path,{handle,files:[],scanning:null});
      } catch {/* The browser can ask for access again through the picker. */}
    }));
    return granted;
  });

  const browserPreviewReads=new Set();
  window.AutoCutBrowserFolders={
    ready,
    isLocal:path=>typeof path==='string'&&path.startsWith(localPrefix),
    migrateExampleDraft(draft) {
      const stale=groups.filter(key=>retiredFolders.has(draft['folder_'+key]));
      if(!stale.length) return draft;
      const migrated={...draft,preview:null,materialSelections:{...draft.materialSelections},materialSelectionMissing:{...draft.materialSelectionMissing}};
      for(const key of stale) {
        migrated['folder_'+key]=retiredFolders.get(draft['folder_'+key]);
        migrated['scan'+key.toUpperCase()]=null;
        migrated.materialSelections[key]=null;
        delete migrated.materialSelectionMissing[key];
      }
      return migrated;
    },
    poster:path=>mediaByPath.get(path)?.poster || '',

    chooseSticker(isVideo) {
      return new Promise(resolve=>{
        const input=document.createElement('input');
        input.type='file';
        input.accept=isVideo?'.mp4,.mov,.webm,.m4v':'.png,.jpg,.jpeg,.gif,.apng,.webp';
        input.hidden=true;
        const finish=value=>{input.remove();resolve(value);};
        input.addEventListener('cancel',()=>finish(null),{once:true});
        input.addEventListener('change',async()=>{
          const file=input.files[0];
          finish(file?await storeSticker(file):null);
        },{once:true});
        document.body.append(input);
        input.click();
      });
    },
    previewCombo(combo, actual) {
      if(actual) {
        const file=actualExports.get(String(combo.export_sequence??0).padStart(4,'0'));
        return file ? previewUrl([file]) : '';
      }
      const files=(combo.segments??[]).map(segment=>mediaByPath.get(segment.path));
      return files.length&&files.every(Boolean)?previewUrl(files):'';
    },
    video:path=>{
      if(!path) return '';
      if(!path.startsWith(localPrefix)) return mediaByPath.get(path)?.url||'';
      const existing=browserMedia.get(path);
      const dir=path.slice(0,path.lastIndexOf('/'));
      const entry=browserFolders.get(dir);
      if(!existing&&entry&&!browserPreviewReads.has(path)) {
        browserPreviewReads.add(path);
        void scanBrowserFolder(dir,entry).then(()=>{
          const url=browserMedia.get(path)?.url;
          if(!url) return;
          if(state.view==='new'&&state.wizard?.step===4) updateWatermarkPreview();
          for(const element of document.querySelectorAll('video[data-browser-media]')) {
            if(element.dataset.browserMedia===path&&!element.getAttribute('src')) element.src=url;
          }
        }).catch(()=>{}).finally(()=>browserPreviewReads.delete(path));
      }
      return existing?.url||'';
    },
  };

  const json = (body,status=200) => Response.json(body,{status});
  const fail = (error,status=400) => json({error},status);
  const basicPlans = () => [...planRecords.values()].map(({plan})=>plan).reverse();

  const reviewPublisher = { publisher: { id: "tl", name: "汤莉" }, is_mine: true };
  const reviewTeam = { id: "demo-a", name: "演示团队 A" };
  const demoPublisher = { ...reviewPublisher, team: reviewTeam };

  function makePlan({name,source_groups,combination_overrides,theoretical_count,created_at=date,first_batch_count,output_dir=output,starion_requested=classify,start_sequence=nextSequence,ownership=demoPublisher}) {
    const id = nextPlan++;
    const material = source_groups.map(group=>{
      const library=exampleFolders.find(key=>folder(key)===group.folder);
      return new Map(samples(library??group.key).map(item=>[item.file_path,item]));
    });
    const combinations=combination_overrides.map((row,index)=>{
      const parts=source_groups.map(({key},groupIndex)=>{const pool=material[groupIndex]; return pool.get(row[key+'_path']) ?? [...pool.values()][index%pool.size];});
      const segments=parts.map(item=>({name:item.file_name,path:item.file_path,label:item.label,duration:item.duration}));
      const [a,b]=parts;
      return { id:nextCombination++,plan_id:id,a_id:a.id,b_id:b.id,a_label:a.label,b_label:b.label,a_name:a.file_name,b_name:b.file_name,
        label:parts.map(item=>item.label).join(' + '),plan_sequence:index+1,included_in_target:1,generation_status:'pending',
        export_sequence:null,segments };
    });
    const plan={...ownership,id,name,mode:'abcd-direct',created_at,first_batch_count,output_dir,output_format:'mp4',resolution:'1080x1920',
      stats:{theoretical:theoretical_count ?? combinations.length,target:combinations.length}};
    planRecords.set(id,{plan,source_groups,combinations,classification:starion_requested,startSequence:start_sequence});
    return id;
  }

  function enqueue(planId,count,mode,generated=0,created_at=new Date().toISOString()) {
    const record=planRecords.get(planId);
    const available=record.combinations.filter(item=>item.export_sequence===null);
    if(!Number.isSafeInteger(count)||count<1||count>available.length) return null;
    const id=nextBatch++;
    const order=[...batches.values()].filter(b=>b.plan_id===planId).length+1;
    const selected=available.slice(0,count);
    for(const item of selected) item.export_sequence=record.startSequence++;
    const { publisher, team, is_mine } = record.plan;
    const batch={publisher,team,is_mine,id,plan_id:planId,plan_name:record.plan.name,batch_no:order,requested_count:count,created_at,mode,generated,items:selected};
    batches.set(id,batch);
    return batch;
  }

  function batchData(batch) {
    const {mode,items,...fields}=batch;
    return {...fields,failed:Number(mode==='failed'),batch_paused:Number(mode==='paused'),running_count:Number(mode==='active'),
      status:mode==='done'?'completed':mode==='failed'?'completed_with_errors':'processing',
      generation_elapsed_ms:batch.generated*6100,generation_clock_running:Number(mode==='active')};
  }

  function itemData(batch) {
    return batch.items.map((combo,index)=>{
      const status=index<batch.generated?'generated':batch.mode==='failed'&&index===batch.items.length-1?'failed':'pending';
      return {combination_id:combo.id,item_order:index+1,status,
        job_status:batch.mode==='active'&&index===batch.generated?'processing':status,
        error_message:status==='failed'?'示例生成失败，可点击重新生成。':''};
    });
  }

  function pushData(model) {
    const {id,source,mode,size,created_at}=model;
    const record=planRecords.get(source);
    const done=mode==='done'?size:mode==='failed'?size-2:Math.max(1,Math.floor(size/3));
    const failed=mode==='failed'?2:0;
    const files=record.combinations.slice(0,size).map((item,index)=>{
      const media=item.segments.map(segment=>mediaByPath.get(segment.path));
      const playable=media.length&&media.every(Boolean);
      return {id:'video-'+item.id,source_combination_id:item.id,name:String(index+1).padStart(4,'0')+' '+item.label+'.mp4',
        state:index<done?'done':index<done+failed?'failed':'uploading',
        poster_url:playable?media[0].poster:'',
        preview_url:playable?previewUrl(media):''};
    });
    const { publisher, team, is_mine } = record.plan;
    return {publisher,team,is_mine,id,source_plan_id:source,name:model.name,created_at,source_generated_count:size,source_classification:record.classification,
      paused:mode==='paused',source_push_stats:{total:size,done,failed,active:mode==='active'?size-done:0},files,source_issues:{items:[]}};
  }

  [
    ['失败示例','failed',6,5],
    ['暂停示例','paused',12,4],
    ['待处理示例','pending',8,0],
    ['进行中示例','active',16,4],
    ['已生成示例','done',12,12],
    ['成员 A · 进行中示例','active',6,2,{ publisher: { id: 'member-a', name: '演示成员 A' }, team: reviewTeam, is_mine: false }],
    ['成员 B · 已生成示例','done',5,5,{ publisher: { id: 'member-b', name: '演示成员 B' }, team: { id: 'demo-b', name: '演示团队 B' }, is_mine: false }],
  ].forEach(([name,mode,total,generated,ownership],index)=>{
    const planId=makePlan({name,source_groups:groups.slice(0,2).map(sourceGroup),combination_overrides:allPairs(),
      first_batch_count:total,start_sequence:1+index*20,ownership});
    enqueue(planId,total,mode,generated,date);
    if(mode!=='pending') pushes.set('review-'+planId,{id:'review-'+planId,source:planId,mode,size:total,created_at:date,name});
  });

  const featureFlags={ok:true,mac_local:true,single_pass_export:true,creation_response_recovery:true,response_diagnostics_v2:true,
    material_group_d:true,max_source_groups:26,independent_transitions:true,editable_first_batch:true,verified_preview_overrides:true,
    full_plan_overrides:true,ab_unique_random_tail:true,material_pool_filtering:true,watermark_font_size_min_1:true,final_manifest_validation:true,batch_scoped_generation:true};
  const reloadDefaults = {
    '/health':featureFlags,'/api/system':{encoder:'demo'},'/api/workspace-mode':{multiEditor:false},'/api/tags':[],
    '/api/watermark-assets':[],'/api/settings/watermark-template':{layers:[],auto_apply:false},'/api/cbridge/watermark/layouts':{presets:[]},
    '/api/automation':{tasks:[],settings:{enabled:false}},'/api/events':[],'/api/cbridge/direct/status':{paused:false,running:true},
    '/api/starion/background/status':{ready:false,connected:false},
  };

  window.fetch=async function reviewFetch(input,options={}) {
    const target=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);
    if(target.origin!==location.origin) return fail('外部服务不属于当前评审页面。',403);
    const path=target.pathname.replace(/^\/api\/demo\/[0-9a-f-]+(?=\/api\/)/i,'');
    const simulation=path!==target.pathname;
    const snapshotView=!simulation && (
      (state.view==='queue'||state.view==='plans') && /^\/api\/(?:batches|plans|cbridge\/plans)(?:\/|$)/.test(path)
      || state.view==='push' && /^\/api\/starion\/push\/plans(?:\/|$)/.test(path)
    );
    if(snapshotView) {
      if((options.method||'GET')!=='GET') return fail('真实记录为只读。请打开模拟数据体验操作。',405);
      const entry=window.AutoCutReviewSnapshot[path];
      if(entry===undefined) return fail('找不到这条真实记录。',404);
      if (path === '/api/batches' || path === '/api/plans') return json(entry.map(record => ({...reviewPublisher,...record})));
      if (path === '/api/starion/push/plans') return json({...entry,plans:entry.plans.map(record => ({...reviewPublisher,...record}))});
      if(path.startsWith('/api/starion/push/plans/')&&entry.plan?.files?.length&&actualExports.size) {
        const files=entry.plan.files.map(item=>{
          const file=actualExports.get(item.name.match(/\b\d{4}\b/)?.[0]);
          return file?{...item,poster_url:file.poster,preview_url:previewUrl([file])}:item;
        });
        return json({plan:{...entry.plan,files}});
      }
      return json(entry);
    }
    if(!path.startsWith('/api/')&&path!=='/health') return nativeFetch(input,options);
    const method=options.method||'GET';
    let body={};
    if(options.body&&typeof options.body==='string') {
      try{body=JSON.parse(options.body);}catch{return fail('请求内容无效。');}
    }
    if(path==='/api/watermark-assets'&&method==='GET') {await stickerReady;return json(privateStickers);}
    if(path==='/api/cbridge/watermark/layouts') return json({presets:[]});
    if(method==='GET'&&Object.hasOwn(reloadDefaults,path)) return json(reloadDefaults[path]);
    if(path==='/api/diagnostics/response') return json({ok:true});
    if(path==='/api/cbridge/workflow/preferences') {
      if(method!=='GET') Object.assign(preferences,body);
      return json({...preferences,next_start_sequence:nextSequence,sequence_allocation:'batch'});
    }
    if(path==='/api/cbridge/workflow/folder-history') {
      if(method!=='GET'&&groups.includes(body.segment)) {
        preferences.folders[body.segment]=body.path;
        history[body.segment]=[{name:body.path.split('/').at(-1),path:body.path,last_used_at:new Date().toISOString()}];
      }
      return json({folders:history});
    }
    if(path==='/api/cbridge/workflow/sequence-state') return json({next_start_sequence:nextSequence,sequence_allocation:'batch'});
    if(path==='/api/settings/watermark-presets') {
      if(method==='POST') {
        if(watermarkPresets.items.some(preset=>preset.name===body.name))return fail('已存在同名水印方案。',409);
        const preset={...body,id:crypto.randomUUID(),created_at:new Date().toISOString()};
        watermarkPresets.items.unshift(preset);
        watermarkPresets.last_used=preset;
        persistPresets();
      }
      return json(watermarkPresets);
    }
    if(path.startsWith('/api/settings/watermark-presets/')&&method==='DELETE') {
      const id=decodeURIComponent(path.split('/').at(-1));
      watermarkPresets.items=watermarkPresets.items.filter(preset=>preset.id!==id);
      if(watermarkPresets.last_used?.id===id)watermarkPresets.last_used=null;
      persistPresets();
      return json(watermarkPresets);
    }
    const usePreset=path.match(/^\/api\/settings\/watermark-presets\/([^/]+)\/use$/);
    if(usePreset&&method==='POST') {
      const match=watermarkPresets.items.find(preset=>preset.id===usePreset[1]);
      if(!match)return fail('水印方案不存在。',404);
      watermarkPresets.last_used=match;
      persistPresets();
      return json(watermarkPresets);
    }
    if(path==='/api/scan') {
      if(window.AutoCutBrowserFolders.isLocal(body.path)) {
        await ready;
        const entry=browserFolders.get(body.path);
        if(!entry) return fail('浏览器需要重新授权，请再次选择本地文件夹。');
        try {
          const result=await scanBrowserFolder(body.path,entry);
          if(!result.count) return fail('文件夹里没有浏览器可读取的视频。请尝试 MP4 (H.264) 或 WebM。');
          return json(result);
        } catch {return fail('无法继续读取该文件夹，请重新选择。');}
      }
      const key=exampleFolders.find(group=>folder(group)===body.path);
      if(!key) return fail('网页需要你通过「选择文件夹」授权本地目录。也可粘贴已授权的目录地址或示例目录地址。');
      const items=samples(key);
      return json({folder:body.path,count:items.length,items,failed:[],incomplete:false});
    }
    if(path==='/api/cbridge/video-durations') return json({items:(body.paths||[]).flatMap(path=>{
      const duration=window.AutoCutBrowserFolders.isLocal(path)?browserMedia.get(path)?.duration:mediaByPath.get(path)?.duration;
      return duration?[{path,duration}]:[];
    })});
    if(path==='/api/plans') return json(basicPlans());
    if(path==='/api/batches') return json([...batches.values()].reverse().map(batchData));
    const batchPath=path.match(/^\/api\/batches\/(\d+)(?:\/(pause|resume|retry))?$/);
    if(batchPath) {
      const batch=batches.get(Number(batchPath[1]));
      if(!batch) return fail('未找到示例批次。',404);
      if(method==='POST') batch.mode=batchPath[2]==='pause'?'paused':'active';
      return json({batch:batchData(batch),items:itemData(batch)});
    }
    if(path==='/api/cbridge/direct/plans'&&method==='POST') {
      if(receipts.has(body.creation_request_id)) return json({id:receipts.get(body.creation_request_id)});
      const id=makePlan({...body,created_at:new Date().toISOString()});
      const batch=enqueue(id,body.first_batch_count,'active');
      if(!batch) return fail('示例组合数不足。');
      nextSequence=Math.max(nextSequence,planRecords.get(id).startSequence);
      receipts.set(body.creation_request_id,id);
      const timer=setInterval(()=>{
        if(batch.mode==='active') {
          batch.generated++;
          if(batch.generated===batch.requested_count) {
            batch.mode='done';clearInterval(timer);
            pushes.set('review-'+id,{id:'review-'+id,source:id,mode:'active',size:batch.generated,created_at:batch.created_at,name:body.name});
          }
        }
      },650);
      return json({id});
    }
    const planPath=path.match(/^\/api\/(?:cbridge\/(?:direct\/)?)?plans\/(\d+)(?:\/(matrix|batches|open-output))?$/);
    if(planPath) {
      const record=planRecords.get(Number(planPath[1]));
      if(!record) return fail('未找到示例计划。',404);
      if(planPath[2]==='matrix') {
        const generated=new Set([...batches.values()].filter(batch=>batch.plan_id===record.plan.id)
          .flatMap(batch=>itemData(batch).filter(item=>item.status==='generated').map(item=>item.combination_id)));
        return json({combinations:record.combinations.map(combo=>({...combo,generation_status:generated.has(combo.id)?'generated':'pending'})),a_items:samples('a'),b_items:samples('b')});
      }
      if(planPath[2]==='batches') {
        const batch=enqueue(record.plan.id,Number(body.count),'pending');
        return batch?json(batchData(batch)):fail('示例组合数不足。');
      }
      if(planPath[2]==='open-output') return json({path:record.plan.output_dir});
      if(path.includes('/cbridge/')) return json({enabled:true,link:{source_groups:record.source_groups,plan_setup_duration_ms:14000}});
      return json(record.plan);
    }
    if(path==='/api/starion/push/plans') return json({plans:[...pushes.values()].map(pushData)});
    const pushPath=path.match(/^\/api\/starion\/push\/plans\/([\w-]+)(?:\/(pause|resume))?$/);
    if(pushPath) {
      const model=pushes.get(pushPath[1]);
      if(!model) return fail('未找到示例推送计划。',404);
      if(method==='POST') model.mode=pushPath[2]==='pause'?'paused':'active';
      return json({plan:pushData(model)});
    }
    return fail('外网评审版使用示例素材，此功能在本机工作台完成。',404);
  };

  window.AutoCutBrowserFolders.choose=function (initial) {
    return new Promise(resolve=>{
      const target=state.folderTarget;
      const sourceGroupKey=typeof target==='string' && target.startsWith('folder_') ? target.slice(7) : null;
      const dialog=document.createElement('dialog');
      dialog.className='modal review-picker';
      dialog.setAttribute('aria-labelledby','reviewFolderTitle');
      dialog.innerHTML=`<form method="dialog">
        <div class="modal-header"><h2 id="reviewFolderTitle">选择文件夹</h2></div>
        <div class="review-folder-options">
          ${sourceGroupKey ? '<button type="button" class="button primary" data-local>选择本地文件夹</button><p class="field-help" data-folder-message></p>' : '<p class="field-help">选择示例导出位置。本地导出位置在 Mac 工作台设置。</p>'}
          <label>示例目录<select class="input"></select></label>
          <input type="file" webkitdirectory multiple hidden>
        </div>
        <div class="modal-footer"><button class="button ghost" value="cancel">取消</button><button class="button ghost" value="sample">使用示例目录</button></div>
      </form>`;
      const dropdown=dialog.querySelector('select');
      const chooser=dialog.querySelector('input');
      const message=dialog.querySelector('[data-folder-message]');
      for(const path of sourceGroupKey ? exampleFolders.map(folder) : [output]) dropdown.add(new Option(path,path));
      const defaultFolder=groups.includes(sourceGroupKey)?folder(sourceGroupKey):folder('a');
      dropdown.value=sourceGroupKey ? (exampleFolders.some(key=>folder(key)===initial)?initial:defaultFolder) : output;
      let chosen=null;
      const useLocal=(directoryName,files,handle)=>{
        files=files.filter(fileIsVideo);
        if(!files.length) {
          message.textContent='该文件夹的第一层没有视频，请选择其他文件夹。';
          return;
        }
        const path=localPrefix+sourceGroupKey.toUpperCase()+'/'+directoryName;
        browserFolders.set(path,{handle,files,scanning:null});
        if(handle) void saveHandle(path,handle);
        chosen=path;
        dialog.close('local');
      };
      chooser.addEventListener('change',()=>{
        const files=[...chooser.files];
        const name=files[0]?.webkitRelativePath.split('/')[0] || '所选目录';
        useLocal(name,files.filter(file=>file.webkitRelativePath.split('/').length===2));
        chooser.value='';
      });
      dialog.querySelector('[data-local]')?.addEventListener('click',async()=>{
        message.textContent='';
        if(typeof window.showDirectoryPicker==='function') {
          try {
            const prior=browserFolders.get(initial)?.handle;
            const handle=await window.showDirectoryPicker({id:'autocut-source',mode:'read',...(prior?{startIn:prior}:{})});
            useLocal(handle.name,await fromHandle(handle),handle);
            return;
          } catch(error) {
            if(error.name==='AbortError') return;
            message.textContent='请在浏览器文件选择器中选择本地文件夹。';
          }
        }
        chooser.click();
      });
      dialog.addEventListener('close',()=>{resolve(dialog.returnValue==='sample'?dropdown.value:chosen);dialog.remove();},{once:true});
      document.body.append(dialog);
      dialog.showModal();
    });
  };
})();
