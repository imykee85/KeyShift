// @ts-nocheck -- plain WebGL, shared with the homepage (public/draft.html).
/* The key: one SDF, raymarched. No library, no image files. */
const FRAG=`precision highp float;
uniform vec2 uR;uniform vec3 uF,uRot;uniform vec2 uPos;uniform float uS,uC[7],uSh,uNight;uniform sampler2D uT;
const float H=.085;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float rbox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return min(max(q.x,q.y),0.)+length(max(q,0.))-r;}
float cut(float i){float v=0.;for(int k=0;k<7;k++)if(float(k)==i)v=uC[k];return v;}
float bit(float x){float u=(.12-x)/.29;float i=floor(u),f=fract(u);float a=cut(i),b=cut(i+1.);return mix(a,b,smoothstep(.26,.74,f))*.3;}
float shape(vec2 p){
 float bow=rbox(p-vec2(1.36,0),vec2(.84,.72),.34);
 bow=max(bow,.17-length(p-vec2(1.92,0)));
 float col=rbox(p-vec2(.5,0),vec2(.16,.42),.05);
 float bl=max(p.y-.27,-.29+bit(p.x)-p.y)*.72;
 bl=max(bl,p.x-.6);
 bl=max(bl,(abs(p.y-.03)*.8-(p.x+2.28)*.62));
 return min(min(bow,col),bl);
}
float map(vec3 p){
 float d=shape(p.xy);
 vec2 w=vec2(d+.02,abs(p.z)-H+.02);
 float k=min(max(w.x,w.y),0.)+length(max(w,0.))-.02;
 float z=H-abs(p.z);
 float g=max(max(abs(p.y-.115)-.05,p.x-.3),z-.045);
 float g2=max(max(abs(p.y+.0)-.022,p.x-.3),z-.03);
 k=max(k,-min(g,g2));
 float rec=max(rbox(p.xy-vec2(1.2,0),vec2(.5,.52),.2),z-.02);
 return max(k,-rec);
}
vec3 nrm(vec3 p){vec2 e=vec2(max(.0025,1.5/uR.y/uS),0);return normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));}
vec3 env(vec3 r){
 vec3 lo=uF*.3,hi=mix(uF,vec3(1),.35);
 vec3 c=mix(lo,hi,smoothstep(-.7,.75,r.y));
 c*=1.-.5*smoothstep(.22,.03,abs(r.y+.22));
 float a=smoothstep(.2,.42,r.y)*smoothstep(1.02,.7,r.y)*smoothstep(1.,.25,abs(r.x+.25));
 float b=smoothstep(.09,.0,abs(r.x-.62))*smoothstep(-.8,.1,r.y);
 float e=smoothstep(.1,.0,abs(r.y+.55))*.5;
 return c+vec3(1.,.985,.96)*(a*(1.15-.5*smoothstep(.5,.85,uF.g))+b*.7+e*.6)*mix(1.,.8,uNight);
}
void main(){
 vec2 uv=(gl_FragCoord.xy*2.-uR)/uR.y;
 vec3 ro=vec3(0,0,7.),rd=normalize(vec3(uv,-7.));
 vec3 c0=vec3(uPos,0);
 // to key space
 vec3 o=(ro-c0)/uS,d=rd;
 o.xy=rot(uRot.z)*o.xy;d.xy=rot(uRot.z)*d.xy;
 o.xz=rot(uRot.y)*o.xz;d.xz=rot(uRot.y)*d.xz;
 o.yz=rot(uRot.x)*o.yz;d.yz=rot(uRot.x)*d.yz;
 // shadow on the page
 vec3 P=ro+rd*((-.75*uS-ro.z)/rd.z);
 vec2 q=(P.xy+vec2(-.42,.62)*uS-c0.xy)/uS;q=rot(uRot.z)*q;q.y/=max(abs(cos(uRot.x)),.22);q.x/=max(abs(cos(uRot.y)),.3);
 float sd=shape(q);float sh=smoothstep(.5,-.35,sd);sh=sh*sh*uSh;
 // box test
 vec3 bc=vec3(-.04,0,0),bh=vec3(2.3,.76,.12);vec3 m=1./d,n=m*(o-bc),k=abs(m)*bh;vec3 t1=-n-k,t2=-n+k;
 float tn=max(max(t1.x,t1.y),t1.z),tf=min(min(t2.x,t2.y),t2.z);
 vec3 col=vec3(0);float cov=0.;
 float px=2./uR.y/uS;
 if(tn<tf&&tf>0.){
  float t=tn,md=1e3,h=0.;bool hit=false;
  for(int i=0;i<90;i++){h=map(o+d*t);if(h<md)md=h;if(h<.0008){hit=true;break;}t+=h*.82;if(t>tf)break;}
  cov=hit?1.:clamp(1.-md/px,0.,1.)*.9;
  if(cov>.01){
   vec3 p=o+d*min(t,tf);vec3 nn=nrm(p);
   float face=smoothstep(.9,.99,abs(nn.z));
   float br=noise(vec2(p.x*5.,p.y*170.))-.5;br+=.6*(noise(vec2(p.x*2.,p.y*420.))-.5);
   nn=normalize(nn+vec3(0,br*.075*face,0));
   vec2 tc=(p.xy-vec2(.7,-.52))/vec2(1.,1.04);float ink=0.;
   if(p.z>0.&&tc.x>0.&&tc.x<1.&&tc.y>0.&&tc.y<1.){vec2 e=vec2(.004,0);float a=texture2D(uT,tc).r;ink=a;
     nn=normalize(nn+vec3(texture2D(uT,tc+e.xy).r-texture2D(uT,tc-e.xy).r,texture2D(uT,tc+e.yx).r-texture2D(uT,tc-e.yx).r,0.)*.5);}
   vec3 r=reflect(d,nn);
   r.xy+=vec2(p.x*.16,p.y*.5+p.x*.07)*face;
   // back to world
   r.yz=rot(-uRot.x)*r.yz;r.xz=rot(-uRot.y)*r.xz;r.xy=rot(-uRot.z)*r.xy;
   r=normalize(r);
   col=env(r)*vec3(.94,.93,.91);
   float fr=pow(1.-abs(dot(d,nn)),4.);col=mix(col,vec3(1),fr*.35);
   float ao=clamp(map(p+nn*.06)/.06,0.,1.);col*=mix(.45,1.,ao);
   col*=1.-ink*.62;
   col=col/(1.+col*.18);col=pow(col,vec3(1.04));
   col+=(hash(gl_FragCoord.xy)-.5)*.018;
  }
 }
 float A=cov+(1.-cov)*sh;
 gl_FragColor=vec4(clamp(col,0.,1.)*cov,A);
}`;
export function KeyScene(cv: HTMLCanvasElement){
  const gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,powerPreference:'high-performance'});
  if(!gl)return null;
  const mk=(t,s)=>{const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(x));return x};
  let pr;try{pr=gl.createProgram();gl.attachShader(pr,mk(gl.VERTEX_SHADER,'attribute vec2 p;void main(){gl_Position=vec4(p,0,1);}'));gl.attachShader(pr,mk(gl.FRAGMENT_SHADER,FRAG));gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))return null}catch(e){console.warn(e.message);return null}
  gl.useProgram(pr);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const l=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);
  const U=n=>gl.getUniformLocation(pr,n),u={};for(const n of['uR','uF','uRot','uPos','uS','uC','uSh','uNight','uT'])u[n]=U(n);
  const tx=gl.createTexture(),tc=document.createElement('canvas');tc.width=512;tc.height=512;const c=tc.getContext('2d');
  function engrave(tail){c.fillStyle='#000';c.fillRect(0,0,512,512);c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';
    c.font='700 58px Archivo,sans-serif';c.fillText('KeyShift',256,196);c.fillRect(120,254,272,3);
    c.font='600 60px "JetBrains Mono",monospace';c.fillText('…'+tail,256,326);
    gl.bindTexture(gl.TEXTURE_2D,tx);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,tc);
    for(const[a,b]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,a,b)}
  let q=1;
  function size(){const w=cv.clientWidth,h=cv.clientHeight,d=Math.min(Math.max(devicePixelRatio||1,1.6),2)*q;cv.width=Math.max(1,w*d|0);cv.height=Math.max(1,h*d|0);gl.viewport(0,0,cv.width,cv.height)}
  function draw(s){gl.uniform2f(u.uR,cv.width,cv.height);gl.uniform3f(u.uF,...s.field.map(v=>v/255));gl.uniform3f(u.uRot,...s.rot);gl.uniform2f(u.uPos,...s.pos);gl.uniform1f(u.uS,s.scale);gl.uniform1fv(u.uC,new Float32Array(s.cuts));gl.uniform1f(u.uSh,s.shadow);gl.uniform1f(u.uNight,s.night);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,3)}
  return{engrave,size,draw,lower(){if(q>.4){q*=.7;size()}},full(){if(q<1){const k=q;q=1;size();return k}},set(k){q=k;size()}};
}
