#version 300 es
precision highp float;
out vec4 color;
uniform vec2 res;
uniform vec2 center;
uniform float radius, angle, pitch, time, closeup, approach;
uniform sampler2D density;
const vec3 sun=vec3(-.752,.54,.376);
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float rnd(vec2 p){
  vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.103,.0973)); p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(rnd(i),rnd(i+vec2(1.,0.)),f.x),mix(rnd(i+vec2(0.,1.)),rnd(i+1.),f.x),f.y);
}
float stars(vec2 p, float scale, float size){
  vec2 cell=floor(p*scale), f=fract(p*scale);
  float w=rnd(cell);
  vec2 delta=f-.2-.6*vec2(rnd(cell+2.),rnd(cell+42.));
  float x=dot(delta,delta)*size;
  return (exp(-x)+.07*exp(-.04*x))*smoothstep(.86,1.,w);
}
vec2 ring(float r, float lod){
  return textureLod(density,vec2((r-1.)/1.5,.5),lod).rg;
}
vec3 globe(vec3 p,vec3 eye,float light){
  float phi=p.y+.0015*noise(p.xz*6.+time*.01)+.0009*noise(p.xz*18.);
  float u=phi*2.+4.;
  float stripes=.29*noise(vec2(u*5.,0.))+.13*noise(vec2(u*32.,2.5))+.06*noise(vec2(127.*u,1.))
                +.035*noise(vec2(310.*u,p.z*4.))+.01*noise(p.xz*154.);
  vec3 c=mix(vec3(.98,.684,.39),vec3(1.,.92,.72),smoothstep(.135,.38,stripes));
  c=mix(c,vec3(.63,.66,.72),smoothstep(.43,.96,abs(phi))*.85);
  c+=vec3(.03,.048,.054)*cos(17.*phi);
  c*=.88+.54*stripes;
  float diff=dot(p,sun);
  float sh=1.;
  if(p.y<0.) {
    vec3 q=p-sun*(p.y/sun.y);
    sh=1.-.90*ring(length(q.xz),2.).x;
  }
  float edge=1.-max(0.,dot(p,eye));
  vec3 base=vec3(.024,.029,.049)+c*.059*(1.-smoothstep(0.,1.,-diff));
  base+=vec3(.055,.054,.06)*exp(-abs(phi)*6.);
  base+=c*(.84*pow(max(0.,diff+.045),.58)+.084*smoothstep(-.135,.16,diff))*sh;
  base+=pow(edge,3.)*mix(vec3(.081,.105,.175),vec3(.44,.53,.65),light);
  return base;
}
void main(){
  vec2 uv=(gl_FragCoord.xy-res*.5)/res.y;
  vec2 sky=rot(-.095*approach)*uv/(1.+approach*.05)+vec2(approach*.063,-.021*approach);
  float spec=stars(sky,24.,480.)*.65+stars(sky+1.,60.,300.)*.55+stars(sky+3.,118.,133.)*.45;
  float nebula=noise(sky*3.)*.6+noise(sky*9.)*.25+noise(sky*21.)*.15;
  vec3 bg=vec3(.013,.019,.038)+vec3(.04,.06,.095)*nebula;
  bg+=spec*mix(vec3(.67,.82,1.),vec3(1.,.95,.77),noise(sky*175.))*(.51+.55*nebula);
  vec3 col=bg;
  vec2 xy=rot(-angle)*(uv-center)/radius;
  float sn=sin(pitch),cs=cos(pitch);
  vec3 eye=vec3(0.,sn,cs);
  vec3 plane=vec3(xy.x,cs*xy.y,-sn*xy.y);
  float dist=length(xy);
  float lod=max(0.,log2(5200./(res.y*radius))-.61);
  float sunEdge=smoothstep(-.25,.9,dot(plane,sun));
  float aa=.85/(res.y*radius);
  float ball=sqrt(max(0.,1.-dist*dist));
  vec3 p=plane+eye*ball;
  if(dist<1.+aa){
    col=mix(col,globe(normalize(p),eye,sunEdge),1.-smoothstep(1.-aa,1.+aa,dist));
  }
  float h=max(0.,dist-1.);
  col+=sunEdge*vec3(.37,.36,.3)*(.44*exp(-h*24.)+.57*exp(-h*130.))*smoothstep(1.-aa,1.+aa,dist);
  float along=-plane.y/sn;
  vec3 onRing=plane+eye*along;
  float r=length(onRing.xz);
  vec2 data=ring(r,lod);
  if((along>ball||dist>1.)&&data.x>0.){
    float shade=dot(onRing,sun);
    float e=length(onRing-sun*min(0.,shade));
    float shadow=.107+.893*smoothstep(.965,1.039,e);
    vec3 dust=mix(vec3(1.,.82,.638),vec3(.808,.833,.868),data.y);
    float sparkle=(rnd(floor(onRing.xz*5200.))-.5)*(.043+.30*closeup);
    float thickness=data.x;
    vec3 shadeRing=shadow*dust*(.59+thickness*.465+sparkle);
    col=mix(col,shadeRing,min(1.,thickness*1.255));
  }
  vec2 q=rot(-.31)*uv;
  float d=abs(q.y+.018);
  float depth=exp(-d*6.);
  vec3 dust=vec3(.11,.20,.31)*depth*(.32+nebula);
  dust+=vec3(.40,.5,.56)*exp(-d*17.)*(.3+.7*noise(vec2(q.x*24.,q.y*480.)));
  dust+=vec3(.98,.86,.68)*exp(-7.*length(q-vec2(-.035,-.02)))*.6;
  dust+=vec3(.59,.71,.81)*depth*(stars(q*vec2(1.,1.6),125.,40.)+stars(q+8.,195.,28.));
  col=mix(col,bg+dust,closeup);
  float grain=rnd(gl_FragCoord.xy)-.5;
  col+=grain*.019;
  color=vec4(col,1.);
}
