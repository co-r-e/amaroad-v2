#version 300 es
precision highp float;
in vec3 nrm,local;
in float facet,z;
out vec4 color;
float hash(vec3 p) {
  p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);
}
float noise(vec3 p){
  vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  vec3 ex=vec3(1.,0.,0.),ey=ex.yxy,ez=ex.yyx;
  return mix(mix(mix(hash(i),hash(i+ex),f.x),mix(hash(i+ey),hash(i+ex+ey),f.x),f.y),
             mix(mix(hash(i+ez),hash(i+ez+ex),f.x),mix(hash(i+ey+ez),hash(i+1.),f.x),f.y),f.z);
}
void main(){
  vec3 light=normalize(vec3(-1.,.63,.20));
  float r=noise(local*13.)+.49*noise(local*34.)+.36*noise(local*85.)+.19*noise(local*191.);
  vec3 n=normalize(nrm+.11*vec3(r-.9,noise(local*19.)-.5,noise(local*45.)-.5));
  float k=max(0.,dot(light,n));
  float spec=pow(max(0.,dot(normalize(light+vec3(0,0,1)),n)),16.);
  vec3 col=vec3(.029,.051,.096)+(.76+.29*r)*vec3(.184,.253,.32)*max(0.,dot(n,vec3(.58,-.82,0.)));
  col+=vec3(.89,.936,.96)*pow(k,.64)*facet*(.4+.58*r);
  col+=vec3(1.,.86,.69)*spec*.53;
  col+=vec3(.055,.114,.16)*pow(1.-abs(n.z),2.)*r;
  color=vec4(mix(col,vec3(.36,.45,.52),smoothstep(2.,12.,z)*.91),1.);
}
