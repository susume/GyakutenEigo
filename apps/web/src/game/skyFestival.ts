import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ARENA_SCALE, DESERT_CITADEL_STAIR_FLIGHTS } from "@quizstrike/shared";

const ivory = "#fff1bd", gold = "#ffc03e", teal = "#0bc2bb", coral = "#ff4762", navy = "#233068";
const palette = [coral,gold,teal,"#ff8647","#b385ff"];

// Bake each rigid assembly to one vertex-coloured mesh. The whale's fins
// and tail have independent pivots, but the scenery adds no collision boxes.
function sculpture(detail = 10) {
  const pieces: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, color: string, x:number,y:number,z:number, rx=0,ry=0,rz=0) {
    g.rotateX(rx).rotateZ(rz).rotateY(ry).translate(x,y,z);
    const count = g.getAttribute("position").count;
    const c = new THREE.Color(color);
    const rgb = new Float32Array(count*3);
    for(let i=0;i<count;i++) c.toArray(rgb,i*3);
    g.setAttribute("color",new THREE.BufferAttribute(rgb,3));
    pieces.push(g);
  }
  const ball = (c:string,x:number,y:number,z:number,w:number,h:number,d:number,rx=0,ry=0,rz=0) =>
    add(new THREE.SphereGeometry(1,detail,Math.round(detail*.625)).scale(w,h,d),c,x,y,z,rx,ry,rz);
  const box = (c:string,x:number,y:number,z:number,w:number,h:number,d:number,ry=0,rz=0) =>
    add(new THREE.BoxGeometry(w,h,d),c,x,y,z,0,ry,rz);
  const drum = (c:string,x:number,y:number,z:number,r:number,h:number,top=r) =>
    add(new THREE.CylinderGeometry(top,r,h,12),c,x,y,z);
  function bake(name:string) {
    const mesh = new THREE.Mesh(mergeGeometries(pieces,false),new THREE.MeshStandardMaterial({
      vertexColors:true,roughness:.78,side:THREE.DoubleSide
    }));
    mesh.name=name;
    pieces.forEach(g=>g.dispose());
    pieces.length=0;
    return mesh;
  }
  return {add,ball,box,drum,bake};
}

function skyWhale() {
  const {ball,drum,bake}=sculpture(16);
  const blue="#3986f6", belly="#b5faff";
  ball(blue,0,0,-3,10,10,19);
  ball(belly,0,-4,-4,9.6,6.6,17.5);
  ball(blue,0,1,12,6.8,6.4,12,-.18);
  ball(blue,0,8,5,1.6,6,4,.55);
  for(const side of [-1,1]){
    ball(navy,side*7,1,-15.6,1.35,1.65,1.35);
    ball("#ffffff",side*7.9,1.62,-16.35,.49,.49,.49);
    ball("#ff92b7",side*8.35,-1.1,-13, .52,.65,1.7,0,-side*.28);
    for(let i=0;i<4;i++) ball(belly,side*(9.3-i*.33),3.1,-4+i*3,.42,.8-i*.1,.86-i*.1);
    ball(gold,side*3,11,-5,1,1,1);
    drum(gold,side*3,9.6,-5,1.65,3,.48);
  }
  drum(gold,0,9.2,-5,4.3,1.8);
  drum(gold,0,11,-5,2.1,5,.33);
  ball(coral,0,13.6,-5,.95,.95,.95);
  const whale=bake("Festival · Cloud king");
  const fins=[-1,1].map(side=>{
    ball(blue,side*6,0,2,8,1.4,3.6,0,-side*.36);
    ball(belly,side*6,-.7,2,7.6,.9,3.25,0,-side*.36);
    const fin=bake("Pectoral fin");
    fin.position.set(side*7,-2,-3);
    whale.add(fin);
    return fin;
  });
  ball(blue,0,1.4,3,3,3,8,-.28);
  for(const side of [-1,1]) ball(blue,side*5,3.3,10,7,1.7,3.6,0,-side*.48);
  const tail=bake("Tail flukes");
  tail.position.set(0,2,18);
  whale.add(tail);
  return {whale,fins,tail};
}

