/* Все шейдеры движка. Собираются из общих кусков: HEAD, LIGHT, SNOW… */
'use strict';
const GLSL = (() => {
  const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
#define PI 3.14159265
#define sat(x) clamp(x,0.,1.)
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float hash(uint n){n=(n<<13U)^n;n=n*(n*n*15731U+789221U)+1376312589U;return float(n&0x7fffffffU)/2147483647.;}
vec3 hash3(ivec3 p){uvec3 v=uvec3(p)*1664525U+1013904223U;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;v^=v>>16U;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return vec3(v>>8U)/16777215.;}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec2 skyUV(vec3 d){float e=asin(clamp(d.y,-1.,1.))/(PI*.5);return vec2(atan(d.z,d.x)/(2.*PI)+.5,.5+.5*sign(e)*sqrt(abs(e)));}
vec3 skyDir(vec2 uv){float s=uv.y*2.-1.,e=sign(s)*s*s*PI*.5,a=(uv.x-.5)*2.*PI;return vec3(cos(e)*cos(a),sin(e),cos(e)*sin(a));}
`;

  const AGX = `#define CONTRAST 1.46
#define SATUR 1.28
vec3 agx(vec3 v){v=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104)*v;
  v=(clamp(log2(max(v,1e-10)),-12.47393,4.026069)+12.47393)/16.5;vec3 x=v*v,y=x*x;v=15.5*y*x-40.14*y*v+31.96*y-6.868*x*v+.4298*x+.1191*v-.00232;
  float l=dot(v,vec3(.2126,.7152,.0722));v=pow(max(v,0.),vec3(CONTRAST));l=pow(max(l,0.),CONTRAST);v=l+SATUR*(v-l);
  v=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116)*v;return clamp(v,0.,1.);}
`;
  /* Освещение: SH-небо, воксельный объём гирлянды, видимость неба, солнце/луна с PCSS */
  const LIGHT = `
uniform vec3 uCam; uniform float uFrame;
uniform vec3 uSunDir,uSunCol; uniform vec3 uSH[9];
uniform sampler2D uSky,uShadow; uniform mat4 uShadowM; uniform vec4 uShadowP; // радиус света, bias, texel, вкл
uniform sampler3D uVolA,uVolB,uVis,uDens; uniform vec3 uVolMin,uVolSize;
uniform sampler2D uLights; uniform vec3 uGCol[4]; uniform vec3 uFog; // плотность, спад, доля цвета неба
uniform sampler2D uGL,uGV; uniform float uGExt;
#define SIGMA 64.
vec3 skyE(vec3 n){return max(uSH[0]+uSH[1]*n.y+uSH[2]*n.z+uSH[3]*n.x+uSH[4]*n.x*n.y+uSH[5]*n.y*n.z+uSH[6]*(3.*n.z*n.z-1.)+uSH[7]*n.x*n.z+uSH[8]*(n.x*n.x-n.y*n.y),vec3(0));}
vec3 volUV(vec3 p){return (p-uVolMin)/uVolSize;}
float volFade(vec3 u){vec3 e=smoothstep(vec3(0),vec3(.07),u)*smoothstep(vec3(0),vec3(.07),1.-u);return e.x*e.z*smoothstep(0.,.05,1.-u.y);}
// нелинейная реконструкция облучённости из L0/L1 (Geomerics)
float shape(float r,float c){float p=1.+2.*r,a=(1.-r)/(1.+r),q=.5+.5*c;return a+(1.-a)*(p+1.)*pow(q,p);}
struct Vol{vec3 phi;vec3 F;float r;vec3 D;};
Vol volume(vec3 p){vec3 u=volUV(p);Vol v;float f=volFade(u);v.phi=textureLod(uVolA,u,0.).rgb*f;vec4 b=textureLod(uVolB,u,0.);float l=length(b.xyz);v.D=b.xyz/max(l,1e-6);v.r=sat(l/max(b.w,1e-6));v.F=b.xyz*f;return v;}
vec3 volE(Vol v,vec3 n){return v.phi*.25*shape(v.r,dot(n,v.D));}
float skyVis(vec3 p,vec3 n){vec3 u=volUV(p);vec4 v=textureLod(uVis,u,0.);float f=volFade(u);return mix(1.,sat(v.x+dot(v.yzw,n)),f);}
float shadow(vec3 p,vec3 n,vec2 px,int N){
  if(uShadowP.w<.5)return 0.;
  vec3 s=(uShadowM*vec4(p+n*uShadowP.y,1.)).xyz*.5+.5;
  if(any(lessThan(s,vec3(.002)))||any(greaterThan(s,vec3(.998))))return 1.;
  float a=ign(px+5.588*mod(uFrame,64.))*6.2832,zb=0.,nb=0.; float R=uShadowP.x;
  for(int i=0;i<6;i++){float r=sqrt((float(i)+.5)/6.)*R*.5,t=a+float(i)*2.39996;float z=textureLod(uShadow,s.xy+r*vec2(cos(t),sin(t)),0.).r;if(z<s.z-.0003){zb+=z;nb++;}}
  if(nb<.5)return 1.; zb/=nb; float w=clamp((s.z-zb)*R,uShadowP.z*1.2,R*.6),o=0.;
  for(int i=0;i<N;i++){float r=sqrt((float(i)+.5)/float(N))*w,t=a+float(i)*2.39996;o+=step(s.z-.00022-r*.05,textureLod(uShadow,s.xy+r*vec2(cos(t),sin(t)),0.).r);}
  return o/float(N);}
float ggx(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(PI*d*d);}
float specG(vec3 n,vec3 v,vec3 l,float a){float nl=max(dot(n,l),0.),nv=max(dot(n,v),1e-3),k=a*.5;return nl*ggx(max(dot(n,normalize(v+l)),0.),a)/(4.*(nl*(1.-k)+k)*(nv*(1.-k)+k));}
vec3 fresnel(vec3 f0,float c){return f0+(1.-f0)*pow(1.-sat(c),5.);}
vec3 skyFog(vec3 d){d.y=max(d.y,.03);return mix(uSH[0]/PI,textureLod(uSky,skyUV(normalize(d)),5.).rgb,uFog.z);}
vec3 fog(vec3 c,vec3 p){vec3 d=p-uCam;float L=length(d);d/=L;float k=uFog.x*exp(-max(uCam.y,0.)*uFog.y),y=d.y*uFog.y;
  float tau=k*(abs(y*L)<1e-3?L:(1.-exp(-y*L))/y);return mix(skyFog(d),c,exp(-tau));}
// ближний источник: недостающая высокочастотная часть 1/r², которую воксели сгладили
vec3 nearLight(vec3 p,vec3 n,vec4 nl,float wrap){vec3 d=nl.xyz-p;float r2=dot(d,d);float k=1./(r2+.0004)-1./(r2+.0064);return uGCol[int(nl.w)]*k*sat((dot(n,d)/sqrt(r2+1e-6)+wrap)/(1.+wrap));}
`;

  /* Трассировщик для неподвижного кадра: один путь на пиксель за проход, десятки проходов.
     Небо и отскоки — косинусный луч через воксели; лампы — взвешенный резервуар (RIS) + луч тени. */
  const RT = `
uniform sampler2D uPano,uNG; uniform vec3 uNGd; uniform float uSample; uniform int uNL;
uint rs; ivec2 rpx;
void seed(){rpx=ivec2(gl_FragCoord.xy);rs=uint(rpx.x)*1973u+uint(rpx.y)*9277u+uint(uFrame)*26699u+1u;}
float rnd(){rs=rs*747796405u+2891336453u;uint w=((rs>>((rs>>28u)+4u))^rs)*277803737u;return float((w>>22u)^w)/4294967295.;}
vec2 rnd2(int dim){return fract(hash3(ivec3(rpx,dim)).xy+uSample*vec2(.7548776662,.5698402910));}
vec3 ball3(vec2 u){float z=u.x*2.-1.,r=sqrt(max(1.-z*z,0.)),a=u.y*6.28319;return vec3(cos(a)*r,z,sin(a)*r);}
vec3 cosDir(vec3 n,vec2 u){return normalize(n*1.001+ball3(u));}
float sun1(vec3 p){vec3 s=(uShadowM*vec4(p,1.)).xyz*.5+.5;return all(greaterThan(s,vec3(0)))&&all(lessThan(s,vec3(1)))?step(s.z-.001,textureLod(uShadow,s.xy,0.).r):1.;}
// небо, лес и дальний снег — из панорамы, снятой с места ёлки
vec3 farL(vec3 d){float f=floor(atan(d.x,d.z)/1.5707963+.5),a=f*1.5707963;vec3 F=vec3(sin(a),0,cos(a)),R=vec3(-cos(a),0,sin(a));float k=max(dot(d,F),1e-3),y=d.y/k;
  if(y>.97)return textureLod(uSky,skyUV(d),0.).rgb;return textureLod(uPano,vec2((clamp(dot(d,R)/k*.5+.5,.002,.998)+mod(f+4.,4.))*.25,max(y,-.97)*.5+.5),0.).rgb;}
