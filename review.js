(() => {
  'use strict';
  const nativeFetch = window.fetch.bind(window);
  const groups = ['a','b','c','d','e','f'];
  const folder = key => '/评审示例/素材组' + key.toUpperCase();
  const output = '/评审示例/成片';
  const names = ['片头','主题引入','场景展示','产品展示','片尾','补充镜头'];
  const date = '2026-12-10T01:20:00.000Z';
  const preferences = {folders:{a:folder('a'),b:folder('b')},source_group_count:2,editor_initials:'AC'};
  const history = Object.fromEntries(groups.map(key => [key,[{name:'素材组'+key.toUpperCase(),path:folder(key),last_used_at:date}]]));
  const watermarkPresets = {items:[],last_used:null};
  const planRecords = new Map();
  const batches = new Map();
  const pushes = new Map();
  const receipts = new Map();
  let nextSequence = 101;
  let nextCombination = 1;
  let nextBatch = 1;
  let nextPlan = 1;
  const samples = key => Array.from({length:5},(_,i)=>{
    const tag=key.toUpperCase()+String(i+1).padStart(2,'0');
    const file_name=tag+' '+names[groups.indexOf(key)]+'.mp4';
    return {id:i+1,label:tag,file_name,display_name:file_name,file_path:folder(key)+'/'+file_name,
      duration:3,has_audio:false,width:360,height:640,size:4680};
  });
  const classify = {category_path:['面部护理','示例素颜霜'],video_type:'AI剧情'};
  const sourceGroup = key => ({key,folder:folder(key),selected_materials:samples(key).map(item=>item.file_path)});
  const allPairs = () => samples('a').flatMap(a=>samples('b').map(b=>({a_path:a.file_path,b_path:b.file_path})));
  const json = (body,status=200) => Response.json(body,{status});
  const fail = (error,status=400) => json({error},status);
  const basicPlans = () => [...planRecords.values()].map(({plan})=>plan).reverse();

  function makePlan({name,source_groups,combination_overrides,theoretical_count,created_at=date,first_batch_count,output_dir=output,starion_requested=classify,start_sequence=nextSequence}) {
    const id = nextPlan++;
    const material = source_groups.map(group=>new Map(samples(group.key).map(item=>[item.file_path,item])));
    const combinations=combination_overrides.map((row,index)=>{
      const parts=source_groups.map(({key},groupIndex)=>material[groupIndex].get(row[key+'_path']) ?? [...material[groupIndex].values()][index%5]);
      const segments=parts.map(item=>({name:item.file_name,path:item.file_path,label:item.label,duration:item.duration}));
      const [a,b]=parts;
      return { id:nextCombination++,plan_id:id,a_id:a.id,b_id:b.id,a_label:a.label,b_label:b.label,a_name:a.file_name,b_name:b.file_name,
        label:parts.map(item=>item.label).join(' + '),plan_sequence:index+1,included_in_target:1,generation_status:'pending',
        export_sequence:null,segments };
    });
    const plan={id,name,mode:'abcd-direct',created_at,first_batch_count,output_dir,output_format:'mp4',resolution:'1080x1920',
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
    const batch={id,plan_id:planId,plan_name:record.plan.name,batch_no:order,requested_count:count,created_at,mode,generated,items:selected};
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
    const files=record.combinations.slice(0,size).map((item,index)=>({
      id:'video-'+item.id,source_combination_id:item.id,name:String(index+1).padStart(4,'0')+' '+item.label+'.mp4',
      state:index<done?'done':index<done+failed?'failed':'uploading',poster_url:'./examples/cover.jpg',
    }));
    return {id,source_plan_id:source,name:model.name,created_at,source_generated_count:size,source_classification:record.classification,
      paused:mode==='paused',source_push_stats:{total:size,done,failed,active:mode==='active'?size-done:0},files,source_issues:{items:[]}};
  }

  [
    ['失败示例','failed',6,5],
    ['暂停示例','paused',12,4],
    ['待处理示例','pending',8,0],
    ['进行中示例','active',16,4],
    ['已生成示例','done',12,12],
  ].forEach(([name,mode,total,generated],index)=>{
    const planId=makePlan({name,source_groups:groups.slice(0,2).map(sourceGroup),combination_overrides:allPairs(),
      first_batch_count:total,start_sequence:1+index*20});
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
      return entry===undefined ? fail('找不到这条真实记录。',404) : json(entry);
    }
    if(!path.startsWith('/api/')&&path!=='/health') return nativeFetch(input,options);
    const method=options.method||'GET';
    let body={};
    if(options.body&&typeof options.body==='string') {
      try{body=JSON.parse(options.body);}catch{return fail('请求内容无效。');}
    }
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
        const preset={...body,id:'preset-'+(watermarkPresets.items.length+1),created_at:new Date().toISOString()};
        watermarkPresets.items.unshift(preset);
        watermarkPresets.last_used=preset;
      }
      return json(watermarkPresets);
    }
    if(path.startsWith('/api/settings/watermark-presets/')&&method==='DELETE') {
      const id=decodeURIComponent(path.split('/').at(-1));
      watermarkPresets.items=watermarkPresets.items.filter(preset=>preset.id!==id);
      return json(watermarkPresets);
    }
    if(path==='/api/scan') {
      const key=groups.find(group=>folder(group)===body.path);
      const items=key?samples(key):[];
      return json({folder:body.path,count:items.length,items,failed:[],incomplete:false});
    }
    if(path==='/api/cbridge/video-durations') return json({durations:Object.fromEntries((body.paths||[]).map(path=>[path,3]))});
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

  // The browser replaces the native folder panel with a selection of bundled examples.
  window.webkit={messageHandlers:{chooseFolder:{postMessage(initial) {
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog');
      dialog.className='modal review-picker';
      dialog.setAttribute('aria-labelledby','reviewFolderTitle');
      dialog.innerHTML='<form method="dialog"><div class="modal-header"><h2 id="reviewFolderTitle">选择示例文件夹</h2></div><label>示例目录<select class="input"></select></label><div class="modal-footer"><button class="button ghost" value="cancel">取消</button><button class="button primary" value="select">选择</button></div></form>';
      const dropdown=dialog.querySelector('select');
      for(const path of [...groups.map(folder),output]) dropdown.add(new Option(path,path));
      const target=state.folderTarget;
      dropdown.value=target==='output_dir'?output:groups.includes(target?.slice(7))?folder(target.slice(7)):initial||output;
      dialog.addEventListener('close',()=>{resolve(dialog.returnValue==='select'?dropdown.value:null);dialog.remove();},{once:true});
      document.body.append(dialog);
      dialog.showModal();
    });
  }}}};
})();
