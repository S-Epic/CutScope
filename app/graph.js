// Every visible edge is an actual directed import. Only the drawing is sampled on large graphs.
const ns = 'http://www.w3.org/2000/svg';
const maxVisible = 28;
const svg = (tag, attributes = {}, text) => {
  const element = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text !== undefined) element.textContent = text;
  return element;
};
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

function layout(group, rect, adjacent, bridges, axis, side) {
  const {x,y,w,h} = rect;
  const point = (u,v) => ({x:x+u*w, y:y+v*h});
  const ordered = [...group].sort((a,b) => adjacent.get(b).size-adjacent.get(a).size);
  const n = ordered.length;
  if (n === 1) return [[ordered[0],point(.5,.5)]];
  // Put boundary nodes on the inner rim so cross-group edges remain short.
  if(n===4 && axis==='x' && w>=156 && h>=170){
    const gates=ordered.filter(f=>bridges.has(f));
    const rest=ordered.filter(f=>!bridges.has(f));
    const inner=side===0?0.95:0.05,outer=1-inner;
    if(gates.length===1){
      return [[gates[0],point(inner,.5)],...rest.map((name,i)=>[name,point(outer,.07+.43*i)])];
    }
    if(gates.length===2){
      const [first,second]=gates;
      // Keep single-neighbour leaves opposite their dependency.
      rest.sort((a,b)=>Number(adjacent.get(b).has(first))-Number(adjacent.get(a).has(first))
        +Number(adjacent.get(a).has(second))-Number(adjacent.get(b).has(second)));
      return [[first,point(inner,.22)],[second,point(inner,.78)],
        [rest[0],point(outer,.07)],[rest[1],point(outer,.93)]];
    }
  }
  const slots = [];
  if (n >= 5 && n <= 8 && w > 300 && h >= 125 && (w >= 390 || n <= 7)) {
    // Center the hub. Keep boundary files on the side nearest the other group.
    slots.push(point(.5,.5));
    for (let i=0;i<n-1;i++) {
      const angle = Math.PI*2*i/(n-1);
      slots.push(point(.5+.5*Math.cos(angle),.5+.5*Math.sin(angle)));
    }
  } else {
    const cols = axis==='y'?Math.min(2,n):clamp(Math.round(Math.sqrt(n*(w+140)/(h+64)*.47)),1,
      Math.max(1,Math.min(n,1+Math.floor(w/145))));
    const rows = Math.ceil(n/cols);
    for (let row=0;row<rows;row++) {
      const inRow = Math.min(cols,n-row*cols);
      for (let col=0;col<inRow;col++) {
        slots.push(point(inRow===1?.5:col/(inRow-1),rows===1?.5:row/(rows-1)));
      }
    }
  }
  const middle = point(.5,.5);
  const near = axis==='x' ? point(side===0?1:0,.5) : point(.5,side===0?1:0);
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const result = [];
  const boundaryFiles = ordered.filter(name=>bridges.has(name));
  const order = boundaryFiles.length===1 ? [...boundaryFiles,...ordered.filter(name=>!bridges.has(name))] : ordered;
  for (const name of order) {
    const target = bridges.has(name) && boundaryFiles.length < n/2 ? near : middle;
    const cost = pos => {
      let sum = 1.5*distance(pos,target);
      for(const [other,placed] of result) if(adjacent.get(name).has(other)) sum+=.25*distance(pos,placed);
      return sum;
    };
    slots.sort((a,b)=>cost(a)-cost(b));
    result.push([name,slots.shift()]);
  }
  return result;
}

function boundary(a,b,padding) {
  const dx=b.x-a.x, dy=b.y-a.y;
  const ratio=1/Math.max(Math.abs(dx)/(a.width/2+padding),Math.abs(dy)/(18+padding),.0001);
  return {x:a.x+dx*ratio,y:a.y+dy*ratio};
}