vec3 trace(vec3 p,vec3 d,float t){
  float T=1.;vec3 C=vec3(0);
  for(int i=0;i<20;i++){float ds=.030+t*.15;vec3 q=p+d*(t+ds*.5),u=volUV(q);if(any(lessThan(u,vec3(0)))||any(greaterThan(u,vec3(1))))break;
    vec2 m=textureLod(uDens,u,0.).rg;float a=1.-exp(-m.r*SIGMA*ds*.8);
    if(a>.01){vec3 E=textureLod(uVolA,u,0.).rgb*.3+uSH[0]*textureLod(uVis,u,0.).x;if(uShadowP.w>.5)E+=uSunCol*sun1(q)*.4;C+=T*a*mix(vec3(.05,.085,.04),vec3(.92),m.g)/PI*E;T*=1.-a;if(T<.03)break;}
    t+=ds;}
  if(T<.03)return C;
  if(d.y<-.02){vec3 g=p+d*(max(p.y,.02)/-d.y);vec2 uv=g.xz/(2.*uGExt)+.5;if(max(abs(uv.x-.5),abs(uv.y-.5))<.49){vec4 l=textureLod(uGL,uv,0.);
    vec3 E=uGCol[0]*l.x+uGCol[1]*l.y+uGCol[2]*l.z+uGCol[3]*l.w+skyE(vec3(0,1,0))*textureLod(uGV,uv,0.).x;if(uShadowP.w>.5)E+=uSunCol*max(uSunDir.y,0.)*sun1(g);return C+T*.92/PI*E;}}
  return C+T*farL(d);}
vec3 skyT(vec3 p,vec3 n,int dim){return PI*min(trace(p,cosDir(n,rnd2(dim)),.030),vec3(4.*lum(uSH[0])+.6));}
struct Lamp{vec3 C;vec3 D;float r;};
Lamp lamp(vec3 p,vec3 n,float wrap){
  Lamp o;o.C=vec3(0);o.D=vec3(0,1,0);o.r=1.;vec3 u=clamp(volUV(p),vec3(0),vec3(.9999));ivec3 c=ivec3(u*uNGd);int cell=(c.x+int(uNGd.x)*(c.y+int(uNGd.y)*c.z))*4;
  vec4 nr[4];for(int i=0;i<4;i++){int k=cell+i;nr[i]=texelFetch(uNG,ivec2(k&255,k>>8),0);}
  float ws=0.,ph=0.;int pick=-1;
  for(int i=0;i<14;i++){int li;float w;
    if(i<8){int k=i*2+(rnd()>.5?1:0);li=int(nr[k>>2][k&3]);w=2.;}
    else{li=min(int(rnd()*float(uNL)),uNL-1);float f=float(li);bool in_=any(equal(nr[0],vec4(f)))||any(equal(nr[1],vec4(f)))||any(equal(nr[2],vec4(f)))||any(equal(nr[3],vec4(f)));w=in_?0.:float(uNL)/6.;}
    if(w<=0.||li<0)continue;vec4 l=texelFetch(uLights,ivec2(li,0),0);vec3 d=l.xyz-p;float r2=dot(d,d);
    float f=lum(uGCol[int(l.w)])*texelFetch(uLights,ivec2(li,1),0).x*(sat((dot(n,d)/sqrt(r2+1e-6)+wrap)/(1.+wrap))+.03)/(r2+.0005);
    w*=f;ws+=w;if(rnd()*ws<w){pick=li;ph=f;}}
  if(pick<0||ph<=0.)return o;
  vec4 l=texelFetch(uLights,ivec2(pick,0),0);vec3 d=l.xyz-p;float r2=dot(d,d),r=sqrt(r2);o.D=d/max(r,1e-4);o.r=r;
  float a=min(.034,r*.42),L=r-2.*a,tau=0.;if(L>.01){int n=int(clamp(L/.045,1.,22.));float ds=L/float(n),j=rnd();for(int i=0;i<n;i++)tau+=textureLod(uDens,volUV(p+o.D*(a+ds*(float(i)+j))),0.).r*ds;}
  o.C=uGCol[int(l.w)]*texelFetch(uLights,ivec2(pick,1),0).x/(r2+.0005)*exp(-tau*SIGMA*.62)/ph*ws;return o;}
`;

  const SNOW = `
uniform sampler2D uDetail;
vec3 tri(vec3 p,vec3 n,float s){vec3 w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;vec2 a=texture(uDetail,p.zy*s).xy*2.-1.,b=texture(uDetail,p.xz*s).xy*2.-1.,c=texture(uDetail,p.xy*s).xy*2.-1.;return vec3(0,a.y,a.x)*w.x+vec3(b.x,0,b.y)*w.y+vec3(c.x,c.y,0)*w.z;}
// блёстки: кристаллы с собственной нормалью в ячейках мирового размера >= пикселя
float glint(vec3 p,vec3 n,vec3 V,vec3 L){float d=length(uCam-p),s=exp2(ceil(log2(max(d*.0010,.0016))));vec3 q=p/s;ivec3 c=ivec3(floor(q));vec3 h=hash3(c);
  vec3 f=normalize(n+(hash3(c+7919)-.5)*1.9);float k=pow(max(dot(f,normalize(L+V)),0.),900.);float m=smoothstep(.5,.15,length(fract(q)-.3-.4*h));return k*m*step(.55,h.x);}
#ifdef RTX
#define GL .38
#else
#define GL .8
#endif
struct SnowIn{vec3 p,n,V;vec3 Esky;vec3 Evol;vec3 volDir;vec3 volCol;float sh;};
vec3 shadeSnow(SnowIn s){
  const vec3 alb=vec3(.93,.95,.975);
  vec3 wrap=vec3(.16,.22,.34);float nl=dot(s.n,uSunDir);
  vec3 dif=max((nl+wrap)/(1.+wrap),0.)*mix(s.sh,1.,.0);
  vec3 E=s.Esky+s.Evol+uSunCol*dif*s.sh;
  vec3 c=alb/PI*E;
  // просвет тонкого снега против света
  c+=uSunCol*s.sh*vec3(.55,.75,1.)*.10*pow(sat(dot(-s.V,uSunDir)),4.);
  c+=uSunCol*s.sh*(fresnel(vec3(.02),dot(s.V,normalize(s.V+uSunDir)))*specG(s.n,s.V,uSunDir,.38)+glint(s.p,s.n,s.V,uSunDir)*GL*14.);
  c+=s.volCol*(glint(s.p,s.n,s.V,s.volDir)*GL*9.+.03*specG(s.n,s.V,s.volDir,.35));
  return c;}
`;

  /* ---------- Хвоя ---------- */
  const needleVS = HEAD + `
layout(location=0) in vec3 aRoot; layout(location=1) in vec3 aOff; layout(location=2) in vec3 aC;
layout(location=3) in vec4 i0; layout(location=4) in vec4 i1; layout(location=5) in vec4 i2;
uniform mat4 uVP; uniform vec3 uEye; uniform vec4 uEyeDir; uniform float uWidth; uniform sampler2D uLights;
invariant gl_Position; out vec3 vP; out vec3 vAx; out vec4 vD; flat out vec4 vNear; flat out vec3 vI;
void main(){
  vec3 d=i1.xyz,up=abs(d.y)>.96?vec3(1,0,0):vec3(0,1,0),x=normalize(cross(up,d)),y=cross(d,x);
  float cr=cos(i1.w),sr=sin(i1.w);vec3 X=x*cr+y*sr,Y=y*cr-x*sr;
  bool stem=aC.z<0.;
  vec3 off=stem?d*i0.w*1.03:(X*aOff.x+Y*aOff.y+d*aOff.z)*(.85+.3*i2.y);
  vec3 p=i0.xyz+X*aRoot.x+Y*aRoot.y+d*aRoot.z*i0.w+off*aC.y;
  vec3 ax=normalize(off),view=uEyeDir.w>.5?uEyeDir.xyz:normalize(uEye-p);
  float w=stem?.0014:uWidth*mix(1.,.3,aC.y*aC.y);
  p+=normalize(cross(ax,view)+1e-6)*aC.x*w;
  vP=p;vAx=ax;vD=vec4(aC.x,aC.y,aC.z,aRoot.z);vI=vec3(i2.xy,i2.w);
  vNear=vec4(0,-99,0,0);
  #ifdef LIT
  if(i2.z>=0.)vNear=texelFetch(uLights,ivec2(int(i2.z),0),0);
  #endif
  gl_Position=uVP*vec4(p,1.);}
`;
  const needleMat = `
in vec3 vP; in vec3 vAx; in vec4 vD; flat in vec4 vNear; flat in vec3 vI;
float vnoise(vec3 p){ivec3 i=ivec3(floor(p));vec3 f=fract(p);f=f*f*(3.-2.*f);
 #define H(a,b,c) hash3(i+ivec3(a,b,c)).x
 return mix(mix(mix(H(0,0,0),H(1,0,0),f.x),mix(H(0,1,0),H(1,1,0),f.x),f.y),mix(mix(H(0,0,1),H(1,0,1),f.x),mix(H(0,1,1),H(1,1,1),f.x),f.y),f.z);}
void material(vec3 V,out vec3 N,out vec3 alb,out float ao,out float frost){
  vec3 ax=normalize(vAx),rt=normalize(cross(ax,V)),fr=cross(rt,ax);float s=clamp(vD.x,-1.,1.);N=normalize(rt*s*.92+fr*sqrt(max(1.-s*s*.85,.02)));
  bool stem=vD.z<0.;
  vec3 deep=vec3(.021,.052,.030),mid=vec3(.038,.082,.034),young=vec3(.075,.125,.042);
  alb=mix(deep,mid,fract(vI.y*7.3));alb=mix(alb,young,smoothstep(.72,1.,vI.y)*.55*vD.w);alb*=.75+.5*fract(vD.z*13.);
  alb=mix(alb,vec3(.075,.10,.085),.35*smoothstep(.3,.75,abs(s))*step(.5,fract(vD.z*31.))); // сизые полоски устьиц
  if(stem)alb=vec3(.10,.062,.035);
  ao=stem?.45:mix(.42,1.,smoothstep(0.,.65,vD.y));
  float n=vnoise(vP*190.);
  frost=sat(vI.x*1.25+.10*vI.z)*smoothstep(-.15,.55,N.y+.55*(n-.5)+.25*(vD.y-.5)+(vI.x-.5)*.5);
  frost=smoothstep(.12,.55,frost);
  alb=mix(alb,vec3(.86,.89,.93),frost);}
