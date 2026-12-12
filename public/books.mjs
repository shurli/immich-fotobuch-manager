// Shared book state is authoritative when a book is opened. Browser storage
// remains a cache and a source for one-time migration, not a second authority.
export function sharedProgress(state,cardHeight){
  const a=state?.anchor;
  const anchor=a&&a.id&&Number.isInteger(a.page)&&Number.isFinite(a.offset)?
    {id:a.id,page:a.page,offset:Math.round(a.offset*10)/10}:null;
  if(anchor&&Number.isFinite(cardHeight)&&cardHeight>0)anchor.height=Math.round(cardHeight*10)/10;
  return {from:state?.from??'',to:state?.to??'',anchor};
}
export function localBookPrefixes(storage,scope){
  const result=new Set(),start='immich-fotobuch:'+scope+':',order='immich-fotobuch-page-order:';
  try{
    for(let i=0;i<storage.length;i++){
      const key=storage.key(i);
      if(key?.startsWith(start)&&key!==start+'last-prefix')result.add(key.slice(start.length));
      else if(key?.startsWith(order)){
        try{const [s,p]=JSON.parse(key.slice(order.length));if(s===scope&&typeof p==='string')result.add(p);}catch{}
      }
    }
  }catch{}
  return [...result].filter(p=>p&&p.length<=150);
}
export function scaledAnchorOffset(anchor,height){
  const offset=Number(anchor?.offset)||0;
  // Scale a partially visible photo when resuming on a very different display.
  if(offset<0&&Number.isFinite(anchor.height)&&anchor.height>0&&height>0)return offset*height/anchor.height;
  return offset;
}
export class SharedBooks {
  constructor(request,notify){
    this.request=request;this.notify=notify;this.records=new Map();
    this.seen=new Map();this.pending=new Map();this.chain=Promise.resolve();this.timer=null;
  }
  async list(){
    const list=await this.request('/api/books');
    return list.map(book=>book.prefix);
  }
  async open(prefix,initial){
    await this.flush();
    const record=await this.request('/api/book','POST',{prefix,...initial});
    this.records.set(prefix,record);
    return record;
  }
  remember(prefix,progress){this.seen.set(prefix,JSON.stringify(progress));}
  progress(prefix,value){
    if(!this.records.has(prefix))return;
    const signature=JSON.stringify(value);
    if(this.seen.get(prefix)===signature)return;
    this.seen.set(prefix,signature);this.pending.set(prefix,value);
    clearTimeout(this.timer);this.timer=setTimeout(()=>this.flush(),350);
  }
  order(prefix,order){
    if(!this.records.has(prefix))return Promise.resolve();
    return this.enqueue(prefix,{order});
  }
  enqueue(prefix,patch){
    this.chain=this.chain.then(async()=>{
      try{
        const record=await this.request('/api/book','PATCH',{prefix,...patch},{keepalive:!!patch.progress&&!patch.order});
        this.records.set(prefix,record);
      }catch(error){
        if(patch.progress&&this.seen.get(prefix)===JSON.stringify(patch.progress))this.seen.delete(prefix);
        this.notify('Fotobuch-Stand konnte nicht am Server gespeichert werden: '+error.message);
      }
    });
    return this.chain;
  }
  flush(){
    clearTimeout(this.timer);this.timer=null;
    for(const [prefix,progress] of this.pending)this.enqueue(prefix,{progress});
    this.pending.clear();return this.chain;
  }
}
