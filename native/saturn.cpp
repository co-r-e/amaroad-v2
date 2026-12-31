// Freestanding C++: radial ring density and irregular ice fragments.
using u32 = unsigned;
static u32 seed=13435;
float random01() {
  seed ^= seed<<13; seed ^= seed>>17; seed ^= seed<<5;
  return (seed>>8)*(1.0f/16777216);
}
float hash(int i) {
  u32 n=i;
  n=(n^(n>>16))*0x7feb352du; n=(n^(n>>15))*0x846ca68bu;
  return float(n^(n>>16))/4294967296.f;
}
float noise(float p) {
  int i=int(p); float f=p-i; f=f*f*(3-2*f);
  return hash(i)*(1-f)+hash(i+1)*f;
}
unsigned char density[8192*2];
extern "C" unsigned char* rings(){
  for(int i=0;i<8192;i++) {
    float r=1.f+i*(1.5f/8192);
    float a=0, t=0;
    if(r>1.11f && r<1.237f) a=.045f;
    if(r>=1.237f && r<1.527f) {
      a=.08f+.16f*noise(50*r);
      if((r>1.43f&&r<1.45f) || r>1.478f) a+=.13f;
      if(r>1.446f&&r<1.459f) a*=.1f;
      t=.4f;
    }
    if(r>=1.527f&&r<1.95f){
      a=.65f+.18f*noise(29*r)+.13f*(r-1.527f)/.423f;
      if(r<1.65f) a*=.55f+.52f*noise(r*77);
      if(r>1.8f) a+=.125f;
      t=.2f+.5f*noise(16*r);
    }
    if(r>=1.95f&&r<2.028f) {
      a=.034f+.061f*noise(r*380);
      if(r>2.011f) a+=.1f;
    }
    if(r>=2.028f&&r<2.269f) {
      a=.61f+.127f*noise(25*r);
      if(r<2.076f) a+=.10f;
      if(r>2.212f&&r<2.221f) a=.045f;
      if(r>2.258f&&r<2.261f) a=.11f;
      t=.8f;
    }
    if(r>2.32f&&r<2.327f) a=.56f;
    a*=.67f+.14f*noise(r*97)+.22f*noise(r*350)+.18f*noise(r*1320)+.12f*noise(r*3820);
    density[i*2]=a>1?255:int(a*255);
    density[i*2+1]=int(t*255);
  }
  return density;
}
struct V {
  float x,y,z;
  V operator+(V a) const {return {x+a.x,y+a.y,z+a.z};}
  V operator-(V a) const {return {x-a.x,y-a.y,z-a.z};}
  V operator*(float f) const {return {x*f,y*f,z*f};}
  V cross(V a) const {return {y*a.z-z*a.y,z*a.x-x*a.z,x*a.y-y*a.x};}
  V unit() const {return *this*(1/__builtin_sqrtf(x*x+y*y+z*z));}
};
struct Vertex {V p, normal; float tint;};
static Vertex mesh[8*64*3];
int count;
V rough(V d){
  float f=.82f+.21f*noise(7+d.x*3+d.z*2)+.14f*noise(12+d.z*4-d.y*3)
            +.076f*noise(24+d.x*16+d.y*6)+.042f*noise(50+d.z*34+d.y*12);
  return {f*d.x,f*d.y*.82f,f*d.z*.96f};
}
void tri(V a,V b,V c,int n) {
  if(n) {
    V ab=(a+b).unit(),bc=(b+c).unit(),ca=(c+a).unit();
    tri(a,ab,ca,n-1);tri(b,bc,ab,n-1);tri(c,ca,bc,n-1);tri(ab,bc,ca,n-1);
    return;
  }
  V p=rough(a),q=rough(b),r=rough(c);
  V normal=(q-p).cross(r-p).unit();
  float v=.76f+.4f*random01();
  mesh[count++]={p,normal,v};mesh[count++]={q,normal,v};mesh[count++]={r,normal,v};
}
extern "C" Vertex* rock(){
  count=0;
  V u{0,1,0}, d{0,-1,0};
  V p[]={{1,0,0},{0,0,-1},{-1,0,0},{0,0,1},{1,0,0}};
  for(int i=0;i<4;i++){tri(u,p[i],p[i+1],3);tri(d,p[i+1],p[i],3);}
  return mesh;
}
struct Chunk {float x,y,z,size,angle;};
static Chunk field[600];
extern "C" Chunk* particles(){
  for(int j=0;j<600;j++) {
    float z=1.35f+random01()*9;
    float s=random01();s*=s;s*=s;
    float spread=(random01()+random01()+random01()-1.5f)*.86f;
    field[j]={(random01()-.49f)*2.6f*z,spread,z,.005f+.083f*s,random01()*6.28f};
  }
  field[0]={.6f,.05f,1.55f,.254f,1.8f};
  field[1]={1.26f,-.36f,1.84f,.106f,3.2f};
  field[2]={.075f,.28f,1.28f,.071f,.6f};
  field[3]={.19f,-.42f,1.32f,.054f,.23f};
  return field;
}