`;
  const needleFS = rt => HEAD + LIGHT + (rt ? RT : '') + needleMat + `
layout(location=0) out vec4 o;
void main(){
  vec3 V=normalize(uCam-vP),N,alb;float ao,fr;material(V,N,alb,ao,fr);
  float F=mix(.045,.02,fr),a=mix(.27,.7,fr),nl=dot(N,uSunDir),sh=shadow(vP,N,gl_FragCoord.xy,${rt ? 8 : 4});
  vec3 tr=mix(vec3(.10,.17,.035),vec3(.4,.45,.5),fr)/PI,R=reflect(-V,N),Ed=uSunCol*sh*(max(nl,0.)*.85+.15*sat(nl*.5+.5)),c;
  c=tr*uSunCol*sh*max(-nl,0.)*.55*ao+uSunCol*sh*specG(N,V,uSunDir,a)*F*ao;
` + (rt ? `  seed();ao=mix(ao,1.,.25);
  vec3 Es=skyT(vP,N,1);Lamp l=lamp(vP,N,.3);float ld=dot(N,l.D);
  c+=alb/PI*(Es+l.C*sat((ld+.3)/1.3)*.94+Ed)*ao+tr*l.C*sat(-ld)*.6*ao+l.C*specG(N,V,l.D,a)*F*ao;
  c+=min(trace(vP,normalize(R+ball3(rnd2(3))*a*.5),.03),vec3(2.))*fresnel(vec3(F),dot(N,V))*ao*.8;
` : `  Vol v=volume(vP);float vis=skyVis(vP,N);
  vec3 Ev=mix(volE(v,N),v.phi*.25,.30)*1.6+nearLight(vP,N,vNear,.35);
  c+=alb/PI*(skyE(N)*vis+Ev+Ed)*ao+tr*volE(v,-N)*.30*ao+v.phi*.6*v.r*specG(N,V,v.D,a+.12)*F*ao;
  vec3 nd=vNear.xyz-vP;float nr=dot(nd,nd);c+=uGCol[int(vNear.w)]/(nr+.0006)*specG(N,V,nd/sqrt(nr+1e-6),a)*F*ao;
  c+=textureLod(uSky,skyUV(vec3(R.x,abs(R.y),R.z)),5.).rgb*fresnel(vec3(F),dot(N,V))*vis*ao*.8;
`) + `  o=vec4(fog(c,vP),1.);}
`;
  const depthFS = HEAD + `void main(){}`;

  /* ---------- G-буфер импосторов ---------- */
  const GOUT = `layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; uniform float uYaw; uniform vec2 uCrown;
vec3 loc(vec3 n){float c=cos(uYaw),s=sin(uYaw);return vec3(n.x*c-n.z*s,n.y,n.x*s+n.z*c)*.5+.5;}
float crownAO(vec3 p){float t=sat(p.y/uCrown.x),R=pow(1.-t,.82)*uCrown.y+.08;return mix(.16,1.,smoothstep(.15,1.,length(p.xz)/R));}
`;
  const needleGFS = HEAD + GOUT + needleMat + `void main(){vec3 N,a;float ao,f;material(vec3(sin(uYaw),0,cos(uYaw)),N,a,ao,f);o0=vec4(sqrt(a),1.);o1=vec4(loc(N),ao*crownAO(vP));}`;
  const meshVS = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
#ifdef INST
layout(location=3) in vec4 i0; layout(location=4) in vec4 i1;
#endif
uniform mat4 uVP; out vec3 vP; out vec3 vN; flat out vec4 vA; out vec3 vL;
void main(){vec3 p=aP,n=aN;vA=vec4(0);
#ifdef INST
 vA=i1; p=aP*i0.w;
 #ifdef BULB
 vec3 d=i1.xyz,x=normalize(cross(vec3(.31,.1,.95),d)),y=cross(d,x);p=x*p.x+d*p.y+y*p.z;n=x*n.x+d*n.y+y*n.z;
 #endif
 p+=i0.xyz;
#endif
 vL=aP;vP=p;vN=n;gl_Position=uVP*vec4(p,1.);}
`;
  const snowGFS = HEAD + GOUT + `in vec3 vP; in vec3 vN;void main(){o0=vec4(sqrt(vec3(.9,.93,.96)),1.);o1=vec4(loc(normalize(vN)),mix(.55,1.,crownAO(vP)));}`;
  const woodGFS = HEAD + GOUT + `in vec3 vP; in vec3 vN;void main(){o0=vec4(sqrt(vec3(.06,.042,.03)),1.);o1=vec4(loc(normalize(vN)),.5*crownAO(vP));}`;

  /* ---------- Снег на ветвях ---------- */
  const snowFS = rt => HEAD + (rt ? '#define RTX\n' : '') + LIGHT + SNOW + (rt ? RT : '') + `
in vec3 vP; in vec3 vN; layout(location=0) out vec4 o;
void main(){vec3 n0=normalize(vN),V=normalize(uCam-vP);
  vec3 n=normalize(n0+tri(vP,n0,2.3)*.75+tri(vP+3.7,n0,9.)*.85+tri(vP+1.3,n0,27.)*.55);
  if(dot(n,V)<0.)n=normalize(n-V*dot(n,V)*1.05);
  float cr=texture(uDetail,vP.xz*6.+vP.y*3.).z*.6+texture(uDetail,vP.zx*19.+vP.y*11.).z*.4,cav=.66+.62*cr;
  SnowIn s;s.p=vP;s.n=n;s.V=V;
` + (rt ? `  seed();
  // подповерхностное рассеяние: свет входит в снег в соседней точке
  vec3 off=ball3(rnd2(5))*.011*sqrt(rnd());off-=n0*dot(off,n0);vec3 q=vP+off+n0*.004;
  vec3 ns=normalize(mix(n,n0,.35)+ball3(rnd2(6))*.30);
  s.Esky=skyT(q+n0*.012,ns,1)*cav;Lamp l=lamp(q,ns,.35);
  s.Evol=l.C*mix(vec3(.24,.21,.17),vec3(1),sat((dot(ns,l.D)+.35)/1.35))*cav*.94;s.volDir=l.D;s.volCol=l.C*.7;s.sh=shadow(q,n0,gl_FragCoord.xy,8);
` : `  Vol v=volume(vP+n0*.02);float vis=mix(skyVis(vP+n0*.03,n),1.,.10);
  s.Esky=skyE(n)*vis*mix(.72,1.,sat(n0.y*.5+.6))*cav;
  s.Evol=mix(volE(v,n),v.phi*.25,vec3(.38,.30,.24))*cav*2.;s.volDir=v.D;s.volCol=v.phi*v.r*.5;s.sh=shadow(vP,n0,gl_FragCoord.xy,6);
`) + `  o=vec4(fog(shadeSnow(s),vP),1.);}
`;

  /* ---------- Земля ---------- */
  const groundVS = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; uniform mat4 uVP; out vec3 vP; out vec3 vN;
void main(){vP=aP;vN=aN;gl_Position=uVP*vec4(aP,1.);}`;
  const groundFS = rt => HEAD + (rt ? '#define RTX\n' : '') + LIGHT + SNOW + (rt ? RT : '') + `
in vec3 vP; in vec3 vN; layout(location=0) out vec4 o; uniform sampler2D uGH,uFS;
void main(){
  vec2 uv=vP.xz/(2.*uGExt)+.5;float inn=smoothstep(1.,.86,max(abs(uv.x-.5),abs(uv.y-.5))*2.);
  vec3 n0=normalize(vN),V=normalize(uCam-vP);vec4 h=texture(uGH,uv);
  vec3 nb=normalize(mix(n0,vec3(h.y,sqrt(max(1.-h.y*h.y-h.z*h.z,.05)),h.z),inn));
  vec2 d1=texture(uDetail,vP.xz*.9).xy*2.-1.,d2=texture(uDetail,vP.zx*3.7+.3).xy*2.-1.,d3=texture(uDetail,vP.xz*.11).xy*2.-1.,d4=texture(uDetail,vP.xz*13.).xy*2.-1.;
  vec3 n=normalize(nb+vec3(d1.x*.20+d2.y*.24+d3.x*.12+d4.x*.26,0.,d1.y*.20+d2.x*.24+d3.y*.12+d4.y*.26));
  if(dot(n,V)<0.02)n=normalize(n+V*(.02-dot(n,V)));
  float cav=mix(1.,h.w,inn),vis=mix(1.,texture(uGV,uv).x,inn)*cav;
  vec4 g=texture(uGL,uv)*inn;vec3 E=uGCol[0]*g.x+uGCol[1]*g.y+uGCol[2]*g.z+uGCol[3]*g.w;
  vec3 L=normalize(vec3(0,1.5,0)-vP);float k=max(dot(n,L)+.12,0.)/max(L.y+.12,.12);
  SnowIn s;s.p=vP;s.n=n;s.V=V;s.Esky=skyE(n)*vis;s.Evol=E*min(k,2.6)*mix(.55,1.,cav);s.volDir=L;s.volCol=E*.6;
  s.sh=shadow(vP,nb,gl_FragCoord.xy,${rt ? 10 : 8})*smoothstep(-.14,.17,dot(nb,uSunDir));
  // самозатенение следов и застругов: короткий луч к светилу по карте высот
  if(inn>0.&&s.sh>0.){float sl=uSunDir.y/max(length(uSunDir.xz),.05),oc=0.,j=ign(gl_FragCoord.xy+mod(float(uFrame),64.)*5.588238);vec2 dr=normalize(uSunDir.xz);
    for(int i=0;i<7;i++){float t=.018*pow(1.52,float(i)+j);oc=max(oc,(textureLod(uGH,uv+dr*t/(2.*uGExt),0.).x-h.x-t*sl)/(.006+t*.05));}s.sh*=1.-sat(oc)*inn;}
  // тени и затенение от леса
  vec2 fu=vP.xz/140.+.5;if(max(abs(fu.x-.5),abs(fu.y-.5))<.5){vec2 f=texture(uFS,fu).rg;float e=smoothstep(.5,.42,max(abs(fu.x-.5),abs(fu.y-.5)));s.sh*=1.-f.x*e;s.Esky*=1.-.72*f.y*e;}
${rt ? `  if(dot(vP.xz,vP.xz)<90.){seed();vec3 E1=skyT(vP+nb*.02,normalize(mix(n,nb,.4)),1)*cav;s.Esky=mix(E1,s.Esky,smoothstep(50.,90.,dot(vP.xz,vP.xz)));}` : ''}
  o=vec4(fog(shadeSnow(s),vP),1.);}
