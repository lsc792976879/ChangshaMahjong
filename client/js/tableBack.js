// Back dismisses at most one layer. Only explicit UI actions may leave a
// table, submit a vote, or advance a settlement.
function dismissTableLayer(doc){
  const dialogs=doc.querySelectorAll('dialog[open]');
  const top=doc.activeElement?.closest?.('dialog[open]')||dialogs[dialogs.length-1];
  if(top){
    // Respect non-dismissible votes and mandatory updates, including older
    // WebViews that do not implement HTMLDialogElement.requestClose.
    if(top.requestClose)top.requestClose();
    else if(top.dispatchEvent(new Event('cancel',{cancelable:true}))&&top.open)top.close();
    return;
  }
  const frame=doc.querySelector('iframe.online-table');
  if(frame?.contentDocument)dismissTableLayer(frame.contentDocument);
  else doc.querySelector('.peek-confirm footer button:first-child')?.click();
}

export function protectTableBack(){
  const onBack=e=>{
    e.preventDefault();
    dismissTableLayer(document);
  };
  window.addEventListener('mj-table-back',onBack);
  // App back is handled by MainActivity. For browser play, keep one same-
  // document step above the lobby, even after repeated Back gestures.
  const browser=!window.MJPlayer&&window.history?.pushState;
  const tableUrl=location.href;
  const arm=()=>{
    if(!history.state?.mjTable)history.pushState({mjTable:true},'',tableUrl);
  };
  const onPop=()=>{
    arm();
    dismissTableLayer(document);
  };
  if(browser){
    // Returning to the lobby must not restore a #solo launch URL on reload.
    if(!history.state?.mjTable&&(location.hash.startsWith('#solo')||location.hash==='#net')){
      history.replaceState(history.state,'',location.pathname+location.search);
    }
    arm();
    window.addEventListener('popstate',onPop);
  }
  return (afterRelease)=>{
    window.removeEventListener('mj-table-back',onBack);
    if(browser){
      window.removeEventListener('popstate',onPop);
      if(history.state?.mjTable){
        // A standalone table must pop the guard before replacing the actual
        // table entry. Otherwise Back on the home screen can deal again.
        if(afterRelease)window.addEventListener('popstate',afterRelease,{once:true});
        history.back();
        return;
      }
    }
    afterRelease?.();
  };
}
