(() => {
 const root=document.querySelector('#scroll-container'),tabs=[...document.querySelectorAll('.portfolio-tab')],switcher=document.querySelector('.portfolio-mode'),panels={viz:document.querySelector('#viz-panel'),agr:document.querySelector('#agr-panel')},cards=[...document.querySelectorAll('.card-frame')];let mode=modeFromURL(),changing=false,queued=null,scrolls={viz:0,agr:0},timer=0;
 function modeFromURL(){return new URLSearchParams(location.search).get('mode')==='agr'?'agr':'viz'}
 function syncTabs(next){tabs.forEach(t=>{let on=t.id===next+'-tab';t.classList.toggle('active',on);t.setAttribute('aria-selected',on?'true':'false');t.tabIndex=on?0:-1});switcher.dataset.mode=next}
 function syncURL(next){const url=new URL(location.href);if(url.searchParams.get('mode')===next)return;url.searchParams.set('mode',next);try{history.replaceState(history.state,'',url.href)}catch(e){console.warn('Portfolio link update failed',e)}}
 const desktop=()=>matchMedia('(min-width:1024px)').matches;const reduce=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
 // Lazily create each card exactly once for this page session. The model-viewer
 // renderer itself skips offscreen scenes; never tear down a visited camera.
 const mounted=new Map();let loadingCard=null;
 function choose(){
   if(mode!=='agr'||changing||loadingCard||window.portfolioViewerBusy?.())return;
   const h=innerHeight,top=Math.max(0,root.getBoundingClientRect().top),mid=(top+h)/2;
   let selected=null,best=-Infinity;
   for(const c of cards){
     if(mounted.has(c))continue;
     const r=c.getBoundingClientRect(),visible=Math.max(0,Math.min(r.bottom,h)-Math.max(r.top,top));
     if(visible<=0)continue;
     const score=visible-Math.abs((r.top+r.bottom)/2-mid)*.05;
     if(score>best){best=score;selected=c;}
   }
   if(!selected)return;
   // At most one new asset decode/GLTF upload/reflection compilation at a time.
   // Visited cards never unmount, retain their camera and never refetch.
   loadingCard=selected;
   try{
     const ctrl=window.mountPortfolioViewer(selected);mounted.set(selected,ctrl);
     Promise.resolve(ctrl.ready).catch(console.warn).finally(()=>{if(loadingCard===selected){loadingCard=null;update()}});
   }catch(e){loadingCard=null;console.error(e)}
 }

 function update(){clearTimeout(timer);timer=setTimeout(choose,100)}
 async function select(next){if(changing){queued=next;return}if(next===mode)return;changing=true;let old=mode;scrolls[old]=desktop()?root.scrollTop:Math.max(0,-root.getBoundingClientRect().top);syncTabs(next);panels[old].classList.add('switch-out');
 await new Promise(r=>setTimeout(r,reduce()?0:230));panels[old].hidden=true;panels[old].classList.remove('switch-out');mode=next;syncURL(next);panels[next].classList.add('switch-in');panels[next].hidden=false;if(desktop())root.scrollTop=scrolls[next];else window.scrollTo({top:root.offsetTop+scrolls[next],behavior:reduce()?'auto':'smooth'});
 void panels[next].offsetWidth;panels[next].classList.remove('switch-in');changing=false;choose();if(queued){let q=queued;queued=null;if(q!==mode)select(q)}}
 tabs.forEach(t=>{t.addEventListener('click',()=>select(t.id.split('-')[0]));t.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();let next=mode==='viz'?'agr':'viz';document.querySelector('#'+next+'-tab').focus();select(next)}})});syncTabs(mode);panels.viz.hidden=mode!=='viz';panels.agr.hidden=mode!=='agr';requestAnimationFrame(()=>requestAnimationFrame(()=>{delete document.documentElement.dataset.initialPortfolioMode}));window.addEventListener('popstate',()=>select(modeFromURL()));
 root.addEventListener('scroll',update,{passive:true});window.addEventListener('scroll',update,{passive:true});window.addEventListener('resize',update);window.addEventListener('pointerup',update,true);window.addEventListener('pointercancel',update,true);window.addEventListener('agr-viewer-idle',update);choose();
})();
