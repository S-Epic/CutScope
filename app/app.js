import {DependencyGraph} from './graph.js';
import {renderMatrix} from './matrix.js';
import {createReader} from './reader.js';

const by = id => document.getElementById(id);
const all = sel => [...document.querySelectorAll(sel)];
function elem(tag, content, css) {
  const e=document.createElement(tag);
  if(css)e.className=css;
  if(content!==undefined)e.textContent=content;
  return e;
}
function icon(name) {
  const ns='http://www.w3.org/2000/svg';
  const i=document.createElementNS(ns,'svg');
  i.setAttribute('class','icon');i.setAttribute('aria-hidden','true');
  const use=document.createElementNS(ns,'use');
  use.setAttribute('href','/icons.svg#'+name);
  i.append(use);return i;
}
function button(text, style, action, symbol) {
  const b=elem('button',text,style);
  b.type='button';
  if(symbol)b.prepend(icon(symbol));
  b.addEventListener('click',action);
  return b;
}
function link(text,url,style='') {
  const a=elem('a',text,style);
  a.href=url;a.target='_blank';a.rel='noopener noreferrer';
  return a;
}
function caption(text,symbol,style='') {
  const e=elem('span',text,style);
  if(symbol)e.prepend(icon(symbol));
  return e;
}
function iconButton(name,label,action) {
  const b=button('', 'icon-btn', action,name);
  b.title=label;b.setAttribute('aria-label',label);
  return b;
}
function describe(title,body,parent) {
  parent.append(elem('h3',title),elem('p',body,'description'));
}
function table(headings,rows) {
  const box=elem('div',undefined,'table-wrap'), t=elem('table');
  const header=t.createTHead().insertRow();
  for(const label of headings)header.append(elem('th',label));
  const body=t.createTBody();
  for(const cells of rows){
    const tr=body.insertRow();
    for(const item of cells)tr.insertCell().append(item);
  }
  box.append(t);
  return box;
}
const basename = path => path.split('/').pop();
const pretty = n => n.toLocaleString('zh-CN');
const score = s => s.demand ? (s.cross_weight/s.demand).toFixed(4) : '—';
const frac = (a,b) => {
  if(!b)return '无定义';
  let x=a,y=b;
  while(y)[x,y]=[y,x%y];
  return b===x?String(a/x):a/x+'/'+b/x;
};
const trimPath = path => data.scope && path.startsWith(data.scope+'/') ? path.slice(data.scope.length+1) : path;
const github = path => 'https://github.com/'+data.repo+(path?'/blob/'+data.sha+'/'+path.split('/').map(encodeURIComponent).join('/'):'/tree/'+data.sha);
const HISTORY='cutscope:history:1';
const PAGE_SIZE=35;
let data, current, activeA, edges, selected, balanced, custom, groupMode;
let tab='edges', filter='cross', page=0, sourceKind='github', operation, timer;
const graph=new DependencyGraph(by('canvas'),openFile,edge=>showEvidence(edge,edge.lines[0],edges));
const back=[],forward=[];
for(const item of all('[data-icon]'))item.append(icon(item.dataset.icon));
const toast = message => {
  by('toast').textContent=message; by('toast').hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>by('toast').hidden=true,3100);
};
const reader=createReader({getEdges:()=>edges,by,icon,button,elem,basename,trimPath,github,toast});
function theme(dark){
  document.documentElement.dataset.theme=dark?'dark':'light';
  const b=by('theme'),label=dark?'切换浅色模式':'切换深色模式';
  b.title=label;b.setAttribute('aria-label',label);
  b.replaceChildren(icon(dark?'Sun':'Moon'));
}
try{theme(localStorage.getItem('cutscope:theme')==='dark')}catch{theme(false)}
by('theme').onclick=()=>{
  theme(document.documentElement.dataset.theme!=='dark');
  try{localStorage.setItem('cutscope:theme',document.documentElement.dataset.theme)}catch{}
};
function aux(title,...content) {
  by('auxTitle').textContent=title;
  by('auxContent').replaceChildren(...content);
  if(!by('aux').open)by('aux').showModal();
  by('aux').scrollTop=0;
}
function option(title,text,symbol,action) {
  const b=button('','option',action,symbol);
  const d=elem('div',title);
  d.append(elem('small',text));b.append(d,icon('ChevronRight'));
  return b;
}
function evaluate(groups) {
  const first=new Set(groups[0]);
  const weight=data.edges.reduce((n,e)=>n+Number(first.has(e.source)!==first.has(e.target)),0);
  const demand=groups[0].length*groups[1].length;
  return {groups,cross_weight:weight,demand,score:demand?weight/demand:null};
}
function renderHeader() {
  const title=by('repository'),meta=by('meta');
  title.replaceChildren();meta.replaceChildren();
  if(data.kind==='local')title.textContent=data.repo;
  else{
    const [owner,repo]=data.repo.split('/');
    title.append(elem('span',owner,'owner'),elem('span','/','slash'),document.createTextNode(repo));
  }
  by('provider').replaceChildren(icon(data.kind==='local'?'FolderOpen':'FolderGit2'));
  const tag=by('sourceTag');
  tag.hidden=false;
  tag.replaceChildren(icon(data.kind==='example'?'Database':data.kind==='local'?'HardDrive':'GitBranch'),
    data.kind==='example'?'离线快照':data.kind==='local'?'本地项目':'GitHub');
  const scope=caption('', 'Folder');
  scope.append(elem('code',data.scope||'项目根目录'));
  meta.append(scope);
  if(data.sha){
    const ver=link('',github());
    ver.title='查看固定版本 '+data.sha;
    ver.append(icon('GitCommitHorizontal'),elem('code',data.sha.slice(0,9)));
    meta.append(elem('span','','split'),ver);
  }
  meta.append(elem('span','','split'),caption(data.result.method,'Workflow'));
  if(data.largest)meta.append(caption('最大连通分量','Network'));
  if(data.warnings.length)meta.append(button(data.warnings.length+' 条解析提示','text-btn',()=>showTab('method',true),'TriangleAlert'));
  by('export').disabled=false;
  const ctx=by('context');
  ctx.hidden=true;
  if(!reader.available||!data.result.demand||data.component_count>1||data.warnings.length){
    const info=[];
    if(!reader.available)info.push('正在查看历史记录。为保护源码隐私，重新分析后才能查看完整代码。');
    if(!data.result.demand)info.push('当前范围只有一个文件，无法形成两个非空组。');
    if(data.component_count>1)info.push('范围内共有 '+data.component_count+' 个连通分量。'+
      (data.largest?'当前只分析最大分量中的 '+data.files.length+' 个文件。':'完整分量之间没有导入边，因此推荐得分为 0。'));
    if(data.warnings.length)info.push('存在解析提示，结果基于已识别的静态导入。');
    ctx.replaceChildren(info.join(' '));
    if(data.component_count>1&&!data.largest&&data.kind==='github'){
      ctx.append(' ',button('只分析最大连通分量','text-btn',()=>openCreate(true)));
    }
    ctx.hidden=false;
  }
}
function renderStats() {
  const stats=by('stats');
  stats.replaceChildren();
  const metrics=[
    ['Files','分析文件',pretty(data.files.length),'范围内每个 .py 文件是一个顶点。'],
    ['Network','有向依赖',pretty(data.edges.length),'同一文件对同一目标的多次导入合并为一条有向依赖。'],
    ['Split','跨组边权',pretty(current.cross_weight),'两组之间的每个导入方向计 1。双向导入合计 2。'],
    ['GitCompareArrows','跨组文件对',pretty(current.demand),'A、B 两组文件数相乘，包括没有直接依赖的跨组文件对。'],
    ['Activity','稀疏度 φ(S)',score(current),'跨组边权除以跨组文件对数。分数越低，每对跨组文件分摊的依赖权重越小。']
  ];
  for(const [symbol,label,value,explain] of metrics) {
    const item=elem('div',undefined,'stat');
    const text=elem('div'), small=elem('small',label);
    const help=button('','',()=>{
      const body=elem('div');
      body.append(elem('p',explain,'description'));
      if(current.demand)body.append(elem('p','φ(S) = '+current.cross_weight+' ÷ ('+current.groups[0].length+' × '+current.groups[1].length+') = '+score(current),'proof-result'));
      body.append(button('查看最优性验证','text-btn',()=>{by('aux').close();showTab('proof',true)},'ArrowRight'));
      aux(label,body);
    },'Info');
    help.title=explain;help.setAttribute('aria-label',label+'说明');
    small.append(help);text.append(small,elem('strong',value));
    item.append(caption('',symbol,'stat-icon'),text);
    stats.append(item);
  }
}
function remember(stack){
  stack.push({groups:current.groups,mode:groupMode});
  if(stack.length>40)stack.shift();
}
function step(from,to){
  if(!from.length)return;
  remember(to);
  const state=from.pop();
  choose(state.groups,state.mode,false);
}
function choose(groups,mode,record=true) {
  previewMove(null);
  if(record){remember(back);forward.length=0}
  by('backStep').disabled=!back.length;
  by('nextStep').disabled=!forward.length;
  by('legendA').textContent='A 组 · '+groups[0].length;
  by('legendB').textContent='B 组 · '+groups[1].length;
  by('splitBar').firstElementChild.style.width=(groups[0].length/data.files.length*100)+'%';
  activeA=new Set(groups[0]);
  current=evaluate(groups);
  groupMode=mode;
  if(mode==='custom')custom=current;
  by('schemeName').textContent=({custom:'手动调整',balanced:'均衡对照',mincut:'最小割对照'})[mode]||'';
  edges=data.edges.map(e=>({...e,cross:activeA.has(e.source)!==activeA.has(e.target)}))
    .sort((a,b)=>Number(b.cross)-Number(a.cross)||a.source.localeCompare(b.source)||a.target.localeCompare(b.target));
  selected=null;page=0;
  by('undo').hidden=mode==='recommended';
  by('solved').hidden=mode!=='recommended';
  by('solved').className='tag '+(data.result.exact?'exact':'snapshot');
  by('solved').replaceChildren(icon(data.result.exact?'CircleCheck':'Info'), !current.demand?'无法二分':data.result.exact?'精确最优':'启发式候选');
  by('nCross').textContent=current.cross_weight;by('nAll').textContent=edges.length;
  renderStats();renderGroups();
  graph.setData(data.files,edges,activeA,by('crossOnly').checked,null);
  renderTab();
}
function applyReport(report,inspection) {
  reader.setReport(report,inspection);
  back.length=forward.length=0;
  by('externalFilter').hidden=!reader.available;
  by('nExternal').textContent=reader.external.length;
  clearTimeout(timer);by('toast').hidden=true;
  data=report;tab='edges';filter='cross';custom=null;
  balanced=data.balanced?evaluate(data.balanced):null;
  by('report').hidden=false;by('loader').hidden=true;by('loadError').hidden=true;
  by('fileFilter').value='';by('edgeFilter').value='';by('crossOnly').checked=false;
  renderHeader();
  choose(data.result.groups,'recommended',false);
  window.scrollTo({top:0,behavior:'instant'});
}
function move(name) {
  const inA=activeA.has(name);
  if(current.groups[inA?0:1].length<=1)return;
  const next=new Set(activeA);
  if(inA)next.delete(name);else next.add(name);
  const groups=[data.files.filter(f=>next.has(f)),data.files.filter(f=>!next.has(f))];
  const identical=data.result.groups[0].length===next.size && data.result.groups[0].every(f=>next.has(f));
  const scroll=by('groups').scrollTop;
  choose(groups,identical?'recommended':'custom');
  by('groups').scrollTop=scroll;
  toast(basename(name)+' 已移至 '+(inA?'B':'A')+' 组 · 稀疏度 '+score(current));
}
function previewMove(name){
  const el=by('movePreview');
  el.hidden=!name;
  if(!name)return;
  const fromA=activeA.has(name),nA=activeA.size+(fromA?-1:1);
  const demand=nA*(data.files.length-nA);
  const diff=edges.reduce((acc,e)=>acc+((e.source===name||e.target===name)?(e.cross?-1:1):0),0);
  const nextScore=score({cross_weight:current.cross_weight+diff,demand});
  el.replaceChildren(icon('ArrowRightLeft'),basename(name)+' 移至 '+(fromA?'B':'A')+
    ' 组　跨组边权 '+(diff>0?'+':'')+diff+'　稀疏度 '+score(current)+' → '+nextScore);
}
function renderGroups() {
  by('fileView').hidden=true;by('groupView').hidden=false;
  const root=by('groups');root.replaceChildren();
  const query=by('fileFilter').value.trim().toLowerCase();
  for(const [index,names] of current.groups.entries()) {
    const matching=names.filter(f=>f.toLowerCase().includes(query));
    const letter=index?'B':'A', other=index?'A':'B';
    const section=elem('section',undefined,'group '+letter.toLowerCase());
    const list=elem('div');
    const title=button('','group-title',()=>{
      list.hidden=!list.hidden;title.setAttribute('aria-expanded',String(!list.hidden));
      title.lastChild.replaceWith(icon(list.hidden?'ChevronRight':'ChevronDown'));
    });
    title.setAttribute('aria-expanded','true');
    title.append(elem('b','','circle '+letter.toLowerCase()),letter+' 组',elem('span',query?matching.length+' / '+names.length:names.length+' 个文件','count'),icon('ChevronDown'));
    section.append(title,list);
    for(const file of matching){
      const item=elem('div',undefined,'file-row');
      const open=button('','file',()=>openFile(file),'FileCode2');
      open.append(elem('span',trimPath(file)));open.title=file;
      const swap=button(other,'move',()=>move(file),'ArrowRight');
      swap.disabled=names.length===1;
      swap.title=swap.disabled?'每组至少保留一个文件':'移至 '+other+' 组';
      swap.setAttribute('aria-label',file+' '+swap.title);
      if(!swap.disabled){
        swap.onpointerenter=swap.onfocus=()=>previewMove(file);
        swap.onpointerleave=swap.onblur=()=>previewMove(null);
      }
      item.addEventListener('pointerenter',()=>graph.highlight(file));
      item.addEventListener('pointerleave',()=>graph.highlight(selected));
      if(reader.available){
        const inspect=iconButton('CodeXml','查看 '+trimPath(file)+' 源码',()=>reader.openSource(file));
        inspect.classList.add('file-code');
        item.append(open,inspect);
      }else item.append(open);
      item.append(swap);list.append(item);
    }
    if(!matching.length)list.append(elem('p',query?'没有匹配的文件':'没有文件','empty'));
    root.append(section);
  }
}
function openFile(name) {
  selected=name;graph.select(name);
  if(!name){renderGroups();return;}
  if(by('diagram').classList.contains('expanded'))toggleExpand();
  by('groupView').hidden=true;
  const root=by('fileView');root.hidden=false;
  const head=elem('div',undefined,'panel-head');
  const group=activeA.has(name)?0:1;
  head.append(button('返回分组','text-btn',()=>openFile(null),'ArrowLeft'),caption(group?'B 组':'A 组',null,'tag '+(group?'exact':'snapshot')));
  const body=elem('div',undefined,'file-content');
  body.append(elem('h3',basename(name)),elem('p',name,'sub'));
  const actions=elem('div',undefined,'row');
  const other=group?'A':'B';
  const swap=button('移至 '+other+' 组','btn secondary',()=>move(name),'ArrowRightLeft');
  swap.disabled=current.groups[group].length<=1;
  if(swap.disabled)swap.title='每组至少保留一个文件';
  const source=button('查看源码','btn secondary',()=>reader.openSource(name),'CodeXml');
  source.disabled=!reader.available;
  source.title=reader.available?'打开完整文件':'分析历史不含源码，请重新分析';
  actions.append(source,swap);
  body.append(actions);
  if(data.sha)body.append(link('在 GitHub 查看 ↗',github(name),'text-btn'));
  for(const outgoing of [true,false]){
    const related=edges.filter(e=>(outgoing?e.source:e.target)===name);
    body.append(elem('h4',(outgoing?'导入的文件':'被以下文件导入')+' · '+related.length));
    for(const edge of related){
      const otherFile=outgoing?edge.target:edge.source;
      const row=elem('div',undefined,'row');
      const file=button('','path',()=>openFile(otherFile));
      file.append(elem('b','','circle '+(activeA.has(otherFile)?'a':'b')),elem('span',trimPath(otherFile),'ellipsis'));
      file.title=otherFile;
      row.append(file,button('L'+edge.lines[0]+(edge.lines.length>1?'…':''),'text-btn',()=>showEvidence(edge)));
      body.append(row);
    }
  }
  root.replaceChildren(head,body);
  if(innerWidth<=920 && !by('inspector').matches(':hover'))by('inspector').scrollIntoView({block:'nearest'});
}
function showEvidence(edge,line,scope) {
  if(reader.inspect(edge,line,scope))return;
  const body=elem('div');
  body.append(elem('p',edge.source+' → '+edge.target,'path'));
  if(!data.excerpts)body.append(elem('p','历史记录只保留路径和行号。重新分析该项目可查看导入语句。','sub'));
  for(const n of edge.lines){
    const line=data.excerpts?.[edge.source]?.[n];
    const text='L'+n+(line?'   '+line:'');
    body.append(elem('pre',text,'snippet'));
    if(data.sha)body.append(link('在 GitHub 查看 L'+n+' ↗',github(edge.source)+'#L'+n));
  }
  if(!reader.available){
    const preset=localDemos.get(data.repo);
    const reopen=button(preset?'重新分析演示项目':'重新载入源码','btn primary',()=>{
      by('aux').close();
      if(preset)requestReport('demo',data.repo);
      else openCreate(data.kind==='github'&&data.largest);
    },'RotateCcw');
    body.append(reopen);
  }
  aux('导入位置',body);
}
function renderEdges() {
  const query=by('edgeFilter').value.trim().toLowerCase();
  const outside=filter==='external';
  by('outsideNote').hidden=!outside;
  by('targetTitle').textContent=outside?'外部或未解析模块':'被导入文件';
  const matches=(outside?reader.external:edges).filter(e=>(outside||filter==='all'||e.cross)&&
    (!query||e.source.toLowerCase().includes(query)||e.target.toLowerCase().includes(query)||
      reader.entries(e).some(i=>[i.name,i.alias,i.module].some(name=>name.toLowerCase().includes(query))||
        i.uses.some(u=>u.expr.toLowerCase().includes(query)||u.owner?.toLowerCase().includes(query)))));
  for(const b of all('[data-filter]'))b.classList.toggle('active',b.dataset.filter===filter);
  const rows=by('edgeRows'); rows.replaceChildren();
  for(const edge of matches.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)){
    const tr=rows.insertRow();
    const inspect=(line=edge.lines[0])=>showEvidence(edge,line,matches);
    tr.classList.add('edge-row');
    tr.onclick=e=>{if(!e.target.closest('button,a')&&!window.getSelection()?.toString())inspect()};
    if(!outside){
      tr.onpointerenter=()=>graph.highlightEdge(edge);
      tr.onpointerleave=()=>graph.highlight(selected);
    }
    for(const [i,path] of [edge.source,edge.target].entries()) {
      if(i===1){
        const arrow=tr.insertCell();arrow.className='arrow-col';arrow.append(icon('ArrowRight'));
      }
      const cell=tr.insertCell();cell.className='path';
      if(outside&&i){cell.textContent=path;continue}
      const b=button(trimPath(path),'',()=>{openFile(path);by('inspector').scrollIntoView({block:'nearest'})});
      b.prepend(elem('b','','circle '+(activeA.has(path)?'a':'b')));b.title=path;cell.append(b);
    }
    tr.insertCell().append(elem('span',outside?'外部':edge.cross?'跨组':'组内','tag '+(outside?'violet':edge.cross?'amber':'snapshot')));
    const uses=reader.entries(edge).flatMap(i=>i.uses);
    const symbols=[...new Set(uses.map(u=>u.expr+(u.kind==='call'?'()':'')))];
    const usage=tr.insertCell();usage.className='usages';
    if(symbols.length){
      const jump=button(symbols[0]+(symbols.length>1?'  +'+(symbols.length-1):''),'ref-link',()=>inspect(uses[0].line));
      jump.title=symbols.join(' · ');usage.append(jump);
    }else usage.textContent=reader.available?'未识别直接引用':'—';
    const lineCell=tr.insertCell();lineCell.className='edge-action';
    for(const n of edge.lines.slice(0,3)){
      const line=button('L'+n,'source',()=>inspect(n));
      line.title=data.excerpts?.[edge.source]?.[n]||edge.source+' · L'+n;lineCell.append(line);
    }
    if(edge.lines.length>3)lineCell.append(' +'+(edge.lines.length-3));
    const open=button(reader.available?'查看源码':'查看行号','source-open',()=>inspect(),'CodeXml');
    open.title='查看导入语句';open.setAttribute('aria-label','查看导入语句');lineCell.append(open);
  }
  by('noEdges').hidden=matches.length!==0;
  by('noEdges').textContent=query?'没有找到匹配的依赖。':outside?'未发现外部导入。':filter==='cross'?'当前两组之间没有识别到跨组导入。':'当前范围内没有识别到文件之间的导入。';
  const pager=by('pagination');pager.hidden=matches.length<=PAGE_SIZE;
  const prev=iconButton('ChevronLeft','上一页',()=>{page--;renderEdges()});
  const next=iconButton('ChevronRight','下一页',()=>{page++;renderEdges()});
  prev.disabled=page===0;next.disabled=(page+1)*PAGE_SIZE>=matches.length;
  const controls=elem('div',undefined,'row');controls.append(prev,(page+1)+' / '+Math.ceil(matches.length/PAGE_SIZE),next);
  pager.replaceChildren('共 '+matches.length+' 条',controls);
}
function renderComparison() {
  const root=by('compare');root.replaceChildren();
  if(!current.demand){
    root.append(elem('p','只有一个文件，无法比较双组划分。','description'));
    return;
  }
  let text=balanced?'均衡方案要求两组文件数之差不超过 1，在满足这个条件的所有划分中取最低分。':'你可以在分组列表中移动文件，查看调整后的边权、组别大小和得分。';
  const choices=[['recommended',data.result.exact?'推荐方案 · 全局最优':'推荐方案 · 启发式',data.result]];
  // On a connected graph with positive integer weights, a one-edge cut of weight 1 is minimal.
  const preset=data.kind==='example' ? [...localDemos.values()].find(d=>d.repo===data.repo)
    : data.kind==='local' ? localDemos.get(data.repo) : null;
  const file=preset?.compare_file && preset.scope+'/'+preset.compare_file;
  if(file && data.scope===preset.scope && data.component_count===1 && data.files.includes(file)){
    const isolated=evaluate([[file],data.files.filter(f=>f!==file)]);
    if(isolated.cross_weight===1){
      choices.unshift(['mincut','最小割 · '+preset.compare_file,isolated]);
      text='单独分出 '+preset.compare_file+' 只切断一条依赖。比较各方案的跨组文件对数，看看哪一种的平均代价最低。';
    }
  }
  root.append(elem('p',text,'description'));
  if(balanced)choices.push(['balanced','均衡对照 · 约束最优',balanced]);
  if(custom)choices.push(['custom','手动调整',custom]);
  const rows=choices.map(([id,label,s])=>{
    const control=id===groupMode?caption('当前方案','Check','tag exact'):button('采用方案','text-btn',()=>choose(s.groups,id));
    return [label,s.groups[0].length+' / '+s.groups[1].length,String(s.cross_weight),String(s.demand),score(s),control];
  });
  root.append(table(['方案','A / B 组文件数','跨组边权','跨组文件对','稀疏度','操作'],rows));
  root.append(elem('p','切换方案会同步更新依赖图与指标。最近一次手动调整可在本次分析中重新采用。','sub'));
}
function renderProof() {
  const root=by('proof');root.replaceChildren();
  const c=data.certificate;
  if(!current.demand)root.append(elem('p','至少需要两个文件才能验证二分。','description'));
  else if(!c&&data.result.cross_weight===0)describe('两组之间没有连边','真实最优值与松弛最优值都为 0。此时 0 ÷ 0 无定义。可改为只分析最大连通分量。',root);
  else if(!c)describe('当前仅报告可行方案','路径验证适用于不超过 200 个节点的连通图。当前方案给出真实最优值的上界。',root);
  else{
    const s=data.result, lb=frac(c.numerator,c.denominator);
    const best=current.cross_weight*s.demand < s.cross_weight*current.demand?current:s;
    const ub=frac(best.cross_weight,best.demand);
    const tight=best.cross_weight*c.denominator===c.numerator*best.demand;
    root.append(elem('div',tight?'GL = OPT = '+lb+'，整数性间隙为 1':lb+' ≤ GL ≤ OPT '+(s.exact?'= ':'≤ ')+ub,'proof-result'));
    const peak=c.routes[0];
    root.append(elem('p','OPT 表示最佳真实划分的稀疏度，GL 表示半正定松弛的最优值。这里用路径给出 GL 的下界，用实际划分给出 OPT 的上界。','description'));
    root.append(elem('p','为每一对不同文件选取一条无向最短路。经过同一条边的路径数记为负载。最高的「负载 ÷ 边权」出现在 '+
      trimPath(peak.source)+' 与 '+trimPath(peak.target)+' 之间，等于 '+peak.load+' ÷ '+peak.capacity+'。','description'));
    root.append(elem('p','平方距离满足三角不等式。将所有路径的不等式相加，全部点对距离和至多等于加权边距离和的 '+
      frac(peak.load,peak.capacity)+' 倍。因此，GL 的下界为 '+lb+'。'+
      (tight?'已有真实划分恰好达到该下界，两个最优值相等。':'上下界仍有差距，不能仅凭这个区间判断真实的整数性间隙。'),'description'));
    const detail=elem('details');
    detail.append(elem('summary','检查 '+c.routes.length+' 条无向边的负载'));
    detail.addEventListener('toggle',()=>{
      if(detail.open&&detail.childElementCount===1)detail.append(table(['端点一','端点二','路径负载','边权','负载 / 边权'],
        c.routes.map(r=>[trimPath(r.source),trimPath(r.target),String(r.load),String(r.capacity),frac(r.load,r.capacity)])));
    });
    root.append(detail);
  }
  root.append(link('打开五节点数学实验，查看间隙为 10/9 的例子 ↗','/guide#gap','guide-link'));
}
function renderMethod(){
  const root=by('method');root.replaceChildren();
  describe('建图范围',data.scope_count+' 个文件，'+data.component_count+' 个连通分量。'+(data.largest?'已选择最大连通分量。':'已包含全部分量。')+'每个 .py 文件对应一个节点。只统计可解析到分析范围内的显式导入，不推测运行时动态加载。',root);
  describe('边权与评分','同一方向反复导入只计 1。两个文件双向导入时，无向边权为 2。稀疏度等于跨组边权除以两组文件数的乘积。',root);
  describe(data.result.method,data.result.note+' 连通图含 2 到 18 个文件时穷举，更多文件时扫描广度优先遍历的前缀。',root);
  if(data.warnings.length){
    root.append(elem('h3','完整项目的解析提示'));
    for(const warning of data.warnings)root.append(elem('p',warning,'sub'));
  }
}
function matrix(){
  renderMatrix(by('matrix'),current.groups,edges,trimPath,openFile,showEvidence);
}
function renderTab(){
  for(const item of all('[data-tab]')){
    const active=item.dataset.tab===tab;
    item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active));
    by(item.dataset.tab).hidden=!active;
  }
  by('warningCount').hidden=!data.warnings.length;
  by('warningCount').textContent=data.warnings.length;
  ({edges:renderEdges,matrix,compare:renderComparison,proof:renderProof,method:renderMethod})[tab]();
}
function showTab(name,scroll=false) {
  tab=name;renderTab();
  if(scroll)by(name).scrollIntoView({block:'nearest'});
}

