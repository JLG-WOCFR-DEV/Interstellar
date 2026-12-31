#!/usr/bin/env node
'use strict';
// Over the ice and the sand a ray goes as far at each step as the gap under it
// allows, and starts where a wide ray sent ahead found clear air. Steps too long
// cut the steepest peaks and leave pieces of them in the air: a few squares of
// the picture only, that a mean over all of it hides. So the worst squares are
// compared with the same page whose rays all start at the eye and take very
// short steps.
// And the ground must stay still under a still camera, however long time has run:
// far from the hole, the rounding of the planet's place shook it, then put the
// camera under it.
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const views=[
  {name:'ice, low',world:'ice',yaw:1.66,pitch:.10,dist:1.005},
  {name:'ice, steep peak',world:'ice',yaw:1.18,pitch:.09,dist:1.006},
  {name:'ice, looking down',world:'ice',yaw:1.60,pitch:-.2,dist:1.007},
  {name:'sand, near',world:'sand',yaw:1.60,pitch:-.2,dist:1.007},
  {name:'sand, tables',world:'sand',yaw:1.62,pitch:.55,dist:1.0075},
];
const shaken=[{world:'ice',yaw:1.66,pitch:.10,dist:1.005},{world:'sand',yaw:1.62,pitch:.55,dist:1.0075},{world:'ocean',yaw:1.75,pitch:.15,dist:1.0112}];
const LATE=36000,SHAKE=4; // seconds; mean gap of two pictures in a row, 1/60 s apart
const SQUARE=16,WORST=20; // 24 on the steep peak when its top was cut, 16 now
// [what the shader says, what the reference says, how many times]
const short=[
  [/step = land\/max\(.*\);/g,'step = land*0.15;',1],
  [/i < 200; i\+\+/g,'i < 900; i++',1],
  [/step = min\(step, select\(-0\.70\*body, iceSkim\(body, near\), iceClear\)\);/g,'step = min(step, -0.25*body);',1],
  [/t \+= max\(step, max\(0\.7\*pix.*\);/g,'t += max(step, 0.3*pix);',1],
  [/i < 130; i\+\+/g,'i < 800; i++',1],
  [/t \+= max\(gap\/max\(select.*\);/g,'t += max(gap*0.2, 0.3*pix);',1],
  [/readAhead\(inp\.uv\);/g,'aheadClear = 0.0*textureLoad(heldAhead, vec2i(0), 0).x;',3],
].map(([from,to,times])=>[from.source,to,times]);
const late=shaken.flatMap(v=>[0,1/60].map(dt=>({...v,name:v.world+' after ten hours',time:LATE+dt})));
(async()=>{
  const o=F.options('browser'),run=await H.start(o),report={...run.metadata,views:[]};
  try{
    const shoot=async(reference,views)=>{
      const context=await run.browser.newContext({viewport:{width:o.width,height:o.height},deviceScaleFactor:o.dpr});
      if(reference)await context.addInitScript(short=>{
        if(!window.GPUDevice)return;
        const make=GPUDevice.prototype.createShaderModule;
        GPUDevice.prototype.createShaderModule=function(d){
          let code=d.code;
          if(code.includes('fn iceMarch'))for(const [from,to,times] of short){
            const found=code.match(new RegExp(from,'g'))?.length??0;
            if(found!==times)(window.unlike??=[]).push(from+' found '+found+' times');
            code=code.replace(new RegExp(from,'g'),to);
          }
          return make.call(this,{...d,code});
        };
      },short);
      const page=await H.openApp(run,o,'webgpu',true,o.table,context);
      const shots=[];
      for(const v of views){
        const r=await page.evaluate(async v=>{
          window.liveDraw??=renderer.draw.bind(renderer);
          renderer.draw=state=>liveDraw({...state,moving:false,useCache:false,reuseScene:false,sampleCount:1,historyWeight:0,jx:0,jy:0,timing:null});
          let rgb;
          const live=async(frames,time=54)=>{
            Object.assign(settings,{speed:0,paused:false,rayCache:true,quality:'medium'});
            setCameraMode('planet');settings.world=v.world;intro=false;glide=null;autoQuality=false;_steps=120;
            Object.assign(planetCam,{yaw:v.yaw,pitch:v.pitch,dist:v.dist,vyaw:0,vpitch:0});
            diskTime=time;visualTime=0;expoAdapt=0;lastFrameT=0;lastInteract=-1e9;
            for(let i=1;i<=frames;i++){
              frame(i*1000/60);
              if(i===frames){
                const w=canvas.width,h=canvas.height,c=document.createElement('canvas');c.width=w;c.height=h;
                const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);
                const rgba=ctx.getImageData(0,0,w,h).data;rgb=new Uint8Array(w*h*3);
                for(let p=0;p<w*h;p++)rgb.set(rgba.subarray(p*4,p*4+3),p*3);
              }
              await window.testGPU.queue.onSubmittedWorkDone();
            }
          };
          // Its pipelines are asked for one after the other by the first pictures.
          for(let i=0;i<300;i++){await live(2);if(renderer.heldRun())break;await new Promise(r=>setTimeout(r,100));}
          await live(10,v.time);
          let s='';for(let i=0;i<rgb.length;i+=0x8000)s+=String.fromCharCode(...rgb.subarray(i,i+0x8000));
          return {rgb:btoa(s),w:canvas.width,h:canvas.height,run:renderer.heldRun(),unlike:window.unlike??[]};
        },v);
        H.check(page);
        assert.deepEqual(r.unlike,[],'the lines this test shortens are those of the shader');
        assert(r.run>0,v.name+': drawn with the wide ray');
        shots.push({...r,rgb:Buffer.from(r.rgb,'base64')});
      }
      await context.close();
      return shots;
    };
    // Most of the time goes into compiling: both pages at once.
    const [shown,truth]=await Promise.all([shoot(false,[...views,...late]),shoot(true,views)]),bad=[];
    views.forEach((v,n)=>{
      const {rgb:a,w,h}=shown[n],b=truth[n].rgb;
      let worst=0,at=null,mean=0;
      for(let i=0;i<b.length;i++)mean+=b[i];
      for(let y=0;y+SQUARE<=h;y+=SQUARE/2)for(let x=0;x+SQUARE<=w;x+=SQUARE/2){
        let sum=0;
        for(let j=0;j<SQUARE;j++)for(let i=0;i<SQUARE;i++){const p=((y+j)*w+x+i)*3+1;sum+=Math.abs(a[p]-b[p]);}
        sum/=SQUARE*SQUARE;if(sum>worst){worst=sum;at=[x,y];}
      }
      console.log(v.name.padEnd(18),'worst square',worst.toFixed(2),'at',at?.join(','),'of',w+'x'+h);
      report.views.push({name:v.name,worst,at});
      if(mean/b.length<=5)bad.push(v.name+': nothing drawn');
      if(worst>=WORST)bad.push(v.name+': a square is off by '+worst.toFixed(1)+' at '+at);
    });
    shaken.forEach((v,n)=>{
      const [a,b]=[0,1].map(k=>shown[views.length+2*n+k].rgb),{name}=late[2*n];
      let gap=0;for(let i=0;i<a.length;i++)gap+=Math.abs(a[i]-b[i]);
      gap/=a.length;
      console.log(name.padEnd(22),'from one picture to the next',gap.toFixed(2));
      report.views.push({name,gap});
      if(gap>=SHAKE)bad.push(name+': the ground shakes by '+gap.toFixed(1));
    });
    H.writeReport(report);
    assert.deepEqual(bad,[]);
    console.log('PASS the ground met where it is');
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
