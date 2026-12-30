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
  {shot:'sand-cabin',inside:true,snows:true},
  {shot:'sand-dunes',inside:false,snows:true},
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
          if(glide){Object.assign(planetCam,glide.to);glide=landHigh=null;}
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
    // The guided flights: they follow their path, wait while paused, and any
    // push of the user ends them.
    for(const id of ['tour','ice-tour','sand-tour']){
      const r=await page.evaluate(id=>{
        Object.assign(settings,{speed:1,paused:false,style:'cinema'});
        diskTime=37;shoot(id);
        const tour=glide.tour,out={world:settings.world,length:TOUR};
        let now=glide.t0;lastFrameT=now;
        const run=(n,paused)=>{settings.paused=paused;for(let i=0;i<n;i++)frame(now+=1000/60);return {...planetCam,t:(now-glide.t0)/1000};};
        const near=(a,b)=>['yaw','pitch','dist'].every(k=>Math.abs(a[k]-b[k])<1e-9);
        const a=run(300,false),b=run(120,true),c=run(60,false);
        out.follows=near(a,tourAt(tour,5,diskTime))&&Math.abs(a.t-5)<1e-6;
        out.waits=near(a,b)&&Math.abs(b.t-5)<1e-6;out.goes=Math.abs(c.t-6)<1e-6&&!near(b,c);
        // Over at its end, where it rests.
        now+=200;glide.t0=now-1000*TOUR+50;run(2,false);
        const end=glide===null||(frame(now+=100),glide===null);
        out.ends=end&&Math.abs(planetCam.dist-tourAt(tour,TOUR,diskTime).dist)<1e-9;
        shoot(id);window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',code:'ArrowLeft'}));out.stops=glide===null;
        return out;
      },id);
      console.log(id.padEnd(20),JSON.stringify(r));
      assert.deepEqual(r,{world:{tour:'ocean','ice-tour':'ice','sand-tour':'sand'}[id],length:70,follows:true,waits:true,goes:true,ends:true,stops:true},id);
    }
    H.check(page);
    // Such an address leads back to it.
    await page.goto(run.url+'/?nointro=1&quality=low&api=webgpu&cam=planet&ice=1&aboard=1&pyaw=1.568&ppitch=-0.072&pdist=1.0178');
    await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{timeout:90000,polling:100});
    assert(await page.evaluate(()=>pilots()&&settings.world==='ice'&&planetCam.dist===1.0178),'the address of a seat');
    H.check(page);
    console.log('PASS the weather and the cockpit over the planets');
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
