// A sparse adjacency index and paged axes keep the DOM bounded for large projects.
export function renderMatrix(root,groups,edges,trim,openFile,inspect){
  const names=groups.flat(), split=groups[0].length;
  const size=24, index=new Map(names.map((path,i)=>[path,i]));
  const links=new Map(edges.map(e=>[index.get(e.source)*names.length+index.get(e.target),e]));
  const node=(tag,cls,text)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!==undefined)el.textContent=text;
    return el;
  };
  const label=i=>String(i+1).padStart(2,'0');
  const group=i=>i<split?'a':'b';
  const header=node('div','matrix-header');
  const controls=node('div','row');
  header.append(node('span','','行导入列 · 点击有色单元格查看源码'),controls);
  for(const [cls,name] of [['a','A 组内'],['b','B 组内'],['bridge','跨组']]){
    const tag=node('span','matrix-key '+cls,name);
    controls.append(tag);
  }
  const pages=node('div','matrix-pages');
  const view=node('div','matrix-scroll'), readout=node('div','matrix-status');
  const instruction='将鼠标悬停在单元格上，查看文件路径及导入方向。';
  readout.textContent=instruction;
  root.replaceChildren(header,pages,readout,view);
  const offsets=[0,0];
  if(names.length>size){
    for(const axis of [0,1]){
      const field=node('label','',axis?'列范围':'行范围');
      const select=node('select');
      for(let i=0;i<names.length;i+=size){
        const o=node('option','',label(i)+' – '+label(Math.min(names.length,i+size)-1));
        o.value=i;select.append(o);
      }
      select.onchange=()=>{offsets[axis]=Number(select.value);paint()};
      field.append(select);pages.append(field);
    }
  }
  function paint(){
    const table=node('table','matrix-grid');
    table.setAttribute('aria-label','导入依赖矩阵');
    const head=table.createTHead().insertRow();
    head.append(node('th','corner','导入方 ↓  /  目标 →'));
    const cols=new Map(),body=table.createTBody();
    for(let j=offsets[1];j<Math.min(names.length,offsets[1]+size);j++){
      const col=node('th',group(j),label(j));
      col.title=trim(names[j]);col.scope='col';
      head.append(col);cols.set(j,col);
    }
    let last=[];
    const clear=()=>{for(const n of last)n.classList.remove('lit');last=[];readout.textContent=instruction};
    for(let i=offsets[0];i<Math.min(names.length,offsets[0]+size);i++){
      const row=body.insertRow(),name=node('th',group(i));
      const button=node('button','',trim(names[i]));
      button.type='button';button.title=names[i];
      button.prepend(node('b','',label(i)));
      button.onclick=()=>{openFile(names[i]);document.getElementById('inspector').scrollIntoView({block:'nearest'})};
      name.scope='row';name.append(button);row.append(name);
      for(const [j,col] of cols){
        const cell=row.insertCell();
        const e=links.get(i*names.length+j);
        const text=trim(names[i])+' → '+trim(names[j])+
          (i===j?' · 同一文件':!e?' · 无直接导入':' · '+(e.cross?'跨组':'组内')+' · L'+e.lines.join(', L'));
        const light=()=>{clear();last=[col,name,cell];last.forEach(n=>n.classList.add('lit'));readout.textContent=text};
        cell.onpointerenter=light;
        if(i===j)cell.className='self';
        if(!e)continue;
        const b=node('button','matrix-hit '+(e.cross?'bridge':group(i)));
        b.type='button';b.setAttribute('aria-label',text);b.title=text;
        b.onfocus=light;b.onblur=clear;
        b.onclick=()=>inspect(e,e.lines[0],edges);
        cell.append(b);
      }
    }
    table.onpointerleave=clear;
    view.replaceChildren(table);view.scrollTop=0;view.scrollLeft=0;clear();
  }
  paint();
}