`;

  /* ---------- Дерево, провод, лампочки, звезда ---------- */
  const woodFS = HEAD + LIGHT + `
in vec3 vP; in vec3 vN; layout(location=0) out vec4 o; uniform int uMat; uniform sampler2D uDetail;
void main(){vec3 N=normalize(vN),V=normalize(uCam-vP),alb;float rough=.6,F0=.04;
  if(uMat==0){float a=atan(vP.z,vP.x);vec4 b=texture(uDetail,vec2(a*.9,vP.y*1.1)),b2=texture(uDetail,vec2(a*2.5,vP.y*3.));N=normalize(N+vec3(b.x-.5,b.y-.5,b2.x-.5)*1.3);
    alb=mix(vec3(.045,.03,.022),vec3(.13,.09,.065),b.z*b2.z*1.8);if(dot(vP.xz,vP.xz)>.008)alb*=.35;float f=smoothstep(.95,1.25,N.y+b.z*.6)*(dot(vP.xz,vP.xz)>.008?.12:.8);alb=mix(alb,vec3(.88,.91,.95),f);}
  else if(uMat==2){vec3 h=hash3(ivec3(floor(vP*vec3(9.,1.,9.))));alb=mix(vec3(.20,.125,.055),vec3(.34,.25,.13),h.x);float f=texture(uDetail,vP.xz*9.+vP.y*4.).z;alb=mix(alb,vec3(.85,.89,.93),smoothstep(.50,.72,f)*.8);if(dot(N,V)<0.)N=-N;rough=.7;}
  else{alb=vec3(.012,.03,.016);rough=.35;}
  Vol v=volume(vP);float vis=skyVis(vP,N),sh=shadow(vP,N,gl_FragCoord.xy,6);
  vec3 c=alb/PI*(skyE(N)*vis+volE(v,N)+uSunCol*sh*max(dot(N,uSunDir),0.));
  c+=F0*(uSunCol*sh*specG(N,V,uSunDir,rough)+v.phi*.6*v.r*specG(N,V,v.D,rough));
  o=vec4(fog(c,vP),1.);}
`;
  const bulbFS = HEAD + LIGHT + `
in vec3 vP; in vec3 vN; flat in vec4 vA; in vec3 vL; layout(location=0) out vec4 o; uniform float uRad,uTime; uniform vec3 uGlass[4];
void main(){vec3 N=normalize(vN),V=normalize(uCam-vP);int g=int(vA.w);float ph=fract(vA.w)*6.283;vec3 I=uGCol[g];
  if(vL.y<-.75){vec3 c=vec3(.01,.02,.012)/PI*(skyE(N)+volume(vP).phi*.25);o=vec4(fog(c,vP),1.);return;}
  float f=max(dot(N,V),0.);vec3 rad=I/(PI*uRad*uRad);float l=max(max(rad.r,rad.g),rad.b);
  vec3 core=mix(rad,vec3(lum(rad)*1.6),.22);
  vec3 c=mix(rad*.40,core*1.25,pow(f,2.2))*(.9+.1*sin(uTime*2.3+ph));
  vec3 R=reflect(-V,N);c+=fresnel(vec3(.04),f)*textureLod(uSky,skyUV(vec3(R.x,abs(R.y),R.z)),3.).rgb+uGlass[g]*skyE(N)*.06;
  o=vec4(min(c,vec3(70.)),1.);}
`;
  const starFS = HEAD + LIGHT + `
in vec3 vP; in vec3 vN; flat in vec3 vF; in vec3 vL; in float vE; layout(location=0) out vec4 o; uniform float uStar; uniform sampler2D uDetail;
// звезда из чеканного золота; по кромке — цепочка мелких светодиодов, они её и освещают
vec3 refl(vec3 R,float l){return mix(skyE(vec3(0,1,0))*.28,textureLod(uSky,skyUV(vec3(R.x,abs(R.y),R.z)),l).rgb,smoothstep(-.12,.06,R.y));}
void main(){vec3 N=normalize(vF),V=normalize(uCam-vP);if(dot(N,V)<0.)N=-N;
  vec3 d=texture(uDetail,vL.xy*2.7).xyz-.5,e=texture(uDetail,vL.yx*11.).xyz-.5;vec3 n=normalize(N+vec3(d.x+e.x*.8,d.y+e.y*.8,d.x-e.y)*.42);
  float S=.6283185,an=mod(atan(vL.x,vL.y)+S,2.*S)-S;vec2 q=length(vL.xy)*vec2(cos(an),abs(sin(an))),A=vec2(.166,.004),B=vec2(.0555,.0405),ab=B-A;
  float t=clamp(dot(q-A,ab)/dot(ab,ab),0.,1.),k=clamp(floor(t*6.),0.,5.),lit=0.,led=0.;
  for(int i=-1;i<2;i++){float u=(clamp(k+float(i),0.,5.)+.5)/6.;vec2 w=q-(A+ab*u);float r2=dot(w,w);lit+=.00016/(r2+.00012);led=max(led,smoothstep(.0040,.0030,sqrt(r2)));}
  vec3 g=vec3(1.,.69,.29),R=reflect(-V,n);float F=pow(1.-sat(dot(n,V)),5.);
  vec3 c=mix(g,vec3(1),F)*(refl(R,3.)*.85+uSunCol*specG(n,V,uSunDir,.30)*shadow(vP,N,gl_FragCoord.xy,6)+volume(vP).phi*.10);
  vec3 L=vec3(1.,.60,.26)*uStar;c+=g*L*(lit*.55+.055)*(.55+.9*sat(dot(n,normalize(V+vec3(0,.5,0)))));
  c=mix(c,L*7.+refl(R,2.)*.1,led);
  o=vec4(c,1.);}
