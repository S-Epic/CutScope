// The source index belongs to the active analysis. It is never part of stored reports.
export function createReader({getEdges,by,icon,button,elem,basename,trimPath,github,toast}){
  const panel=by('reader'),finder=by('finder'),editor=by('editor'),nav=by('landmarks');
  const quick=by('quick'),input=by('findInput'),matches=by('findMatches');
  const keyFor=(e)=>JSON.stringify([e.source,e.target,!!e.external]);
  let code, report, viewer, file, edge, files, targets, rows, cursor, wrap=false, generation=0;
  let index=new Map(),external=[],items=[],results=[],picked=0;
  const lastLine=new Map();
  const entries=e=>index.get(keyFor(e))||[];

  function setReport(data,inspection){
    if(panel.open)panel.close();
    if(finder.open)finder.close();
    clear();
    report=data;code=inspection;
    index=new Map();external=[];items=[];
    quick.disabled=!code;
    if(!code)return;
    for(const src of report.files){
      const info=code[src];
      if(!info)continue;
      items.push({path:src,name:basename(src),line:1,kind:'file'});
      for(const s of info.symbols)if(s.kind!=='value')items.push({...s,path:src});
      for(const imp of info.imports){
        const outside=!imp.target;
        const pair={source:src,target:imp.target||imp.module,external:outside};
        const key=keyFor(pair);
        if(!index.has(key)){
          const group=[];
          index.set(key,group);
          if(outside)external.push({...pair,lines:[]});
        }
        index.get(key).push(imp);
      }
    }
    for(const e of external)e.lines=[...new Set(entries(e).map(i=>i.line))].sort((a,b)=>a-b);
  }

  function clear(){
    ++generation;
    viewer?.destroy();viewer=null;
    editor.replaceChildren();nav.replaceChildren();by('codeFiles').replaceChildren();
    files=[];rows=[];targets=[];edge=null;file=null;
  }
  function positions(e){
    const imports=[],references=[],owners=[],definitions=[];
    const wanted=new Set(),seen=new Set();
    function add(list,item){
      const key=[item.kind,item.line,item.startByte,item.label].join(':');
      if(!seen.has(key)){seen.add(key);list.push(item)}
    }
    for(const imp of entries(e)){
      add(imports,{line:imp.line,end:imp.end,label:imp.alias,kind:'import',path:e.source});
      if(!imp.isModule&&imp.name!=='*')wanted.add(imp.name);
      for(const use of imp.uses){
        if(use.symbol)wanted.add(use.symbol);
        add(references,{...use,label:use.expr+(use.kind==='call'?'()':''),path:e.source});
        if(use.ownerLine)add(owners,{line:use.ownerLine,kind:'owner',label:use.owner,path:e.source});
      }
    }
    for(const n of e.lines)if(!imports.some(p=>p.line===n)){
      add(imports,{line:n,label:basename(e.target),kind:'import',path:e.source});
    }
    if(!e.external){
      for(const s of code[e.target]?.symbols||[]){
        if(wanted.has(s.name))add(definitions,{path:e.target,line:s.line,label:s.name,kind:'definition'});
      }
    }
    const byName=new Map(definitions.map(d=>[d.label,d.line]));
    for(const use of references)use.definition=byName.get(use.symbol);
    const byLine=(a,b)=>a.line-b.line;
    return [
      ['导入位置',imports.sort(byLine)],
      ['调用与引用',references.sort(byLine)],
      ['所在函数或类',owners.sort(byLine)],
      ['目标定义',definitions.sort(byLine)]
    ];
  }

  function setLine(n){
    if(!file)return;
    lastLine.set(file,n);
    by('codePosition').textContent='L'+n+' / '+(viewer?.count||'—');
    if(report.sha)by('codeRemote').href=github(file)+'#L'+n;
    for(const b of nav.querySelectorAll('button.active'))b.classList.remove('active');
    for(const b of nav.querySelectorAll('button[data-line="'+n+'"]'))if(b.dataset.file===file)b.classList.add('active');
  }
  function renderIndex(){
    nav.replaceChildren();
    const sections=[...targets];
    const symbols=code[file].symbols;
    if(!edge){
      const byTarget=new Map([...getEdges(),...external].filter(e=>e.source===file).map(e=>[keyFor(e),e]));
      const localImports=code[file].imports.map(i=>({
        path:file,kind:'import',label:i.alias,line:i.line,end:i.end,
        dependency:byTarget.get(keyFor({source:file,target:i.target||i.module,external:!i.target}))
      }));
      sections.push(['导入位置',localImports]);
    }
    if(symbols.length)sections.push(['文件大纲',symbols.map(s=>({path:file,line:s.line,label:s.name,kind:s.kind}))]);
    for(const [label,list] of sections){
      if(!list.length)continue;
      const head=elem('div',label,'index-heading');
      head.append(elem('span',list.length));
      nav.append(head);
      for(const item of list){
        const b=button('', 'index-entry '+item.kind,()=>{
          if(item.dependency)inspect(item.dependency,item.line);
          else openAt(item.path,item.line);
        });
        b.title=item.label+' · '+item.path+':'+item.line+(item.owner?' · '+item.owner:'');
        b.dataset.file=item.path;b.dataset.line=item.line;
        b.append(elem('span',item.label,'ellipsis'),elem('small','L'+item.line));
        nav.append(b);
      }
    }
    if(!nav.childElementCount)nav.append(elem('p','没有可定位的符号。','index-empty'));
    if(edge?.external)nav.append(elem('p','外部或未解析的导入仅展示当前文件的使用位置。','index-empty'));
    else if(edge&&!targets[3][1].length)nav.append(elem('p','未匹配到直接定义，可切换到被导入文件查看完整代码。','index-empty'));
  }
  function statusText(){
    if(!edge)return 'Python · 只读';
    const [,refs,,defs]=targets;
    return '静态分析  ·  '+refs[1].length+' 处引用'+(edge.external?'':'  ·  '+defs[1].length+' 个定义');
  }
  async function openAt(path,n=1){
    if(!code?.[path])return;
    if(file===path&&viewer){viewer.jump(n);return;}
    file=path;
    const version=++generation;
    viewer?.destroy();viewer=null;
    editor.replaceChildren(elem('p','正在加载源码…','code-message'));
    by('codePath').textContent=path;by('codePath').title=path;
    by('codeRemote').hidden=!report.sha;
    by('codeStatus').textContent=statusText();
    for(const b of by('codeFiles').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.path===file));
    renderIndex();setLine(n);
    const points=targets.flatMap(([,list])=>list).filter(p=>p.path===file);
    if(!edge)for(const imp of code[path].imports)points.push({kind:'import',line:imp.line,end:imp.end});
    try{
      const {createViewer}=await import('./vendor/editor.js');
      if(version!==generation||!panel.open)return;
      editor.replaceChildren();
      viewer=createViewer(editor,code[path].text,points,wrap,setLine,n=>openAt(files[1],n));
      viewer.jump(n);
    }catch{
      if(version!==generation)return;
      editor.replaceChildren(elem('pre',code[path].text,'raw-source'));
      by('codeStatus').textContent='高亮组件不可用，已显示原文。';
    }
  }
  function show(selected,line){
    edge=selected;lastLine.clear();
    const path=edge?.source||files[0];
    targets=edge?positions(edge):[];
    files=[path];
    if(edge&&!edge.external&&code[edge.target])files.push(edge.target);
    const tag=by('relationTag');
    tag.hidden=!edge;
    if(edge){
      tag.textContent=edge.external?'外部导入':edge.cross?'跨组依赖':'组内依赖';
      tag.className='tag '+(edge.external?'snapshot':edge.cross?'amber':'exact');
    }
    for(const id of ['prevEdge','nextEdge','edgeCount'])by(id).hidden=rows.length<2;
    by('edgeCount').textContent=(cursor+1)+' / '+rows.length;
    by('prevEdge').disabled=cursor<=0;by('nextEdge').disabled=cursor>=rows.length-1;
    const tabs=by('codeFiles');tabs.replaceChildren();
    files.forEach((p,i)=>{
      const label=!edge?'文件':i?'被导入':'导入方';
      const tab=button('','code-tab',()=>openAt(p,lastLine.get(p)||(i?targets[3][1][0]?.line:edge?.lines[0])||1));
      tab.dataset.path=p;tab.title=p;
      tab.append(elem('small',label),elem('span',basename(p),'ellipsis'));
      if(i)tabs.append(icon('ArrowRight'));
      tabs.append(tab);
    });
    if(edge?.external)tabs.append(icon('ArrowRight'),elem('span',edge.target,'external-name ellipsis'));
    if(!panel.open){panel.showModal();nav.scrollTop=0;nav.scrollLeft=0}
    if(!panel.contains(document.activeElement))tabs.querySelector('button').focus();
    file=null;
    openAt(path,line||edge?.lines[0]||1);
  }
  function inspect(e,line,list=[e]){
    if(!code?.[e.source])return false;
    rows=list;cursor=rows.indexOf(e);
    if(cursor<0){rows=[e];cursor=0}
    show(e,line);return true;
  }
  function openSource(path,line=1){
    if(!code?.[path]){toast('历史记录不含源码，请重新分析项目。');return;}
    rows=[];cursor=0;files=[path];
    show(null,line);
  }
  panel.addEventListener('close',clear);
  panel.addEventListener('click',e=>{
    if(e.target===panel&&e.clientX<panel.getBoundingClientRect().left)panel.close();
  });
  by('prevEdge').onclick=()=>{if(cursor>0)show(rows[--cursor])};
  by('nextEdge').onclick=()=>{if(cursor+1<rows.length)show(rows[++cursor])};
  by('wrapCode').onclick=()=>{
    wrap=!wrap;
    by('wrapCode').setAttribute('aria-pressed',String(wrap));
    viewer?.wrap(wrap);
  };
  by('wideCode').onclick=()=>{
    const wide=panel.classList.toggle('wide');
    const b=by('wideCode');
    b.title=wide?'还原宽度':'展开源码';
    b.setAttribute('aria-label',b.title);
    b.replaceChildren(icon(wide?'Minimize2':'Maximize2'));
  };
  by('toggleIndex').onclick=e=>{
    nav.hidden=!nav.hidden;
    e.currentTarget.setAttribute('aria-expanded',String(!nav.hidden));
  };
  by('findCode').onclick=()=>viewer?.search();
  by('goLine').onclick=()=>viewer?.go();
  by('copyCode').onclick=async()=>{
    try{
      await navigator.clipboard.writeText(code[file].text);
      by('codeStatus').textContent='已复制完整文件';
    }catch{
      by('codeStatus').textContent='浏览器未授权复制，可选中代码后复制。';
    }
    const v=generation;
    setTimeout(()=>{if(v===generation)by('codeStatus').textContent=statusText()},2200);
  };
  document.addEventListener('keydown',e=>{
    if(!panel.open||e.defaultPrevented)return;
    if((e.metaKey||e.ctrlKey)&&(e.key.toLowerCase()==='f'||(e.altKey&&e.key.toLowerCase()==='g'))){
      e.preventDefault();
      if(e.key.toLowerCase()==='f')viewer?.search();else viewer?.go();
    }
    if(e.key==='Escape'&&viewer?.hideSearch())e.preventDefault();
  });

  function pick(i){
    if(!results.length)return;
    picked=(i+results.length)%results.length;
    [...matches.children].forEach((b,j)=>b.classList.toggle('picked',picked===j));
    matches.children[picked]?.scrollIntoView({block:'nearest'});
  }
  function search(){
    const q=input.value.trim().toLowerCase();
    const found=items.filter(s=>q?(s.name+' '+s.path).toLowerCase().includes(q):s.kind==='file');
    if(q)found.sort((a,b)=>Number(b.name.toLowerCase().startsWith(q))-Number(a.name.toLowerCase().startsWith(q)));
    results=found.slice(0,80);
    by('matchCount').textContent=found.length>80?'前 80 / '+found.length:found.length+' 项';
    matches.replaceChildren();
    results.forEach((item,i)=>{
      const b=button('','finder-row',()=>{finder.close();openSource(item.path,item.line)},item.kind==='file'?'FileCode2':'Function');
      b.append(elem('span',item.name,'ellipsis'),elem('small',item.kind==='file'?trimPath(item.path):basename(item.path)+' · L'+item.line,'ellipsis'));
      b.title=item.path+' · '+item.line;
      b.onpointerenter=()=>pick(i);
      matches.append(b);
    });
    if(!results.length)matches.append(elem('p','没有匹配的文件或符号','empty'));
    pick(0);
  }
  quick.onclick=()=>{input.value='';finder.showModal();search();input.focus()};
  input.addEventListener('input',search);
  input.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();pick(picked+(e.key==='ArrowDown'?1:-1))}
    if(e.key==='Enter'&&results.length){e.preventDefault();matches.children[picked].click()}
  });
  finder.onclose=()=>{matches.replaceChildren();results=[];input.value=''};
  return {setReport,inspect,openSource,entries,get external(){return external}, get available(){return !!code}};
}
