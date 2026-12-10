(() => {
  const index=new Map(Object.values(window.AutoCutExampleMedia).flatMap(group=>group.files.map(file=>[file.id,file])));
  const ids=(new URLSearchParams(location.search).get('clips')??'').split(',');
  const clips=ids.map(id=>index.get(id)).filter(Boolean);
  const player=document.getElementById('player');
  const heading=document.getElementById('heading');
  const caption=document.getElementById('caption');
  const controls=document.getElementById('clips');
  if(!clips.length) {
    player.hidden=true;
    caption.textContent='找不到该视频。';
    return;
  }
  let current=0;
  heading.textContent=clips.length===1?'视频预览':'组合预览';
  const buttons=clips.length===1?[]:clips.map((clip,i)=>{
    const button=document.createElement('button');
    button.textContent=(i+1)+' · '+clip.name;
    button.addEventListener('click',()=>show(i,true));
    controls.append(button);
    return button;
  });
  function show(i,play=false) {
    current=i;
    const clip=clips[i];
    player.src=clip.url;
    player.poster=clip.poster;
    caption.textContent=(clips.length>1?`第 ${i+1} / ${clips.length} 段 · `:'')+clip.name;
    buttons.forEach((button,index)=>button.setAttribute('aria-pressed',String(index===i)));
    if(play) void player.play().catch(()=>{});
  }
  player.addEventListener('ended',()=>{if(current+1<clips.length)show(current+1,true);});
  player.addEventListener('error',()=>{caption.textContent='视频加载失败，请刷新后重试。';});
  show(0);
})();
