'use strict';
const F=require('./fixtures'),H=require('./browser-harness'),I=require('./trace-instrumentation'),T=require('./schwarzschild-table'),P=require('./physics-reference');
const invariants=require('./kerr-invariants');
let cachedTables, cachedMaterial;
function tables(){
  if(cachedTables)return cachedTables;
  const pack=(src,w,h,ch)=>{const data=new Float32Array(w*h*4);for(let i=0;i<w*h;i++){for(let j=0;j<ch;j++)data[i*4+j]=Number.isFinite(src[i*ch+j])?src[i*ch+j]:0;data[i*4+3]=1;}return {w,h,data:Array.from(data)};};
  return cachedTables={defl:pack(T.generateDeflection(128,128,3e-4).data,128,128,2),apsis:pack(T.generateApsis(1024,6e-5).data,1024,1,1),inv:pack(T.generateInverseRadius(128,64,2e-4).data,128,64,2)};
}
function rays(o,W,Hh){const out=[];for(let y=0;y<Hh;y++)for(let x=0;x<W;x++)out.push({pixel:[x,y],direction:[((x+.5)/W*2-1)*o.width/o.height,1-(y+.5)/Hh*2,-1/Math.tan(o.views[0].fov*Math.PI/360)]});return out;}
// Nine vec4 outputs per ray: status/cost/H; x/pt; p/CarterQ;
// raw transfer/min-radius/plane crossings/next step; disk/R; ring/G; sky/B;
// min attempted step/max step/last scaled trial error/last attempted step.
async function trace(page,o,api,view,inputs,variant={}){
  const src=I.instrument(H.source(o,'shaders/'+(api==='webgl2'?'glsl/scene.glsl':'wgsl/scene.wgsl')),api,variant);
  const materialEnabled = src.includes('uDiskMaterial') || src.includes('var diskMaterial:');
  if(materialEnabled && !cachedMaterial) cachedMaterial=require('./disk-material').bake().map(lv=>({...lv,data:Array.from(lv.data)}));
  const cam=F.camera(view),W=Math.min(64,inputs.length),height=Math.ceil(inputs.length/W);
  const data=await page.evaluate(async({api,src,o,view,cam,inputs,tables,materialEnabled,materialLevels,emission,W,height})=>{
    const slots=9,N=W*height,dirs=new Float32Array(N*4);
    inputs.forEach((r,i)=>dirs.set(r.direction,i*4));
    const focal=1/Math.tan(view.fov*Math.PI/360),errors=[];
    let hardware,values;
    if(api==='webgl2'){
      const canvas=document.createElement('canvas');canvas.width=W*slots;canvas.height=height;
      const gl=canvas.getContext('webgl2');if(!gl?.getExtension('EXT_color_buffer_float'))throw new Error('float WebGL2 unavailable');
      const ext=gl.getExtension('WEBGL_debug_renderer_info');hardware=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
      const compile=(type,code)=>{const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;};
      const main=`
uniform sampler2D testInputs;
void main(){
 int mode=int(gl_FragCoord.x )%9;
 ivec2 cell=ivec2(int(gl_FragCoord.x)/9,int(gl_FragCoord.y));
 vec3 n=normalize(texelFetch(testInputs,cell,0).xyz);
 vec4 photon=launchPhoton(n);
 TraceResult ray;
 if(kerrOn()>0.5)ray=traceKerrSky(uCamPos,photon,0.0,${emission});
 else ray=traceSchwarzschildSky(uCamPos,photon,${emission});
 float a=kerrOn()>0.5?uPhys.w*0.5:0.0;
 float Q=kerrCarterQ(ray.x,ray.p,photon.w,a,photon.w,-cross(uCamPos,photon.xyz).y);
 if(dTransfer.x<0.0)dSky=ray.color;
 fragColor=mode==0?ray.stats:mode==1?vec4(ray.x,photon.w):mode==2?vec4(ray.p,Q):mode==3?dTransfer:mode==4?vec4(dDisk,ray.color.r):mode==5?vec4(dArt,ray.color.g):mode==6?vec4(dSky,ray.color.b):mode==7?dSteps:dCost;
}`;
      const program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,'#version 300 es\nout vec2 vUv;void main(){vec2 q=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=q;gl_Position=vec4(q*2.-1.,0,1);}'));
      gl.attachShader(program,compile(gl.FRAGMENT_SHADER,src+main));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));gl.useProgram(program);
      const texture=(unit,name,w,h,data,byte=false)=>{const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,byte?gl.RGBA8:gl.RGBA32F,w,h,0,gl.RGBA,byte?gl.UNSIGNED_BYTE:gl.FLOAT,data);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);if(name)gl.uniform1i(gl.getUniformLocation(program,name),unit);return t;};
      const target=texture(0,null,W*slots,height,null),fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('float target unavailable');
      texture(0,'uSky',1,1,new Uint8Array([255,255,255,255]),true);
      for(const [i,key,name] of [[1,'defl','uDefl'],[2,'apsis','uApsis'],[3,'inv','uInv']]){const t=tables[key];texture(i,name,t.w,t.h,new Float32Array(t.data));}
      texture(4,'testInputs',W,height,dirs);
      if(materialEnabled){
        const first=materialLevels[0];texture(5,'uDiskMaterial',first.w,first.h,new Uint8Array(first.data),true);
        for(const [i,lv] of materialLevels.entries())
          gl.texImage2D(gl.TEXTURE_2D,i,gl.RGBA8,lv.w,lv.h,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(lv.data));
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
      }
      const loc=n=>gl.getUniformLocation(program,n),f=(n,x)=>gl.uniform1f(loc(n),x);
      gl.uniform2fv(loc('uRes'),o.sceneSize);gl.uniform3fv(loc('uCamPos'),cam.pos);gl.uniformMatrix3fv(loc('uCamRot'),false,cam.rot);
      gl.uniform4fv(loc('uPhys'),[1,view.doppler?1:0,view.metric==='kerr'?1:0,view.spin]);gl.uniform4fv(loc('uBeta'),[...view.beta,view.jets?1:0]);
      f('uFocal',focal);f('uSteps',o.steps);f('uTime',view.time);f('uSkyGain',view.skyGain);f('uLook',view.style==='physics'?0:1);f('uTable',o.table?1:0);
      gl.viewport(0,0,W*slots,height);gl.drawArrays(gl.TRIANGLES,0,3);values=new Float32Array(N*slots*4);gl.readPixels(0,0,W*slots,height,gl.RGBA,gl.FLOAT,values);
      if(gl.getError()!==gl.NO_ERROR)throw new Error('trace readback');gl.getExtension('WEBGL_lose_context')?.loseContext();
    }else{
      const adapter=await navigator.gpu?.requestAdapter();if(!adapter)throw new Error('WebGPU unavailable');
      hardware=[adapter.info?.vendor,adapter.info?.architecture,adapter.info?.device,adapter.info?.description].filter(Boolean).join(' / ');
      const device=await adapter.requestDevice();device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
      try{
        const main=`
@group(0) @binding(6) var<storage,read_write> output:array<vec4f>;
@group(0) @binding(8) var<storage,read> inputs:array<vec4f>;
@compute @workgroup_size(32) fn test(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=${inputs.length}u){return;}
 let rot=mat3x3f(u.rot0_sky.xyz,u.rot1_physx.xyz,u.rot2_physy.xyz);
 let photon=launchPhoton(normalize(inputs[i].xyz),rot,u.camPos_focal.xyz,u.beta_pad.xyz);
 var ray:TraceResult;
 if(u.jitter_pad.z>0.5){ray=traceKerrSky(u.camPos_focal.xyz,photon,0.0,u.res_time_steps.z,u.rot2_physy.w,u.res_time_steps.w,u.beta_pad.w,${emission});}
 else{ray=traceSchwarzschildSky(u.camPos_focal.xyz,photon,u.res_time_steps.z,u.rot2_physy.w,u.res_time_steps.w,${emission});}
 let a=select(0.0,u.jitter_pad.w*0.5,u.jitter_pad.z>0.5);
 let Q=kerrCarterQ(ray.x,ray.p,photon.w,a,photon.w,-cross(u.camPos_focal.xyz,photon.xyz).y);
 if(dTransfer.x<0.0){dSky=ray.color;}
 output[i*9]=ray.stats;output[i*9+1]=vec4f(ray.x,photon.w);output[i*9+2]=vec4f(ray.p,Q);output[i*9+3]=dTransfer;
 output[i*9+4]=vec4f(dDisk,ray.color.r);output[i*9+5]=vec4f(dArt,ray.color.g);output[i*9+6]=vec4f(dSky,ray.color.b);output[i*9+7]=dSteps;output[i*9+8]=dCost;
}`;
        const module=device.createShaderModule({code:src+main}),info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw new Error(info.messages.map(m=>m.message).join('\n'));
        const pipe=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'test'}});
        const buffer=(size,usage)=>device.createBuffer({size,usage});
        const ub=buffer(128,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),out=buffer(N*144,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),read=buffer(N*144,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST),ib=buffer(dirs.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);
        const u=new Float32Array(32);u.set([...o.sceneSize,view.time,o.steps]);u.set([...cam.pos,focal],4);u.set([...cam.rot.slice(0,3),view.skyGain],8);u.set([...cam.rot.slice(3,6),1],12);u.set([...cam.rot.slice(6,9),view.doppler?1:0],16);u[22]=view.metric==='kerr'?1:0;u[23]=view.spin;u.set([...view.beta,view.jets?1:0],24);u[30]=view.style==='physics'?0:1;u[31]=o.table?1:0;
        device.queue.writeBuffer(ub,0,u);device.queue.writeBuffer(ib,0,dirs);
        const tex=(w,h,data,byte=false)=>{const t=device.createTexture({size:[w,h],format:byte?'rgba8unorm':'rgba32float',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});device.queue.writeTexture({texture:t},data,{bytesPerRow:w*(byte?4:16)},{width:w,height:h});return t;};
        const sky=tex(1,1,new Uint8Array([255,255,255,255]),true),samp=device.createSampler(),ts=['defl','apsis','inv'].map(k=>tex(tables[k].w,tables[k].h,new Float32Array(tables[k].data)));
        const entries=[{binding:0,resource:{buffer:ub}},{binding:1,resource:sky.createView()},
          {binding:2,resource:materialEnabled?device.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',addressModeU:'repeat'}):samp},
          ...ts.map((t,i)=>({binding:i+3,resource:t.createView()})),{binding:6,resource:{buffer:out}},{binding:8,resource:{buffer:ib}}];
        if(materialEnabled){
          const first=materialLevels[0],material=device.createTexture({size:[first.w,first.h],format:'rgba8unorm',
            mipLevelCount:materialLevels.length,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
          for(const [i,lv] of materialLevels.entries())
            device.queue.writeTexture({texture:material,mipLevel:i},new Uint8Array(lv.data),{bytesPerRow:lv.w*4},{width:lv.w,height:lv.h});
          entries.push({binding:7,resource:material.createView()});
        }
        const bg=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries});
        const enc=device.createCommandEncoder(),pass=enc.beginComputePass();pass.setPipeline(pipe);pass.setBindGroup(0,bg);pass.dispatchWorkgroups(Math.ceil(inputs.length/32));pass.end();enc.copyBufferToBuffer(out,0,read,0,N*144);device.queue.submit([enc.finish()]);
        await read.mapAsync(GPUMapMode.READ);values=new Float32Array(read.getMappedRange().slice(0));read.unmap();await device.queue.onSubmittedWorkDone();if(errors.length)throw new Error(errors.join('\n'));
      }finally{device.destroy();}
    }
    return {hardware,software:hardware?/swiftshader|llvmpipe|lavapipe|software/i.test(hardware):null,values:Array.from(values).slice(0,inputs.length*36)};
  },{api,src,o,view,cam,inputs,tables:tables(),materialEnabled,materialLevels:materialEnabled?cachedMaterial:null,emission:variant.emission!==false,W,height});
  const records=inputs.map((input,i)=>{
    const v=data.values.slice(i*36,(i+1)*36),x=v.slice(4,7),p=v.slice(8,11),pt=v[7],spin=view.metric==='kerr'?view.spin/2:0;
    const n=P.norm(input.direction),world=[0,1,2].map(k=>cam.rot[k]*n[0]+cam.rot[k+3]*n[1]+cam.rot[k+6]*n[2]);
    const seed=P.launch(cam.pos,world,spin,view.beta);
    const known=v[12]>=0,geometryKnown=!(view.metric==='schwarzschild'&&v[1]===0&&v[0]!==2);
    return {pixel:input.pixel,direction:input.direction,terminationCause:v[0]===3&&known&&v[12]>=.012?'artistic-attenuation-after-budget': ['budget','captured','escaped','absorption','invalid'][v[0]],status:v[0],attempts:v[1],accepted:v[2],rejected:v[32],terminalChecks:v[1]-v[2]-v[32],emittingSegments:view.metric==='kerr'?v[33]:null,invariant:v[3],x,p,pt,
      reconstructedInvariants:view.metric==='kerr'?invariants.diagnostics({x,p,pt},seed,spin):null,terminalGeometryAvailable:geometryKnown,radius:geometryKnown?P.geometry(x,spin).r:null,carterQ:geometryKnown?v[11]:null,initialQ:P.carterQ(seed,spin),transmission:known?v[12]:null,minRadius:known?v[13]:null,
      planeCrossings:v[14]>=0?v[14]:null,nextStep:known?v[15]:null,disk:v.slice(16,19),art:v.slice(20,23),sky:v.slice(24,27),linear:[v[19],v[23],v[27]],
      stepRange:view.metric==='kerr'&&v[1]>0&&!variant.invalid?{min:v[28],max:v[29],lastError:v[30],last:v[31]}:null};
  });
  return {api,hardware:data.hardware,software:data.software,records,variant};
}
module.exports={trace,rays};
