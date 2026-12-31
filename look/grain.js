// The violet field behind the phone. Colour runs in liquid bands, and the grain lives where one colour turns into
// another, like sand, because it nudges the point where the colour is looked up instead of lying on top.
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector4 } from 'three';
import { calm } from './motion.js';
import { colors, rgb } from './theme.js';

const vec = (hex) => `vec3(${rgb(hex).map((v) => v.toFixed(4)).join(',')})`;

const vertex = 'void main(){gl_Position=vec4(position.xy,0.,1.);}';
const fragment = `
precision highp float;
uniform vec4 box; uniform vec2 size; uniform float time, dot_, edge, power;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){
  vec2 at=gl_FragCoord.xy-box.xy;
  vec2 cell=floor(at/dot_);
  float a=hash(cell), b=hash(cell+71.7);
  float grain=abs(fract(a+time*(.08+.10*b))*2.-1.)-.5;
  vec2 p=(at-.5*size)/min(max(size.x,size.y),size.y*1.9)*vec2(1.7,1.9);
  float t=time*.16;
  vec2 q=p;
  q+=.42*sin(q.yx*vec2(1.7,1.3)+vec2(t*1.1,-t*.8)+vec2(.4,2.1));
  q+=.30*sin(q.yx*vec2(2.3,2.9)+vec2(-t*.9,t*1.2)+vec2(4.2,.7));
  q+=.17*sin(q.yx*vec2(4.1,3.7)+vec2(t*1.5,t*.7)+vec2(1.3,5.2));
  float hue=.72*sin(q.x*1.5+q.y*2.2+t*.6)+.42*sin(q.y*4.6-q.x*1.3+t*1.1+1.7);
  float warm=.82*sin(q.x*1.15-q.y*2.7-t*1.3+.9)+.34*sin(q.y*1.7+q.x*2.1+t)+.14*sin(q.x*4.2+t*.8);
  float deep=sin(q.y*2.3-q.x*.8+t*.5+2.4);
  float loose=.5+.5*sin(p.x*2.1-p.y*1.4+t*.7);
  hue+=grain*(.10+.12*loose);
  warm+=grain*(.13+.24*loose);
  vec3 indigo=${vec(colors.indigo)}, violet=${vec(colors.violet)}, rose=${vec(colors.rose)}, apricot=${vec(colors.apricot)}, white=vec3(1.);
  vec3 base=mix(mix(indigo,violet,.58),white,.09), orchid=mix(mix(violet,rose,.30),white,.10);
  vec3 c=mix(base,mix(violet,white,.09),smoothstep(-.9,.2,hue));
  c=mix(c,mix(mix(indigo,violet,.36),white,.05),smoothstep(.2,1.,deep)*.55);
  c=mix(c,orchid,smoothstep(.12,.95,hue)*.92);
  c=mix(c,mix(mix(violet,rose,.62),white,.10),smoothstep(.50,1.02,warm)*.80);
  float core=smoothstep(.80,1.26,warm);
  c=mix(c,mix(mix(apricot,rose,.34),mix(apricot,white,.26),core),smoothstep(.0,.85,core)*(.62+.28*loose));
  c+=grain*.035;
  if(edge>0.){
    float away=min(at.y,size.y-at.y)/edge;
    c*=smoothstep(.0,1.,away+grain*.55*(1.-clamp(away,0.,1.)));
  }
  gl_FragColor=vec4(c*power,1.);
}`;

// el is the element to fill. edge: how many pixels the field takes to dissolve into black at the top and bottom.
export function mountGrain(stage, el, { edge = 0, speed = 1, start = 40, power = 1 } = {}) {
  if (!stage) { el.classList.add('bk-grain-still'); return { remove() { el.classList.remove('bk-grain-still'); } }; }
  const uniforms = {
    box: { value: new Vector4() }, size: { value: new Vector2() }, time: { value: start },
    dot_: { value: 1 }, edge: { value: 0 }, power: { value: power },
  };
  const scene = new Scene(), camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: fragment, depthTest: false, depthWrite: false });
  const plane = new Mesh(new PlaneGeometry(2, 2), material);
  plane.frustumCulled = false;
  scene.add(plane);
  const off = stage.add({
    el,
    state: () => uniforms.power.value,
    warm: (make) => make(scene, camera),
    draw(renderer, box, t) {
      const sharp = renderer.getPixelRatio(), tall = renderer.domElement.height;
      uniforms.box.value.set(box.x * sharp, tall - (box.y + box.height) * sharp, 0, 0);
      uniforms.size.value.set(box.width * sharp, box.height * sharp);
      uniforms.time.value = start + (calm ? 0 : t * speed);
      uniforms.dot_.value = Math.max(1, Math.round(sharp * 0.6));
      uniforms.edge.value = edge * sharp;
      renderer.render(scene, camera);
    },
  });
  return {
    power(v) { uniforms.power.value = v; },
    remove() { off(); plane.geometry.dispose(); material.dispose(); },
  };
}
