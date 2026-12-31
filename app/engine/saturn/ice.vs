#version 300 es
precision highp float;
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
layout(location=2) in float tint;
layout(location=3) in vec4 chunk;
layout(location=4) in float seed;
out vec3 nrm,local;
out float facet,z;
uniform float closeup,time;
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
  float t=time*.037;
  vec3 p=point;
  vec3 n=normal;
  p.xz=rot(seed+t)*p.xz;n.xz=rot(seed+t)*n.xz;
  p.yz=rot(seed*1.9-t*.3)*p.yz;n.yz=rot(seed*1.9-t*.3)*n.yz;
  p.xy=rot(.31+seed)*(p.xy*vec2(1.+.23*cos(seed*2.),.92+.11*sin(seed*3.)));n.xy=rot(.31+seed)*n.xy;
  float scale=chunk.w*closeup;
  z=chunk.z+3.*(1.-closeup)-p.z*scale;
  vec2 xy=rot(.31)*(chunk.xy+vec2(.08*sin(t+seed),0.))+p.xy*scale;
  vec2 base=rot(.31)*chunk.xy/chunk.z;
  if(base.x < -.18 && base.y > -.13)xy.y-=chunk.z*(.24+base.y);
  xy+=vec2(.16,.08)*(1.-closeup);
  gl_Position=vec4(xy*vec2(1.125,2.),z*(z/8.-1.),z);
  nrm=n;facet=tint;local=point;
}