function route(a,b,points,reciprocal) {
  const dx=b.x-a.x, dy=b.y-a.y;
  const span=Math.max(1,Math.hypot(dx,dy));
  const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  let best, minCost=Infinity;
  for (const offset of (reciprocal?[28,70,110,150]:[0,48,-48,90,-90,138,-138])) {
    const control={x:mid.x-offset*dy/span,y:mid.y+offset*dx/span};
    let cost=Math.abs(offset);
    for(const p of points) {
      if(p===a||p===b)continue;
      for(let i=1;i<15;i++) {
        const t=i/15, u=1-t;
        const x=u*u*a.x+2*u*t*control.x+t*t*b.x;
        const y=u*u*a.y+2*u*t*control.y+t*t*b.y;
        if(Math.abs(x-p.x)<p.width/2+6 && Math.abs(y-p.y)<25){cost+=500;break;}
      }
    }
    if(cost<minCost){best=control;minCost=cost;}
    if(cost===Math.abs(offset)) break;
  }
  const p=boundary(a,best,2), q=boundary(b,best,4);
  return 'M'+p.x+','+p.y+' Q'+best.x+','+best.y+' '+q.x+','+q.y;
}

export class DependencyGraph {
  constructor(container,onSelect,onInspect) {
    this.onInspect=onInspect;
    this.el=container;
    this.onSelect=onSelect;
    this.svg=svg('svg',{class:'graph',role:'group','aria-label':'导入关系，箭头指向被导入的文件'});
    this.layer=svg('g');
    const defs=svg('defs');
    for (const [id,fill] of [['intra','#91abb1'],['cut','#d96c2c'],['focus','#278a7b']]){
      const marker=svg('marker',{id,orient:'auto',markerWidth:8,markerHeight:8,refX:7,refY:4,markerUnits:'userSpaceOnUse'});
      marker.append(svg('path',{d:'M0,0 L8,4 L0,8 L2,4 Z',fill}));
      defs.append(marker);
    }
    this.svg.append(defs,this.layer);
    this.el.append(this.svg);
    this.selection=null;
    this.zoom=1;
    this.drag=null;
    this.bind();
  }

  setData(files,edges,groupA,crossOnly,selection) {
    this.files=files; this.edges=edges; this.groupA=groupA; this.crossOnly=crossOnly;
    this.selection=selection;
    this.adjacent=new Map(files.map(f=>[f,new Set()]));
    this.bridges=new Set();
    for(const {source,target,cross} of edges) {
      this.adjacent.get(source).add(target);
      this.adjacent.get(target).add(source);
      if(cross){this.bridges.add(source);this.bridges.add(target);}
    }
    this.reset();
  }

  reset() {
    if(!this.files)return;
    const root=this.el;
    const width=root.clientWidth, height=root.clientHeight;
    if(!width||!height)return;
    this.drag=null;
    const shown=new Set();
    if(this.selection)shown.add(this.selection);
    if(this.selection)for (const other of this.adjacent.get(this.selection)) {
      if(shown.size>=maxVisible)break;
      shown.add(other);
    }
    const priority=[...this.files].sort((a,b)=>Number(this.bridges.has(b))-Number(this.bridges.has(a))||
      this.adjacent.get(b).size-this.adjacent.get(a).size);
    for(const name of priority){
      if(shown.size>=maxVisible)break;
      shown.add(name);
    }
    const groups=[[...shown].filter(f=>this.groupA.has(f)),[...shown].filter(f=>!this.groupA.has(f))];
    const mobile=width<640;
    const axis=mobile?'y':'x';
    const [nA,nB]=groups.map(g=>g.length);
    const n=nA+nB;
    const split=nB===0?1:nA===0?0:clamp(Math.sqrt(nA)/(Math.sqrt(nA)+Math.sqrt(nB)),.23,.77);
    const worldW = mobile?Math.max(width,354):Math.max(width,n>12?1120:820);
    const mobileHeight=count=>count?Math.ceil(count/2)*57+30:0;
    const worldH = mobile?Math.max(height,mobileHeight(nA)+mobileHeight(nB)+88):Math.max(height,n>10?Math.ceil(n/6)*81+160:395);
    const horizontalSplit=mobileHeight(nA)/(mobileHeight(nA)+mobileHeight(nB));
    this.worldW=worldW; this.worldH=worldH;
    this.base=Math.min(width/worldW,height/worldH);
    this.zoom=1;this.tx=(width-worldW*this.base)/2;this.ty=(height-worldH*this.base)/2;
    this.points=new Map();
    for(const [index,group] of groups.entries()){
      if(!group.length)continue;
      const start=index?split:0, end=index?1:split;
      const rect=mobile
        ? {x:86,y:44+(worldH-88)*(index?horizontalSplit:0)+43,w:worldW-172,
           h:(worldH-88)*(index?1-horizontalSplit:horizontalSplit)-86}
        : {x:start*worldW+102,y:72,w:Math.max(0,(end-start)*worldW-204),h:worldH-151};
      for(const [name,p] of layout(group,rect,this.adjacent,this.bridges,axis,index)) {
        const filename=name.split('/').pop();
        p.text=filename.length>15?filename.slice(0,10)+'…'+filename.slice(-4):filename;
        p.width=Math.max(102,Math.round(p.text.length*7.85+42));
        p.group=index?'b':'a';
        this.points.set(name,p);
      }
    }
    const msg=document.getElementById('graphMessage');
    msg.hidden=n===this.files.length;
    msg.textContent='显示 '+n+' / '+this.files.length+' 个节点 · 选文件查看邻域';
    this.draw();
    this.transform();
  }

