'use strict';
// Pure presentation; the owning page keeps its existing data-refresh loop.
window.ReadingQueue = (() => {
 const el=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!=null)n.textContent=value;return n;};
 const time=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'暂无记录';
 const workplaceField=/^(?:[【\[]\s*)?(?:实习(?:地点|地址|城市)|工作(?:地点|地址|城市)|办公(?:地点|地址)|具体地址|地点|坐标|base(?:\s*地点?)?|location)\s*(?:[】\]]\s*[:：]?\s*(.*)|[:：]\s*(.*))?$/i;
 const unavailableFact=/^(?:未知|未注明|未披露|待确认|待核|待定|机构未知|机构待核|待核对公司|公司待识别|团队待核|地点未注明|[-—])$/;
 const usable=value=>typeof value==='string'&&value.trim()&&!unavailableFact.test(value.trim())?value.trim():'';
 function jobWorkplace(job){
   const cities=[...new Set((job.cities?.length?job.cities:(job.city||'').split(/\s*\/\s*/)).map(usable).filter(Boolean))];
   const lines=(job.original||'').split(/\r?\n/).map(line=>line.trim().replace(/^(?:[•·●-]|[（(]?(?:\d{1,2}|[一二三四五六七八九十]{1,3})[、.．）)])\s*/,''));
   const excerpts=[];
   for(const [index,line] of lines.entries()){
    const match=workplaceField.exec(line);
    if(!match)continue;
    const inline=match[1]||match[2];
    const possible=inline||lines.slice(index+1).find(Boolean)||'';
    const value=usable(possible.split(/[；;]\s*(?=(?:联系人|简历|投递|邮箱|微信|面试|宣讲))/)[0]);
    if(!value||value.length>150||/[:：@]|(?:面试|宣讲)(?:地点|地址|现场)|^https?:\/\//i.test(value))continue;
    if(!inline&&!cities.some(city=>value.includes(city)))continue;
    if(value!==cities.join(' / ')&&value!=='不限')excerpts.push(value);
   }
   if(job.location_flexibility_quote)excerpts.unshift(job.location_flexibility_quote);
   return {place:job.location_flexibility_quote?'地点不限':cities.join(' / '),quotes:[...new Set(excerpts)]};
 }
 function jobFacts(job,{company,team}={}){
   const block=el('dl','job-core');
   const employer=usable(company)||usable(job.company);
   const hiringTeam=usable(team)||usable(job.team);
   const {place,quotes}=jobWorkplace(job);
   const address=el('dd','place');
   address.append(el('strong','',place||quotes[0]||'地点待取得'));
   for(const quote of place?quotes:quotes.slice(1))address.append(el('span','job-fact-note',quote));
   const identity=el('dd','company',employer||'机构待取得');
   if(hiringTeam&&hiringTeam!==employer)identity.append(el('span','job-fact-note',hiringTeam));
   block.append(el('dt','','招聘机构'),identity,el('dt','','实习地点'),address);
   return block;
 }
 function jobRoutes(job){
   if(Array.isArray(job.role_evidence?.routes))return job.role_evidence.routes;
   return [job.application_url,...(job.emails||(job.email?[job.email]:[])).map(email=>'mailto:'+email)].filter(Boolean);
 }
 function applicationLinks(job){
   const links=el('span','job-application-links');
   for(const route of jobRoutes(job)){
    if(!/^https:\/\/|^mailto:[^?\s]+@[^?\s]+$/i.test(route))continue;
    const email=route.startsWith('mailto:');
    const a=el('a','',email?route.slice(7):'打开岗位投递页 ↗');
    a.href=route;
    if(!email){a.target='_blank';a.rel='noopener noreferrer';}
    links.append(a);
   }
   return links;
 }
 function jobEvidence(job,{duties,requirements,attendance,duration,start,opening}={}){
    const block=el('dl','job-evidence');
   const add=(label,value)=>{
    const field=el('dd');
    field.append(value);
    block.append(el('dt','',label),field);
    return field;
   };
   function quotes(label,values,missing){
    const facts=[...new Set((values||[]).map(usable).filter(Boolean))];
    if(!facts.length){add(label,el('span','job-evidence-empty',missing));return;}
    const list=el('ul','job-clauses');
    for(const fact of facts.slice(0,2))list.append(el('li','',fact));
    const field=add(label,list);
    if(facts.length<=2)return;
    const details=el('details','job-more-clauses');
    const rest=el('ul','job-clauses');
    for(const fact of facts.slice(2))rest.append(el('li','',fact));
    details.append(el('summary','',`其余 ${facts.length-2} 条`),rest);
    field.append(details);
   }
   quotes('工作内容',job.role_evidence?.duties??duties,'正文职责待取得');
   quotes('应聘要求',job.role_evidence?.requirements??requirements??job.requirements,'原文要求待取得');
   const when=[usable(attendance)||usable(job.days),usable(duration)||usable(job.months),
               usable(start)||usable(job.start)].filter(Boolean);
   const pay=usable(job.pay)||usable(job.salary);
   if(pay)when.push('补贴 '+pay);
   if(when.length)add('实习安排',[...new Set(when)].join(' · '));
   const status=[job.deadline&&`截止 ${job.deadline}`,usable(opening)].filter(Boolean);
   if(status.length)add('招聘状态',status.join(' · '));
   const links=applicationLinks(job);
   const method=add('投递方式',links.childElementCount?links:el('span','job-evidence-empty','未取得可核实的投递入口'));
   if(links.childElementCount&&usable(job.application_note))method.append(el('p','job-application-note',job.application_note));
   return block;
 }
 function jobSourceOptions(){
   return window.RadarPublication?{ownerLink:'https://pionneerz.github.io/internship-radar-web/owner.html'}:{showGroupNames:true};
 }
 function sourceLabel(source,catalog,{showGroupNames=false}={}){
  const name=source.name||'',kind=source.kind||'',url=source.url||'';
  const local=location.port==='18936'&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  const group=catalog?.groups?.find(g=>g.name===name||(source.id&&g.id===source.id));
  if(group||source.wechat_kind==='group'||kind.startsWith('群')||source.read_status==='group_text'||name==='招聘微信群'){
   const groupName=group?.name||name;
   return (local||showGroupNames)&&groupName&&groupName!=='招聘微信群'?'微信群 · '+groupName:'招聘微信群';
  }
  const isArticle=/^https?:\/\/mp\.weixin\.qq\.com\//i.test(url);
  const account=source.wechat_kind==='followed_account'||kind.startsWith('公众号')||catalog?.accounts?.some(a=>a.name===name);
  let label='来源待核实';
  if(account)label='公众号';
  else if(kind.startsWith('机构官方招聘'))label='官方招聘';
  else if(kind==='学校就业网')label=kind;
  else if(isArticle)label='微信文章';
  else if(url||name)label='第三方转载';
  const showName=local||account||(url&&!isArticle)||label==='官方招聘'||label==='学校就业网';
  return showName&&name&&name!==label?label+' · '+name:label;
 }
 function sourceRow(sources,catalog,options){
  const row=el('div','rq-job-sources');
  const labels=[...new Set(sources.map(source=>sourceLabel(source,catalog,options)))];
  row.append(el('span','rq-source-label','来源'));
   const visible=labels.filter((label,index)=>index<2||(options?.showGroupNames&&label.startsWith('微信群 · ')));
   for(const label of visible)row.append(el('span','rq-source-chip',label));
  if(!labels.length)row.append(el('span','rq-source-chip','来源待核实'));
   if(labels.length>visible.length)row.append(el('span','rq-source-more',`另 ${labels.length-visible.length} 个来源`));
  if(options?.ownerLink&&labels.includes('招聘微信群')){
   const owner=el('a','rq-source-more','登录查看群名');
   owner.href=options.ownerLink;
   row.append(owner);
  }
  return row;
 }
 const topics={finance:'金融线索',product:'产品线索',roundup:'混合汇总',other:'方向待判'};
 const directions={finance:'金融与咨询',product:'产品',mixed:'金融与产品',other:'其他岗位',unknown:'方向待确认'};
 const kinds={internship:'实习招聘',roundup:'岗位汇总',employment:'全职招聘',recruitment:'招聘 · 性质待确认',
              exam:'招考与专项',update:'面试与录取进度',career:'求职资料与活动',news:'资讯与通知',unknown:'类型待确认'};
 const bases={title:'标题',card:'原卡片',body:'已取得的正文',none:'缺少有效材料'};
 const stages={queued:'排队等读取',verification:'实际触发验证',parse:'正文解析失败',images:'文章图片待补',media_review:'内嵌视频待复核',complete:'已读全',location_skipped:'明确异地已跳过'};
 const unread=a=>a.stage!=='complete'&&a.stage!=='location_skipped';
 const filtered=a=>unread(a)&&a.read_priority==='skip';
 const priority=a=>unread(a)&&a.read_priority==='focus';
 const sample=a=>unread(a)&&a.read_priority==='sample';
 const direction=a=>unread(a)&&(a.classification?a.classification.state==='classified'&&['finance','product','mixed'].includes(a.classification.direction):a.read_priority==='clue');
 const pending=a=>priority(a)||(unread(a)&&!filtered(a)&&['automatic','cooldown','limited'].includes(a.action?.mode));
 const bodyPending=a=>a.stage!=='images'&&a.stage!=='media_review';
 function pendingCounts(rows){
  const images=rows.filter(a=>a.stage==='images').length;
  const media=rows.filter(a=>a.stage==='media_review').length;
  return {total:rows.length,body:rows.length-images-media,images,media};
 }
 const pendingText=counts=>`正文 ${counts.body} · 文章图片 ${counts.images}${counts.media?` · 视频待复核 ${counts.media}`:''}`;
 function weekQueue(q){
  if(!q?.items)return null;
   return {priority:q.items.filter(priority).length,sample:q.items.filter(sample).length,classified:q.items.filter(direction).length,...pendingCounts(q.items.filter(pending))};
 }
 function readingAction(a){
   return a.action||{label:a.stage_label,next_action:a.reason,retry_at:a.next_retry_at};
 }
 const previewRank=a=>a.excerpt_kind==='body'?2:a.card_evidence?1:0;
 function previewKey(a){
  if(!unread(a)||filtered(a)||a.excerpt_kind!=='card'||a.title.length>=280||a.excerpt.length>=850)return '';
  const title=a.title.replace(/\s+/g,' ').trim(),excerpt=a.excerpt.replace(/\s+/g,' ').trim();
  return title&&excerpt.length>=20?JSON.stringify([title,excerpt]):'';
 }
 function groupPreviews(articles){
  const groups=[],previews=new Map();
  for(const a of articles){
   const key=previewKey(a);
   if(previews.has(key)){previews.get(key).others.push(a);continue;}
   const group={first:a,key,others:[]};
   groups.push(group);
   if(key)previews.set(key,group);
  }
  return groups;
 }
 const cluePools={core:'核心投研',quant:'交易量化',primary:'一级投行',adjacent:'战略咨询及相邻',unassigned:'细分待确认'};
 const clueStates=new WeakMap();
 function mountClues(jobs,queue,topic,known=[],catalog){
  if(!jobs||!queue)return;
  let s=clueStates.get(jobs);
  if(s?.queue===queue&&s?.known===known)return;
  if(!s){
   const panel=el('section','rq-clues');panel.id='role-clues';panel.setAttribute('aria-labelledby','role-clues-title');
   const title=el('h2','','岗位线索');title.id='role-clues-title';
   const status=el('p','rq-muted'),heading=el('div','rq-clues-head');
   const toggle=el('button','rq-clue-toggle');toggle.type='button';toggle.setAttribute('aria-controls','role-clues-controls');
   heading.append(title,toggle);
   const controls=el('div','rq-clue-controls');controls.id='role-clues-controls';
   const period=el('select'),periodLabel=el('label','','时间');
   period.setAttribute('aria-label',periodLabel.textContent);
   for(const [value,label] of [['week','近七天'],['all','含历史']]){
    const option=el('option','',label);option.value=value;period.append(option);
   }
   periodLabel.append(period);
   const pool=el('select'),poolLabel=el('label','','方向');pool.setAttribute('aria-label',poolLabel.textContent);poolLabel.append(pool);
   const search=el('input'),searchLabel=el('label','','机构或岗位');search.type='search';search.placeholder='搜索岗位线索';searchLabel.append(search);
   controls.append(periodLabel,poolLabel,searchLabel);
   const result=el('span','rq-muted');result.setAttribute('role','status');
   const list=el('div','rq-clue-list');
   const more=el('button','rq-clue-toggle','显示更多');more.type='button';
   panel.append(heading,status,controls,list,result,more);
   (jobs.querySelector('#inbox')||jobs.querySelector('.page-heading'))?.after(panel);
   if(!panel.isConnected)jobs.prepend(panel);
   s={panel,status,controls,toggle,list,period,pool,search,result,more,expanded:false,limit:12};
   clueStates.set(jobs,s);
   toggle.onclick=()=>{
    s.expanded=!s.expanded;renderClues(s);
    if(s.expanded)period.focus({preventScroll:true});
   };
   for(const [field,event] of [[period,'change'],[pool,'change'],[search,'input']])
    field.addEventListener(event,()=>{s.limit=12;renderClues(s);});
   more.onclick=()=>{
    const prior=s.list.children.length;
    s.limit+=12;renderClues(s);s.list.children[prior]?.querySelector('a')?.focus({preventScroll:true});
   };
  }
  Object.assign(s,{queue,known,topic,catalog});
  const localJobs=new Set(known.map(j=>j.id));
  const visible=a=>unread(a)&&!filtered(a)&&a.role_clue?.topic===topic&&![
   a.card_evidence,...(a.read_priority==='clue'?a.official_matches||[]:[]),
  ].some(match=>match?.topic===topic&&localJobs.has(match.job_id));
  s.week=(queue.items||[]).filter(visible);
  s.history=(queue.retained_items||[]).filter(visible);
  const selected=s.pool.value;
  s.pool.replaceChildren(el('option','','全部方向'));s.pool.options[0].value='';
  const pools=[...new Set([...s.week,...s.history].map(a=>a.role_clue.pool))];
  for(const key of pools.sort((a,b)=>Object.keys(cluePools).indexOf(a)-Object.keys(cluePools).indexOf(b))){
   const option=el('option','',cluePools[key]||key);option.value=key;s.pool.append(option);
  }
  s.pool.value=pools.includes(selected)?selected:'';
  renderClues(s);
 }
 function renderClues(s){
  s.panel.hidden=!s.week.length&&!s.history.length;
  s.toggle.setAttribute('aria-expanded',String(s.expanded));
  s.toggle.textContent=s.expanded?'收起线索':`查看全部 · ${s.week.length+s.history.length} 条`;
  s.controls.hidden=!s.expanded;
  s.status.hidden=!s.expanded;
  s.panel.querySelector('h2').textContent=s.expanded?'岗位线索':'待补全线索';
  s.list.replaceChildren();
  if(!s.expanded){
   s.result.textContent='';
   s.more.hidden=true;
   return;
  }
  s.status.textContent=`近七天 ${s.week.length} 条 · 按标题或卡片归类，岗位资料待核`;
  const needle=s.search.value.trim().toLocaleLowerCase();
  const pool=s.pool.value;
  const source=s.period.value==='all'?[...s.week,...s.history]:s.week;
  const rows=source.filter(a=>(!pool||a.role_clue.pool===pool)&&(!needle||
   [a.role_clue.heading,a.role_clue.label,a.title].join(' ').toLocaleLowerCase().includes(needle)))
   .sort((a,b)=>Number(a.role_clue.pool==='unassigned')-Number(b.role_clue.pool==='unassigned')||
    String(b.seen_at||'').localeCompare(a.seen_at||''));
  const groups=groupPreviews(rows),limit=s.limit;
  for(const {first:a,others} of groups.slice(0,limit)){
   const clue=a.role_clue,card=el('article','rq-clue');card.dataset.cluePool=clue.pool;
   const label=el('div','rq-clue-label');
   label.append(el('span','',cluePools[clue.pool]||clue.pool),el('span','rq-muted',clue.label===clue.pool?'':clue.label));
   const title=el('h3');
   if(a.url)title.append(originalLink(a,clue.heading||a.title));else title.textContent=clue.heading||a.title;
   const evidence=[clue.cities.join(' / ')||'地点待核',clue.basis==='card'?'卡片线索':'标题线索',time(a.seen_at)];
   if(others.length)evidence.push(`${others.length+1} 条相同预览`);
    card.append(label,title,sourceRow([{name:a.account,url:a.url}],s.catalog),el('p','rq-muted',evidence.join(' · ')));
   s.list.append(card);
  }
  s.result.textContent=s.expanded?(groups.length?`显示 ${Math.min(groups.length,limit)} / ${groups.length} 条线索`:'没有符合筛选的线索。'):'';
  s.more.hidden=groups.length<=limit;
 }
 function jobLink(evidence){
  const finance=evidence.topic==='finance';
  const path=window.RadarPublication?(finance?'./':'./product.html'):(finance?'/finance':'/');
  const url=new URL(path,location.href);url.searchParams.set('job',evidence.job_id);return url.href;
 }
 const lanes={messages:['微信群和公众号',120],body:['微信正文',60],offline:['本机缓存与群文件',300],article_images:['文章图片',300],group_images:['群图片',1800],public_sources:['已登记招聘网站',1800],weread:['微信读书实测',60]};
  const chinaDateFormat=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai'});
  const chinaDate=value=>chinaDateFormat.format(value);
  function jobTime(value){
   if(typeof value!=='string'||!value)return NaN;
   const iso=value.trim().replace(' ','T');
   if(/^\d{4}-\d{2}-\d{2}$/.test(iso))return Date.parse(iso+'T00:00:00+08:00');
   return Date.parse(/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(iso)?iso+'+08:00':iso);
  }
  function decisionInWindow(j,board,publishedOnly=false){
   if(!publishedOnly&&j.outside_current_scan)return false;
   const from=jobTime(board?.window_start),to=jobTime(board?.window_end);
   const clocks=publishedOnly?[j.published_at]:
    [j.published_at,j.article_published_at,j.forwarded_at,j.posted_at,j.first_discovered_at,j.first_seen_at];
   return clocks.some(value=>{
    const at=jobTime(value),last=typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?at+86399999:at;
    return at<=to&&last>=from;
   });
  }
 function decisionCandidate(j){
  return j.bucket!=='明显不符'&&j.category!=='lead'&&j.decision?.opening!=='closed'&&
    !j.decision?.missing?.some(key=>key==='direction'||key==='location');
 }
 function decisionReady(j){
  return decisionCandidate(j)&&j.decision?.information_ready===true;
 }
 function decisionNeedsInformation(j){
  return decisionCandidate(j)&&decisionMissing(j).length>0;
 }
 function decisionNew(j){
   const at=jobTime(j.decision?.first_ready_at);
  return decisionCandidate(j)&&j.decision?.ready===true&&Number.isFinite(at)&&chinaDate(at)===chinaDate(Date.now());
 }
 function decisionOpen(j){
  return decisionCandidate(j)&&j.decision?.opening==='open';
 }
 const missingFields={company:'机构',role:'具体岗位',duties:'工作职责',requirements:'任职条件',location:'地点'};
 function decisionMissing(j){
  return (j.decision?.information_missing||[]).map(key=>missingFields[key]).filter(Boolean);
 }
 function decisionToday(j){
  if(!decisionReady(j))return false;
   const discovered=jobTime(j.first_discovered_at||j.first_seen_at);
  const deadline=Date.parse((j.deadline||'')+'T23:59:59+08:00')-Date.now();
   const changed=jobTime(j.changes?.[j.changes.length-1]?.at);
  return (Number.isFinite(discovered)&&chinaDate(discovered)===chinaDate(Date.now()))||
    (deadline>=0&&deadline<=7*86400000)||(Number.isFinite(changed)&&chinaDate(changed)===chinaDate(Date.now()));
 }
 const auditStatuses={complete:'正文和原图已齐',body_pending:'待取正文',images_pending:'待补原图',
  ocr_pending:'待识别图片',access_pending:'访问受阻',review_pending:'待复核',removed:'原文已撤'};
 function readingTally(reading){
  if(!reading)return '';
   return [`${auditStatuses.complete} ${reading.complete}/${reading.total}`,
    ...Object.entries(auditStatuses).filter(([key])=>key!=='complete'&&reading[key]>0).map(([key,label])=>`${label} ${reading[key]}`)].join(' · ');
 }
  function auditButton(label,onSource,scope){
   const button=el('button','rq-audit-button',label);button.type='button';
   if(scope?.name)button.setAttribute('aria-label',scope.name+' · '+label);
   button.onclick=()=>onSource(scope);return button;
  }
 function subscriptionAudit(audit,previous,onSource){
  const detail=el('details','rq-subscription-audit');
  detail.open=Boolean(previous?.open);
  const expanded=new Set(Array.from(previous?.querySelectorAll('.rq-observed[open]') || [], n=>n.dataset.publisher));
  const connected=audit.accounts.filter(a=>a.listing_state==='latest').length;
  const unindexed=audit.observed_unindexed||0;
  const confirmed=audit.recovered_articles+unindexed;
  const missing=unindexed?` · 已确认漏收、待找原文链接 ${unindexed} 篇`:'';
  const gap=confirmed?` · 至少漏收 ${confirmed} 篇`:'';
  detail.append(el('summary','',`${audit.from.slice(5,10).replace('-','月')}日起 · ${audit.accounts.length} 个公众号对账${gap}`),
   el('p','',`本机原有 ${audit.local_articles} 篇 · 补回链接 ${audit.recovered_articles} 篇${missing} · 核对至 ${time(audit.checked_at)}`));
  if(audit.reading)detail.append(el('p','',readingTally(audit.reading)));
  detail.append(el('p','',`${connected}/${audit.accounts.length} 个号已核查封面推送。漏收总数待完整历史清单核定。`));
  const list=el('ul','rq-source-rows');
  for(const a of audit.accounts){
   const row=el('li');
   const local=a.local_articles?`本机 ${a.local_articles} 篇 · 最新 ${time(a.local_at)}`:'本机无记录';
   const latest=a.latest_check_at?`封面推送已查 ${time(a.latest_check_at)}`:a.listing_state==='identified'?'待验证推送接口':'待核对账号';
   row.append(el('strong','',a.name),el('span','',local));
   if(a.recovered_articles)row.append(el('span','',`补回链接 ${a.recovered_articles} 篇`));
   if(a.reading?.total)row.append(el('span','',readingTally(a.reading)));
   if(a.group_shared_articles>0)row.append(el('span','',`群内转发 ${a.group_shared_articles} 篇 · ${a.group_shared_complete} 篇已读全`));
   row.append(el('span','',latest));
   if(a.reading?.total)row.append(auditButton('查看文章',onSource,{kind:'account',name:a.name}));
   if(a.observed_unindexed){
    const label=`待找原文链接 ${a.observed_unindexed} 篇`;
    if(a.observed_titles?.length){
     const gap=el('details','rq-observed');
     gap.dataset.publisher=a.name;
     gap.open=expanded.has(a.name);
     gap.append(el('summary','rq-intake-warning',label));
     const titles=el('ul');
     for(const post of a.observed_titles){
      const item=el('li');
      item.append(el('span','',post.published_on || '日期待核'),el('span','',post.title));
      titles.append(item);
     }
     gap.append(titles);
     row.append(gap);
    }else row.append(el('span','rq-intake-warning',label));
   }
   list.append(row);
  }
  detail.append(list);
  return detail;
 }
  function groupAudit(g,open,onSource){
  const since=g.from.slice(5,10).replace('-','月');
  const observed=`${since}日起 · ${g.groups} 个群本机 ${g.local_messages} 条消息`;
  if(!Number.isInteger(g.articles_total)){
   return el('span','',g.sync_gaps?`${observed} · ${g.sync_gaps} 个群等待同步`:observed);
  }
  const detail=el('details','rq-group-audit');
  detail.open=Boolean(open);
  detail.append(el('summary','',`${observed} · 群内文章 ${g.articles_complete}/${g.articles_total} 篇已读全`));
  if(g.reading)detail.append(el('p','',readingTally(g.reading)));
  detail.append(el('p','',`群图片 ${g.image_complete}/${g.image_total} 张原图已识别 · 仅缩略图 ${g.image_thumbnail_only} 张`));
   if(g.articles_total)detail.append(auditButton('查看群内文章',onSource,{kind:'group'}));
  if(g.sync_gaps)detail.append(el('p','rq-intake-warning',`${g.sync_gaps} 个群有新会话待同步。`));
  if(g.details?.length){
   const list=el('ul','rq-source-rows');
   for(const group of g.details){
    const row=el('li');
    row.append(el('strong','',group.name),
     el('span','',`${group.local_messages} 条本机消息${group.latest_at?' · '+time(group.latest_at):''}`));
    if(group.reading.total)row.append(el('span','',readingTally(group.reading)));
    if(group.image_total)row.append(el('span','',`群图片 ${group.image_complete}/${group.image_total} 张已识别`));
    if(group.image_thumbnail_only)row.append(el('span','',`仅缩略图 ${group.image_thumbnail_only} 张`));
    if(group.local_sync_gap)row.append(el('span','rq-intake-warning','有新会话待同步'));
     if(group.reading.total)row.append(auditButton('查看文章',onSource,{kind:'group',name:group.name}));
    list.append(row);
   }
   detail.append(list);
  }
  return detail;
 }
  function intakeStatus(queue,previous,onSource){
  if(!queue?.intake)return null;
  const q=queue,i=q.intake,w=q.independent;
  const line=el('div','rq-intake');line.setAttribute('aria-label','微信来源与正文状态');
  line.append(el('strong','','微信采集 '+time(i.collected_at)),
   el('span','',`群聊最新 ${time(i.group_at)} · 本机公众号最新 ${time(i.account_at)} · 近七天 ${i.accounts_with_messages}/${i.account_total} 个号入库`));
  const reconciled=i.reconciliation_reading;
  if(reconciled){
   const since=reconciled.from.slice(5,10).replace('-','月');
   const unindexed=reconciled.observed_unindexed?` · 另有 ${reconciled.observed_unindexed} 篇待找原文链接`:'';
   const tally=el('div','rq-reconciliation');
   tally.append(el('strong','',`${since}日起对账`),el('span','',readingTally(reconciled)+unindexed));
    const sub=i.subscription_audit, mine=sub?.reading;
    if(mine&&mine.body_pending<=reconciled.body_pending){
     tally.append(el('span','', '待补正文中，关注号 '+mine.body_pending+' 篇，群独有 '+(reconciled.body_pending-mine.body_pending)+' 篇。关注号已确认漏收并找回链接 '+sub.recovered_articles+' 篇。'));
    }
    if(reconciled.total)tally.append(auditButton('查看对账文章',onSource));
   line.append(tally);
  }
   if(i.group_audit)line.append(groupAudit(i.group_audit,previous.querySelector('.rq-group-audit')?.open,onSource));
  if(i.subscription_feed_at)line.append(el('span','','微信订阅列表最近更新 '+time(i.subscription_feed_at)));
  if(i.feed_gap)line.append(el('span','rq-intake-warning','微信订阅列表有更新，已跟踪公众号本机入库落后。'));
  if(i.recovered_articles)line.append(el('span','',`从微信补回原文链接 ${i.recovered_articles} 篇 · 最新 ${time(i.recovered_at)}`));
   if(i.subscription_audit)line.append(subscriptionAudit(i.subscription_audit,previous.querySelector('.rq-subscription-audit'),onSource));
  if(Date.parse(q.cooldown_until)>Date.now())line.append(el('span','rq-intake-warning','微信正文等待访问验证 · 下次检查 '+time(q.cooldown_until)));
  if(w?.connection==='login_required'||q.local_login){
   line.append(el('span','rq-intake-warning','微信读书补读待登录'));
   if(q.local_login==='/settings/reading'){
    const login=el('a','','连接微信读书');login.href=q.local_login;line.append(login);
   }
  }else if(w?.blocked_reason){
   const labels={restricted:'微信读书访问受限',limited:'微信读书等待访问限制解除',temporary:'微信读书暂时无法读取'};
   line.append(el('span','rq-intake-warning',labels[w.blocked_reason]+(w.next_due?' · 下次检查 '+time(w.next_due):'')));
  }
  return line;
 }
  function decisions(root,queue,jobs,images,onAction,{board,activeKey='',isOpen=decisionOpen}={}){
  if(!root)return;
   jobs=jobs.filter(j=>decisionInWindow(j,board));
  const backlog=weekQueue(queue);
  const missing=(images||[]).filter(x=>!x.verified_copy).length;
  const gaps=missing+(queue?.source_gaps?.length||0);
  const wanted=jobs.filter(decisionNeedsInformation);
  const needs={};
  for(const j of wanted)for(const label of decisionMissing(j))needs[label]=(needs[label]||0)+1;
  const top=Object.entries(needs).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([label,count])=>`${label} ${count}`).join(' · ');
   const entries=[
    ['today','今日值得看',jobs.filter(decisionToday).length,'今日新发现、有变化或临近截止'],
    ['ready','岗位资料齐备',jobs.filter(decisionReady).length,'机构、岗位、地点、职责和条件'],
    ['information_gaps','岗位资料待补',wanted.length,top||'查看岗位仍缺的资料'],
    ['open','已确认开放',jobs.filter(isOpen).length,'官方来源确认开放'],
    ['pending','待补读',backlog?.total??'—',backlog?pendingText(backlog):'补读清单暂不可用'],
    ['gaps','来源与原图缺口',queue?gaps:'—','含历史 · 群图和来源同步'],
   ];
  const active=document.activeElement?.dataset.decision;
   const heading=el('div','rq-decision-heading');
   heading.append(el('strong','','日常速览'),el('span','','岗位与补读 · 近七天'));
     const intake=intakeStatus(queue,root,scope=>onAction('reconciled','reconciled',scope));
   const summary=queue?.intake?.reconciliation_reading;
   let actions=root;
   if(document.getElementById('resume-panel')&&summary){
    const overview=el('details','rq-board-summary');
    overview.open=!!root.querySelector('.rq-board-summary')?.open;
    overview.append(el('summary','','岗位筛选与逐号对账'));
    actions=el('div','rq-decisions');
    overview.append(actions);
    const complete=auditButton('正文原图齐全 '+summary.complete+' / '+summary.total+' 篇 →',()=>onAction('complete','reconciled'));
    complete.classList.add('rq-board-read');
    complete.title=summary.from.slice(0,10)+' 起 · 已取得原文链接的文章';
    complete.dataset.decision='complete';
    root.replaceChildren(overview,complete);
    if(active==='complete')complete.focus({preventScroll:true});
   }else root.replaceChildren(heading);
    if(intake)actions.append(intake);
  for(const [key,label,count,hint] of entries){
   const b=el('button','rq-decision');b.type='button';b.dataset.decision=key;
    if(!['pending','gaps'].includes(key))b.setAttribute('aria-pressed',String(key===activeKey));
   b.append(el('span','rq-decision-label',label),el('strong','',count),el('small','',hint));
   b.onclick=()=>onAction(key,key==='gaps'?(missing?'group_images':'sources'):'pending');actions.append(b);
   if(key===active)b.focus({preventScroll:true});
  }
 }
 const states=new WeakMap();
  function show(root,stage,origin,auditStatus=''){
  const s=states.get(root);if(!s)return;
   Object.assign(s,{period:['priority','pending'].includes(stage)?'week':'all',stage,origin,auditStatus,topic:'',kind:'',account:'',query:'',page:0});s.input.value='';render(s);save(s);
   if(stage==='reconciled'){
    s.result.focus({preventScroll:true});s.auditControls.scrollIntoView({block:'start'});
   }else{
    s.stageSelect.focus({preventScroll:true});root.scrollIntoView({block:'start'});
   }
 }
  function setFilter(s,key,value){
   s[key]=value;s.page=0;
   if(key==='stage'){s.origin=undefined;s.auditStatus='';}
   render(s);save(s);
  }
 function save(s){const u=new URL(location.href);for(const k of ['period','stage','topic','kind','account','query','auditStatus']){if(s[k])u.searchParams.set('rq_'+k,s[k]);else u.searchParams.delete('rq_'+k);}history.replaceState(null,'',u);}
 function mount(root,queue,images=[]){
  if(!root)return;
  if(!queue){root.replaceChildren(el('p','rq-alert','未读清单暂不可用，不能据此认定全部读完。'));return;}
  let s=states.get(root);
   if(!s){
    const p=new URLSearchParams(location.search);
    const ready=queue.intake?.reconciliation_reading?.complete&&!Array.from(p.keys()).some(k=>k.startsWith('rq_'));
    s={period:['week','all','retained'].includes(p.get('rq_period'))?p.get('rq_period'):ready?'all':'week',
      stage:p.get('rq_stage')||(ready?'reconciled':'priority'),topic:p.get('rq_topic')||'',kind:p.get('rq_kind')||'',
      account:p.get('rq_account')||'',query:p.get('rq_query')||'',
      auditStatus:ready?'complete':Object.hasOwn(auditStatuses,p.get('rq_auditStatus'))?p.get('rq_auditStatus'):'',
      page:0,opened:new Set()};
    states.set(root,s);
   }
  s.queue=queue;s.images=images;
  if(!s.ui){
   root.classList.add('reading-queue');
   const head=el('div','rq-heading'),title=el('div');s.heading=el('h2');title.append(s.heading,el('p','rq-muted','后台按优先级补齐正文和原图，历史和方向待查的材料也会持续处理。'));s.updated=el('span','rq-muted');head.append(title,s.updated);
   s.capacity=el('section','rq-capacity');s.capacity.setAttribute('aria-label','原文覆盖与读全进度');
   const ledger=el('details','rq-ledger');s.screening=el('div','rq-digest rq-screening');ledger.append(el('summary','','查看分流记录与原文覆盖'),s.screening,s.capacity);
   s.schedule=el('details','rq-schedule');s.scheduleTitle=el('summary');s.batchHelp=el('div','rq-batch-help');s.schedule.append(s.scheduleTitle,s.batchHelp);s.digest=el('div','rq-digest');
   const overview=el('div','rq-overview');overview.append(s.schedule,ledger);
   s.catalog=el('div','rq-catalog');s.catalog.setAttribute('role','group');s.catalog.setAttribute('aria-label','推送自动分类');
   s.controls=el('div','rq-controls');
   function select(key,label,options){const box=el('label','',label),n=el('select');n.id=root.id+'-'+key;n.setAttribute('aria-label',label);for(const [v,t] of options){const o=el('option','',t);o.value=v;n.append(o);}n.onchange=()=>setFilter(s,key,n.value);box.append(n);s.controls.append(box);s[key+'Select']=n;}
   select('period','时间范围',[['week','近七天'],['all','全部保留记录'],['retained','七天以前']]);
   select('topic','线索方向',[['','全部方向'],...Object.entries(directions)]);
   select('kind','文章类型',[['','全部类型'],...Object.entries(kinds)]);
    select('stage','处理状态',[['priority','优先补读'],['catalog','全部推送'],['class_done','已自动分类'],['published','已收录岗位的推送'],['reconciled','11月18日起对账文章'],['class_pending','分类待证据'],['class_review','分类需复核'],['recovered','补回的推送'],['sample','待抽查原文'],['direction','已归类 · 原文待补'],['filtered','已筛除'],['pending','全部待补读'],['body','正文待补'],['official','官方 JD 已核实'],['card_evidence','卡片有职责或条件'],['formal_review','正式招聘线索'],['blocked','实际读取受阻'],['partial','已有正文片段'],...Object.entries(stages),['group_images','群图片缺口'],['sources','来源同步缺口']]);
   select('account','公众号',[['','全部公众号']]);
   const box=el('label','rq-search','搜索机构、岗位、地点或原文');s.input=el('input');s.input.type='search';s.input.placeholder='例如：华夏基金、固收研究、北京';s.input.value=s.query;s.input.oninput=()=>setFilter(s,'query',s.input.value);box.append(s.input);s.controls.append(box);
    const reset=el('button','','重置');reset.onclick=()=>show(root,'priority');s.controls.append(reset);
    s.auditControls=el('div','rq-audit-controls');s.auditOrigin=el('strong');
    const auditLabel=el('label','','对账结果');s.auditSelect=el('select');auditLabel.append(s.auditSelect);
    for(const [value,label] of [['','全部结果'],...Object.entries(auditStatuses)]){
     const option=el('option','',label);option.value=value;s.auditSelect.append(option);
    }
    s.auditSelect.onchange=()=>setFilter(s,'auditStatus',s.auditSelect.value);
    s.auditClear=auditButton('查看全部来源',()=>show(root,'reconciled'));
    s.auditControls.append(s.auditOrigin,auditLabel,s.auditClear);
    s.result=el('p','rq-result');s.result.tabIndex=-1;s.result.setAttribute('role','status');s.result.setAttribute('aria-live','polite');s.list=el('div','rq-list');
   const pages=el('div','rq-pages');s.prev=el('button','','上一页');s.next=el('button','','下一页');s.pageLabel=el('span');s.prev.onclick=()=>{s.page--;render(s);};s.next.onclick=()=>{s.page++;render(s);};pages.append(s.prev,s.pageLabel,s.next);s.pages=pages;
   s.intake=el('div');
    const checks=el('details','rq-reading-checks');
    checks.append(el('summary','','核对公众号和群的采集与补读进度'),s.intake,s.digest,overview);
    root.replaceChildren(head,s.catalog,checks,s.controls,s.auditControls,s.result,s.list,pages);s.ui=true;
  }
   const intake=intakeStatus(queue,s.intake,scope=>show(root,'reconciled',scope));
  s.intake.replaceChildren(...(intake?[intake]:[]));
  const accounts=[...new Set([...(queue.items||[]),...(queue.retained_items||[]),...(queue.retained_completed||[])].map(a=>a.account).filter(Boolean))].sort();
  s.accountSelect.replaceChildren();for(const a of ['',...accounts]){const o=el('option','',a||'全部公众号');o.value=a;s.accountSelect.append(o);}
  render(s);
 }
 function retry(value){return value?(Date.parse(value)>Date.now()?'可重试时间 '+time(value):'已到可重试时间，等待队列安排'):'尚无确定重试时间';}
 function originalLink(a,label){
  const link=el('a','',label);link.href=a.url;link.target='_blank';link.rel='noopener noreferrer';return link;
 }
 function samePreview(group,s){
  const detail=el('details','rq-same-preview'),key='preview:'+group.key;
  detail.open=s.opened.has(key);
  detail.ontoggle=()=>{if(detail.open)s.opened.add(key);else s.opened.delete(key);};
  detail.append(el('summary','',`同标题和简介 · 还有 ${group.others.length} 篇`));
  const list=el('ul');
  for(const a of group.others){
    const row=el('li'),action=readingAction(a);
   const top=el('div','rq-item-top');
   top.append(el('span','rq-badge',action.label||a.stage_label),el('span','rq-muted',a.account+' · '+time(a.seen_at)));
    const next=retry(action.retry_at||a.next_retry_at);
   const clock=el('p','rq-muted',`实际访问 ${a.attempt_count} 次 · ${next}`);
   const links=el('div','rq-evidence-actions');
   for(const match of a.official_matches||[]){
    const jd=el('a','rq-existing-jd','官方 JD 已核实 · 转载未读全');jd.href=jobLink(match);links.append(jd);
   }
   if(a.card_evidence?.job_id&&!a.official_matches?.some(m=>m.job_id===a.card_evidence.job_id)){
    const jd=el('a','rq-existing-jd','看已收录 JD');jd.href=jobLink(a.card_evidence);links.append(jd);
   }
   links.append(originalLink(a,'打开这篇原文 ↗'));
   row.append(top,clock,links);list.append(row);
  }
  detail.append(list);return detail;
 }
 function renderBatchHelp(s){
    const q=s.queue,all=[...(q.items||[]),...(q.retained_items||[])];
    const counts=pendingCounts(all.filter(pending));
  s.scheduleTitle.textContent=`补读原因与其他缺口 · ${s.images.length} 张群图`;
  s.batchHelp.replaceChildren();
  const groups=new Map();for(const image of s.images){const name=image.source||'已授权招聘来源';groups.set(name,(groups.get(name)||0)+1);}
  const entries=[
     ['正文待补（含历史）',`${counts.body} 篇`,q.cooldown_until?`验证冷却至 ${time(q.cooldown_until)}，到期先正常试读 1 篇，成功后接续。`:'优先处理有岗位证据缺口的文章和相关招聘汇总。','补读完成后按原文更新岗位资料。','body'],
   ['文章图片待补（含历史）',counts.images+' 篇','已读正文片段仍可查看；后台继续寻找和识别完整图片。空 OCR 不会被当作完成。','只有缺失的新原图或可靠复核能补齐的部分会继续明确保留。','images'],
   ...(counts.media?[['内嵌视频待复核',counts.media+' 篇','正文和原图已读。','可在个人版查看已保存内容。','media_review']]:[]),
   ['群图未读全',s.images.length+' 张 / '+groups.size+' 个来源',[...groups].map(([name,count])=>name+' '+count+' 张').join('；')||'当前没有群图片缺口。','后台每 30 分钟重查原图，也会从已保存的招聘文章查找清晰同版。','group_images'],
   ['来源历史待同步',(q.source_gaps||[]).length+' 个来源','后台每 2 分钟检查已授权的本机微信来源。','具体来源的历史同步情况见下方。','sources']
  ];
  for(const [title,count,reason,next,stage] of entries){const card=el('section','rq-batch-card');card.append(el('strong','',title+' · '+count),el('p','',reason),el('p','rq-muted',next));const button=el('button','','查看这类内容');button.onclick=()=>{Object.assign(s,{period:'all',stage,topic:'',kind:'',account:'',query:'',page:0});s.input.value='';render(s);save(s);s.result.scrollIntoView({block:'center'});};card.append(button);s.batchHelp.append(card);}
 }
 function render(s){
  const q=s.queue,current=q.items||[];
  const historyItems=[...(q.retained_items||[]),...(q.retained_completed||[])];
  const candidates=s.period==='retained'?historyItems:s.period==='all'?[...current,...historyItems]:current;
  s.updated.textContent=`处理截至 ${time(q.updated_at)} · 京沪、明确远程及地点待确认`;
  renderCapacity(s.capacity,q.capacity,q,s);
  renderBatchHelp(s);
  const count=q.classification;
  s.catalog.replaceChildren();
  if(count){
   const entries=[['catalog',count.total,'全部推送'],['class_done',count.states.classified||0,'已自动分类'],['published',[...current,...historyItems].filter(a=>a.published_jobs?.length).length,'已收录岗位的推送'],['class_pending',count.states.pending||0,'待证据'],['class_review',count.states.review||0,'需复核']];
   
   for(const [stage,total,label] of entries){
    const button=el('button','',label+' '+total);button.type='button';
    button.setAttribute('aria-pressed',String(s.period==='all'&&s.stage===stage&&!s.kind&&!s.topic&&!s.account&&!s.query));
    button.onclick=()=>show(s.controls.parentElement,stage);s.catalog.append(button);
   }
  }
  s.digest.replaceChildren();s.screening.replaceChildren();
  const evidence=candidates.filter(a=>unread(a)&&!filtered(a)&&a.card_evidence);
  const focus=candidates.filter(priority),checks=candidates.filter(sample).length;
  const quick=candidates.filter(direction);
  const period=s.period==='week'?'近七天':s.period==='retained'?'七天以前':'全部保留记录';
   s.heading.textContent=`${period}补读速览 · ${candidates.filter(pending).length} 篇待补`;
  const summary=[
   ['priority',focus.length,'优先补读',pendingText(pendingCounts(focus))],
    ['sample',checks,'常规补读','补齐原文后自动更新分类'],
    ['direction',quick.length,'方向已判定 · 原文待补',`金融 ${quick.filter(a=>['finance','mixed'].includes(a.classification?.direction||a.role_clue?.topic)).length} · 产品 ${quick.filter(a=>['product','mixed'].includes(a.classification?.direction||a.role_clue?.topic)).length}`],
   ['filtered',candidates.filter(filtered).length,'已筛除','可查看原因和原卡片'],
  ];
  for(const [key,count,label,hint] of summary){const group=key==='priority'||key==='sample'?s.digest:s.screening;const b=el('button','rq-digest-button');b.type='button';b.dataset.stage=key;b.setAttribute('aria-pressed',String(s.stage===key));b.append(el('strong','',count),el('span','',label),el('small','',hint));b.onclick=()=>{setFilter(s,'stage',key);group.querySelector('[aria-pressed=true]').focus({preventScroll:true});};group.append(b);}
  for(const k of ['period','stage','topic','kind','account'])s[k+'Select'].value=s[k];
  const special=['group_images','sources'].includes(s.stage);
   const recon=s.stage==='reconciled';
   s.auditControls.hidden=!recon;s.auditClear.hidden=!s.origin;
   s.auditOrigin.textContent=s.origin?.name||(s.origin?.kind==='group'?'招聘群内文章':'全部对账文章');
   s.auditSelect.value=s.auditStatus;
  for(const k of ['period','topic','kind','account'])s[k+'Select'].disabled=special;
  s.input.disabled=special;
  s.list.replaceChildren();s.pages.hidden=special;
  if(special){renderGaps(s);return;}
  const needle=s.query.trim().toLocaleLowerCase();
  const cardView=s.stage==='card_evidence';
  const stageMatches=a=>{
   switch(s.stage){
    case 'catalog':return true;
     case 'reconciled':return (!s.auditStatus||a.audit_stage===s.auditStatus)&&a.audit_sources?.some(source=>
      !s.origin||source.kind===s.origin.kind&&(!s.origin.name||source.name===s.origin.name));
    case 'class_done':return a.classification?.state==='classified';
    case 'published':return Boolean(a.published_jobs?.length);
    case 'class_pending':return a.classification?.state==='pending';
    case 'class_review':return a.classification?.state==='review';
    case 'priority':return priority(a);
    case 'recovered':return a.client_recovered===true;
    case 'pending':return pending(a);
    case 'body':return pending(a)&&bodyPending(a);
    case 'direction':return direction(a);
    case 'sample':return sample(a);
    case 'filtered':case 'deferred':return filtered(a);
    case 'official':return unread(a)&&a.official_matches?.length;
    case 'formal_review':return unread(a)&&(a.formal_review||a.filter_reason==='employment_only');
    case 'blocked':return pending(a)&&['verification','parse','images'].includes(a.stage);
    case 'partial':return pending(a)&&a.excerpt_kind==='body';
    default:return !filtered(a)&&a.stage===s.stage;
   }
  };
  const matchesTopic=a=>{
   if(!s.topic)return true;
   if(cardView)return a.card_evidence.topic===s.topic;
   if(!a.classification)return a.topics.includes(s.topic==='unknown'?'other':s.topic);
    if(s.topic==='roundup')return a.classification.kind==='roundup';
    const track=a.classification.direction;
    return track===s.topic||track==='mixed'&&['finance','product'].includes(s.topic);
  };
  const all=(cardView?evidence:candidates.filter(stageMatches))
   .filter(a=>matchesTopic(a)&&(!s.kind||a.classification?.kind===s.kind)&&(!s.account||a.account===s.account)&&(!needle||
     [a.title,a.account,a.excerpt,...(a.classification?.labels||[]),...(a.published_jobs||[]).flatMap(j=>[j.company,j.title,...(j.cities||[])])].join(' ').toLocaleLowerCase().includes(needle)))
     .sort((a,b)=>recon||['catalog','published','class_done'].includes(s.stage)?String(b.published_at||b.seen_at||'').localeCompare(a.published_at||a.seen_at||''):
      (cardView?Number(Boolean(b.card_evidence.job_id))-Number(Boolean(a.card_evidence.job_id)):previewRank(b)-previewRank(a))||Number(a.read_priority==='sample')-Number(b.read_priority==='sample')||String(b.seen_at||'').localeCompare(a.seen_at||''));
   const groups=recon||s.stage==='published'?all.map(first=>({first,others:[]})):groupPreviews(all),folded=all.length-groups.length;
  const size=12,total=Math.max(1,Math.ceil(groups.length/size));s.page=Math.min(Math.max(0,s.page),total-1);
    const notes={catalog:'含已读与待补',reconciled:'按文章时间倒序',published:'岗位与本篇原文地址已对应',class_done:'按原文、卡片或标题中的明确证据归类',class_pending:'自动补读后重新分类',class_review:'核对原文用途、岗位方向或相互冲突的线索',
    priority:'待补正文、文章图片或复核内嵌内容',pending:'待补正文、文章图片或复核内嵌内容',body:'后台等待补齐的正文',media_review:'已取得正文和原图',direction:'招聘方向已有证据，原文仍待补',sample:'等待补齐原文的常规队列',filtered:'已退出自动取文，保留原卡片和原因',deferred:'已退出自动取文，保留原卡片和原因',card_evidence:'查看已收到的职责或条件，原文仍待补',formal_review:'按标题或简介识别，实际读全单列',location_skipped:'按地点跳过，未计为读全'};
  s.result.textContent=`${all.length} 篇符合筛选 · ${period} · ${notes[s.stage]||'优先显示已有内容'}${folded?` · 已折叠 ${folded} 篇相同预览`:''}`;
  if(!all.length)s.list.append(el('p','rq-empty','没有符合筛选的内容。重置筛选可查看其他未读任务。'));
  for(const group of groups.slice(s.page*size,(s.page+1)*size)){
   const row=article(group.first,s);
   if(group.others.length)row.append(samePreview(group,s));
   s.list.append(row);
  }
  s.prev.disabled=s.page===0;s.next.disabled=s.page===total-1;s.pageLabel.textContent=`${s.page+1} / ${total} 页`;
 }
 function article(a,s){
  const row=el('article','rq-item');row.dataset.article=a.id;
   const action=readingAction(a);
   const auditLabel=s.stage==='reconciled'?auditStatuses[a.audit_stage]:'';
   const top=el('div','rq-item-top');top.append(el('span','rq-badge',auditLabel||action.label),el('span','rq-muted',a.account+' · '+time(s.stage==='reconciled'?(a.published_at||a.seen_at):a.seen_at)));row.append(top);
  const h=el('h3');h.append(originalLink(a,a.title||'标题尚未取得'));row.append(h);
  if(a.published_jobs?.length){
   const jobs=a.published_jobs;
   const group=el(jobs.length===1?'div':'details','rq-published-jobs');
   if(jobs.length>1)group.append(el('summary','','本篇已收录 '+jobs.length+' 个岗位'));
   for(const job of jobs){
    const title=job.title||'查看已收录岗位';
    const heading=job.company&&!title.includes(job.company)?job.company+' · '+title:title;
    const link=el('a','rq-existing-jd',heading+(job.cities?.length?' · '+job.cities.join(' / '):''));
    link.href=jobLink(job);group.append(link);
   }
   row.append(group);
  }
  if(a.official_matches?.length)row.append(el('p','rq-official','官方原帖已核实 · 微信转载仍未读全'));
  row.append(el('p','rq-next-action',action.next_action));
   const note=action.retry_at?retry(action.retry_at):action.blocker==='image_review'?'等待新增原图或有效复核，不重复空跑 OCR':a.stage==='complete'?'岗位状态以最新原文为准':filtered(a)||a.stage==='location_skipped'?'已保留来源记录':action.blocker==='metadata_sample'?'保留少量抽查名额':'后台保留任务，等待可处理条件';
   if(a.stage!=='media_review')row.append(el('p','rq-retry',note));
  for(const gap of action.image_gaps||[])row.append(el('span','rq-gap-tag',`第 ${gap.number} 张 · ${gap.reason}`));
  const hint=a.card_evidence,evidence=el('div','rq-evidence');
   const label=hint?({duties:'卡片职责片段',requirement:'标题注明的条件',operations:'卡片职责 · 运营支持线索'})[hint.kind]+' · 原文待补':({body:'已读正文片段',card:'仅有原卡片介绍',title:'仅有标题，正文尚未取得'})[a.excerpt_kind];
  evidence.append(el('span','rq-evidence-label',label));
  if(hint||a.excerpt_kind!=='title')evidence.append(el('p','rq-excerpt',hint?.quote||a.excerpt));row.append(evidence);
  const foot=el('div','rq-item-foot'),actions=el('div','rq-evidence-actions');
  const role=a.role_clue||hint;
  const category=a.classification;
  if(category){
   const flags=[kinds[category.kind]];
   if(category.state==='review')flags.push('分类需复核');
   else if(category.direction!=='unknown')flags.push(directions[category.direction]);
   else if(category.state==='pending')flags.push('待证据');
   if(category.labels.length===1&&category.labels[0]!=='其他岗位')flags.push(category.labels[0]);
   if(role?.cities?.length)flags.push(role.cities.join(' / '));
   foot.append(el('span','rq-topic',flags.join(' · ')));
  }else{
   foot.append(el('span','rq-topic',role?[role.label,role.cities.join(' / ')||'地点待确认'].join(' · '):a.topics.map(t=>topics[t]).join(' / ')));
  }
  for(const match of a.official_matches||[]){const jd=el('a','rq-existing-jd','查看官方 JD');jd.href=jobLink(match);actions.append(jd);}
  if(hint?.job_id&&!a.published_jobs?.some(m=>m.job_id===hint.job_id)&&!a.official_matches?.some(m=>m.job_id===hint.job_id)){const jd=el('a','rq-existing-jd','看已收录 JD');jd.href=jobLink(hint);actions.append(jd);}
  if((a.excerpt_kind==='body'||a.stage==='complete'&&a.image_count)&&/^[a-f0-9]{16}$/.test(a.id)){
   const personal=s.queue.saved_article_view;
   const label=a.audit_stage==='complete'&&a.image_count?'查看已保存正文和原图':'查看已保存正文';
   if(personal||window.RadarPublication){
    const link=el('a','rq-existing-jd',label+(personal?'':' · 个人版'));
    link.href=personal?'/article/'+a.id:'./owner.html?view=unread&article='+a.id;
    link.target='_blank';link.rel='noopener noreferrer';actions.append(link);
   }
  }
  actions.append(originalLink(a,'打开原文 ↗'));foot.append(actions);row.append(foot);
  const detail=el('details','rq-task-detail');detail.open=s.opened.has(a.id);detail.ontoggle=()=>{if(detail.open)s.opened.add(a.id);else s.opened.delete(a.id);};detail.append(el('summary','','处理记录'),el('p','',`实际访问 ${a.attempt_count} 次 · 最近尝试 ${time(a.last_attempt_at)}`),el('p','',`文章首发 ${time(a.published_at)} · 来源记录 ${time(a.seen_at)}，两者不等同。`));
  if(category)detail.append(el('p','',['分类依据',bases[category.basis],...category.labels].join(' · ')));
  if(action.optional_action)detail.append(el('p','',action.optional_action));detail.append(el('p','rq-muted','打开链接不会把任务自动标记为已读。'));row.append(detail);return row;
 }
 function renderGaps(s){
  const q=s.queue,group=s.stage==='group_images',rows=group?s.images:q.source_gaps||[];
  const checked=group?rows.filter(a=>a.verified_copy):[];
  s.result.textContent=group?`${rows.length} 张群图未读全${checked.length?` · ${checked.length} 张已有同版结论`:''}`:`${rows.length} 个已授权来源有同步缺口 · 另有 ${q.unconfirmed_sources||0} 个来源用途待核查，未自动授权`;
  for(const a of [...checked,...rows.filter(a=>!a.verified_copy)]){
   const row=el('article','rq-item rq-gap-item'),copy=a.verified_copy;
   row.append(el('span','rq-badge',copy?'同版海报已核对 · 原图待补':group?'群图未读全':'本机历史未齐'),
    el('h3','',a.source+(group?' · '+time(a.time):'')),el('p','rq-next-action',copy?.summary||a.reason),el('p','rq-muted',a.next_step||a.next_action));
   if(copy){const foot=el('div','rq-item-foot');foot.append(originalLink(copy,'查看公众号原文'));row.append(foot);}
   else if(a.optional_action)row.append(el('p','rq-muted',a.optional_action));
   s.list.append(row);
  }
  if(!rows.length)s.list.append(el('p','rq-empty',group?'当前没有已记录的群图缺口。':'当前没有已授权来源的同步缺口；用途待确认的来源不会擅自采集。'));
 }
 function renderCapacity(root,c,q,s){
  root.replaceChildren(el('p','rq-muted','原文覆盖按正文和必要图片核对，已归类和已筛除也计入未读全。明确异地另计 '+(q.all_location_skipped??0)+' 篇。'));
  if(!c||c.pending==null){root.append(el('p','rq-muted','自动处理记录暂不可用，无法判断是否追上更新。'));return;}
  const w72=c.independent_window;
  const status=w72?(w72.assessment==='passed'&&q.independent?.state!=='pilot'?'passed':w72.assessment==='behind'?'behind':'observing'):c.assessment;
  const head=el('div','rq-capacity-head');head.append(el('strong','rq-capacity-state',({passed:'已追上 · 72 小时实测通过',behind:'实测产能尚未追上',observing:'补读中 · 仍在观察'})[status]||'仍在观察'),el('span','rq-muted',`今天新发现 ${c.today_discovered??0} / 首次读全 ${c.today_completed??0}`));root.append(head);
   if(c.last_24h){const {discovered,completed}=c.last_24h;root.append(el('p','rq-muted',`近 24 小时（按当前采集范围）新增 ${discovered} 篇 · 首次读全 ${completed} 篇`));}
  const w=q.independent,f=q.public_frontier;
  const nums=el('div','rq-capacity-grid');for(const [n,t] of [[q.remaining,'近七天未读全'],[(q.retained_items||[]).filter(unread).length,'历史未读全'],[q.all_pending,'全部未读全'],[c.complete,'累计已读全']]){const b=el('div');b.append(el('strong','',n??'—'),el('span','',t));nums.append(b);}root.append(nums);
  const detail=el('details','rq-capacity-detail');detail.open=s.opened.has('capacity');detail.ontoggle=()=>{if(detail.open)s.opened.add('capacity');else s.opened.delete('capacity');};
  const progress=['查看补读进度'];
  if(w?.state)progress.push(`微信读书读全 ${w.full??0} 篇`);
  if(f)progress.push(`招聘网站今日 ${f.today_new_details_read} 个详情`);
  detail.append(el('summary','',progress.join(' · ')));
  if(w?.state){
   const box=el('div','rq-schedule rq-independent');
   box.append(el('strong','',`微信读书 · ${w.state==='enabled'?'自动运行':w.state==='latest_only'?'自动收取最新推送及已知链接':'真实样本验证'}`),
    el('p','',`样本已判定 ${w.sample_evaluated??0} / ${w.sample_total??0} · 新取得正文 ${w.new_body??0} · 首次读全 ${w.full??0}`),
    el('p','rq-muted',w.history_state==='unavailable'?'历史列表读取失败，旧文继续保留在未读队列。':w.history_state==='verified'?'历史列表已有实际可读记录。':'历史补读能力待核验。'));
   const missing=w.coverage_shortfalls||{};
   if(Object.values(missing).some(Boolean))box.append(el('p','rq-muted',`48 篇验收仍缺：${[['finance','金融'],['product','产品'],['mixed','混合/未知'],['history','历史']].filter(([k])=>missing[k]).map(([k,label])=>label+' '+missing[k]+' 篇').join('、')}。`));
   if(w.worker_action==='no_executable_task')box.append(el('p','rq-muted','当前没有可执行的微信读书取文任务，其他通道继续更新。'));
   if(w72)box.append(el('p','rq-muted',`新通道观察 ${w72.hours} 小时 · ${w72.hour_buckets} 个真实样本小时 · 新增 ${w72.arrivals} / 首次读全 ${w72.completed} · 清积压工程目标 ${w72.engineering_target} 篇/天`));
   detail.append(box);
  }
  if(f){
   const box=el('div','rq-schedule rq-independent');
   box.append(el('strong','',`网站独立补读 · 今日新读 ${f.today_new_details_read} 个详情`),
    el('p','',`金融候选 ${f.today_new_finance_details} / 产品候选 ${f.today_new_product_details} · 本轮新读 ${f.new_details_read} · 待读 ${f.pending} · 失败 ${f.failed} · ${time(f.finished_at)}`));
   const coverage=el('p','rq-muted');
   if(f.index_state==='members_only')coverage.append(el('span','rq-index-progress',`招聘列表${f.index_oldest_date?`公开首屏最早 ${f.index_oldest_date}`:'首屏日期待核验'} · 后续分页需会员。`));
   coverage.append('网站详情不抵扣微信未读。');box.append(coverage);
   detail.append(box);
  }
  const failed=Object.entries(q.dispatch?.errors||{});if(failed.length)root.append(el('p','rq-schedule','后台启动失败：'+failed.map(([k,v])=>(lanes[k]?.[0]||k)+'（'+v+'）').join('、')+'。独立恢复将继续重试，其他通道不受阻。'));
  const ls=el('div','rq-lanes');
  for(const r of c.lanes||[]){if(!lanes[r.lane])continue;const [label,interval]=lanes[r.lane],last=r.finished_at||r.started_at,stale=!last||Date.now()-Date.parse(last)>(Math.max(interval*3,900))*1000;
   const state=r.state==='failed'?'失败，待自动重试':r.state==='interrupted'?'中断，待自动恢复':r.state==='running'?'正在处理':stale?'记录过旧，请检查后台':'最近执行完成';
   const n=el('div','rq-lane');n.append(el('strong','',label+' · '+state),el('span','',`最近开始 ${time(r.started_at)} / 完成 ${time(r.finished_at)}`));if(r.error)n.append(el('span','','错误类型：'+r.error));ls.append(n);
  }detail.append(ls);
   if(f){
    detail.append(el('p','',`登记网站跳过明确异地 ${f.skipped_city}、其他岗位 ${f.skipped_other_role} 个链接。${f.bounded_remaining?`还有 ${f.bounded_remaining} 个链接到达采集边界，尚未展开。`:''}同岗位多来源合并，网站详情数与岗位数分开统计。`));
    if(f.covered_reposts||f.skipped_old_listing)detail.append(el('p','',`${f.covered_reposts?`已读的同岗详情覆盖 ${f.covered_reposts} 个重复入口。`:''}${f.skipped_old_listing?`登记列表有 ${f.skipped_old_listing} 条记录早于近一周。`:''}`));
   }
   const offline=q.offline;
    if(offline)detail.append(el('p','',`群文件读全 ${offline.documents_read} 份（含转发 ${offline.documents_forwarded_read??0} 份），部分读取 ${offline.documents_partial} 份，待处理 ${offline.documents_pending} 份。浏览器缓存上轮核对 ${offline.checked_articles} 篇，命中 ${offline.browser_matches} 篇。`));
   detail.append(el('p','',`观察期新增 ${c.arrivals_observed??0} / 首次读全 ${c.completed_observed??0}；按原口径积压 ${c.baseline_pending??0} → ${c.pending}。标题筛除仍保留在原口径账中。已观察 ${c.elapsed_hours??0} 小时，${c.observed_hour_buckets??0} 个小时有实际记录。`));
  detail.append(el('p','',`初始导入 ${c.bootstrap_total??0} 篇、历史找回 ${c.recovered_total??0} 篇均单列，不算新读全。最早未读任务：${time(c.oldest_pending_at)}。`));
  for(const d of c.daily||[])detail.append(el('p','',`${d.date}：新发现 ${d.discovered} / 首次读全 ${d.completed}`));
  detail.append(el('p','rq-muted','72 个日历小时内至少 60 个小时有真实样本，连续三日读全不落后新增且总积压下降，才认定追上；未满足时不估算清空日期。'));root.append(detail);
 }
 return {mount,mountClues,show,decisions,decisionInWindow,decisionReady,decisionNeedsInformation,decisionToday,decisionNew,decisionOpen,decisionMissing,weekQueue,weekPriority:q=>weekQueue(q)?.priority,sourceLabel,sourceRow,jobFacts,jobEvidence,jobRoutes,jobWorkplace,jobSourceOptions};
})();
