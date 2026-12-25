#!/usr/bin/env node
'use strict';
// The cockpit over the two planets: the ship is seen from inside, the snow is
// asked for low over the ice in Cinema only, and what flies or runs down the
// glass moves with time but leaves a still image still.
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const views=[
  {shot:'sea-cabin',inside:true,snows:false},
  {shot:'ice-cabin',inside:true,snows:true},
  {shot:'ice-ground',inside:false,snows:true},
  {shot:'ice-ground',style:'physics',inside:false,snows:false},
  {shot:'ice-arrival',inside:false,snows:false},
  {shot:'sea',inside:false,snows:false},
];
(async()=>{
  const o={...F.options('browser'),waitForPipelines:true},run=await H.start(o);
  try{
    const page=await H.openApp(run,o,'webgpu');
    for(const v of views){
      const r=await page.evaluate(async v=>{
        window.liveDraw??=renderer.draw.bind(renderer);
        // One picture at a time, none kept.
        renderer.draw=state=>{window.asked={inside:state.inside,snows:state.snows,ship:!!state.ship};
          return liveDraw({...state,moving:false,useCache:false,reuseScene:false,sampleCount:1,historyWeight:0,jx:0,jy:0,timing:null,...(window.bare?{snows:false}:{})});};
        const picture=async(time,bare)=>{
          Object.assign(settings,{speed:0,paused:false,rayCache:false,quality:'medium',style:v.style||'cinema'});
          diskTime=time;visualTime=time;shoot(v.shot);
          // At the end of the glide.
          if(glide){Object.assign(planetCam,glide.to);glide=iceHigh=null;}
          autoQuality=false;_steps=120;expoAdapt=0;lastFrameT=0;lastInteract=-1e9;window.bare=bare;
          frame(1000/60);
          const w=canvas.width,h=canvas.height,c=document.createElement('canvas');c.width=w;c.height=h;
          const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);
          const rgba=ctx.getImageData(0,0,w,h).data;
          await window.testGPU.queue.onSubmittedWorkDone();
          return {rgba,w,h};
        };
        const apart=(a,b)=>{let n=0;for(let i=0;i<a.rgba.length;i+=4)if([0,1,2].some(c=>Math.abs(a.rgba[i+c]-b.rgba[i+c])>8))n++;return n/(a.w*a.h);};
        // A pipeline asked for by one picture can be the reason to ask for another.
        for(let n=-1,calm=0;calm<4;){
          await picture(54,false);await Promise.allSettled(fixturePipelines);await new Promise(r=>setTimeout(r,100));
          calm=n===fixturePipelines.length?calm+1:0;n=fixturePipelines.length;
        }
        const was=await picture(54,false),again=await picture(54,false),bare=await picture(54,true),later=await picture(54.1,false);
        let light=0;for(let i=0;i<was.rgba.length;i+=4)light+=was.rgba[i+1];
        return {asked:window.asked,link:new URL(viewUrl(),location.href).searchParams.get('aboard')==='1',still:apart(was,again),snow:apart(was,bare),moved:apart(was,later),light:light/(was.w*was.h)};
      },v);
      H.check(page);
      const name=v.shot+(v.style?', '+v.style:'');
      console.log(name.padEnd(20),'light',r.light.toFixed(1),'snow',(r.snow*100).toFixed(2)+'%','a tenth of a second later',(r.moved*100).toFixed(2)+'%');
      assert.equal(r.asked.inside,v.inside,name+': the cockpit');
      assert.equal(r.link,v.inside,name+': its address keeps the seat');
      assert.equal(r.asked.snows,v.snows,name+': the snow');
      assert.equal(r.still,0,name+': a still image moves');
      assert(r.light>5,name+': nothing is drawn');
      if(v.snows)assert(r.snow>.0004&&r.snow<.1&&r.moved>.0004,name+': '+JSON.stringify(r));
      else assert.equal(r.snow,0,name+': no snow here');
    }
    // Such an address leads back to it.
    await page.goto(run.url+'/?nointro=1&quality=low&api=webgpu&cam=planet&ice=1&aboard=1&pyaw=1.568&ppitch=-0.072&pdist=1.0178');
    await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{timeout:90000,polling:100});
    assert(await page.evaluate(()=>pilots()&&settings.ice&&planetCam.dist===1.0178),'the address of a seat');
    H.check(page);
    console.log('PASS the weather and the cockpit over the planets');
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
