import {EditorState, Compartment} from '@codemirror/state';
import {EditorView, Decoration, lineNumbers, keymap, highlightActiveLine, highlightActiveLineGutter, drawSelection} from '@codemirror/view';
import {python} from '@codemirror/lang-python';
import {syntaxHighlighting, HighlightStyle, bracketMatching, foldGutter, foldKeymap} from '@codemirror/language';
import {search, searchKeymap, openSearchPanel, closeSearchPanel, searchPanelOpen, gotoLine, highlightSelectionMatches} from '@codemirror/search';
import {tags as t} from '@lezer/highlight';

const colors=HighlightStyle.define([
  {tag:[t.keyword,t.operatorKeyword,t.modifier],color:'#cfabff'},
  {tag:[t.string,t.regexp,t.special(t.string)],color:'#ace2b2'},
  {tag:[t.number,t.bool,t.null,t.atom],color:'#ffbf86'},
  {tag:[t.typeName,t.className,t.namespace],color:'#71e5cf'},
  {tag:[t.function(t.variableName),t.function(t.propertyName),t.definition(t.variableName)],color:'#85cbff'},
  {tag:[t.comment,t.lineComment],color:'#8b9eb6',fontStyle:'italic'},
  {tag:[t.propertyName,t.attributeName],color:'#9acbff'},
  {tag:[t.operator,t.punctuation],color:'#b1c4d6'},
  {tag:[t.self,t.special(t.variableName)],color:'#ffacb1'}
]);
const dark=EditorView.theme({
  '&':{height:'100%',background:'#111b2a',color:'#dce6f4',fontSize:'13px'},
  '.cm-scroller':{fontFamily:'var(--mono)',lineHeight:'1.8',overflow:'auto'},
  '.cm-content':{padding:'13px 0 100px',caretColor:'transparent'},
  '.cm-line':{padding:'0 20px 0 10px',borderLeft:'3px solid transparent'},
  '.cm-gutters':{background:'#111b2a',borderRight:'1px solid #263245',color:'#8496ae'},
  '.cm-lineNumbers .cm-gutterElement':{minWidth:'42px',padding:'0 7px'},
  '.cm-foldGutter .cm-gutterElement':{width:'18px'},
  '.cm-activeLine,.cm-activeLineGutter':{backgroundColor:'#91b3df16'},
  '.cm-foldPlaceholder':{background:'#263850',color:'#bed6ec',border:0},
  '&.cm-focused':{outline:'none'},
  '&.cm-focused .cm-selectionBackground,.cm-selectionBackground, .cm-content ::selection':{background:'#31557d'},
  '.cm-searchMatch':{backgroundColor:'#c07f3e75',outline:'1px solid #d7ae6e'},
  '.cm-searchMatch.cm-searchMatch-selected':{backgroundColor:'#dd893bcc'},
  '.cm-selectionMatch':{backgroundColor:'#748eae50'},
  '.cm-panels':{background:'#1d2a3e',color:'#deedff',fontFamily:'var(--sans)'},
  '.cm-panels.cm-panels-top':{borderBottom:'1px solid #35425a'},
  '.cm-panel input.cm-textfield':{background:'#142032',border:'1px solid #495872',color:'white',borderRadius:'5px',padding:'4px 6px'},
  '.cm-panel button.cm-button':{background:'#364762',border:0,borderRadius:'4px',padding:'4px 9px',color:'#fff'},
  '.cm-panel.cm-search':{padding:'8px 24px 8px 8px'},
  '.cm-panel.cm-search label':{whiteSpace:'nowrap'}
},{dark:true});
const language=EditorState.phrases.of({
  'Find':'查找','next':'下一处','previous':'上一处','all':'全部','match case':'区分大小写',
  'by word':'全词','regexp':'正则','Go to line':'跳转到行','go':'前往','close':'关闭',
  'Fold line':'折叠','Unfold line':'展开','Control character':'控制字符'
});

// CPython reports UTF-8 byte offsets, CodeMirror addresses UTF-16 code units.
function column(text,bytes){
  let at=0,offset=0;
  for(const ch of text){
    if(at>=bytes)break;
    const n=ch.codePointAt(0);
    at+=n<128?1:n<2048?2:n<65536?3:4;
    offset+=ch.length;
  }
  return offset;
}

export function createViewer(parent,text,positions,wrapped,onFocus,onDefinition){
  const wrap=new Compartment();
  const rows=new Map(), marks=[];
  const doc=EditorState.create({doc:text}).doc;
  const line=n=>doc.line(Math.max(1,Math.min(n,doc.lines)));
  for(const p of positions){
    const start=line(p.line),last=line(p.end||p.line);
    for(let i=start.number;i<=last.number;i++){
      if(!rows.has(i)) rows.set(i,p.kind);
    }
    if(p.expr&&p.startByte!=null&&p.endByte!=null){
      const a=start.from+column(start.text,p.startByte);
      const b=last.from+column(last.text,p.endByte);
      const attributes=p.definition?{'data-def':String(p.definition),title:'转到定义 · L'+p.definition}:{};
      if(b>a)marks.push(Decoration.mark({class:'ref-token',attributes}).range(a,b));
    }
  }
  for(const [n,kind] of rows) marks.push(Decoration.line({class:'ref-'+kind}).range(line(n).from));
  const state=EditorState.create({doc, extensions:[
    EditorState.readOnly.of(true), EditorView.editable.of(false),EditorView.contentAttributes.of({tabindex:'0','aria-label':'只读 Python 源码'}),
    python(),syntaxHighlighting(colors),dark,language,lineNumbers(),foldGutter(),bracketMatching(),drawSelection(),
    highlightActiveLineGutter(),highlightActiveLine(),highlightSelectionMatches(),search({top:true}),
    keymap.of([...searchKeymap,...foldKeymap]),
    EditorView.domEventHandlers({click(event){
      const line=event.target.closest('[data-def]')?.dataset.def;
      if(!line||!window.getSelection()?.isCollapsed)return false;
      onDefinition(Number(line));
      return true;
    }}),
    EditorView.decorations.of(Decoration.set(marks,true)),
    wrap.of(wrapped?EditorView.lineWrapping:[]),
    EditorView.updateListener.of(update=>{if(update.selectionSet)onFocus(update.state.doc.lineAt(update.state.selection.main.head).number)})
  ]});
  const view=new EditorView({state,parent});
  return {
    jump(n){
      const pos=line(n).from;
      view.dispatch({selection:{anchor:pos},effects:EditorView.scrollIntoView(pos,{y:'center',x:'start'})});
      onFocus(line(n).number);
    },
    search:()=>openSearchPanel(view),go:()=>gotoLine(view),
    hideSearch:()=>searchPanelOpen(view.state)&&closeSearchPanel(view),
    wrap:on=>view.dispatch({effects:wrap.reconfigure(on?EditorView.lineWrapping:[])}),
    destroy:()=>view.destroy(), count:doc.lines
  };
}