export function addSkyFestival(scene:THREE.Scene, night:boolean) {
  const {add,ball,box,drum,bake}=sculpture();
  const sky=new THREE.Mesh(new THREE.SphereGeometry(1,32,16),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,
    uniforms:{top:{value:new THREE.Color(night?"#251c67":"#2260de")},low:{value:new THREE.Color(night?"#e96695":"#ffddac")}},
    vertexShader:`varying vec3 dir;
      void main(){dir=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`,
    fragmentShader:`varying vec3 dir; uniform vec3 low,top;
      void main(){
        vec3 d=normalize(dir);
        vec3 c=mix(low,top,smoothstep(-.03,.51,d.y));
        float sun=max(0.,dot(d,normalize(vec3(.5,.35,-.86))));
        gl_FragColor=vec4(c+vec3(1.,.64,.26)*(pow(sun,48.)*.35+smoothstep(.996,.997,sun)*2.),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.name="Festival · Sky";
  sky.renderOrder=-100;
  sky.frustumCulled=false;
  scene.add(sky);

  // Layered cloud banks and a domed city beyond the arena boundary.
  for(let i=0;i<28;i++){
    const a=i*2*Math.PI/28, x=205*Math.sin(a),z=175*Math.cos(a);
    const h=27+12*Math.sin(7*a)+8*Math.cos(5*a);
    drum(i%2?"#e3856a":"#f2ac72",x,h/2,z,12,h);
    drum(ivory,x,h,z,13,2);
    ball(i%3===0?gold:teal,x,h+1,z,11,12,11);
    drum(gold,x,h+14,z,1,7,0);
    if(i%2===0) for(let j=-2;j<=2;j++){
      ball("#fff4ed",x+j*12,64+13*Math.sin(3*a)-Math.abs(j)*4,z,17,14-3*Math.abs(j),15);
    }
  }
  // Repeating motifs sit just above the stair surfaces.
  for(const f of DESERT_CITADEL_STAIR_FLIGHTS){
    const alongX=f.axis==="x";
    for(let i=0;i<f.steps;i++){
      const y=f.startY+(i+1)*(f.endY-f.startY)/f.steps;
      const travel=((i+.5)/f.steps-.5)*f.length*f.direction;
      const x=(f.x+(alongX?travel:0))*ARENA_SCALE, z=(f.z+(alongX?0:travel))*ARENA_SCALE;
      const width=f.width*ARENA_SCALE*.52, depth=f.length/f.steps*ARENA_SCALE;
      const height=(f.endY-f.startY)/f.steps;
      box(i%4===0?"#bd2150":"#ed4160",x,y-height/2+.035,z,width,height+.04,depth+.05,alongX?Math.PI/2:0);
      for(const side of [-1,1]){
        const shift=side*(width/2-.32);
        box(gold,x+(alongX?0:shift),y-height/2+.07,z+(alongX?shift:0),.36,height+.04,depth+.08,alongX?Math.PI/2:0);
      }
    }
  }
  for(const side of [-1,1]){
    const color=side===1?coral:"#248dff";
    // Decorate the faces of the existing assembly walls with geometric tiles.
    for(const center of [-80,-32,32,80]){
      const x=side*198*ARENA_SCALE, z=center*ARENA_SCALE;
      const width=(Math.abs(center)===80?32:20)*ARENA_SCALE;
      for(const face of [-1,1]){
        const px=x+face*2.57;
        box(color,px,6,z,.13,11.9,width-.1);
        for(const y of [1,10.8]) box(gold,px+face*.09,y,z,.08,.38,width);
        for(const dir of [-1,1]) box(ivory,px+face*.09,6,z+dir*(width/2-.65),.1,10,.25);
        for(let k=0;k<3;k++) box([ivory,navy,gold][k],px+face*(.14+k*.05),6,z,5.6-1.55*k,5.6-1.55*k,.08,Math.PI/2,Math.PI/4);
      }
      box(ivory,x,12.35,z,5.35,.64,width+.35);
    }
    for(const center of [-53,28,53]){
      const x=side*166*ARENA_SCALE, z=center*ARENA_SCALE;
      // Textile panels face both directions so the return journey reads too.
      for (const face of [-1,1]) {
        const px=x+face*2.6;
        box(color,px,4.5,z,.12,8.95,11.05);
        for (const y of [.6,8.4]) box(ivory,px+face*.07,y,z,.08,.28,11.1);
        for (let j=-2;j<=2;j++){
          for (const y of [1.4,7.6]) box(gold,px+face*.1,y,z+j*2,.73,.73,.08,Math.PI/2,Math.PI/4);
        }
        for (let j=0;j<3;j++) box([ivory,navy,gold][j],px+face*(.11+.06*j),4.5,z,3.7-j,3.7-j,.09,Math.PI/2,Math.PI/4);
      }
      box(gold,x,9.2,z,5.35,.44,11.4);
      box(teal,x,9.7,z,5.2,.64,11.2);
      for(const end of [-1,1]){
        drum(gold,x,10.9,z+end*4.8,.42,2);
        ball(ivory,x,12,z+end*4.8,.9,1.1,.9);
      }
    }
    // Palm crowns over the existing market walls, above the playable lane.
    for(const lane of [-1,1]) {
      const x=side*198*ARENA_SCALE, z=lane*80*ARENA_SCALE;
      drum("#8c4939",x,17,z,.94,10,.65);
      for(let j=0;j<8;j++){
        const a=j*Math.PI/4;
        const leaf=j%2?"#1bc6a2":"#088983";
        ball(leaf,x+Math.cos(a)*4,22+(j%2)*1.7,z-Math.sin(a)*4,5.3,.46,1.55,0,a,j%2?.21:-.22);
        ball(gold,x+Math.cos(a)*.98,21,z-Math.sin(a)*.98,.55,.8,.55);
      }
    }
    // Suspended lanterns and triangular festival pennants over the main lanes.
    for(const lane of [-1,1]){
      const x=side*99, z=lane*40;
      const points=[];
      for(let j=0;j<=24;j++){
        const u=j/24, y=25-8*Math.sin(Math.PI*u), pz=z+(u-.5)*80;
        points.push(new THREE.Vector3(x,y,pz));
        if(j%4===0){
          drum(navy,x,y-1,pz,.13,2);
          ball(j%8?coral:gold,x,y-3,pz,1.18,1.55,1.18);
          drum(gold,x,y-3,pz,1.22,.25);
          drum(navy,x,y-4.48,pz,.55,.32);
          drum(coral,x,y-5.2,pz,.2,1.2);
        }else{
          const g=new THREE.ConeGeometry(1.6,3.45,3).scale(.09,1,1);
          add(g,palette[j%5],x,y-1.72,pz,Math.PI);
        }
      }
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),36,.09,5,false),navy,0,0,0);
    }
  }
  // Hanging ornaments lead to the six market stalls under the north rampart.
  for(let i=0;i<6;i++) {
    const x=(i-2.5)*56*ARENA_SCALE;
    for(let j=-3;j<=3;j++) {
      box(j%2===0 ? palette[i%5] : ivory,x+j*3,12.6,-72.8,3,.54,5);
      box(j%2===0 ? palette[i%5] : ivory,x+j*3,11.7,-70.5,3,1.9,.32);
      ball(j%2===0 ? palette[i%5] : ivory,x+j*3,10.9,-70.5,1.5,.94,.2);
    }
  }
  scene.add(bake("Festival · Citadel"));
  const {whale,fins,tail}=skyWhale();
  scene.add(whale);
  return (time:number)=>{
    // Follow the tangent of an elliptical circuit; bank into the turn.
    const phase=time*.067-.77;
    const heading=Math.atan2(34*Math.sin(phase),54*Math.cos(phase));
    whale.position.set(34*Math.cos(phase),43+3*Math.sin(time*.54),-54*Math.sin(phase));
    whale.rotation.set(.045*Math.sin(time*.54),heading,.1+.06*Math.cos(time*.48),"YXZ");
    fins[0].rotation.z=.38*Math.sin(time*1.35);
    fins[1].rotation.z=-fins[0].rotation.z;
    tail.rotation.x=.32*Math.sin(time*1.35-.7);
  };
}
