import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import pngjs from 'pngjs';
import pixelmatch from 'pixelmatch';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createApp} from '../server.mjs';
import {makeFixture,openFixture,settingsPanel,select,setZoom,settle,card,P1,photoId} from './desktop-fixture.mjs';

const {PNG}=pngjs;
const REFERENCE_SHA='3458754034c6dc9a25cbceecf5cd99584b9c833b';
const referenceDir=process.env.DESKTOP_REFERENCE_DIR;
if(!referenceDir)throw Error('DESKTOP_REFERENCE_DIR is required; see tests/DESKTOP.md');
const {createApp:createReference}=await import(pathToFileURL(resolve(referenceDir,'server.mjs')).href);
const output=resolve(process.env.DESKTOP_ARTIFACT_DIR||'test-results/desktop');
const profiles=[
  {width:1920,height:1080,dpr:1},
  {width:1440,height:900,dpr:1},
  {width:1280,height:720,dpr:1},
  {width:1024,height:768,dpr:1},
  {width:721,height:800,dpr:1},
  {width:1440,height:900,dpr:2},
];
const scenes=['timeline','settings','target-page','detail','zoomed-timeline'];
const results=[];
let browser;
before(async()=>{await mkdir(output,{recursive:true});browser=await chromium.launch();});
after(async()=>{
  await browser?.close();
  await writeFile(join(output,'comparison.json'),JSON.stringify({reference:REFERENCE_SHA,profiles,scenes,maxChangedFraction:0.0005,pixelmatchThreshold:0.1,results},null,2));
});

async function geometry(page){
  return page.evaluate(()=>{
    const selectors=['#sidebar','#sidebar .sidebar-tools','#pages','#pages .page-row:first-child','#pages .page-row:last-of-type','#quickPageForm','#workspace','.toolbar','#settingsPanel','#prefix','#pageTray','#trayPhotos','.tray-tile','#trayHandle','#trayScroll','#timelineArea','#timeline','.photo-grid','.photo-image','.photo-info','#preview','.preview-stage','#previewImage','#previewTags','#previewPrev','#previewNext'];
    const values={};
    const round=n=>Math.round(n*10)/10;
    for(const selector of selectors){
      const node=document.querySelector(selector);
      if(!node||!node.getClientRects().length||getComputedStyle(node).visibility==='hidden'){values[selector]=null;continue;}
      const r=node.getBoundingClientRect(),css=getComputedStyle(node);
      values[selector]={x:round(r.x),y:round(r.y),width:round(r.width),height:round(r.height),display:css.display,columns:css.gridTemplateColumns,rows:css.gridTemplateRows,fit:css.objectFit,overflowX:css.overflowX,overflowY:css.overflowY};
    }
    values.controls={pages:document.querySelectorAll('#pages .page-row').length,photos:document.querySelectorAll('.photo').length,zoom:document.getElementById('zoom').value,preview:document.getElementById('preview').open,selected:document.querySelector('.page-button.active')?.id||null,sidebarOverflow:document.getElementById('pages').dataset.overflow};
    return values;
  });
}
async function capture(page,folder,name){
  await settle(page);
  // Finish the debounced image-size recalculation before taking the snapshot.
  // Waiting for stable screenshots also catches flickering/resizing regressions.
  await page.waitForTimeout(180);
  await settle(page);
  await page.mouse.move(0,0);
  const png=await page.screenshot({path:join(folder,name+'.png'),animations:'disabled',caret:'hide',scale:'device'});
  const g=await geometry(page);
  await writeFile(join(folder,name+'.json'),JSON.stringify(g,null,2));
  return {png,geometry:g};
}
async function snapshotSuite(create,profile,colorScheme,folder){
  await mkdir(folder,{recursive:true});
  const fixture=await makeFixture(create,{photoCount:36,pageCount:42});
  let session;
  try{
    session=await openFixture(browser,fixture,{viewport:{width:profile.width,height:profile.height},deviceScaleFactor:profile.dpr,colorScheme});
    const page=session.page,shots={};
    // Only the two intentionally new 0.5.0 controls are excluded from the
    // old-scene comparison. Their actual visibility/function is tested by
    // review-functional.mjs; all legacy selectors and thresholds stay intact.
    await page.evaluate(()=>{for(const id of ['desktopReview','settingsExport']){
      const node=document.getElementById(id);if(node)node.hidden=true;
    }});
    shots.timeline=await capture(page,folder,'timeline');
    await settingsPanel(page);
    shots.settings=await capture(page,folder,'settings');
    await settingsPanel(page,false);
    await select(page,P1);
    // Expand the tray through the same public keyboard control on both builds.
    await page.locator('#trayHandle').focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    shots['target-page']=await capture(page,folder,'target-page');
    await card(page,photoId(0)).locator('.photo-image').click();
    await page.locator('#preview[open]').waitFor();
    shots.detail=await capture(page,folder,'detail');
    await page.keyboard.press('Escape');
    await page.locator('#preview').waitFor({state:'hidden'});
    await page.locator('#clear').click();
    await setZoom(page,2);
    await page.locator('#timeline').evaluate(n=>{n.scrollTop=0;});
    shots['zoomed-timeline']=await capture(page,folder,'zoomed-timeline');
    return shots;
  }finally{try{await session?.close();}finally{await fixture.close();}}
}
for(const profile of profiles)for(const scheme of ['light','dark']){
  const name=`${profile.width}x${profile.height}-dpr${profile.dpr}-${scheme}`;
  test('Desktop pixel and geometry baseline: '+name,{timeout:120000},async()=>{
    const root=join(output,name);
    const reference=await snapshotSuite(createReference,profile,scheme,join(root,'reference'));
    const current=await snapshotSuite(createApp,profile,scheme,join(root,'current'));
    const failures=[];
    for(const scene of scenes){
      const a=PNG.sync.read(reference[scene].png),b=PNG.sync.read(current[scene].png);
      let changed=null,fraction=null;
      const dimensionsMatch=a.width===b.width&&a.height===b.height;
      if(dimensionsMatch){
        const diff=new PNG({width:a.width,height:a.height});
        changed=pixelmatch(a.data,b.data,diff.data,a.width,a.height,{threshold:0.1,includeAA:false});
        fraction=changed/(a.width*a.height);
        if(changed)await writeFile(join(root,scene+'-diff.png'),PNG.sync.write(diff));
      }
      let geometryMatch=true;
      try{assert.deepEqual(current[scene].geometry,reference[scene].geometry);}
      catch(error){geometryMatch=false;await writeFile(join(root,scene+'-geometry-diff.txt'),error.message);}
      const pass=dimensionsMatch&&geometryMatch&&fraction<=0.0005;
      results.push({profile:name,scene,dimensionsMatch,geometryMatch,changedPixels:changed,changedFraction:fraction,pass});
      if(!pass)failures.push(`${scene}: geometry=${geometryMatch}, changed pixels=${changed}, fraction=${fraction}`);
    }
    assert.deepEqual(failures,[],`Desktop appearance differs from pinned ${REFERENCE_SHA}. See ${root}.`);
  });
}

