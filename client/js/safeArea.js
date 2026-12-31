// Android reports physical pixels. Each WebView document, including the
// online table iframe, uses its own CSS pixel ratio.
export function watchSafeArea(onChange){
  if(typeof window==='undefined'||typeof window.MJPlayer?.safeSidePixels!=='function')return;
  let last=-1;
  const sync=()=>{
    const edge=Math.ceil(window.MJPlayer.safeSidePixels()/(window.devicePixelRatio||1));
    if(!Number.isFinite(edge)||edge<0||edge===last)return;
    document.documentElement.style.setProperty('--native-side',edge+'px');
    if(last>=0)onChange?.();
    last=edge;
  };
  sync();
  window.addEventListener('resize',sync);
  window.addEventListener('pageshow',sync);
  window.top.addEventListener('mj-safe-area',sync);
  window.addEventListener('pagehide',()=>window.top.removeEventListener('mj-safe-area',sync),{once:true});
}