`;
  const starVS = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in float aE; uniform mat4 uVP; uniform vec4 uXf; uniform vec2 uRot;
out vec3 vP; out vec3 vN; flat out vec3 vF; out vec3 vL; out float vE;
vec3 rt(vec3 p){return vec3(p.x*uRot.x+p.z*uRot.y,p.y,-p.x*uRot.y+p.z*uRot.x);}
void main(){vE=aE;vL=aP;vP=rt(aP)*uXf.w+uXf.xyz;vN=vF=rt(aN);gl_Position=uVP*vec4(vP,1.);}`;

  /* ---------- Ёлочные шары: трассировка отражений по вокселям + отражения ламп ---------- */
  const ballFS = rt => HEAD + (rt ? '#define RTX\n' : '') + LIGHT + SNOW + (rt ? RT : '') + `
in vec3 vP; in vec3 vN; flat in vec4 vA; in vec3 vL; layout(location=0) out vec4 o; uniform sampler2D uNear;
vec3 env(vec3 p,vec3 d,float rough){
${rt ? `  return min(trace(p,normalize(d+ball3(rnd2(int(rough*90.)+2))*rough*rough*1.6),.012),vec3(12.));}
vec3 env0(vec3 p,vec3 d,float rough){` : ''}
  float t=.03,T=1.;vec3 C=vec3(0);
  for(int i=0;i<22;i++){float ds=.045+t*.11;vec3 u=volUV(p+d*(t+ds*.5));if(any(lessThan(u,vec3(0)))||any(greaterThan(u,vec3(1))))break;
    vec2 m=textureLod(uDens,u,0.).rg;float a=1.-exp(-m.r*SIGMA*ds*.8);vec3 E=textureLod(uVolA,u,0.).rgb*.3+uSH[0]*textureLod(uVis,u,0.).x;
    C+=T*a*mix(vec3(.045,.085,.04),vec3(.9),m.g)/PI*E;T*=1.-a;t+=ds;if(T<.02)break;}
  vec3 bg;
  if(d.y<-.01){vec3 g=p+d*(p.y/-d.y);vec2 uv=g.xz/(2.*uGExt)+.5;vec4 l=textureLod(uGL,uv,0.)*step(max(abs(uv.x-.5),abs(uv.y-.5)),.5);vec3 E=uGCol[0]*l.x+uGCol[1]*l.y+uGCol[2]*l.z+uGCol[3]*l.w;bg=.92/PI*(E+skyE(vec3(0,1,0))+uSunCol*max(uSunDir.y,0.));}
  else{bg=textureLod(uSky,skyUV(d),rough*7.).rgb;float az=atan(d.z,d.x),h=.12+.05*sin(az*7.)+.035*sin(az*23.+1.)+.03*abs(fract(az*19.)-.5);bg=mix(bg*.25,bg,smoothstep(h-.02-rough*.2,h+.02+rough*.2,d.y));}
  return C+T*bg;}
void main(){
  vec3 N=normalize(vN),V=normalize(uCam-vP);int m=int(vA.x);float sd=vA.y;${rt ? 'seed();' : ''}
  if(vL.y>1.){ // металлический колпачок
    vec3 R=reflect(-V,N);vec3 c=vec3(.85,.66,.36)*env(vP,R,.35)*.9;o=vec4(fog(c,vP),1.);return;}
  vec3 tint,dif;float rough;float coat=1.;
  if(m==0){tint=vec3(.80,.028,.030);dif=vec3(.05,.002,.002);rough=.055;}
  else if(m==1){tint=vec3(1.,.66,.25);dif=vec3(.05,.03,.01);rough=.075;}
  else if(m==2){tint=vec3(.30,.010,.014);dif=vec3(.17,.007,.009);rough=.42;coat=.35;}
  else if(m==3){tint=vec3(.90,.93,.97);dif=vec3(.03);rough=.05;}
  else{tint=vec3(1.,.72,.36);dif=vec3(.22,.13,.045);rough=.34;coat=.3;
    vec3 g=hash3(ivec3(floor(vL*110.)))-.5;N=normalize(N+g*.75);}
  // тонкая неровность стекла
  if(m!=4)N=normalize(N+tri(vL*.35+sd,N,1.)*.012);
  float nv=max(dot(N,V),0.);vec3 R=reflect(-V,N);
  vec3 F=fresnel(tint*.92,nv),Fc=fresnel(vec3(.04),nv)*coat;
  vec3 e=env(vP+N*.01,R,rough);
  vec3 c=F*e+Fc*env(vP+N*.01,R,.0)*.7;
  Vol v=volume(vP+N*.03);float vis=skyVis(vP+N*.04,N),sh=shadow(vP+N*.01,N,gl_FragCoord.xy,8);
  c+=dif/PI*(${rt ? 'skyT(vP+N*.01,N,9)' : 'skyE(N)*vis'}+volE(v,N)+uSunCol*sh*max(dot(N,uSunDir),0.));
  c+=uSunCol*sh*(F*specG(N,V,uSunDir,max(rough*rough,.012)+.01)+Fc*specG(N,V,uSunDir,.012));
  int b=int(vA.w);
  for(int i=0;i<28;i++){int li=int(texelFetch(uNear,ivec2(i,b),0).x);if(li<0)break;vec4 l=texelFetch(uLights,ivec2(li,0),0);vec3 d=l.xyz-vP;float r2=dot(d,d),r=sqrt(r2);d/=r;
    if(dot(N,d)<=0.)continue;float a=rough*rough+.0045/r;vec3 I=uGCol[int(l.w)]/r2;
    float en=(rough*rough+.002)/a;en*=en;c+=I*(F*specG(N,V,d,a)*en+Fc*specG(N,V,d,.002+.0045/r)*pow(.002/(.002+.0045/r),2.));}
  // снежок сверху
  vec3 det=tri(vL*.5+sd*7.,normalize(vL),1.3);float f=smoothstep(.70,.80,vL.y+det.x*.22+det.z*.18-.12*sd);
  if(f>0.){SnowIn s;s.p=vP;s.V=V;s.n=normalize(N+det*.6);s.Esky=skyE(s.n)*vis;s.Evol=volE(v,s.n);s.volDir=v.D;s.volCol=v.phi*.4;s.sh=sh;c=mix(c,shadeSnow(s),f);}
  o=vec4(fog(min(c,vec3(60.)),vP),1.);}
`;

  /* ---------- Лес-импосторы ---------- */
  const forestVS = HEAD + `
layout(location=0) in vec2 aQ; layout(location=3) in vec4 i0; layout(location=4) in vec4 i1; uniform mat4 uVP; uniform vec3 uCam; uniform vec4 uAt; // cols,rows,halfW,H
out vec2 vUV; out vec3 vP; flat out vec4 vR; flat out float vS;out float vV;
void main(){vec3 d=uCam-i0.xyz;float a=atan(d.x,d.z);float k=i0.w/uAt.w;
  float view=mod(floor(i1.y*uAt.x+a/6.2832*uAt.x+.5),uAt.x),fl=i1.z>.5?-1.:1.;
  vec2 r=vec2(cos(a),-sin(a));vec3 p=i0.xyz+vec3(r.x,0,r.y)*aQ.x*uAt.z*k*(.9+.2*i1.w)+vec3(0,aQ.y*(uAt.w+.25)*k-.30*k,0);
  vUV=(vec2(view,i1.x)+vec2(aQ.x*fl*.5+.5,aQ.y))/uAt.xy;vR=vec4(r,fl,i1.w);vS=i0.w;vV=aQ.y;
  p+=normalize(vec3(d.x,0,d.z))*.4;vP=p;gl_Position=uVP*vec4(p,1.);}
`;
  const forestFS = HEAD + LIGHT + `
in vec2 vUV; in vec3 vP; flat in vec4 vR; flat in float vS; in float vV; uniform sampler2D uA0,uA1; uniform vec4 uAt; layout(location=0) out vec4 o;
void main(){vec2 ce=fract(vUV*uAt.xy);if(ce.y>.985||ce.y<.006||abs(ce.x-.5)>.488)discard;vec4 a=texture(uA0,vUV);vec4 b=texture(uA1,vUV);float al=a.a;
  float e=sat((al-.42)/max(fwidth(al)*1.2,.02)+.5);if(e<.02)discard;
  vec3 alb=a.rgb/max(al,.01);alb*=alb;vec4 q=b/max(al,.01);vec3 nl=q.xyz*2.-1.;nl.x*=vR.z;
  vec3 fwd=vec3(-vR.y,0,vR.x);vec3 N=normalize(vec3(vR.x,0,vR.y)*nl.x+vec3(0,1,0)*nl.y+fwd*nl.z+1e-4);
  float ao=q.w*mix(.45,1.,smoothstep(0.,.55,vV));alb*=mix(vec3(.75,.85,.95),vec3(1.1,1.05,.9),vR.w);
  float sd=dot(N,uSunDir),ss=mix(.25,1.,smoothstep(.15,.8,vV))*smoothstep(.2,.9,q.w);
  vec3 c=alb/PI*(skyE(N)*ao+uSunCol*ss*(max(sd,0.)*.8+.2*sat(sd*.5+.5)));
  // тёплый отсвет ёлки на ближних деревьях
  vec3 d=vec3(0,2.,0)-vP;float r2=dot(d,d);c+=alb/PI*(uGCol[0]+uGCol[1]+uGCol[2]+uGCol[3])*70./r2*sat(dot(N,d/sqrt(r2))*.5+.5)*ao;
  o=vec4(fog(c,vP),e);}
`;

  /* тени деревьев на снегу: силуэт, растянутый вдоль луча; размытие растёт с расстоянием */
  const fshadowVS = HEAD + `
layout(location=0) in vec2 aQ; layout(location=3) in vec4 i0; layout(location=4) in vec4 i1; uniform vec3 uL; uniform vec4 uAt; uniform float uAO;
out vec2 vUV; out float vK; out vec2 vQ; flat out float vH;
void main(){vec2 e=-normalize(uL.xz),r=vec2(-e.y,e.x);float k=i0.w/uAt.w,h=(uAt.w+.25)*k,len=h*length(uL.xz)/max(uL.y,.02);vec2 p;vQ=vec2(aQ.x,aQ.y*2.-1.);
  if(uAO>.5)p=i0.xz+vQ*uAt.z*k*1.25;
  else{p=i0.xz+e*(aQ.y*len-.1*k)+r*aQ.x*uAt.z*k;float t=dot(-i0.xz,e);if(t>0.&&t<len&&abs(dot(i0.xz,r))<2.6+uAt.z*k*.6*(1.-t/len))p=vec2(1e4);}
  vUV=(vec2(floor(i1.y*uAt.x*.999),i1.x)+vec2(aQ.x*.5+.5,aQ.y))/uAt.xy;vK=aQ.y*len;vH=k;gl_Position=vec4(p/70.,0.,1.);}
`;
  const fshadowFS = HEAD + `in vec2 vUV; in float vK; in vec2 vQ; flat in float vH; uniform sampler2D uA0; uniform float uAO; layout(location=0) out vec4 o;
void main(){if(uAO>.5){float r=length(vQ);o=vec4(0,smoothstep(1.,.15,r),0,1);return;}
  float l=2.+log2(1.+vK*.55),a=0.;for(int i=0;i<4;i++)a+=textureLod(uA0,vUV+(vec2(i&1,i>>1)-.5)*exp2(l)/vec2(textureSize(uA0,0)),l).a*.25;o=vec4(smoothstep(.12,.75,a)*smoothstep(1.,.93,vQ.y),0,0,1);}
`;

  /* ---------- Небо: физическая атмосфера ---------- */
  const fsVS = HEAD + `out vec2 uv;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.-1.,1.,1.);}`;
  const atmoFS = HEAD + `in vec2 uv; layout(location=0) out vec4 o; uniform vec3 uL; uniform float uK,uCloud,uMie,uLim; uniform vec3 uMS;
const float R0=6371e3,R1=6471e3;const vec3 bR=vec3(5.802,13.558,33.1)*1e-6,bO=vec3(.650,1.881,.085)*1e-6;const float bM=3.996e-6;
vec2 sph(vec3 p,vec3 d,float r){float b=dot(p,d),c=dot(p,p)-r*r,h=b*b-c;if(h<0.)return vec2(1e9,-1e9);h=sqrt(h);return vec2(-b-h,-b+h);}
vec3 den(float h){return vec3(exp(-h/8e3),exp(-h/1.2e3)*uMie,max(0.,1.-abs(h-25e3)/15e3));}
vec3 ext(vec3 o){return bR*o.x+vec3(bM*1.11)*o.y+bO*o.z;}
vec3 od(vec3 p,vec3 d){vec2 g=sph(p,d,R0);float L=sph(p,d,R1).y;vec3 s=vec3(0);for(int i=0;i<12;i++){float a=float(i)/12.,b=float(i+1)/12.;a*=a;b*=b;s+=den(length(p+d*(a+b)*.5*L)-R0)*(b-a)*L;}
  float m=min(length(p+d*max(0.,-dot(p,d)))-R0,1e6);float sh=dot(p,d)<0.?smoothstep(-2e3,6e3,m):1.;return sh<=0.?vec3(1e9):s+vec3(-log(sh)/1e-5,0,0);}
float n2(vec2 p){ivec2 i=ivec2(floor(p));vec2 f=fract(p);f=f*f*(3.-2.*f);float a=hash3(ivec3(i,1)).x,b=hash3(ivec3(i+ivec2(1,0),1)).x,c=hash3(ivec3(i+ivec2(0,1),1)).x,d=hash3(ivec3(i+1,1)).x;return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<6;i++){s+=a*n2(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.;a*=.5;}return s;}
void main(){vec3 d=skyDir(uv);d.y=max(d.y,.002);d=normalize(d);vec3 p=vec3(0,R0+200.,0);float L=sph(p,d,R1).y;
  float mu=dot(d,uL),pr=3./(16.*PI)*(1.+mu*mu),g=.80,pm=3./(8.*PI)*(1.-g*g)*(1.+mu*mu)/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  vec3 S=vec3(0),M=vec3(0),O=vec3(0);
  for(int i=0;i<44;i++){float a=float(i)/44.,b=float(i+1)/44.;a*=a;b*=b;float ds=(b-a)*L;vec3 q=p+d*(a+b)*.5*L;vec3 dn=den(length(q)-R0)*ds;O+=dn*.5;
    vec3 T=exp(-ext(O+od(q,uL)));S+=T*(dn.x*bR*(pr+.035)+dn.y*bM*(pm+.02));O+=dn*.5;}
  S+=vec3(.25,.42,1.)*lum(S)*.10; // многократное рассеяние
  if(uCloud>0.){vec2 c=d.xz/(d.y+.09);float w=fbm(c*.55+vec2(3.,9.)),f=smoothstep(.40,.82,fbm(c*vec2(.45,1.15)+w*1.5))*smoothstep(.02,.24,d.y)*uCloud;
    vec3 Tc=exp(-ext(od(normalize(p+d*1.)*(R0+8e3),uL)));S=mix(S,S*.8+Tc*(.030+.09*pow(sat(mu*.5+.5),8.))+vec3(lum(S))*.35,f);}
  S*=uK;S=S/(1.+lum(S)/uLim)+uMS*mix(1.35,.8,sat(d.y*1.3));o=vec4(S,1.);}
`;
  const skyFS = HEAD + `in vec2 uv; layout(location=0) out vec4 o; uniform sampler2D uSky; uniform mat4 uIVP; uniform vec3 uCam; uniform float uStars; uniform vec3 uMoonDir; uniform float uMoon; uniform vec3 uSunDisk; uniform float uPix;
void main(){vec4 a=uIVP*vec4(uv*2.-1.,1.,1.);vec3 d=normalize(a.xyz/a.w-uCam);vec3 c=textureLod(uSky,skyUV(vec3(d.x,max(d.y,.0),d.z)),0.).rgb;
  if(uStars>0.&&d.y>0.){vec3 q=d*150.;ivec3 id=ivec3(floor(q));vec3 S=vec3(0);
    for(int k=0;k<27;k++){ivec3 i=id+ivec3(k%3,(k/3)%3,k/9)-1;vec3 h=hash3(i);if(h.x>.022)continue;vec3 s=normalize(vec3(i)+.5+(h.yzx-.5)*.8);float r=acos(min(dot(s,d),1.))/uPix;float m=1.6*exp2(-8.*hash3(i+99).x);S+=mix(vec3(1.,.8,.62),vec3(.65,.8,1.),h.z)*m*exp(-r*r*1.6);}
    c+=S*uStars*smoothstep(.02,.35,d.y);}
  if(uMoon>0.){float m=acos(clamp(dot(d,uMoonDir),-1.,1.)),R=.0068;vec3 x=normalize(cross(vec3(0,1,0),uMoonDir)),y=cross(uMoonDir,x);vec2 u=vec2(dot(d,x),dot(d,y))/R;
    if(m<R*1.3){float n=0.,am=.5;vec2 z=u*1.7+4.;for(int i=0;i<4;i++){ivec2 b=ivec2(floor(z));vec2 f=fract(z);f=f*f*(3.-2.*f);n+=am*mix(mix(hash3(ivec3(b,3)).x,hash3(ivec3(b+ivec2(1,0),3)).x,f.x),mix(hash3(ivec3(b+ivec2(0,1),3)).x,hash3(ivec3(b+1,3)).x,f.x),f.y);z=z*2.1+3.;am*=.5;}
      c=mix(c,vec3(1.,.95,.86)*uMoon*mix(.45,1.1,smoothstep(.28,.62,n)),smoothstep(R+uPix,R-uPix,m));}
    c+=vec3(.75,.85,1.)*uMoon*(.035*exp(-m*24.)+.16*exp(-m*100.));}
  float s=acos(clamp(dot(d,normalize(uSunDisk+1e-6)),-1.,1.));if(dot(uSunDisk,uSunDisk)>.5)c+=vec3(1.,.62,.28)*40.*smoothstep(.0075,.0060,s);
  o=vec4(c,1.);}
`;

  /* ---------- Запекание вокселей ---------- */
  const BK = HEAD + `
uniform sampler3D uDens; uniform sampler2D uLights; uniform vec3 uVolMin,uVolSize,uDim; uniform float uZ; uniform int uN;
#define SIGMA 64.
vec3 tuv(vec3 p){return (p-uVolMin)/uVolSize;}
float trace(vec3 p,vec3 D,float r,float st){int n=int(clamp(r/st,1.,30.));float ds=r/float(n),t=0.;for(int j=0;j<n;j++)t+=textureLod(uDens,tuv(p+D*ds*(float(j)+.5)),0.).r;return exp(-t*ds*SIGMA*DK);}
`;
  const bakeFS = BK.replace('HEAD', '') + `
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3;
void main(){vec3 p=uVolMin+vec3(gl_FragCoord.xy,uZ+.5)/uDim*uVolSize;o0=o1=o2=o3=vec4(0);
  for(int i=0;i<uN;i++){vec4 l=texelFetch(uLights,ivec2(i,0),0);vec3 d=l.xyz-p;float r2=dot(d,d),I=texelFetch(uLights,ivec2(i,1),0).x;if(r2>7.*max(I,1.))continue;
    float r=sqrt(r2);vec3 D=d/max(r,1e-4);float w=1.-r2/(7.*max(I,1.));float a=min(.035,r*.4);
    float f=I*trace(p+D*a,D,max(r-2.*a,.001),.05)*w*w/(r2+.0064);vec4 v=vec4(f,D*f);
    if(l.w<.5)o0+=v;else if(l.w<1.5)o1+=v;else if(l.w<2.5)o2+=v;else o3+=v;}}
`;
  /* второй отскок: сбор света, отражённого хвоей и снегом */
  const bounceFS = BK + `
uniform sampler3D uG0,uG1,uG2,uG3; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3;
void main(){vec3 u0=vec3(gl_FragCoord.xy,uZ+.5)/uDim,p=uVolMin+u0*uVolSize;o0=textureLod(uG0,u0,0.);o1=textureLod(uG1,u0,0.);o2=textureLod(uG2,u0,0.);o3=textureLod(uG3,u0,0.);
  const int K=20;for(int i=0;i<K;i++){float y=1.-(float(i)+.5)*2./float(K),r=sqrt(1.-y*y),a=float(i)*2.39996+hash(uint(gl_FragCoord.x)+uint(gl_FragCoord.y)*97U+uint(uZ)*9973U)*6.28;vec3 D=vec3(cos(a)*r,y,sin(a)*r);float T=1.,t=.03;vec4 S=vec4(0);
    for(int j=0;j<9;j++){float ds=.05+t*.35;vec3 u=tuv(p+D*(t+ds*.5));if(any(lessThan(u,vec3(0)))||any(greaterThan(u,vec3(1))))break;vec2 m=textureLod(uDens,u,0.).rg;float al=1.-exp(-m.r*SIGMA*DK*ds);
      S+=T*al*mix(.07,.9,m.g)/PI*.25*vec4(textureLod(uG0,u,0.).x,textureLod(uG1,u,0.).x,textureLod(uG2,u,0.).x,textureLod(uG3,u,0.).x);T*=1.-al;t+=ds;if(T<.03)break;}
    S*=4.*PI/float(K);vec4 d=vec4(1.,D);o0+=S.x*d;o1+=S.y*d;o2+=S.z*d;o3+=S.w*d;}}
`;
  const visFS = BK + `layout(location=0) out vec4 o;
void main(){vec3 p=uVolMin+vec3(gl_FragCoord.xy,uZ+.5)/uDim*uVolSize;o=vec4(0);const int K=56;
  for(int i=0;i<K;i++){float y=1.-(float(i)+.5)*2./float(K),r=sqrt(1.-y*y),a=float(i)*2.39996;vec3 D=vec3(cos(a)*r,y,sin(a)*r);float t=.035,s=0.;
    for(int j=0;j<13;j++){float ds=.05+t*.22;vec3 q=p+D*(t+ds*.5);if(D.y<0.&&q.y<.04)break;vec3 u=tuv(q);if(any(lessThan(u,vec3(0)))||any(greaterThan(u,vec3(1))))break;s+=textureLod(uDens,u,0.).r*ds;t+=ds;}
    float T=exp(-s*SIGMA*DK);o+=vec4(T,2.*D*T);}o/=float(K);}
`;
  const combineFS = HEAD + `uniform sampler3D uG0,uG1,uG2,uG3; uniform vec3 uGCol[4]; uniform int uLayer; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
void main(){ivec3 q=ivec3(ivec2(gl_FragCoord.xy),uLayer);vec4 g0=texelFetch(uG0,q,0),g1=texelFetch(uG1,q,0),g2=texelFetch(uG2,q,0),g3=texelFetch(uG3,q,0);
  vec4 l=vec4(lum(uGCol[0]),lum(uGCol[1]),lum(uGCol[2]),lum(uGCol[3]));a=vec4(uGCol[0]*g0.x+uGCol[1]*g1.x+uGCol[2]*g2.x+uGCol[3]*g3.x,1.);b=vec4(g0.yzw*l.x+g1.yzw*l.y+g2.yzw*l.z+g3.yzw*l.w,dot(l,vec4(g0.x,g1.x,g2.x,g3.x)));}
`;
  /* карта освещённости земли: тени ветвей от каждой лампы */
  const gbakeFS = BK + `uniform sampler2D uGH; uniform float uGExt; layout(location=0) out vec4 o; in vec2 uv;
void main(){vec2 x=(uv-.5)*2.*uGExt;vec3 p=vec3(x.x,textureLod(uGH,uv,0.).x+.03,x.y);o=vec4(0);
  for(int i=0;i<uN;i++){vec4 l=texelFetch(uLights,ivec2(i,0),0);vec3 d=l.xyz-p;float r2=dot(d,d),r=sqrt(r2);vec3 D=d/r;if(D.y<=0.)continue;
    // шагаем только внутри объёма ёлки
    vec3 iv=1./(D+vec3(1e-6)),a=(uVolMin+vec3(.05,.0,.05)-p)*iv,b=(uVolMin+uVolSize-vec3(.05)-p)*iv;vec3 mn=min(a,b),mx=max(a,b);float t0=max(max(mn.x,mn.z),0.),t1=min(min(mx.x,mx.z),r-.03);
    float T=t1>t0?trace(p+D*t0,D,t1-t0,.06):1.;float f=texelFetch(uLights,ivec2(i,1),0).x*T*D.y/(r2+.0064);o+=f*vec4(lessThan(abs(vec4(0,1,2,3)-l.w),vec4(.5)));}}
`;
  const gvisFS = BK + `uniform sampler2D uGH; uniform float uGExt; layout(location=0) out vec4 o; in vec2 uv;
void main(){vec2 x=(uv-.5)*2.*uGExt;vec3 p=vec3(x.x,textureLod(uGH,uv,0.).x+.04,x.y);float S=0.;const int K=48;float j0=hash(uint(gl_FragCoord.x)+uint(gl_FragCoord.y)*1973U)*6.28;
  for(int i=0;i<K;i++){float y=sqrt(1.-(float(i)+.5)/float(K)),r=sqrt(1.-y*y),a=float(i)*2.39996+j0;vec3 D=vec3(cos(a)*r,y,sin(a)*r);
    vec3 iv=1./(D+vec3(1e-6)),q=(uVolMin-p)*iv,b=(uVolMin+uVolSize-p)*iv;vec3 mn=min(q,b),mx=max(q,b);float t0=max(max(mn.x,mn.z),0.),t1=min(min(mx.x,mx.z),mx.y);S+=t1>t0?trace(p+D*t0,D,t1-t0,.11):1.;}
  o=vec4(S/float(K));}
`;

  /* ---------- Снегопад ---------- */
  const flakeVS = HEAD + LIGHT + AGX + `uniform mat4 uVP,uView; uniform float uTime,uPx,uFocus,uApt,uExp; uniform vec2 uRes; out vec2 vQ; out vec4 vC; out float vZ;
void main(){vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.;if(gl_VertexID==3)q=vec2(1,-1);if(gl_VertexID==4)q=vec2(-1,1);if(gl_VertexID==5)q=vec2(1,1);
  vec3 h=hash3(ivec3(gl_InstanceID,17,3)),g=hash3(ivec3(gl_InstanceID,5,71));vec3 B=vec3(15.,8.,15.);
  float v=.55+.5*g.x;vec3 p=h*B+vec3(.22*uTime+.18*sin(uTime*(.5+g.y)+g.z*6.3),-v*uTime,.10*uTime+.18*cos(uTime*(.6+g.x)+g.y*6.3));
  vec3 c=uCam-vec3(0,0,0);p=mod(p-c+B*.5,B)-B*.5+c;float z=-(uView*vec4(p,1.)).z;
  float r=mix(.0016,.0040,g.y*g.y),px=r*uPx/max(z,.01),coc=uApt*abs(1./uFocus-1./max(z,.01))*uRes.y*.8,R=max(sqrt(px*px+coc*coc),.85);
  float al=min(px*px/(R*R)*1.0,1.)*smoothstep(.25,.7,z)*smoothstep(7.4,6.,length(p-c));if(p.y<0.)al=0.;
  Vol vo=volume(p);vec3 E=skyE(vec3(0,1,0))*.8+vo.phi*.5+uSunCol*(.35+2.5*pow(sat(dot(normalize(p-uCam),uSunDir)),6.));
  vC=vec4(E*.9/PI+skyFog(normalize(p-uCam))*.55,al);vC.rgb=agx(vC.rgb*uExp);vQ=q*1.15;vZ=z;gl_Position=uVP*vec4(p,1.);gl_Position.xy+=q*1.15*R*2./uRes*gl_Position.w;if(z<.1||al<=0.)gl_Position=vec4(2,2,2,1);}
`;
  const flakeFS = HEAD + `in vec2 vQ; in vec4 vC; in float vZ; uniform sampler2D uDepth; uniform vec2 uNF,uRes; layout(location=0) out vec4 o;
void main(){float d=textureLod(uDepth,gl_FragCoord.xy/uRes,0.).r*2.-1.,z=2.*uNF.x*uNF.y/(uNF.y+uNF.x-d*(uNF.y-uNF.x));if(z<vZ)discard;float a=vC.a*smoothstep(1.,.45,length(vQ));o=vec4(vC.rgb*a,a);}
`;

  /* ---------- Постобработка ---------- */
  const POST = HEAD + `in vec2 uv; layout(location=0) out vec4 o;\n`;
  /* свет в воздухе: гало гирлянды и лучи солнца между ветвями */
  const airFS = HEAD + LIGHT + `in vec2 uv; layout(location=0) out vec4 o; uniform sampler2D uDepth; uniform mat4 uIVP; uniform float uHaze;
void main(){float z=textureLod(uDepth,uv,0.).r;vec4 a=uIVP*vec4(vec3(uv,z)*2.-1.,1.);vec3 p=a.xyz/a.w,d=p-uCam;float L=length(d);d/=L;
  vec3 c=vec3(0,2.,0)-uCam;float b=dot(c,d),h=16.+b*b-dot(c,c)*1.;o=vec4(0,0,0,1);h=b*b-dot(c,c)+4.2*4.2;if(h<=0.)return;h=sqrt(h);float t0=max(b-h,0.),t1=min(b+h,L);if(t1<=t0)return;
  const int N=22;float ds=(t1-t0)/float(N),j=ign(gl_FragCoord.xy+5.588*mod(uFrame,64.));vec3 S=vec3(0);float mu=dot(d,uSunDir),ph=mix(.08,.6,pow(sat(mu*.5+.5),8.));
  for(int i=0;i<N;i++){vec3 q=uCam+d*(t0+ds*(float(i)+j));vec3 u=volUV(q);if(all(greaterThan(u,vec3(0)))&&all(lessThan(u,vec3(1))))S+=textureLod(uVolA,u,0.).rgb*volFade(u)/(4.*PI);
    if(uShadowP.w>.5){vec3 s=(uShadowM*vec4(q,1.)).xyz*.5+.5;S+=uSunCol*ph*(all(greaterThan(s,vec3(0)))&&all(lessThan(s,vec3(1)))?step(s.z-.001,textureLod(uShadow,s.xy,0.).r):1.);}}
  o=vec4(S*ds*uHaze,1.);}
`;
  const taaFS = POST + `uniform sampler2D uCur,uHist,uDepth,uAir; uniform mat4 uIVP,uPVP; uniform float uBlend,uGamma; uniform vec2 uRes;
vec3 enc(vec3 c){c/=1.+lum(c);return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0,-.5)),dot(c,vec3(-.25,.5,-.25)));}
vec3 dec(vec3 y){vec3 c=vec3(y.x+y.y-y.z,y.x+y.z,y.x-y.y-y.z);return max(c,0.)/max(1.-lum(c),1e-3);}
void main(){ivec2 q=ivec2(gl_FragCoord.xy);vec3 air=textureLod(uAir,uv,0.).rgb,c=texelFetch(uCur,q,0).rgb;
  
  vec3 m=vec3(0),s=vec3(0),y0=enc(c);float zm=1.;ivec2 mx=ivec2(uRes)-1;
  for(int i=0;i<9;i++){ivec2 k=clamp(q+ivec2(i%3-1,i/3-1),ivec2(0),mx);vec3 y=enc(texelFetch(uCur,k,0).rgb);m+=y;s+=y*y;zm=min(zm,texelFetch(uDepth,k,0).r);}
  m/=9.;s=sqrt(max(s/9.-m*m,0.));
  vec4 w=uIVP*vec4(vec3(uv,zm)*2.-1.,1.);w/=w.w;vec4 pc=uPVP*vec4(w.xyz,1.);vec2 pu=pc.xy/pc.w*.5+.5;
  if(uBlend>=1.||any(lessThan(pu,vec2(0)))||any(greaterThan(pu,vec2(1)))){o=vec4(c+air,1.);return;}
  // Catmull-Rom выборка истории
  vec2 P=pu*uRes,f=floor(P-.5)+.5,t=P-f;vec2 w0=t*(-.5+t*(1.-.5*t)),w1=1.+t*t*(-2.5+1.5*t),w2=t*(.5+t*(2.-1.5*t)),w3=t*t*(-.5+.5*t),w12=w1+w2;vec2 a=(f-1.)/uRes,b=(f+w2/w12)/uRes,e=(f+2.)/uRes;
  vec4 H=vec4(textureLod(uHist,vec2(b.x,a.y),0.).rgb,1.)*(w12.x*w0.y)+vec4(textureLod(uHist,vec2(a.x,b.y),0.).rgb,1.)*(w0.x*w12.y)+vec4(textureLod(uHist,b,0.).rgb,1.)*(w12.x*w12.y)+vec4(textureLod(uHist,vec2(e.x,b.y),0.).rgb,1.)*(w3.x*w12.y)+vec4(textureLod(uHist,vec2(b.x,e.y),0.).rgb,1.)*(w12.x*w3.y);
  vec3 h=enc(max(H.rgb/H.a-air,0.));vec3 dv=h-m,un=abs(dv/max(s*uGamma,1e-4));float k=max(un.x,max(un.y,un.z));if(k>1.)h=m+dv/k;
  o=vec4(dec(mix(h,y0,uBlend))+air,1.);}
`;
  const accFS = POST + `uniform sampler2D uCur,uAir,uDepth;uniform vec2 uNF;uniform vec3 uLens;uniform float uSample;
// промежутки между точками линзы заполняются случайным сдвигом в пределах пятна размытия соседа
void main(){ivec2 q=ivec2(gl_FragCoord.xy),m=textureSize(uCur,0)-1;vec2 h=fract(vec2(ign(gl_FragCoord.xy),ign(gl_FragCoord.yx+47.))+uSample*vec2(.7548776662,.5698402910));
  float R=uLens.x*uLens.z,a=h.y*6.28319;vec2 d=vec2(cos(a),sin(a))*sqrt(h.x)*min(R*4.,14.);ivec2 p=clamp(q+ivec2(round(d)),ivec2(0),m);
  float z=texelFetch(uDepth,p,0).r;z=2.*uNF.x*uNF.y/(uNF.y+uNF.x-(z*2.-1.)*(uNF.y-uNF.x));if(length(d)>R*abs(1./z-uLens.y))p=q;
  o=vec4(min(texelFetch(uCur,p,0).rgb+textureLod(uAir,uv,0.).rgb,vec3(40.)),1.);}
`;
  const seedFS = POST + `uniform sampler2D uA,uB;uniform float uS;void main(){vec4 a=texelFetch(uA,ivec2(gl_FragCoord.xy),0),b=texelFetch(uB,ivec2(gl_FragCoord.xy),0);o=vec4(mix(a.rgb/max(a.a,1.),b.rgb/max(b.a,1.),uS),1.);}
`;
  const dofFS = POST + `uniform sampler2D uSrc,uDepth; uniform vec2 uRes,uNF; uniform float uFocus,uApt; uniform int uTaps;
float lz(vec2 u){float d=textureLod(uDepth,u,0.).r*2.-1.;return 2.*uNF.x*uNF.y/(uNF.y+uNF.x-d*(uNF.y-uNF.x));}
float coc(float z){return clamp(uApt*abs(1./uFocus-1./z)*uRes.y-1.1,0.,uRes.y*.022);}
void main(){vec2 px=1./uRes;float z0=lz(uv),c0=coc(z0);vec3 col=textureLod(uSrc,uv,0.).rgb;col/=1.+lum(col)*.22;float tot=1.,mr=uRes.y*.016,bl=0.;
  for(int i=0;i<uTaps;i++){float r=(float(i)+.5)/float(uTaps)*mr,a=float(i)*2.39996,wt=r+.35;vec2 u=uv+vec2(cos(a),sin(a))*r*px;float z=lz(u),c=coc(z);if(z>z0)c=min(c,c0*2.);float m=smoothstep(r-1.6,r+1.6,c+step(c,.05)*-9.);vec3 s=textureLod(uSrc,u,0.).rgb;s/=1.+lum(s)*.22;bl=max(bl,m*min(c,3.)*step(r,c+2.));col+=mix(col/tot,s,m)*wt;tot+=wt;}
  col/=tot;o=vec4(col/max(1.-lum(col)*.22,.02),sat(bl));}
`;
  // сглаживание зерна боке
  const dof2FS = POST + `uniform sampler2D uSrc;
vec4 W(vec4 c){c.rgb/=1.+lum(c.rgb)*.22;return c;}
void main(){ivec2 q=ivec2(gl_FragCoord.xy),mx=textureSize(uSrc,0)-1;vec4 c=W(texelFetch(uSrc,q,0)),s=vec4(0);float a=c.a;for(int i=0;i<9;i++){ivec2 d=ivec2(i%3-1,i/3-1);vec4 t=W(texelFetch(uSrc,clamp(q+d,ivec2(0),mx),0));float w=float((2-abs(d.x))*(2-abs(d.y)));s+=t*w;a=max(a,t.a*.8);}
  c.rgb=mix(c.rgb,s.rgb/16.,a);o=vec4(c.rgb/max(1.-lum(c.rgb)*.22,.02),1.);}
`;
  const downFS = POST + `uniform sampler2D uSrc; uniform vec2 uTx; uniform float uFirst;
vec3 S(float x,float y){vec4 c=textureLod(uSrc,uv+vec2(x,y)*uTx,0.);return c.rgb/max(c.a,1.);}vec4 K(vec3 c){float w=uFirst>.5?1./(1.+lum(c)*.25):1.;return vec4(c*w,w);}
void main(){vec3 a=S(-2.,2.),b=S(0.,2.),c=S(2.,2.),d=S(-2.,0.),e=S(0.,0.),f=S(2.,0.),g=S(-2.,-2.),h=S(0.,-2.),i=S(2.,-2.),j=S(-1.,1.),k=S(1.,1.),l=S(-1.,-1.),m=S(1.,-1.);
  vec4 r=K((j+k+l+m)*.25)*.5+K((a+b+d+e)*.25)*.125+K((b+c+e+f)*.25)*.125+K((d+e+g+h)*.25)*.125+K((e+f+h+i)*.25)*.125;o=vec4(r.rgb/r.a,1.);}
`;
  const upFS = POST + `uniform sampler2D uSrc,uBase; uniform vec2 uTx; uniform float uMix;
void main(){vec3 s=vec3(0);for(int i=0;i<9;i++){vec2 d=vec2(i%3-1,i/3-1);s+=textureLod(uSrc,uv+d*uTx,0.).rgb*(2.-abs(d.x))*(2.-abs(d.y));}o=vec4(textureLod(uBase,uv,0.).rgb+s/16.*uMix,1.);}
`;
  /* итог: живой кадр и/или два накопленных кадра (две фазы мерцания гирлянды) */
  const finalFS = POST + AGX + `uniform sampler2D uSrc,uBloom,uA,uB,uBA,uBB; uniform float uExp,uBloomK,uFrame,uGrain,uFade,uAcc,uS; uniform vec2 uRes;
void main(){vec2 q=uv-.5;vec3 c=vec3(0),b=vec3(0);
  if(uAcc<1.){c=textureLod(uSrc,uv,0.).rgb;b=textureLod(uBloom,uv,0.).rgb;}
  if(uAcc>0.){vec4 x=textureLod(uA,uv,0.),y=textureLod(uB,uv,0.);c=mix(c,mix(x.rgb/max(x.a,1.),y.rgb/max(y.a,1.),uS),uAcc);b=mix(b,mix(textureLod(uBA,uv,0.).rgb,textureLod(uBB,uv,0.).rgb,uS),uAcc);}
  c=mix(c,b,uBloomK);float a=uRes.x/uRes.y;float v=1.-.42*pow(length(q*vec2(min(a,1.8)/1.6,1.))*1.15,2.6);c=agx(c*uExp*v*uFade);
  float g=ign(gl_FragCoord.xy+17.*mod(uFrame,61.))+ign(gl_FragCoord.yx+31.*mod(uFrame,53.)+99.)-1.;c+=g*uGrain*(.35+c*(1.-c)*2.);
  o=vec4(c+(ign(gl_FragCoord.xy)-.5)/255.,1.);}
`;
  const DK = '#define DK .62\n', put = (s, d) => s.replace('#version 300 es\n', '#version 300 es\n' + d);
  return {
    HEAD, needleVS: put(needleVS, '#define LIT\n'), needlePlainVS: needleVS, needleFS, fshadowVS, fshadowFS, accFS, seedFS, depthFS, needleGFS, meshVS, instVS: put(meshVS, '#define INST\n'), bulbVS: put(meshVS, '#define INST\n#define BULB\n'),
    snowGFS, woodGFS, snowFS, groundVS, groundFS, woodFS, bulbFS, starVS, starFS, ballFS, forestVS, forestFS, fsVS, atmoFS, skyFS,
    bakeFS: put(bakeFS, DK), bounceFS: put(bounceFS, DK), visFS: put(visFS, DK), combineFS, gbakeFS: put(gbakeFS, DK), gvisFS: put(gvisFS, DK),
    flakeVS, flakeFS, airFS, taaFS, dofFS, dof2FS, downFS, upFS, finalFS,
  };
})();
