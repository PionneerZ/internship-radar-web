'use strict';
window.RadarPublication={
 result(value){return {ok:true,status:200,json:async()=>value}},
 async live(path,timeout){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try{
   const response=await fetch(this.origin+'/api/live-'+path,{
    cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal
   });
   if(!response.ok)throw Error('实时连接暂不可用');
   return await response.json();
  }finally{clearTimeout(timer)}
 },
 async latest(){
  const status=await this.live('status',9000);
  const current=this.shown;
  const valid=s=>s?.read_only===true&&s.mode==='live'&&
   ['collected_at','published_at','finance_published_at'].every(k=>
    Number.isFinite(Date.parse(s[k]))&&(!current?.[k]||Date.parse(s[k])>=Date.parse(current[k])));
  if(!valid(status))throw Error('实时资料正在更新');
  if(current&&status.published_at===current.published_at&&status.finance_published_at===current.finance_published_at)
   return status;
  const bundle=await this.live('board',38000);
  if(!valid(bundle.status)||bundle.status.published_at!==bundle.data?.generated_at||
     bundle.status.finance_published_at!==bundle.finance?.generated_at||
     !Array.isArray(bundle.data.jobs)||!Array.isArray(bundle.finance.jobs)||
     bundle.finance.profile?.resume_screen||bundle.data.reading_queue?.saved_article_view)
   throw Error('公开资料待核对');
  this.bundle=bundle;
  return bundle.status;
 },
 async read(name){
  const embedded=document.getElementById('publication-initial-'+name);
  if(embedded){
   embedded.remove();
   const value=JSON.parse(embedded.textContent);
   if(name==='status'&&this.origin&&location.hostname==='pionneerz.github.io'){
    setTimeout(()=>checkBackground(),350);
   }
   return this.result(value);
  }
  if(name==='status'&&this.origin&&location.hostname==='pionneerz.github.io'){
   try{return this.result(await this.latest())}
   catch{if(this.shown)this.update({...this.shown,mode:'retained'})}
  }
  if((name==='finance'||name==='data')&&this.bundle)return this.result(this.bundle[name]);
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch('./data/'+name+'.json?v='+Math.floor(Date.now()/60000),{cache:'no-store',signal:controller.signal});
   if(!response.ok)throw Error('快照暂时无法更新（'+response.status+'）');
   const data=await response.json();
    if(name==='status'){
     if(this.shown&&Date.parse(data.published_at)<Date.parse(this.shown.published_at))return this.result(this.shown);
     this.bundle=null;
    }
    return this.result(data);
  }finally{clearTimeout(timer)}
 },
 markUnavailable(){
  for(const id of ['status','runtime']){
   const el=document.getElementById(id);
   if(el)el.textContent='暂时无法检查新快照 · 已保留页面上的结果';
  }
 },
 update(s){
  this.shown=s;
 const box=document.getElementById('publication-status');if(!box)return;
 const at=new Date(s.snapshot_at),collected=new Date(s.collected_at||''),age=Date.now()-at.getTime(),sourceAge=Date.now()-collected.getTime(),stale=!Number.isFinite(age)||age>3600000||!Number.isFinite(sourceAge)||sourceAge>3600000;
 const label=Number.isFinite(at.getTime())?at.toLocaleString('zh-CN',{hour12:false}):'时间未知';
  const live=s.mode==='live';
  box.replaceChildren();const strong=document.createElement('strong');
  strong.textContent=stale?'最近成功快照 · 可能已过时':live?'已同步 · 每分钟检查':s.mode==='retained'?'重连中 · 保留最近结果':'固定共享站 · 自动保存';
  const span=document.createElement('span');span.textContent=(live?'岗位更新 ':'快照生成 ')+label+' · 消息采集 '+(Number.isFinite(collected.getTime())?collected.toLocaleString('zh-CN',{hour12:false}):'时间未知');
 box.append(strong,span);box.classList.toggle('stale',stale);
  for(const id of ['status','runtime']){const el=document.getElementById(id);if(el)el.textContent=stale?'快照或消息采集已超过 1 小时 / 时间未知，请核对原文':s.source_status==='failed'?'最近采集失败 · 已保留成功结果':'只读共享';}
}};

RadarPublication.origin="https://internship-radar-pionneerz.wavyjade4.chatgpt.site";
