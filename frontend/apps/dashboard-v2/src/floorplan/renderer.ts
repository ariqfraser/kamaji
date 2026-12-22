import { vertices, indices, opaqueCount } from "./geometry"
const { cos, sin } = Math
export type Camera = {
  angle: number
  tilt: number
  scale: number
  x: number
  y: number
  metric: number
  selected: number
  focus: number
}
const vertex = `#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 kind;
out vec3 p,n;
flat out int mat,id;
uniform vec2 spin,tilt,scale,offset;
uniform bool bake;
void main(){
 p=pos;n=normal;mat=int(kind.x);id=int(kind.y);
 vec2 xy=pos.xy-vec2(4.205,3.685);
 vec2 v=vec2(dot(xy,vec2(spin.x,-spin.y)),dot(xy,spin.yx));
 vec2 screen=vec2(v.x,v.y*tilt.y-pos.z*tilt.x);
 gl_Position=vec4(screen*scale+offset,-(v.y*tilt.x+pos.z*tilt.y)/26.,1.);
 if(bake)gl_Position=vec4((p.xy+2.)/6.-1.,-p.z*.46,1.);
}`
const fragment = `#version 300 es
precision highp float;
in vec3 p,n;
flat in int mat,id;
uniform bool bake;
uniform sampler2D heights;
uniform vec2 spin,tilt;
uniform float metric,focus;
uniform bool moving;
uniform int chosen;
out vec4 colour;
float sat(float x){return clamp(x,0.,1.);}
float hash(vec2 p){
 vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
float heightAt(vec2 p){return textureLod(heights,(p+2.)/12.,0.).r*2.-.4;}
float lens(vec2 a){return dot(a,a);}
float spot(vec2 a){return 1./(1.+lens(a));}
float strip(float x,float w){return 1.-smoothstep(w,w+fwidth(x),abs(fract(x+.5)-.5));}
const vec2 sensors[7]=vec2[7](vec2(.53,.5),vec2(.78,3.75),vec2(7.96,.48),vec2(4.23,5.85),vec2(7.96,.48),vec2(3.,6.8),vec2(4.23,5.85));
float arrival(int i){return .15+.7*sat(distance(sensors[i],p.xy)/5.1);}
uniform vec3 temperatures[7], humidities[7];
vec3 ink(int i){
 float wave=metric;
 if(metric>0.&&metric<1.)wave=smoothstep(-.148,.148,metric-arrival(i));
 return mix(temperatures[i],humidities[i],wave);
}
const vec2 centres[7]=vec2[7](vec2(2.1,1.65),vec2(1.79,4.87),vec2(6.7,2.28),vec2(5.95,6.08),vec2(7.53,6.1),vec2(3.,6.8),vec2(4.55,5.54));
const vec2 bulbs[7]=vec2[7](vec2(1.31,2.965),vec2(1.748,3.97),vec2(5.578,.345),vec2(5.64,5.83),vec2(8.24,5.68),vec2(2.55,6.8),vec2(4.54,4.42));
vec3 desk(float grain){
 vec2 q=p.xy-vec2(4.2,3.65);
 float r=lens(q*vec2(.122,.163));
 vec3 bg=vec3(.020,.027,.048)+vec3(.061,.073,.114)*exp(-r*1.14);
 vec2 uv=p.xy*2.;
 float dotGrid=1.-smoothstep(.006,.019+fwidth(uv.x)*.68,length(fract(uv+.5)-.5));
 bg+=vec3(.17,.21,.27)*dotGrid*exp(-r*.57);
 if(max(abs(q.x),abs(q.y))<5.9){
  float shade=0.;
  for(int j=0;j<16;j++){
   if(moving&&j>=5)break;
   float a=float(j)*2.4+grain*2.4;
   float radius=(.049+float(j)*.0043)*(float(j)+grain+.5)*(moving?2.25:1.);
   vec2 stepXY=vec2(cos(a),sin(a))*radius;
   shade+=step(-.33,heightAt(p.xy+stepXY))*(1.-float(j)/19.);
  }
  bg*=exp(-(moving?.84:.42)*shade);
 }
 // Diffused light through the windows and the French door.
 vec3 spill=ink(0)*spot((p.xy-vec2(0.,.973))*vec2(2.9,1.1))
           +ink(1)*spot((p.xy-vec2(.38,4.83))*vec2(2.8,1.38))
           +ink(2)*spot((p.xy-vec2(8.41,2.32))*vec2(1.9,1.3))
           +ink(3)*spot((p.xy-vec2(6.09,7.37))*vec2(1.95,3.))
           +ink(4)*spot((p.xy-vec2(8.41,5.75))*vec2(2.9,1.64));
 return bg+.47*spill+grain*.016;
}
void main(){
 if(bake){colour=vec4((p.z+.4)*.5,0.,0.,1.);return;}
 float noise=hash(gl_FragCoord.xy);
 float grain=noise-.5;
 if(mat==0){colour=vec4(desk(grain),1.);return;}
 vec3 N=normalize(n);
 vec3 eye=vec3(spin.y*tilt.x,spin.x*tilt.x,tilt.y);
 vec3 heat=ink(id);
 float picked=chosen==id?1.:0.;
 if(mat==18){
  float edge=pow(1.-abs(dot(eye,N)),3.);
  float reflection=smoothstep(.88,1.,sin(dot(p,vec3(6.,4.,-3.2))));
  vec3 tint=mix(vec3(.58,.81,1.),heat,.24)*(1.-focus*(1.-picked)*.61);
  colour=vec4(tint,.18+.32*edge+.12*reflection);
  return;
 }
 float occlusion=0.;
 // Contact shading, sampled in world space so shadows stay attached when orbiting.
 for(int j=0;j<16;j++){
  if(moving&&j>=6)break;
  float a=2.4*float(j)+noise*1.65;
  float radius=.038+(moving?.027:.005)*float(j*j);
  vec2 stepXY=vec2(cos(a),sin(a))*radius;
  float dz=heightAt(p.xy+stepXY+N.xy*.026)-p.z-.018;
  float horizon=dot(normalize(vec3(stepXY,dz)),N);
  occlusion+=sat(horizon-.035)/(1.+radius*2.1);
 }
 float ao=exp(-(moving?.464:.197)*occlusion);
 vec3 sun=normalize(vec3(-.61,-.45,.87));
 float shadow=0.;
 for(int i=0;i<9;i++){
  if(moving&&i>=4)break;
  float d=.047+(moving?.107:.027)*pow(float(i)+noise*.75,2.);
  float h=heightAt(p.xy+N.xy*.018+sun.xy*d)-p.z-sun.z*d;
  shadow+=smoothstep(-.033,.11+d*.34,h);
 }
 shadow=.22+.78*exp(-shadow*(moving?1.82:.96));
 vec3 lightDir=vec3(bulbs[id]-p.xy,.94-p.z);
 float ds=dot(lightDir,lightDir);
 float windows=spot((p.xy-centres[id])*vec2(.84,.84));
 float secondary=0.;
 if(id==0)secondary=spot((p.xy-vec2(3.65,2.965))*2.18)+.44*spot((p.xy-vec2(4.,.95))*1.75);
 if(id==1)secondary=spot((p.xy-vec2(2.73,5.94))*2.32);
 if(id==2)secondary=spot((p.xy-vec2(6.9,.49))*vec2(1.31,2.3));
 float wrapped=sat(.38+.62*dot(N,normalize(lightDir)));
 float light=.19+.62*windows+1.24*secondary+wrapped*1.31/(.31+ds);
 float pool=0.;
 if(id==0)pool=spot((p.xy-vec2(1.31,2.965))*3.86)+spot((p.xy-vec2(3.65,2.965))*3.86);
 if(id==1)pool=spot((p.xy-vec2(2.73,5.94))*3.52)+spot((p.xy-vec2(1.83,3.88))*2.45);
 if(id==2)pool=spot((p.xy-vec2(5.578,.345))*2.48)+spot((p.xy-vec2(8.32,2.32))*vec2(2.1,1.35));
 light+=pool*.8;
 float key=max(0.,dot(N,sun))*shadow;
 vec3 neutral=vec3(.108,.124,.156)*(.91+.38*N.z)+vec3(.274,.298,.325)*key;
 vec3 reflected=reflect(-eye,N);
 float fresnel=pow(1.-sat(dot(eye,N)),3.);
 float glint=pow(sat(dot(reflected,normalize(vec3(-.39,-.139,.89)))),24.);
 float shine=.34*glint+.27*fresnel;
 float value=.8,metal=.08,warmth=1.;
 vec3 glow=vec3(0.);
 if(mat==1){
  vec2 q=p.xy*vec2(5.81,.67);
  q.y+=hash(vec2(floor(q.x),7.2))*11.;
  float seams=max(strip(q.x,.012),strip(q.y,.002));
  value=.69+.065*hash(floor(q))-.105*seams+.02*sin(28.*q.x+sin(15.*q.y));
  warmth=1.41;
 }else if(mat==2){
  vec2 q=p.xy*2.85;
  value=.72-.104*max(strip(q.x,.014),strip(q.y,.014));
  metal=.24;
 }else if(mat==3){
  value=.63;warmth=.96;
  if(dot(N.xy,centres[id]-p.xy)<-.005){value=.256;warmth=.45;}
  if(p.z<.19)glow+=heat*.12*exp(-abs(p.z-.055)*21.);
 }else if(mat==4){
  value=1.04;metal=.86;warmth=.64;
  glow+=vec3(.129,.15,.177)+heat*(.09+picked*.34*focus);
 }else if(mat==5){
  value=.198;metal=.33;warmth=.244;
  glow+=vec3(.021,.028,.045)+heat*(.19*exp(-abs(p.z+.137)*17.));
 }else if(mat==6){value=.355;metal=1.03;warmth=.65;}
 else if(mat==7){value=.91+grain*.084;}
 else if(mat==8){
  vec2 q=p.xy-centres[id];
  value=.575+.108*grain+.056*sin((q.x+q.y)*72.);
  warmth=1.28;
 }else if(mat==9){
  value=.35;metal=1.5;
  glow+=heat*(.32+1.15*exp(-abs(p.z-.245)*5.2))+.08+.05*sin(29.*(p.x+p.y));
 }else if(mat==10){glow=heat*1.43+vec3(.84,.67,.49)*(.8+.25*max(N.z,0.));value=.25;}
 else if(mat==11){
  value=.05;metal=.74;
  glow=heat*(.38+.5*sat(1.32-p.z))+.088;
 }else if(mat==12){value=.33;warmth=.77;metal=.32;}
 else if(mat==13){value=.175;metal=.61;}
 else if(mat==14){value=1.24;warmth=.81;}
 else if(mat==15){
  value=.48+.018*sin(p.x*145.+p.y*9.+sin(p.z*78.))+grain*.04;metal=.26;
 }else if(mat==16){value=.58+grain*.15;warmth=1.59;}
 else if(mat==17){value=.279;warmth=1.25;metal=1.38;}
 vec3 diffuse=neutral+light*heat*.797*warmth;
 vec3 col=value*diffuse*ao+metal*shine*(.42+heat*.58)+glow;
 col+=vec3(.12,.153,.187)*fresnel*ao;
 col+=.52*pool*heat*(.7*value+.21);
 if(metric>0.&&metric<1.&&id!=5)col+=.24*heat*(1.-smoothstep(.0,.04,abs(metric-arrival(id))));
 col=pow(col/(.85+col*.42),vec3(1.16));
 col*=1.-focus*(1.-picked)*.61;
 colour=vec4(col+grain*.017,1.);
}`
export function createRenderer(
  gl: WebGL2RenderingContext,
  canvas: HTMLCanvasElement
) {
  const cleanup: (() => void)[] = []
  function dispose() {
    for (const release of cleanup) release()
  }
  try {
    function makeShader(kind: number, source: string) {
      const s = gl.createShader(kind)!
      cleanup.push(() => gl.deleteShader(s))
      gl.shaderSource(s, source)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(s) ?? "WebGL error")
      return s
    }

    const shader = gl.createProgram()!
    cleanup.push(() => gl.deleteProgram(shader))
    gl.attachShader(shader, makeShader(gl.VERTEX_SHADER, vertex))
    gl.attachShader(shader, makeShader(gl.FRAGMENT_SHADER, fragment))
    gl.linkProgram(shader)
    if (!gl.getProgramParameter(shader, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(shader) ?? "WebGL error")
    gl.useProgram(shader)
    const uniform = (name: string) => gl.getUniformLocation(shader, name)
    const v = gl.createBuffer()!
    cleanup.push(() => gl.deleteBuffer(v))
    const order = indices.slice(6, opaqueCount)
    order.push(...indices.slice(0, 6), ...indices.slice(opaqueCount))
    gl.bindBuffer(gl.ARRAY_BUFFER, v)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, i == 2 ? 2 : 3, gl.FLOAT, false, 32, i * 12)
    }
    const indexBuffer = gl.createBuffer()
    cleanup.push(() => gl.deleteBuffer(indexBuffer))
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint32Array(order),
      gl.STATIC_DRAW
    )
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    const height = gl.createTexture()
    cleanup.push(() => gl.deleteTexture(height))
    const dim = 1024
    gl.bindTexture(gl.TEXTURE_2D, height)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      dim,
      dim,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      null
    )
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    const framebuffer = gl.createFramebuffer()
    cleanup.push(() => gl.deleteFramebuffer(framebuffer))
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      height,
      0
    )
    const depthBuffer = gl.createRenderbuffer()
    cleanup.push(() => gl.deleteRenderbuffer(depthBuffer))
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, dim, dim)
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      depthBuffer
    )
    gl.viewport(0, 0, dim, dim)
    gl.uniform1i(uniform("bake"), 1)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.drawElements(gl.TRIANGLES, opaqueCount, gl.UNSIGNED_INT, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, height)
    gl.uniform1i(uniform("bake"), 0)
    const draw = (
      { angle, tilt, scale, x, y, metric, selected, focus }: Camera,
      w: number,
      h: number,
      moving = false
    ) => {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uniform("spin"), cos(angle), sin(angle))
      gl.uniform2f(uniform("tilt"), cos(tilt), sin(tilt))
      gl.uniform2f(uniform("scale"), (2 * scale) / w, (-2 * scale) / h)
      gl.uniform2f(uniform("offset"), (2 * x) / w - 1, 1 - (2 * y) / h)
      gl.uniform1i(uniform("moving"), +moving)
      gl.uniform1f(uniform("metric"), metric)
      gl.uniform1i(uniform("chosen"), selected)
      gl.uniform1f(uniform("focus"), focus)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.drawElements(gl.TRIANGLES, opaqueCount, gl.UNSIGNED_INT, 0)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      gl.depthMask(false)
      gl.drawElements(
        gl.TRIANGLES,
        indices.length - opaqueCount,
        gl.UNSIGNED_INT,
        opaqueCount * 4
      )
      gl.depthMask(true)
      gl.disable(gl.BLEND)
    }
    return {
      draw,
      dispose,
      lights(values: number[][][]) {
        gl.uniform3fv(
          uniform("temperatures"),
          values.flatMap((v) => v[0])
        )
        gl.uniform3fv(
          uniform("humidities"),
          values.flatMap((v) => v[1])
        )
      },
    }
  } catch (error) {
    dispose()
    throw error
  }
}
