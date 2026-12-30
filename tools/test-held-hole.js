#!/usr/bin/env node
'use strict';
// Near a planet the hole is kept from one picture to the next, a quarter of its
// rays traced anew each time (fsHold in scene.wgsl). While time runs, the
// pictures must match those where every ray is traced, one after the other: each
// pixel is that of one of the last four. And the "Cache de rayons" setting must
// turn it off.
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const views=[
  {name:'sea',world:'ocean',yaw:1.75,pitch:.15,dist:1.0112},
  {name:'towers, turning',world:'ocean',yaw:1.70,pitch:.20,dist:1.035,turn:.3},
  // High and still, all that the planet shows is kept too.
  {name:'ocean, arriving',world:'ocean',yaw:-1.0,pitch:.35,dist:1.9},
  {name:'ice, arriving',world:'ice',yaw:-1.0,pitch:.35,dist:1.9},
  // Four pixels a picture: the last pictures are not of the same place any more,
  // so all that the disk has turned since shows in the difference.
  {name:'ocean, turning',world:'ocean',yaw:-1.0,pitch:.35,dist:1.9,turn:.3,rmse:2.2},
  {name:'ice, turning fast',world:'ice',yaw:-1.0,pitch:.35,dist:1.9,turn:.6,rmse:2.6},
];
const LIMIT={rmse:1.5,hotFrac:.003};
(async()=>{
  const o=F.options('browser'),run=await H.start(o),report={...run.metadata,views:[]};
  try{
    const page=await H.openApp(run,o,'webgpu');
    for(const v of views){
      const r=await page.evaluate(async v=>{
        const device=window.testGPU;
        window.liveDraw??=renderer.draw.bind(renderer);
        // One picture at a time: no history but that of the hole.
        renderer.draw=state=>{window.asked=state.hold;
          return liveDraw({...state,moving:false,useCache:false,reuseScene:false,sampleCount:1,historyWeight:0,jx:0,jy:0,timing:null});};
        const live=async(keep,frames)=>{
          Object.assign(settings,{speed:1,paused:false,rayCache:keep,quality:'medium'});
          setCameraMode('planet');settings.world=v.world;intro=false;glide=null;autoQuality=false;_steps=120;
          Object.assign(planetCam,{yaw:v.yaw,pitch:v.pitch,dist:v.dist,vyaw:0,vpitch:0});
          diskTime=54;visualTime=0;expoAdapt=0;lastFrameT=0;lastInteract=-1e9;
          const last=[];
          for(let i=1;i<=frames;i++){
            planetCam.yaw+=(v.turn||0)/60;
            frame(i*1000/60);
            if(i>frames-4){
              const w=canvas.width,h=canvas.height,c=document.createElement('canvas');c.width=w;c.height=h;
              const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);
              const rgba=ctx.getImageData(0,0,w,h).data,rgb=new Uint8Array(w*h*3);
              for(let p=0;p<w*h;p++)rgb.set(rgba.subarray(p*4,p*4+3),p*3);
              last.push(rgb);
            }
            await device.queue.onSubmittedWorkDone();
          }
          return {last,run:renderer.heldRun(),asked:window.asked,time:diskTime,at:[...planetCam.pos]};
        };
        const b64=a=>{let s='';for(let i=0;i<a.length;i+=0x8000)s+=String.fromCharCode(...a.subarray(i,i+0x8000));return btoa(s);};
        // Its pipelines are asked for one after the other by the first pictures.
        for(let i=0;i<300&&!(await live(true,2)).run;i++)await new Promise(r=>setTimeout(r,100));
        const full=await live(false,14),kept=await live(true,14),shown=kept.last[3];
        // The pixel of the last four pictures nearest to each kept one.
        const nearest=new Uint8Array(shown.length);
        for(let p=0;p<shown.length;p+=3){
          let best=1e9;
          for(const rgb of full.last){
            const off=Math.max(...[0,1,2].map(k=>Math.abs(rgb[p+k]-shown[p+k])));
            if(off<best){best=off;nearest.set(rgb.subarray(p,p+3),p);}
          }
        }
        return {full:b64(nearest),kept:b64(shown),runs:[full.run,kept.run],asked:[full.asked,kept.asked],same:full.time===kept.time&&full.at.every((x,i)=>x===kept.at[i])};
      },v);
      H.check(page);
      const [full,kept]=[r.full,r.kept].map(b=>Buffer.from(b,'base64')),stats=H.imageStats(full,kept);
      console.log(v.name.padEnd(16),'rmse',stats.rmse.toFixed(3),'max',stats.max,'hot',(stats.hotFrac*100).toFixed(3)+'%','kept in a row',r.runs[1]);
      report.views.push({name:v.name,...stats,runs:r.runs});
      assert(r.same,v.name+': both runs see the same');
      assert.deepEqual(r.asked,[false,true],v.name+': the setting decides');
      assert.deepEqual([r.runs[0],r.runs[1]>=12],[0,true],v.name+': pictures drawn from the one before, '+r.runs);
      assert(stats.mean>5,v.name+': something is drawn');
      assert(stats.rmse<(v.rmse??LIMIT.rmse)&&stats.hotFrac<LIMIT.hotFrac,v.name+': '+JSON.stringify(stats));
    }
    H.writeReport(report);
    console.log('PASS the hole kept behind a planet');
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
