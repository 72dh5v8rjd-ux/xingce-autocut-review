/* HERO: one plan's finished videos, from local export to confirmed library receipt. */
(() => {
  'use strict';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels={queued:'排队中',hashing:'校验文件',uploading:'上传中',merging:'合并文件',registering:'登记成片',done:'平台已接受登记',failed:'失败',unknown:'登记结果待核对',cancelled:'已取消'};
  let host=null,returnFocus=null,timer=null,loading=false,planId=null,files=[],catalog=null,categoryIds=[],selected=new Set(),status={},jobs=[];
  const q=s=>host?.querySelector(s);
  async function api(path,body){
    const response=await fetch('/api/starion/'+path,{headers:{'content-type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)}),signal:AbortSignal.timeout(45000)});
    const value=await response.json();if(!response.ok||value.error)throw Error(value.error||'星策暂未完成这次请求。');return value;
  }
  function message(text,error=false){const el=q('[data-starion-message]');if(el){el.textContent=text;el.classList.toggle('starion-error',error);}const inline=q('[data-starion-login-message]');if(inline){inline.textContent=error?text:'';inline.hidden=!error||!!status.logged_in;}}
  function close(){clearTimeout(timer);host?.remove();host=null;returnFocus?.focus();}
  function selectedFiles(){return files.filter(f=>selected.has(f.combination_id));}
  function renderFiles(){const el=q('[data-starion-files]');if(!el)return;el.innerHTML=files.length?files.map(f=>`<label class="starion-file"><input type="checkbox" data-starion-file="${f.combination_id}" ${selected.has(f.combination_id)?'checked':''} ${f.available?'':'disabled'}><span>${esc(f.name)}${f.available?'':' · 文件已失效'}</span></label>`).join(''):'<p class="muted">本计划还没有可上传的成片，请先完成导出。</p>';}
  function renderCategories(){
    const el=q('[data-starion-categories]');if(!el||!catalog)return;
    let nodes=catalog.categories||[],html='',level=0;
    while(nodes.length){
      const id=categoryIds[level];html+=`<label><span>${level===0?'产品分类':'下级分类'}</span><select class="select" data-starion-category="${level}" aria-label="${level===0?'产品分类':'下级分类'+level}"><option value="">请选择</option>${nodes.map((n,i)=>`<option value="${i}" ${String(n.id)===String(id)?'selected':''}>${esc(n.name)}</option>`).join('')}</select></label>`;
      const node=nodes.find(n=>String(n.id)===String(id));if(!node)break;nodes=node.children||[];level++;
    }
    el.innerHTML=html;
  }
  async function loadCatalog(){
    catalog=await api('catalog');categoryIds=[];renderCategories();
    q('[data-starion-types]').innerHTML=(catalog.video_types||[]).map((n,i)=>`<label><input type="checkbox" data-starion-type="${i}"> ${esc(n.name)}</label>`).join('')||'<span class="muted">当前应用没有可用的视频类型。</span>';
  }
  function renderAccount(){
    q('[data-starion-login-form]').hidden=!!status.logged_in;
    q('[data-starion-session]').hidden=!status.logged_in;
    q('[data-starion-account]').textContent=status.account||'未登录';
    const app=q('[data-starion-app]');app.innerHTML='<option value="">请选择应用</option>'+(status.apps||[]).map(a=>`<option value="${esc(a.app_code)}" ${a.app_code===status.app_code?'selected':''}>${esc(a.app_name||a.app_code)}</option>`).join('');
    q('[data-starion-configuration]').hidden=!status.logged_in||!status.app_code;
    q('[data-starion-start]').disabled=!status.logged_in||!status.app_code;
  }
  function renderJobs(){
    const el=q('[data-starion-jobs]');if(!el)return;
    const activeJobs=jobs.filter(job=>['queued','hashing','uploading','merging','registering'].includes(job.state));
    const recent=jobs.filter(job=>!activeJobs.includes(job)).slice().reverse().slice(0,20);
    el.innerHTML=[...activeJobs,...recent].map(job=>{
      const active=['queued','hashing','uploading','merging','registering'].includes(job.state);
      const fileList=(job.files||[]).map(f=>{const progress=Math.max(0,Math.min(100,Number(f.progress)||0));return `<div class="starion-job-file"><span>${esc(f.name||f.path?.split(/[\\/]/).pop()||'成片')}</span><span>${esc(labels[f.state]||f.state||'')} ${progress?Math.round(progress)+'%':''}</span><progress max="100" value="${progress}" aria-label="成片上传进度"></progress>${f.error?`<p class="starion-error">${esc(f.error)}</p>`:''}${f.material_id?`<small>文件ID：${esc(f.material_id)}</small>`:''}</div>`;}).join('');
      return `<article class="starion-job"><div class="starion-row"><strong>${esc(labels[job.state]||job.state)}</strong>${active?`<button class="button ghost" data-starion-cancel="${esc(job.id)}">取消上传</button>`:''}</div>${fileList}${job.error?`<p class="starion-error">${esc(job.error)}</p>`:''}${job.state==='unknown'?'<p class="starion-error">请在星策成片库核对。为避免重复登记，这条任务不会自动重试。</p>':''}${job.state==='done'?'<p class="starion-success">平台已接受登记，请到星策成片库核对。</p>':''}<small>任务 ${esc(job.id)}</small></article>`;
    }).join('')||'<p class="muted">还没有上传任务。</p>';
  }
  async function poll(){
    if(!host)return;try{jobs=(await api('jobs')).jobs||[];if(host)renderJobs();}catch(error){if(host)message(error.message,true);}finally{if(host)timer=setTimeout(poll,1500);}
  }
  async function action(button,fn){if(loading)return;loading=true;button.disabled=true;const previous=button.textContent;button.textContent='处理中…';message('正在处理，请稍候…');try{await fn();}catch(error){message(error.message,true);}finally{loading=false;if(button.isConnected){button.disabled=false;button.textContent=previous;}if(host)q('[data-starion-start]').disabled=!status.logged_in||!status.app_code;}}
  async function open(id=null){
    if(host){host.focus();return;}planId=id;files=[];catalog=null;categoryIds=[];selected=new Set();returnFocus=document.activeElement;
    host=document.createElement('div');host.className='starion-overlay';host.innerHTML=`<section class="starion-dialog" role="dialog" aria-modal="true" aria-labelledby="starion-title" tabindex="-1"><header class="starion-row"><div><h2 id="starion-title">上传到星策 <small>试验版</small></h2><p class="muted">使用本人账号，将本地成片加入星策成片库。</p></div><button class="button ghost" data-starion-close aria-label="关闭星策上传">关闭</button></header>
      <div class="starion-body"><div class="starion-pane"><h3>1. 登录本人账号</h3><form data-starion-login-form><label>账号<input class="input" name="username" autocomplete="username" required maxlength="200"></label><label>密码<input class="input" name="password" type="password" autocomplete="current-password" required maxlength="256"></label><label class="starion-check"><input name="remember" type="checkbox"> 在此Windows用户下记住登录</label><button class="button primary" type="submit">登录星策</button><p class="starion-error" data-starion-login-message role="alert" hidden></p></form><div data-starion-session hidden><div class="starion-row"><strong data-starion-account></strong><button class="button ghost" data-starion-logout>退出登录</button></div><label>使用应用<select class="select" data-starion-app></select></label><button class="button ghost" data-starion-bind>确认应用</button></div>
      <div data-starion-configuration hidden><h3>2. 选择成片分类</h3><div class="starion-category-grid" data-starion-categories></div><fieldset><legend>视频类型（可多选）</legend><div class="starion-types" data-starion-types></div></fieldset><label>成片名称前缀（选填）<input class="input" data-starion-prefix maxlength="100"></label><label>关联脚本ID（选填）<input class="input" data-starion-script maxlength="100"></label><button class="button ghost" data-starion-reload>刷新分类与类型</button></div></div>
      <div class="starion-pane"><h3>3. 选择要上传的成片</h3>${planId?'<p class="muted">仅列出当前计划的已生成成片。可取消勾选暂不上传的视频。</p><div class="starion-row"><button class="button ghost" data-starion-select-all>全选可用成片</button><button class="button ghost" data-starion-select-none>清空选择</button></div><div class="starion-files" data-starion-files>正在读取计划成片…</div>':'<label>本地视频完整路径<textarea class="input" data-starion-paths rows="5" placeholder="每行一条本地视频完整路径"></textarea></label>'}<p class="muted">本地原片会保留。上传到星策后，千川推送仍在星策中操作。</p><button class="button primary" data-starion-start disabled>开始上传</button><p data-starion-message role="status" aria-live="polite">正在读取账号状态…</p><h3>上传任务</h3><div data-starion-jobs></div></div></div></section>`;
    document.body.append(host);q('.starion-dialog').focus();
    host.addEventListener('keydown',e=>{if(e.key==='Escape'&&!loading)close();if(e.key==='Tab'){const all=[...host.querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter(el=>!el.disabled&&el.getClientRects().length);if(!all.length)return;const first=all[0],last=all.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===q('.starion-dialog'))){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
    q('[data-starion-close]').onclick=()=>{if(!loading)close();};
    q('[data-starion-login-form]').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;action(form.querySelector('button'),async()=>{const password=form.elements.password.value;form.elements.password.value='';status=await api('login',{username:form.elements.username.value,password,remember:form.elements.remember.checked});renderAccount();message('已登录，请选择应用后确认。');});};
    q('[data-starion-logout]').onclick=e=>action(e.currentTarget,async()=>{status=await api('logout',{});catalog=null;categoryIds=[];renderAccount();message('已退出登录。');});
    q('[data-starion-bind]').onclick=e=>action(e.currentTarget,async()=>{status=await api('app',{app_code:q('[data-starion-app]').value});renderAccount();await loadCatalog();message('请选择产品分类、视频类型和成片。');});
    q('[data-starion-reload]').onclick=e=>action(e.currentTarget,async()=>{await loadCatalog();message('分类与类型已刷新，请重新选择。');});
    q('[data-starion-app]').onchange=()=>{if(q('[data-starion-app]').value!==status.app_code){q('[data-starion-configuration]').hidden=true;q('[data-starion-start]').disabled=true;}};
    q('[data-starion-categories]').onchange=e=>{const index=Number(e.target.dataset.starionCategory);if(!Number.isInteger(index))return;let nodes=catalog.categories;for(let n=0;n<index;n++)nodes=nodes.find(v=>String(v.id)===String(categoryIds[n]))?.children||[];categoryIds=categoryIds.slice(0,index);if(e.target.value!=='')categoryIds.push(nodes[Number(e.target.value)].id);renderCategories();};
    if(planId){q('[data-starion-files]').onchange=e=>{const id=Number(e.target.dataset.starionFile);if(e.target.checked)selected.add(id);else selected.delete(id);};q('[data-starion-select-all]').onclick=()=>{selected=new Set(files.filter(f=>f.available).map(f=>f.combination_id));renderFiles();};q('[data-starion-select-none]').onclick=()=>{selected.clear();renderFiles();};}
    q('[data-starion-start]').onclick=e=>action(e.currentTarget,async()=>{
      if(!catalog)throw Error('请先确认应用并读取分类。');
      const video_type_ids=[...host.querySelectorAll('[data-starion-type]:checked')].map(el=>catalog.video_types[Number(el.dataset.starionType)].id);
      if(categoryIds.length<2||!video_type_ids.length)throw Error('请选择完整产品分类及至少一种视频类型。');
      const input={category_ids:categoryIds,video_type_ids,name_prefix:q('[data-starion-prefix]').value.trim(),...(q('[data-starion-script]').value.trim()?{link_script_id:q('[data-starion-script]').value.trim()}:{})};
      if(planId){input.plan_id=planId;input.combination_ids=selectedFiles().map(f=>f.combination_id);if(!input.combination_ids.length)throw Error('请勾选要上传的成片。');}else{input.paths=q('[data-starion-paths]').value.split(/\r?\n/).map(v=>v.trim().replace(/^"|"$/g,'')).filter(Boolean);if(!input.paths.length)throw Error('请填写本地成片完整路径。');}
      const result=await api('jobs',input);jobs=[result.job,...jobs.filter(j=>j.id!==result.job.id)];renderJobs();message('上传任务已开始，可在下方查看进度。');
    });
    q('[data-starion-jobs]').onclick=e=>{const button=e.target.closest('[data-starion-cancel]');if(button)action(button,async()=>{jobs=(await api('jobs/'+encodeURIComponent(button.dataset.starionCancel)+'/cancel',{})).jobs;renderJobs();message('已请求取消，正在核对任务状态。');});};
    try{status=await api('status');if(!host)return;renderAccount();if(status.logged_in&&status.app_code)await loadCatalog();if(planId){files=(await api('plans/'+planId+'/files')).files;selected=new Set(files.filter(f=>f.available).map(f=>f.combination_id));if(host)renderFiles();}message(status.logged_in?'请选择分类、视频类型和成片。':'请先登录本人星策账号。');}catch(error){if(host)message(error.message,true);}if(host)poll();
  }
  window.AutoCutStarion={open,close};
  document.addEventListener('click',e=>{const button=e.target.closest('[data-starion-open]');if(button)open(button.dataset.starionPlan?Number(button.dataset.starionPlan):null);});
})();
