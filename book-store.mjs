import {mkdir,readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {randomUUID} from 'node:crypto';

// One state file per installation, keyed by prefix. Writes are serialized and
// replaced atomically. No photo data, API key or original files are stored.
export function createBookStore(file=null){
  let queue=Promise.resolve(),database;
  const path=file?resolve(file):null;
  async function load(){
    if(database)return database;
    if(path){
      try{
        const data=JSON.parse(await readFile(path,'utf8'));
        if(data.version!==1||!Array.isArray(data.books))throw Error('Ungültiger Fotobuch-Speicher.');
        database=new Map(data.books.map(b=>[b.prefix,b]));
      }catch(error){if(error.code!=='ENOENT')throw error;}
    }
    return database??=new Map();
  }
  function transaction(fn){
    const task=queue.then(async()=>{
      const current=await load(),next=new Map(current),result=fn(next);
      if(JSON.stringify([...next.values()])!==JSON.stringify([...current.values()])){
        if(path){
          await mkdir(dirname(path),{recursive:true});
          const temp=path+'.'+randomUUID()+'.tmp';
          try{
            await writeFile(temp,JSON.stringify({version:1,books:[...next.values()]},null,2)+'\n',{mode:0o600,flag:'wx'});
            await rename(temp,path);
          }finally{await unlink(temp).catch(()=>{});}
        }
        database=next;
      }
      return structuredClone(result);
    });
    queue=task.catch(()=>{});return task;
  }
  return {
    list:()=>transaction(db=>[...db.values()].map(({prefix})=>({prefix})).sort((a,b)=>a.prefix.localeCompare(b.prefix,'de',{numeric:true}))),
    get:prefix=>transaction(db=>db.get(prefix)||null),
    ensure:(prefix,initial={})=>transaction(db=>{
      const old=db.get(prefix);
      if(old)return old;
      const record={prefix,order:initial.order??null,progress:initial.progress??null};
      db.set(prefix,record);return record;
    }),
    patch:(prefix,patch)=>transaction(db=>{
      const old=db.get(prefix)||{prefix,order:null,progress:null};
      const next={...old,...patch,prefix};db.set(prefix,next);return next;
    }),
    reconcile:(prefix,pages,append=false)=>transaction(db=>{
      const old=db.get(prefix);if(!old&&!append)return pages;
      const remaining=new Map(pages.map(page=>[page.id,page])),ordered=[];
      for(const id of old?.order||[]){if(remaining.has(id)){ordered.push(remaining.get(id));remaining.delete(id);}}
      ordered.push(...remaining.values());
      const record={...(old||{prefix,progress:null}),order:ordered.map(p=>p.id)};
      db.set(prefix,record);return ordered;
    })
  };
}
