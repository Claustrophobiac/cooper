import { createRoot } from 'react-dom/client'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import '../../src/renderer/src/styles.css'

const el = (id: string) => document.getElementById(id)!
const now = Date.now()
function icon(i:number) {
  const colors=['#464236','#5572a4','#3e6657','#9f573a']
  const shapes=['M5 4H14V6H8V9H12V11H8V16H5Z','M4 13L13 4L15 6L6 15ZM9 15L15 9V15Z','M10 3L16 10L10 17L4 10Z','M4 5H16V15H4ZM4 5L10 10L16 5']
  return 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" rx="5" fill="'+colors[i]+'"/><path fill="white" d="'+shapes[i]+'"/></svg>')
}
const fixture = [
  ['Type studies', 'The shape of a letter', 'Spacing and rhythm', 'Reading on screen'],
  ['Reference', 'A field guide to type', 'Anatomy of a serif'],
  ['Sketchbook', 'Notes on proportion'],
  ['Library', 'Printing and paper']
]
const paths = fixture.map(([title, ...names], i) => ({
  id: 'p'+i, title, customTitle:false, spaceId:'studio', sectionId:i === 0 ? 'work' : i === 1 ? 'work' : null,
  folderId:i === 2 ? 'folder' : null, currentNodeId:'n'+i+0, lastUsedAt:now, createdAt:now, order:i,
  nodes:names.map((title,j)=>({id:'n'+i+j, parentId:j?'n'+i+0:null, pathId:'p'+i, title,
    favicon:icon(i),url:'https://folio.example/'+i+'/'+j, lastVisitedAt:now,createdAt:now+j}))
}))
const tabs = ['Letterforms in print', 'The history of italics', 'Studio proofs'].map((title,i)=>({
  title,id:'tab'+i,ownerName:i===1?'Claude Code':'Codex', ownerId:'owner'+i,url:'https://folio.example/essay/'+i
}))
const states = {
  Idle:'Agent Access is idle. No indicator appears.',
  Read:'A soft highlight travels through the active path title.',
  Updating:'Twist turns the path chevron and dot into rotating rings.',
  Updated:'The original in-place mark remains briefly after the update.',
  'What’s New':'The release card: the face plays its states while the space colonies change behind it.',
  Working:'A light crosses the face and its eyes follow while an agent uses its own tabs.',
  Background:'A quiet ring marks each background tab and turns while an agent uses it. Select a tab to watch it.',
  Watch:'The eye marks a live view. Select the same tab again to return.',
  'Signed in':'A small lock marks signed-in access. Open the tab list to see which tab uses it.'
}
let state = 'Background'
let watching: string | null = null
let update: (value: unknown)=>void
let current = paths[0].nodes[0]
const space = {id:'studio',name:'Studio',hue:110,vivid:1,icon:'',order:0}
const sections = [{id:'work',name:'Typography',spaceId:'studio',order:0,icon:'',collapsed:false}]
const folders = [{id:'folder',spaceId:'studio',name:'Sketchbook',order:2,icon:'',collapsed:true}]
function render() {
  const sidebarWidth=Number((el('width') as HTMLSelectElement).value)
  document.documentElement.style.setProperty('--width',sidebarWidth+'px')
  space.hue=Number((el('color') as HTMLSelectElement).value)
  const agentTabs=state==='Signed in' ? [...tabs.slice(0,2),{...tabs[2],authenticatedOrigin:'https://folio.example'}]
    : ['Working','Background','Watch'].includes(state) ? tabs.slice(0,2).map((tab,i)=>({...tab,working:state==='Working'&&i===0})) : []
  const path = paths.find(item => item.id === current.pathId)
  const readTarget = sections.find(item => item.id === path?.sectionId && item.collapsed)
    ?? folders.find(item => item.id === path?.folderId && item.collapsed)
    ?? current
  const agentMark = state === 'Read'
    ? { phase: 'reading', ids: [readTarget.id], label: 'Read by agent' }
    : state === 'Updating' || state === 'Updated'
      ? {
          ids: sections[0].collapsed ? [sections[0].id] : paths[0].nodes.slice(0, 2).map(node => node.id),
          phase: state === 'Updating' ? 'updating' : 'updated',
          label: state + ' by agent'
        }
      : undefined
  el('headline').textContent=tabs.find(t=>t.id===watching)?.title ?? current.title
  el('notes').textContent=states[state]
  for(const btn of el('states').children) btn.setAttribute('aria-pressed',String(btn.textContent===state))
  update?.({full:{
    spaces:[{...space}],activeSpaceId:'studio',sections:structuredClone(sections),folders:structuredClone(folders),paths,
    pins:['Folio','Linear','GitHub','Mail'].map((title,i)=>({id:'pin'+i,title,favicon:icon(i),url:'https://'+title+'.example',pinnedUrl:'https://'+title+'.example',spaceId:'studio',order:i})),
    activePinId:null,livePinIds:['pin0','pin1','pin2','pin3'],loadingPinIds:[],audiblePinIds:[],mutedPinIds:[],signInIds:[],
    currentNodeId:current.id,currentPathId:current.pathId,liveNodeIds:paths.flatMap(p=>p.nodes.map(n=>n.id)),
    loadingNodeIds:[],loadProgress:{},audibleNodeIds:[],mutedNodeIds:[],detourNodeIds:[],canGoBack:true,
    sidebarVisible:true,sidebarWidth,prefs:{...DEFAULT_SETTINGS,colorway:space.hue===285?'graphite':'soft'},
    downloads:[],mediaSessions:[],agentAccessEnabled:state!=='Idle',agentTabs,agentMark,agentBrowsing:state==='Working',agentAsking:false,whatsNewUnseen:state==='What’s New',watchingAgentTabId:watching,update:{status:'disabled'}
  }})
}
// Stage the picker for comparison without changing how Cooper opens it.
function showTabs() {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (state === 'Working' || state === 'Background' || state === 'Watch') {
      document.querySelector<HTMLButtonElement>('.agent-trigger[aria-expanded="false"]')?.click()
    }
  }))
}
function select(next:string) {
  state=next
  watching=state==='Watch'?'tab0':null
  render()
  showTabs()
}
for(const key of Object.keys(states)){
  const button=document.createElement('button')
  button.textContent=key
  button.onclick=()=>select(key)
  el('states').append(button)
}
el('theme').onclick=()=>{
  const light=document.documentElement.dataset.theme==='light'
  document.documentElement.dataset.theme=light?'dark':'light'
  el('theme').textContent=light?'Light':'Dark'
}
el('color').onchange=el('width').onchange=render
window.cooper=new Proxy({
  platform:'darwin',onSidebarState(cb){update=cb;render();showTabs();return ()=>{}},onCommand:()=>()=>{},
  toggleSection(){sections[0].collapsed=!sections[0].collapsed;render()},
  toggleFolder(){folders[0].collapsed=!folders[0].collapsed;render()},
  selectNode(id){current=paths.flatMap(p=>p.nodes).find(n=>n.id===id)??current;watching=null;if(state==='Watch')state='Background';render()},
  watchAgentTab(id){watching=id;if(state!=='Signed in')state=id?'Watch':'Background';render()},
  stopAgent(){select('Idle')},listExtensions:async()=>[]
},{get:(obj,key)=>obj[key]??(async()=>{})})
import('../../src/renderer/src/App').then(({App})=>createRoot(el('root')).render(<App/>))