function historyList(){
  try {
    const list=JSON.parse(localStorage.getItem(HISTORY)||'[]');
    return list.filter(row=>row.report?.result?.groups && Array.isArray(row.report.files));
  } catch {return [];}
}
function saveHistory(report) {
  if(report.kind==='example')return;
  const {excerpts,...snapshot}=report;
  const key=JSON.stringify([snapshot.kind,snapshot.repo,snapshot.sha,snapshot.scope,snapshot.largest]);
  const entries=historyList().filter(row=>row.key!==key);
  entries.unshift({key,at:Date.now(),report:snapshot});
  entries.length=Math.min(8,entries.length);
  if(JSON.stringify(entries[0]).length>1400000){
    toast('报告较大，请导出保存。本次未写入历史。');return;
  }
  while(entries.length>1&&JSON.stringify(entries).length>1800000)entries.pop();
  try{localStorage.setItem(HISTORY,JSON.stringify(entries));}
  catch{toast('浏览器无法写入历史，请导出保存。');}
}
function openHistory() {
  const items=historyList();
  const content=elem('div');
  content.append(elem('p','当前浏览器最多保留最近 8 份报告，包含文件路径、分组和行号，不保存源码片段。','description'));
  if(!items.length)content.append(elem('p','还没有分析记录。新建分析后可以在这里重新打开。','empty'));
  for(const entry of items) {
    const report=entry.report;
    const load=button(report.repo,'',()=>{applyReport(report);by('aux').close()});
    load.append(elem('small',(report.scope||'根目录')+' · '+report.files.length+' 个文件 · '+(report.sha?report.sha.slice(0,9):'本地项目')));
    load.append(elem('small',new Date(entry.at).toLocaleString('zh-CN')));
    const row=elem('div',undefined,'history-row');
    const remove=iconButton('Trash2','移除此记录',()=>{
      try{
        localStorage.setItem(HISTORY,JSON.stringify(historyList().filter(e=>e.key!==entry.key)));
        openHistory();
      }catch{row.append('移除失败');}
    });
    row.append(load,remove);content.append(row);
  }
  content.append(option('返回默认项目','dpranke/pyjson5 · json5','FolderOpen',()=>{
    by('aux').close();loadExample();
  }));
  aux('分析历史',content);
}
function download(body,type,suffix) {
  const blob=new Blob([body],{type});
  const url=URL.createObjectURL(blob);
  const a=elem('a');a.href=url;
  a.download='CutScope-'+data.repo.replace(/[^\p{Letter}\p{Number}_.-]/gu,'-')+'-'+(data.sha?.slice(0,9)||'local')+suffix;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
  by('aux').close();
}
function exportCSV(rows,suffix) {
  const quote = value => {
    const text=String(value);
    const safe=/^\s*[=+@-]/.test(text)?"'"+text:text;
    return '"'+safe.replaceAll('"','""')+'"';
  };
  download('\ufeff'+rows.map(row=>row.map(quote).join(',')).join('\r\n'),'text/csv;charset=utf-8',suffix);
}
function openExport() {
  const container=elem('div');
  container.append(elem('p',data.repo+' · '+current.groups[0].length+' / '+current.groups[1].length+' 个文件 · 当前稀疏度 '+score(current),'description'));
  container.append(option('完整分析报告 · JSON','包含推荐方案、当前划分、依赖行号与可用的下界证明。','FileJson',()=>{
    const {excerpts,...source}=data;
    const result={...source,edges,current,custom,groupMode,exportedAt:new Date().toISOString()};
    download(JSON.stringify(result,null,2),'application/json','-analysis.json');
  }));
  container.append(option('文件分组 · CSV','每个文件的当前组别与推荐组别。','FileSpreadsheet',()=>{
    const initial=new Set(data.result.groups[0]);
    exportCSV([['文件','当前组别','推荐组别'],...data.files.map(f=>[f,activeA.has(f)?'A':'B',initial.has(f)?'A':'B'])],'-groups.csv');
  }));
  container.append(option('依赖明细 · CSV','全部有向依赖、跨组标记、行号和可用的 GitHub 源码链接。','Table2',()=>{
    const rows=edges.map(e=>[e.source,e.target,e.cross?'跨组':'组内',e.lines.join(' '),data.sha?github(e.source)+'#L'+e.lines[0]:'']);
    exportCSV([['导入文件','被导入文件','关系','行号','源码'],...rows],'-dependencies.csv');
  }));
  container.append(option('打印当前视图','打印依赖图、分组和当前选项卡，也可另存为 PDF。','Printer',()=>{
    by('aux').close();openFile(null);by('fileFilter').value='';renderGroups();graph.reset();window.print();
  }));
  aux('导出结果',container);
}
function help(){
  const body=elem('div',undefined,'manual');
  describe('演示项目','默认打开 pyjson5，也可以选择 PyYAML 或 smart_open。若未找到 pyjson5 本地源码，会自动载入该项目的离线快照。手动导入时请选仓库根目录，确认项目内目录和连通分量设置后再分析。',body);
  describe('依赖矩阵','按当前分组排列文件。行代表导入方，列代表被导入方。悬停查看两个文件的路径，点有色单元格进入源码。',body);
  describe('源码审查','点击依赖连线、源码行号或“查看源码”。侧栏中可切换导入方和被导入文件，选择调用、引用或目标定义跳转。外部导入只显示当前项目中的引用。动态导入、通配符及运行时绑定可能无法追踪。',body);
  describe('快捷操作','Ctrl / ⌘ + K 查找文件或符号，Ctrl / ⌘ + Z 撤销分组，Shift + Ctrl / ⌘ + Z 重做。源码中按 Ctrl / ⌘ + F 查找，Esc 关闭。',body);
  describe('开始分析','输入公开 GitHub 仓库首页，可指定项目内目录和 40 位提交号。也可以选择本地目录，Python 源码仅发往本机分析进程。',body);
  describe('查看与调整边界','图中箭头指向被导入文件，橙色虚线表示跨组导入。点节点查看上下游关系，再用“移至另一组”调整。分组栏也能直接移动文件。每组至少保留一个文件。',body);
  describe('核对结果','在“方案对比”中切换推荐方案与均衡对照。小图可验证每条边的路径负载。点行号可定位源码。带提交号的报告还可从源码面板打开 GitHub 原文。',body);
  describe('分析范围','最多 2,000 个 Python 文件，单文件 2 MiB、源码总计 8 MiB。GitHub 项目压缩包上限 16 MiB，解压后上限 64 MiB。超过 28 个节点时依赖图聚焦局部，统计与明细仍使用完整分析范围。',body);
  body.append(link('阅读均匀最稀疏割的数学原理 ↗','/guide'));
  aux('使用说明',body);
}
const localDemos = new Map();
const folderHint='从“演示仓库”选择项目根目录。若内外两层目录同名，请选外层，分析范围会自动填写。';
async function prepareDemos(){
  const options=by('demoOptions');
  try{
    const res=await fetch('/demos');
    if(!res.ok)throw Error();
    const configs=await res.json();
    for(const [name,config] of Object.entries(configs)){
      localDemos.set(name,config);
      const label=config.default?'默认项目':'本地源码';
      const entry=option(config.repo,label+' · '+config.scope+' · '+config.focus,'FolderOpen',()=>requestReport('demo',name));
      entry.dataset.demo=name;
      options.append(entry);
    }
  }catch{
    options.append(elem('p','未能加载本地演示列表。请重启 CutScope 服务并刷新页面，或手动选择本地文件夹。','notice'));
  }
}
function updateFolder(){
  const files=projectFiles();
  const name=files[0]?.webkitRelativePath.split('/')[0];
  const preset=localDemos.get(name);
  const match=preset&&files.some(file=>file.webkitRelativePath===name+'/'+preset.scope+'/__init__.py');
  by('scope').value=match?preset.scope:'';
  by('largest').checked=Boolean(match&&preset.largest);
  const hint=match?'已应用 '+preset.repo+' 的演示范围，可自行调整。':'仅在本机处理。';
  by('folderNote').textContent=files.length?'已选择 '+files.length+' 个 Python 文件。'+hint:folderHint;
  by('formError').hidden=true;
}
function setSource(kind){
  sourceKind=kind;
  by('demoFields').hidden=kind!=='demo';
  by('analysisOptions').hidden=by('submitActions').hidden=kind==='demo';
  by('createDialog').querySelector('h2').textContent=kind==='demo'?'选择演示项目':'新建分析';
  by('gitFields').hidden=kind!=='github';by('localFields').hidden=kind!=='local';
  by('url').required=kind==='github';by('folder').required=kind==='local';
  for(const b of all('[data-kind]')){
    b.classList.toggle('active',b.dataset.kind===kind);
    b.setAttribute('aria-pressed',String(b.dataset.kind===kind));
  }
  by('formError').hidden=true;
  setBusy(false);
}
function openCreate(restrict=false,kind=data?.kind==='local'?'local':'github'){
  const isExample=!data||data.kind==='example';
  by('url').value=data?.sha?'https://github.com/'+data.repo:'';
  by('scope').value=data?.scope||'';
  by('revision').value=(restrict||(!reader.available&&data?.sha))?data.sha:'';
  by('largest').checked=restrict;
  by('folder').value='';
  by('folderNote').textContent=folderHint;
  setSource(kind);
  by('createDialog').showModal();
  if(isExample&&kind==='github')by('url').select();
}
function setBusy(busy){
  for(const control of by('form').elements)control.disabled=busy;
  by('run').replaceChildren(busy?'分析中…':sourceKind==='github'?'读取仓库并推荐划分':'分析本地项目',icon(busy?'LoaderCircle':'ArrowRight'));
  by('progress').hidden=!busy;
}
function projectFiles(){
  return [...by('folder').files].filter(f=>{
    const dirs=f.webkitRelativePath.split('/').slice(1,-1);
    return f.name.endsWith('.py')&&!dirs.some(d=>['.git','node_modules','.venv','venv','__pycache__','site-packages','build','dist','.tox'].includes(d));
  });
}
async function readProject(signal){
  const files=projectFiles();
  if(!files.length)throw Error('未找到可分析的 .py 文件，请选择 Python 项目目录。');
  if(files.length>2000||files.some(f=>f.size>2*1024*1024)||files.reduce((sum,f)=>sum+f.size,0)>8*1024*1024)
    throw Error('本地项目过大。请选取更小的目录，最多 2,000 个文件、每个 2 MiB、合计 8 MiB。');
  const records=[];
  for(const file of files){
    if(signal.aborted)throw Error('已取消');
    const bytes=new Uint8Array(await file.arrayBuffer());
    let source='';
    for(let i=0;i<bytes.length;i+=8192)source+=String.fromCharCode(...bytes.subarray(i,i+8192));
    records.push({path:file.webkitRelativePath.split('/').slice(1).join('/'),data:btoa(source)});
  }
  return {name:files[0].webkitRelativePath.split('/')[0],files:records};
}
async function requestReport(mode,name){
  const initial=!data&&!by('createDialog').open;
  const controller=new AbortController();
  operation?.abort();operation=controller;
  const failure=by('createDialog').open?by('formError'):by('loadError');
  failure.hidden=true;
  by('progress').textContent=mode==='demo'?'正在读取本地 '+name+' 源码并重新计算划分…':mode==='github'?'正在读取提交、解析 Python 导入并计算划分…':'正在本机计算文件分组与路径下界…';
  setBusy(true);
  try{
    let url='/example';
    const options={signal:controller.signal};
    if(mode!=='example'){
      url='/analyze';
      const request={kind:mode,scope:by('scope').value.trim(),largest:by('largest').checked};
      if(mode==='demo')request.name=name;
      else if(mode==='local')Object.assign(request,await readProject(controller.signal));
      else Object.assign(request,{url:by('url').value.trim(),revision:by('revision').value.trim()});
      options.method='POST';options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(request);
    }
    const res=await fetch(url,options);
    // Source text and symbol metadata never enter history, CSV or JSON exports.
    const {inspection,...result}=await res.json();
    if(controller.signal.aborted)return;
    if(!res.ok)throw Error(result.error||'分析失败，请检查输入。');
    applyReport(result,inspection);
    if(mode!=='example')saveHistory(result);
    if(by('createDialog').open)by('createDialog').close();
  }catch(error){
    if(controller.signal.aborted)return;
    failure.textContent=error.name==='TypeError'?'本机服务连接失败。请检查分析器是否仍在运行。':error.message;
    failure.hidden=false;
    if(initial)by('loader').hidden=true;
  }finally{
    if(operation===controller){operation=null;setBusy(false);}
  }
}
function loadExample(){return requestReport('example')}
function toggleExpand() {
  const expanded=by('diagram').classList.toggle('expanded');
  const b=by('expand');b.replaceChildren(icon(expanded?'Minimize2':'Maximize2'));
  b.title=expanded?'退出放大':'放大依赖图';b.setAttribute('aria-label',b.title);
}
by('crossOnly').onchange=()=>graph.setData(data.files,edges,activeA,by('crossOnly').checked,selected);
by('expand').onclick=toggleExpand;
by('minus').onclick=()=>graph.rescale(graph.zoom/1.2);
by('plus').onclick=()=>graph.rescale(graph.zoom*1.2);
by('zoom').onclick=()=>graph.rescale(1);
by('fit').onclick=()=>graph.reset();
by('fileFilter').oninput=renderGroups;
by('edgeFilter').oninput=()=>{page=0;renderEdges()};
by('backStep').onclick=()=>step(back,forward);
by('nextStep').onclick=()=>step(forward,back);
by('undo').onclick=()=>choose(data.result.groups,'recommended');
by('help').onclick=help;
by('history').onclick=openHistory;
by('new').onclick=()=>openCreate();
by('demos').onclick=()=>openCreate(false,'demo');
by('export').onclick=openExport;
by('home').onclick=e=>{e.preventDefault();window.scrollTo({top:0,behavior:'smooth'})};
by('example').onclick=loadExample;
by('folder').onchange=updateFolder;
by('url').oninput=()=>{by('scope').value='';by('revision').value=''};
by('createDialog').addEventListener('close',()=>{operation?.abort()});
by('form').onsubmit=e=>{e.preventDefault();if(sourceKind!=='demo')requestReport(sourceKind)};
for(const b of all('[data-dismiss]'))b.onclick=()=>b.closest('dialog').close();
for(const b of all('[data-kind]'))b.onclick=()=>{
  if(sourceKind===b.dataset.kind)return;
  by('scope').value='';
  by('largest').checked=false;
  setSource(b.dataset.kind);
  if(sourceKind==='local')updateFolder();
};
for(const b of all('[data-tab]'))b.onclick=()=>showTab(b.dataset.tab);
for(const b of all('[data-filter]'))b.onclick=()=>{page=0;filter=b.dataset.filter;renderEdges()};
document.addEventListener('keydown',e=>{
  if(!document.querySelector('dialog[open]')&&(e.ctrlKey||e.metaKey)&&!e.altKey){
    const k=e.key.toLowerCase();
    if(k==='k'&&!by('quick').disabled){e.preventDefault();by('quick').click();return}
    if((k==='z'||k==='y')&&!e.target.closest('input,textarea,[contenteditable]')){
      e.preventDefault();by(k==='y'||e.shiftKey?'nextStep':'backStep').click();return;
    }
  }
  if(e.key==='Escape'&&!document.querySelector('dialog[open]')){
    if(by('diagram').classList.contains('expanded'))toggleExpand();
    else if(selected)openFile(null);
  }
});
prepareDemos();
loadExample();
