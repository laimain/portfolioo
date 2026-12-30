(() => {
 const decoded=new Map();
 let activeCard=null,releaseTimer=0;
 const knownScenes=new Map();
 // Native modelIsVisible is also used for moving the shared WebGL canvas and
 // preview copying. Leave it untouched; only suppress an already-rendered
 // neighbouring scene's optional dirty frame while one card is being used.
 function updatePause(){for(const [card,model] of knownScenes)model.__konturDeferFrame=!!activeCard&&card!==activeCard}
 function focusScene(card){clearTimeout(releaseTimer);activeCard=card;updatePause();}
 function clearFocus(){clearTimeout(releaseTimer);releaseTimer=0;activeCard=null;updatePause();window.dispatchEvent(new Event('agr-viewer-idle'));}
 function releaseScene(card){if(activeCard!==card)return;clearTimeout(releaseTimer);releaseTimer=setTimeout(()=>{if(activeCard===card)clearFocus()},160);}
 window.portfolioViewerBusy=()=>activeCard!==null;
 async function waitForViewerIdle(){while(activeCard)await new Promise(resolve=>window.addEventListener('agr-viewer-idle',resolve,{once:true}))}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearFocus()});
 window.addEventListener('blur',clearFocus);

 const reflectionTextures=new Map();
 function sharedReflectionTexture(url){
   if(reflectionTextures.has(url))return reflectionTextures.get(url);
   const p=(async()=>{
     const vendorURL=new URL('../vendor/model-viewer-v42.min.js',new URL('viewer/',location.href)).href;
     const [{CanvasTexture},img]=await Promise.all([import(vendorURL),new Promise((resolve,reject)=>{
       const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('Панорама не загрузилась'));image.src=url;
     })]);
     const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;canvas.getContext('2d').drawImage(img,0,0);
     const tex=new CanvasTexture(canvas);tex.flipY=true;tex.wrapS=1001;tex.wrapT=1001;tex.colorSpace='srgb';tex.needsUpdate=true;
     return {tex,width:canvas.width,height:canvas.height};
   })().catch(e=>{reflectionTextures.delete(url);throw e});
   reflectionTextures.set(url,p);return p;
 }

 function modelURL(asset){
   const parts=(Array.isArray(asset)?asset:[asset]).map(a=>new URL(a,new URL('viewer/',location.href)).href);const url=parts.join('|');
   if(decoded.has(url))return decoded.get(url);
   const p=(async()=>{const responses=await Promise.all(parts.map(async p=>{const r=await fetch(p,{cache:'force-cache'});if(!r.ok)throw Error('HTTP '+r.status);return r.blob()}));const blob=await new Response(new Blob(responses).stream().pipeThrough(new DecompressionStream('gzip')),{headers:{'Content-Type':'model/gltf-binary'}}).blob();return URL.createObjectURL(blob)})().catch(err=>{decoded.delete(url);throw err});
   decoded.set(url,p);return p;
 }
 let glAvailable=null;
 function supportsGL(){if(glAvailable!==null)return glAvailable;try{const test=document.createElement('canvas').getContext('webgl2');glAvailable=!!test;test?.getExtension('WEBGL_lose_context')?.loseContext()}catch{glAvailable=false}return glAvailable}
 window.mountPortfolioViewer=(card)=>{
 const template=document.querySelector('#agr-viewer-template');const fragment=template.content.cloneNode(true),stage=fragment.querySelector('[data-control="stage"]');
 const $=name=>stage.querySelector('[data-control="'+name+'"]');
 const model=$('viewer'),status=$('stageStatus'),data=window.PORTFOLIO_CASES?.[card.closest('article')?.dataset.project]||window.PILOT_ASSETS||{};
 let disposed=false,loaded=false;
 let settle;const ready=new Promise(r=>settle=r);const pointers=new Set();
 const release=e=>{if(e?.pointerId!=null&&!pointers.delete(e.pointerId))return;if(pointers.size===0)releaseScene(card)};
 const blur=()=>{pointers.clear();releaseScene(card)};
 window.addEventListener('pointerup',release,true);window.addEventListener('pointercancel',release,true);window.addEventListener('blur',blur);
 model.addEventListener('lostpointercapture',release,true);
 if(!supportsGL()){
   model.remove();stage.classList.add('error');$('loadText').textContent='3D-просмотр недоступен: WebGL выключен';
   stage.querySelector('.render-loading-ring')?.remove();card.append(fragment);card.classList.add('loaded');
   settle();return {ready,dispose(){window.removeEventListener('pointerup',release,true);window.removeEventListener('pointercancel',release,true);window.removeEventListener('blur',blur);stage.remove();card.classList.remove('loaded')}};
 }
 card.append(fragment);card.classList.add('loaded');knownScenes.set(card,model);updatePause();
 let initial=data.cameraOrbit||'139deg 78deg 90m';let target=data.cameraTarget||'0m 0.8m 0m';const fov=data.fieldOfView||'30deg';
 const r0=Number(initial.match(/([\d.]+)m\s*$/)?.[1])||64;
 const minR=data.minRadius||r0*.60,maxR=data.maxRadius||r0*1.50;
 const clamp=r=>Math.max(minR,Math.min(maxR,r)),rad=d=>d*Math.PI/180;
 function fitOrbit(){
   if(!data.fitBounds||!stage.clientHeight)return initial;
   const m=initial.match(/([\d.-]+)deg\s+([\d.-]+)deg\s+([\d.]+)m/);if(!m)return initial;
   const t=rad(+m[1]),p=rad(+m[2]),right=[Math.cos(t),0,-Math.sin(t)],up=[-Math.cos(p)*Math.sin(t),Math.sin(p),-Math.cos(p)*Math.cos(t)],view=[Math.sin(p)*Math.sin(t),Math.cos(p),Math.sin(p)*Math.cos(t)];
   const ar=stage.clientWidth/stage.clientHeight,k=Math.tan(rad(parseFloat(fov))/2),ctr=target.split(/\s+/).map(parseFloat),points=data.fitHull||[];
   if(!points.length)for(const x of [data.fitBounds[0][0],data.fitBounds[1][0]])for(const y of [data.fitBounds[0][1],data.fitBounds[1][1]])for(const z of [data.fitBounds[0][2],data.fitBounds[1][2]])points.push([x,y,z]);
   const dp=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],relative=q=>q.map((v,i)=>v-ctr[i]);
   // Center perspective-projected silhouette, not the object's origin or world bounding box center.
   let radius=0;for(const pt of points){const q=relative(pt);radius=Math.max(radius,dp(q,view)+Math.abs(dp(q,right))/(k*.87*ar),dp(q,view)+Math.abs(dp(q,up))/(k*.87))}
   radius=clamp(radius);
   for(let it=0;it<10;it++){let lo=[Infinity,Infinity],hi=[-Infinity,-Infinity];for(const pt of points){const q=relative(pt),depth=radius-dp(q,view),xy=[dp(q,right)/(depth*k*ar),dp(q,up)/(depth*k)];for(let j=0;j<2;j++){lo[j]=Math.min(lo[j],xy[j]);hi[j]=Math.max(hi[j],xy[j])}}
      const mid=lo.map((x,j)=>(x+hi[j])/2);for(let j=0;j<3;j++)ctr[j]+=right[j]*mid[0]*radius*k*ar+up[j]*mid[1]*radius*k;
      if(Math.max(...mid.map(Math.abs))<.00005)break;
   }
   target=ctr.map(x=>x.toFixed(5)+'m').join(' ');return m[1]+'deg '+m[2]+'deg '+radius.toFixed(3)+'m'
 }
 const setStatus=s=>{$('loadText').textContent=s;status.hidden=!s;};
 function sceneOf(el){const k=Object.getOwnPropertySymbols(el).find(k=>k.description==='scene');return k&&el[k]}
 let reflectionCheck=null;
 const reflectionDebug=new URLSearchParams(location.search).get('reflectcheck')==='1';
 function reflectionStatus(message){
   if(!reflectionDebug||!data.reflectionLayer)return;
   if(!reflectionCheck){
     reflectionCheck=document.createElement('div');reflectionCheck.setAttribute('role','status');
     reflectionCheck.style.cssText='position:absolute;z-index:20;top:66px;left:8px;max-width:70%;padding:6px 9px;border-radius:6px;background:#111e;color:#b9f4d0;font:11px/1.35 monospace;pointer-events:none;white-space:normal';
     stage.append(reflectionCheck);
   }
   reflectionCheck.textContent='V44 · '+message;
 }
 if(data.reflectionLayer)reflectionStatus('ожидание 3D');
 async function installReflectionLayer(){
   if(!data.reflectionLayer||!data.reflectionPanorama)return;
   const scene=sceneOf(model);if(!scene?.traverse){reflectionStatus('нет доступа к сцене');return;}
   const chosen=new Set(),known=/^(STYLE_(28|30|37|42)_|DISPLAY_FINISH_DISPLAY_PALETTE_glass_clear__(21|35)(?:$|_))/i;
   const project=card.closest('article')?.dataset.project;const isGlass=m=>Number(m.userData?.glass_reflection_intensity)>1||(project==='40'&&known.test(m.name||''))||(project==='39'&&/^(SRC_301_Glas - blauw|DISPLAY_FINISH_DISPLAY_PALETTE_glass_clear__05)$/.test(m.name||''));
   scene.traverse(o=>{if(o.isMesh&&o.material)for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(isGlass(m))chosen.add(m)});
   reflectionStatus('стекло: '+chosen.size+' материалов');
   if(!chosen.size)return;
   try{
     const url=new URL(data.reflectionPanorama,new URL('viewer/',location.href)).href;
     const {tex,width,height}=await sharedReflectionTexture(url);
     await waitForViewerIdle();if(disposed)return;
     reflectionStatus('стекло: '+chosen.size+' · текстура: '+width+'×'+height+' · компиляция');
     const clones=new Map(),compiled=new Set();
     for(const original of chosen){
       const m=original.clone();clones.set(original,m);
       m.userData.konturReflectionLayer=true;m.userData.glass_reflection_intensity=1;m.envMapIntensity=1;
       const prior=m.onBeforeCompile,priorKey=m.customProgramCacheKey?.call(m)||'';
       m.onBeforeCompile=function(shader,renderer){
         prior?.call(this,shader,renderer);
         if(!shader.fragmentShader.includes('#include <common>')||!shader.fragmentShader.includes('#include <opaque_fragment>')){
           reflectionStatus('не найден фрагмент шейдера');return;
         }
         shader.uniforms.kReflectionMap={value:tex};shader.uniforms.kReflectionNormal={value:Number(m.userData?.reflection_normal!=null?m.userData.reflection_normal*0.65:0.045)};shader.uniforms.kReflectionGrazing={value:Number(m.userData?.reflection_grazing!=null?m.userData.reflection_grazing*0.65:0.075)};
         shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D kReflectionMap;\nuniform float kReflectionNormal;\nuniform float kReflectionGrazing;');
         shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`#include <opaque_fragment>
  vec3 kNormal = normalize(normal);
  vec3 kView = normalize(vViewPosition);
  vec3 kWorldRay = inverseTransformDirection(reflect(-kView,kNormal),viewMatrix);
  vec3 kOct = kWorldRay / max(abs(kWorldRay.x)+abs(kWorldRay.y)+abs(kWorldRay.z),0.0001);
  vec2 kOctUV = kOct.xz;
  if(kOct.y < 0.0) kOctUV = (1.0-abs(kOctUV.yx))*mix(vec2(-1.0),vec2(1.0),step(vec2(0.0),kOctUV));
  vec2 kUv = clamp(kOctUV*0.5+0.5,vec2(0.001),vec2(0.999));
  vec3 kPhoto = texture2D(kReflectionMap,kUv).rgb;
  float kLuma = dot(kPhoto,vec3(0.2126,0.7152,0.0722));
  kPhoto = mix(vec3(kLuma),kPhoto,0.52);
  float kFacing = 1.0-clamp(abs(dot(kNormal,kView)),0.0,1.0);float kFacing2=kFacing*kFacing;float kFresnel=kReflectionNormal+kReflectionGrazing*kFacing2*kFacing2*kFacing;
  float kBaseAlpha = clamp(gl_FragColor.a,0.0,1.0);
  float kOutAlpha = kBaseAlpha*(1.0-kFresnel)+kFresnel;
  gl_FragColor = vec4((gl_FragColor.rgb*kBaseAlpha*(1.0-kFresnel)+kPhoto*kFresnel*0.84)/max(kOutAlpha,0.001),kOutAlpha);
`);
         compiled.add(m);
         reflectionStatus('стекло: '+chosen.size+' · шейдер: '+compiled.size+' · панорама ✓');
         if(reflectionDebug&&renderer?.debug&&!renderer.debug.konturErrorHook){
           renderer.debug.konturErrorHook=true;const original=renderer.debug.onShaderError;
           renderer.debug.onShaderError=(gl,program,vertex,fragment)=>{
             reflectionStatus('ошибка GPU: '+String(gl.getShaderInfoLog(fragment)||gl.getProgramInfoLog(program)||'неизвестно').slice(0,120));
             original?.(gl,program,vertex,fragment);
           };
         }
       };
       m.customProgramCacheKey=()=>priorKey+'|KONTUR_CLEAR_REFLECTION_OCT_V1';
       m.needsUpdate=true;
     }
     // Assign the actual cloned materials to scene meshes.
     // The viewer's glTF material cache can no longer substitute its original shader.
     const replace=m=>Array.isArray(m)?m.map(x=>clones.get(x)||x):clones.get(m)||m;
     scene.traverse(o=>{if(o.isMesh&&o.material)o.material=replace(o.material)});
     scene.queueRender?.();reflectionStatus('стекло: '+chosen.size+' · материал назначен · шейдер: '+compiled.size);
   }catch(e){reflectionStatus('ошибка: '+String(e.message||e).slice(0,100));console.warn('Glass reflection layer fallback',e);if(!disposed)enhanceGlassReflections();}
 }
 function enhanceGlassReflections(){
   const scene=sceneOf(model);if(!scene?.environment||!scene.traverse)return;
   const seen=new Set();scene.traverse(o=>{if(!o.isMesh||!o.material)return;for(const m of (Array.isArray(o.material)?o.material:[o.material])){
     if(seen.has(m))continue;seen.add(m);const gain=Number(m.userData?.glass_reflection_intensity);if(!(gain>1))continue;
     if(m.envMap!==scene.environment){m.envMap=scene.environment;m.needsUpdate=true;}m.envMapIntensity=gain;
   }});scene.queueRender?.();
 }
 model.addEventListener('environment-change',()=>{if(!data.reflectionLayer)requestAnimationFrame(enhanceGlassReflections)});
 function sharpenTextures(){
   const scene=sceneOf(model);if(!scene?.traverse)return;
   const seen=new Set();scene.traverse(o=>{if(!o.isMesh||!o.material)return;for(const mat of (Array.isArray(o.material)?o.material:[o.material])){if(mat.userData?.display_depth_bias||/__COPLANAR_DEPTH_BIAS$/.test(mat.name||'')){mat.polygonOffset=true;mat.polygonOffsetFactor=1;mat.polygonOffsetUnits=3;mat.needsUpdate=true;}for(const key of ['map','normalMap','roughnessMap','metalnessMap','aoMap','alphaMap']){const tex=mat[key];if(tex&&!seen.has(tex)){seen.add(tex);if(tex.anisotropy!==8){tex.anisotropy=8;tex.needsUpdate=true}}}}});scene.queueRender?.();
 }
 // Keep exactly the ordinary presentation masks used before removing the
 // alternate technical view. No duplicate geometry/materials or overlays.
 function applyPresentationMasks(){
   const scene=sceneOf(model);if(!scene?.traverse)return;
   const nodeMasks=new Set(data.maskNodes||[]),matMasks=new Set(data.maskMaterials||[]);
   if(!nodeMasks.size&&!matMasks.size)return;
   const sourceNames=new Set(data.sourceNodeNames||[]);
   scene.traverse(o=>{
     if(!o.isMesh||!o.geometry||!o.material)return;
     let parent=o,source=false,display=false,masked=false;
     while(parent){const name=String(parent.name||'');
       if(/^DISPLAY_ONLY/i.test(name))display=true;
       if(/^(?:MP_(?:NPM|VPM)_(?:Main|MainGlass)|SOURCE_|ACTUAL_NPM_|FULL_ACTUAL_|(?:NPM|VPM)_)/i.test(name)||sourceNames.has(name))source=true;
       if(nodeMasks.has(name))masked=true;parent=parent.parent;
     }
     if(masked||(source&&!display&&(Array.isArray(o.material)?o.material:[o.material]).some(m=>matMasks.has(m.name))))o.visible=false;
   });
 }
 // Only explicitly requested camera buttons. Native interpolation, no animation
 // timers, no camera-change listener, no hidden wire geometry or gizmo.
 const fullTouch=()=>model.setAttribute('touch-action',document.fullscreenElement?.contains(card)||document.fullscreenElement===card?'none':'pan-y');
 document.addEventListener('fullscreenchange',fullTouch);
 function buttonCamera(orbit){if(!loaded)return;focusScene(card);model.cameraOrbit=orbit;releaseScene(card)}
 function zoom(mult){if(!loaded)return;const o=model.getCameraOrbit();const next=clamp(o.radius*mult);buttonCamera(o.theta+'rad '+o.phi+'rad '+next+'m')}
 $('zoomIn').addEventListener('click',()=>zoom(.83));
 $('zoomOut').addEventListener('click',()=>zoom(1.2));
 $('resetView').addEventListener('click',()=>{if(!loaded)return;model.cameraTarget=target;model.fieldOfView=fov;buttonCamera(initial)});
 $('fullView').addEventListener('click',async()=>{if(!loaded)return;try{if(document.fullscreenElement)await document.exitFullscreen();else await card.requestFullscreen()}catch{}});
 model.addEventListener('pointerdown',e=>{pointers.add(e.pointerId);focusScene(card)});
 model.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&e.buttons===0&&pointers.has(e.pointerId))release(e)});
 // Keep the neutral loading backdrop until this specific visible scene has
 // completed a new frame after all its presentation materials are installed.
 // The native load event can precede model-visibility and the reflection layer.
 let presentationReady=false,revealRAF=0;
 function queueReveal(){
   if(disposed||loaded||!presentationReady||revealRAF)return;
   const scene=sceneOf(model);
   if(!model.modelIsVisible||!scene?.environment){settle();return;}
   const baseline=scene.renderCount;
   scene.queueRender?.();
   function check(){
     revealRAF=0;
     if(disposed||loaded)return;
     if(!model.modelIsVisible){settle();return;}
     if(scene.renderCount>baseline&&scene.environment){
       loaded=true;stage.classList.add('ready');setStatus('');
       for(const name of ['zoomIn','zoomOut','resetView','fullView'])$(name).disabled=false;
       settle();return;
     }
     revealRAF=requestAnimationFrame(check);
   }
   revealRAF=requestAnimationFrame(check);
 }
 model.addEventListener('model-visibility',queueReveal);
 model.addEventListener('load',()=>{
   if(disposed)return;
   applyPresentationMasks();sharpenTextures();if(!data.reflectionLayer)enhanceGlassReflections();
   Promise.resolve(installReflectionLayer()).catch(console.warn).finally(()=>{if(!disposed){presentationReady=true;queueReveal()}});
 });
 const err=message=>{stage.classList.add('error');setStatus(message);settle()};
 model.addEventListener('error',()=>err('Не удалось загрузить модель'));
 customElements.whenDefined('model-viewer').then(async()=>{
   if(disposed)return;
   if(!supportsGL()){err('3D-просмотр недоступен: WebGL выключен');return}
   initial=fitOrbit();model.cameraOrbit=initial;model.cameraTarget=target;model.fieldOfView=fov;model.minFieldOfView=fov;model.maxFieldOfView=fov;model.minCameraOrbit='auto 0.1deg '+minR+'m';model.maxCameraOrbit='auto 179.9deg '+maxR+'m';if(data.environment)model.environmentImage=new URL(data.environment,new URL('viewer/',location.href)).href;if(data.reflectionLayer&&data.reflectionPanorama)sharedReflectionTexture(new URL(data.reflectionPanorama,new URL('viewer/',location.href)).href).catch(()=>{});
   try{const src=(data.modelGzipParts||data.modelGzip)?await modelURL(data.modelGzipParts||data.modelGzip):new URL(data.model,new URL('viewer/',location.href)).href;if(!disposed)model.src=src}catch(e){if(!disposed)err('Не удалось загрузить модель');console.error(e)}
 });
 return {ready,dispose(){disposed=true;cancelAnimationFrame(revealRAF);model.removeEventListener('model-visibility',queueReveal);settle();knownScenes.delete(card);model.__konturDeferFrame=false;releaseScene(card);document.removeEventListener('fullscreenchange',fullTouch);window.removeEventListener('pointerup',release,true);window.removeEventListener('pointercancel',release,true);window.removeEventListener('blur',blur);stage.remove();card.classList.remove('loaded')}};
 };
})();