  draw() {
    const points=[...this.points.values()];
    this.links=[]; this.nodes=new Map();
    this.layer.replaceChildren();
    for(const group of ['a','b']){
      const block=svg('g',{class:group});
      this.layer.append(block);
      this['hull'+group]=block;
    }
    this.drawHulls();
    const relations=this.edges.filter(e=>this.points.has(e.source)&&this.points.has(e.target)&&(!this.crossOnly||e.cross));
    const incoming=new Map([...this.points.keys()].map(name=>[name,new Set()]));
    for(const e of relations)incoming.get(e.target).add(e.source);
    for(const edge of [...relations].sort((a,b)=>Number(a.cross)-Number(b.cross))){
      const path=svg('path',{'class':'edge'+(edge.cross?' cross':''),'marker-end':edge.cross?'url(#cut)':'url(#intra)'});
      path.append(svg('title',{},edge.source+' → '+edge.target+' · '+edge.lines.map(n=>'L'+n).join(', ')));
      const a=this.points.get(edge.source), b=this.points.get(edge.target);
      const reverse=incoming.get(edge.source).has(edge.target);
      path.setAttribute('d',route(a,b,points,reverse));
      const hit=svg('path',{class:'edge-hit',d:path.getAttribute('d'),role:'button',tabindex:0,
        'aria-label':'查看 '+edge.source+' 导入 '+edge.target+' 的源码'});
      hit.append(svg('title',{},edge.source+' → '+edge.target+' · 点击查看源码'));
      hit.addEventListener('pointerdown',e=>e.stopPropagation());
      hit.addEventListener('pointerenter',()=>this.highlightEdge(edge));
      hit.addEventListener('pointerleave',()=>this.highlight(this.selection));
      hit.addEventListener('focus',()=>this.highlightEdge(edge));
      hit.addEventListener('blur',()=>this.highlight(this.selection));
      hit.addEventListener('click',()=>this.onInspect(edge));
      hit.addEventListener('keydown',e=>{
        if(e.key==='Enter'||e.key===' '){e.preventDefault();this.onInspect(edge)}
      });
      this.links.push({path,hit,edge,a,b,reverse});
      this.layer.append(path,hit);
    }
    for(const [name,p] of this.points) {
      const g=svg('g',{class:'vertex '+p.group,'data-name':name,role:'button',tabindex:0,
        'aria-label':name+'，'+p.group.toUpperCase()+' 组',transform:'translate('+p.x+','+p.y+')'});
      g.append(svg('title',{},name),svg('rect',{x:-p.width/2,y:-18,width:p.width,height:36,rx:9}));
      g.append(svg('use',{href:'/icons.svg#FileCode2',x:11-p.width/2,y:-8.5,width:17,height:17,class:'symbol'}));
      g.append(svg('text',{x:34-p.width/2,y:4.5},p.text));
      g.addEventListener('pointerenter',()=>{if(!this.drag)this.highlight(name)});
      g.addEventListener('pointerleave',()=>{if(!this.drag)this.highlight(this.selection)});
      g.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();this.onSelect(name)}});
      this.nodes.set(name,g);
      this.layer.append(g);
    }
    this.highlight(this.selection);
  }

  drawHulls() {
    for(const group of ['a','b']) {
      const points=[...this.points.values()].filter(p=>p.group===group);
      const layer=this['hull'+group];
      layer.replaceChildren();
      if(!points.length)continue;
      const x0=Math.min(...points.map(p=>p.x-p.width/2))-14;
      const x1=Math.max(...points.map(p=>p.x+p.width/2))+14;
      const y0=Math.min(...points.map(p=>p.y))-36;
      const y1=Math.max(...points.map(p=>p.y))+36;
      layer.append(svg('rect',{x:x0,y:y0,width:x1-x0,height:y1-y0,rx:22,class:'outline'}));
    }
  }

  highlightEdge(edge) {
    if(!this.nodes||this.drag)return;
    for(const [file,node] of this.nodes)node.classList.toggle('dim',file!==edge.source&&file!==edge.target);
    for(const link of this.links){
      link.path.classList.toggle('dim',link.edge!==edge);
      link.path.classList.toggle('focused',link.edge===edge);
    }
  }

  highlight(name) {
    if(!this.nodes)return;
    for(const [file,el] of this.nodes){
      el.classList.toggle('selected',file===name);
      el.classList.toggle('dim',Boolean(name&&file!==name&&!this.adjacent.get(name)?.has(file)));
    }
    for(const {edge,path} of this.links){
      const hit=name===edge.source||name===edge.target;
      path.classList.toggle('dim',Boolean(name&&!hit));
      path.classList.toggle('focused',hit);
      path.setAttribute('marker-end',edge.cross?'url(#cut)':hit?'url(#focus)':'url(#intra)');
    }
  }

  select(name) {
    this.selection=name;
    if(this.files.length>maxVisible||!this.points?.size)this.reset();
    else this.highlight(name);
  }

  transform() {
    const scale=this.base*this.zoom;
    this.layer.setAttribute('transform','translate('+this.tx+' '+this.ty+') scale('+scale+')');
    document.getElementById('zoom').textContent=Math.round(this.zoom*100)+'%';
  }

  rescale(value,x=this.el.clientWidth/2,y=this.el.clientHeight/2) {
    const z=clamp(value,.35,3);
    this.tx=x-(x-this.tx)*z/this.zoom;
    this.ty=y-(y-this.ty)*z/this.zoom;
    this.zoom=z;
    this.transform();
  }

  bind() {
    new ResizeObserver(()=>this.reset()).observe(this.el);
    const el=this.el;
    el.addEventListener('pointerdown',e=>{
      if(e.button!==0||this.drag)return;
      const node=e.target.closest('[data-name]')?.dataset.name;
      const p=this.points?.get(node);
      this.drag={node,p,x:e.clientX,y:e.clientY,tx:p?.x??this.tx,ty:p?.y??this.ty,moved:false,id:e.pointerId};
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove',e=>{
      const d=this.drag;
      if(!d||d.id!==e.pointerId)return;
      const dx=e.clientX-d.x, dy=e.clientY-d.y;
      if(!d.moved&&Math.hypot(dx,dy)<4)return;
      d.moved=true;
      el.classList.add('panning');
      if(!d.p){this.tx=d.tx+dx;this.ty=d.ty+dy;this.transform();return;}
      d.p.x=d.tx+dx/(this.zoom*this.base);d.p.y=d.ty+dy/(this.zoom*this.base);
      this.nodes.get(d.node).setAttribute('transform','translate('+d.p.x+','+d.p.y+')');
      this.drawHulls();
      const points=[...this.points.values()];
      for(const {path,hit,a,b,reverse} of this.links)if(a===d.p||b===d.p){
        const curve=route(a,b,points,reverse);
        path.setAttribute('d',curve);hit.setAttribute('d',curve);
      }
    });
    const finish=e=>{
      const d=this.drag;
      if(!d||e.pointerId!==d.id)return;
      this.drag=null;
      el.classList.remove('panning');
      if(!d.moved&&e.type==='pointerup') this.onSelect(d.node||null);
      else if(d.moved&&d.p)this.draw();
    };
    el.addEventListener('pointerup',finish);
    el.addEventListener('pointercancel',finish);
    el.addEventListener('wheel',e=>{
      if(!e.ctrlKey&&!e.metaKey)return;
      e.preventDefault();
      const rect=el.getBoundingClientRect();
      this.rescale(this.zoom*Math.exp(-e.deltaY*.01),e.clientX-rect.left,e.clientY-rect.top);
    },{passive:false});
  }
}
