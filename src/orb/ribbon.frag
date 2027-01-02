#version 300 es
precision highp float;
out vec4 fragColor;
uniform vec4 w;       // 待机、聆听、思考、说话的形态权重
uniform vec4 phase;   // 切换时保留各自的相位
uniform float beat;
uniform float theta;
uniform float size;
const vec3 white=vec3(255.);
float sat(float x){return clamp(x,0.,1.);}
float ramp(float a,float b,float x){return smoothstep(0.,1.,(x-a)/(b-a));}
float sq(float x){return x*x;}
float bell(float x){return exp(-x*x);}
vec3 tint(vec3 a,vec3 b,float t){return mix(a,b,sat(t));}

void main(){
 float i=phase.x,l=phase.y,q=phase.z,s=phase.w;
 float scale=dot(w,vec4(1.+.01*(1.-cos(i)),1.004+.015*sin(2.*l),1.,1.+.041*beat));
 float lens=.372*scale,px=1./(size*lens);
 vec2 P=(gl_FragCoord.xy/size-.5)*vec2(1.,-1.)/lens;
 float X=P.x,Y=P.y,r=length(P);
 float strength=dot(w,vec4(.98-.2*cos(i),1.18+.31*sin(2.*l-.5),1.1,.84+.88*beat));
 float u=sat((r-1.)/(.5/lens-1.));
 float h=pow(1.-u,3.)*(1.+1.25*u)*(.74+.26*strength);
 float hue=mix(X*.53+.5,.5+.5*(X*cos(q)+Y*sin(q)),w.z);
 h*=1.+.16*w.z*sin(2.*atan(Y,X)-2.*q);
 // 使用预乘透明度，浅色画布上还原原稿，深色画布上保留透底的柔光。
 float alpha=.09*h;
 vec4 halo=vec4(tint(vec3(125,180,255),vec3(180,140,255),hue)*(alpha/255.),alpha);
 if(r>=1.+px){fragColor=halo;return;}
 float z=sqrt(max(0.,1.-r*r));
 vec3 c=tint(vec3(178,197,248),vec3(210,188,251),(X+1.)*.87);
 c=tint(c,vec3(192,164,241),ramp(.42,1.18,X));
 c=tint(c,vec3(200,186,248),ramp(-.07,1.1,Y)*.8);
 c=tint(c,vec3(227,214,255),(.24+.34*z)*ramp(.82,-.46,Y));
 c=tint(c,vec3(247,250,255),.70*exp(-sq((X+.56)/.47)-sq((Y+.69)/.46)));
 c=tint(c,vec3(246,236,255),.48*exp(-sq((X-.46)/.29)-sq((Y-.47)/.35)));
 c=tint(c,vec3(157,150,225),.16*ramp(.79,1.,r)*ramp(-.4,.9,Y));
 c=c*w.x+tint(c,vec3(160,218,255),.47-.16*X)*w.y+tint(c,vec3(211,173,255),.34+.10*X)*w.z+tint(c,vec3(185,200,255),.26)*w.w;

 // 整体方向与径向扭转分开，离开思考时先放松扭转，再把波形带回水平方向。
 float rot=theta+w.z*(1.64*(.58-r*r)+.22*cos(q+3.*r));
 float x=X*cos(rot)+Y*sin(rot), y=-X*sin(rot)+Y*cos(rot);
 vec3 edges=vec3(0.);
 float glide=0.,shine=0.,glint=0.,focus=0.,voice=0.;
 if(w.x>0.){
   float a=x-.11*sin(i)-.026*sin(2.*i);
   edges+=w.x*vec3(
    -.16-.145*a+(.253+.062*sin(i))*cos(4.18*(a-.14))+.068*sin(i+.9*x),
    .348+.156*cos(3.95*(a-.33))-.096*a-.44*ramp(.48,1.2,a)+.079*sin(i-1.6*x),
    .22-.24*a-.30*ramp(.06,.55,a)+.045*sin(3.82*a+1.33)+.048*sin(i-2.*x));
   glide+=w.x*.54*sin(i);shine+=w.x*(.32+.32*cos(i-3.*x));
 }
 if(w.y>0.){
   float a=sqrt(x*x+.013),v=2.*l+5.9*a;
   edges+=w.y*vec3(
    -.34+(.46+.12*(.5+.5*cos(2.*l+.55)))*bell(a/.43)-.165*cos(v-.64)-.06*a+.043*sin(l+2.*x),
    .21+.18*bell(a/.32)+.102*cos(v+.3)+.055*sin(l+4.*x),
    .035+.31*bell(a/.49)-.09*cos(v+1.1)+.023*sin(l+x));
   glide+=w.y*.08*sin(l);shine+=w.y*(.5+.5*cos(v));
   focus=w.y*pow(max(.5+.5*cos(v+.15),0.),3.);
 }
 if(w.z>0.){
   edges+=w.z*vec3(-.12+.21*sin(4.38*x+.32*sin(q))-.14*x+.042*cos(2.*q),
    .205+.16*sin(4.16*x-.53+.4*cos(q))-.14*x,-.045+.233*sin(4.45*x+1.14)-.09*x);
   glide+=w.z*.43*sin(2.*q);shine+=w.z*(.5+.5*sin(5.*x+2.*q));
   glint=w.z*bell((x-.63*sin(2.*q))/.32);
 }
 if(w.w>0.){
   float a=sqrt(x*x+.02),v=6.9*a-4.*s;
   float wave=(.13+.26*beat)*(.97-.28*a)*sin(7.1*x-2.*s+.53*sin(v))+.088*cos(v);
   edges+=w.w*vec3(-.193-.12*beat+wave-.058*x,.198+.13*beat+.72*wave+.092*sin(v+.49)-.082*x,
    .018-.74*wave+.079*cos(4.5*x+3.*s));
   glide+=w.w*.42*sin(3.*s);shine+=w.w*(.38+.55*beat);
   voice=w.w*beat*sq(.5+.5*cos(v));
 }
 // 先得到唯一一组三维曲面参数，再计算柔边、透光和高光。全程只绘制一条主丝带。
 vec3 left=mat4x3(vec3(126,168,253),vec3(56,157,250),vec3(119,127,253),vec3(83,139,253))*w;
 vec3 mid=mat4x3(vec3(147,124,248),vec3(66,142,248),vec3(142,94,243),vec3(119,106,251))*w;
 vec3 right=mat4x3(vec3(144,95,238),vec3(119,120,251),vec3(150,96,232),vec3(158,86,242))*w;
 float d=y-edges.x,e=edges.y-y,k=y-edges.z;
 float depth=ramp(0.,.62,z);
 float softness=.018+.05*(1.-depth)+.013*(1.-cos(3.*x));
 float top=ramp(-softness,softness,d),bottom=ramp(-.038,.038,e);
 float v=sat(d/max(.13,edges.y-edges.x)),fall=ramp(.08,.82,r);
 vec3 ink=mix(mix(left,mid,ramp(-1.,-.02,x)),right,ramp(.02,.72,x));
 float fade=(.46+.54*depth)*mix(1.,.14+.86*ramp(1.,.68,r),w.z);
 float fold=ramp(-.018,.018,k);
 float back=bell((k+.06)/.245)*(.25+.23*shine)*(1.-.5*fall);
 c=tint(c,mid,back*(1.-top*.78)*fade);
 float body=(.37+.51*bell((v-.30)/.44))*(.45+.55*bottom)*(.95-.32*fold);
 body=body*(.92+.12*dot(w,sin(phase-3.*x)))+.085*(w.y+w.w);
 c=tint(c,ink,body*top*fade);
 c=tint(c,ink,.29*bell((k-.085)/.18)*fold*fade);
 c=tint(c,white,fade*(.24+.39*shine)*bell((k+.042)/.119)*(1.-fold)*top);
 c=tint(c,white,fade*(.13+.30*ramp(-.53,.56,x))*bell((e-.055)/.174)*bottom);
 c=tint(c,white,.09*bell((e-.016)/.024)*bottom*fade);
 float rim=bell(d/(.009+.007*w.z+.51*px));
 float catchlight=.19+.59*bell((x-glide-.15)/.44)+.32*shine;
 c=tint(c,white,fade*catchlight*(.61*rim+.24*bell(d/.050)));
 c=tint(c,white,fade*.10*bell(k/.016));
 c=tint(c,vec3(244,244,255),(.13+.16*shine)*bell((x+.42)/.54)*bell((y+.60)/.38));
 c=tint(c,vec3(242,239,255),.24*bell((x-.38)/.47)*bell((y-.59)/.34));
 c=tint(c,vec3(153,144,219),.17*ramp(.67,1.,r)*ramp(.08,.88,Y));
 c=tint(c,vec3(231,253,255),.58*focus*bell((d-.084)/.155)*fade);
 c=tint(c,white,w.y*.53*bell(x/.23)*bell((y-.11)/.34)*(.61+.39*cos(2.*l+.56)));
 c=tint(c,vec3(254,231,255),fade*.38*glint*bell(d/.12));
 c=tint(c,white,.54*voice*bell((e-.06)/.144)*fade);
 fragColor=mix(halo,vec4(c/255.,1.),ramp(1.+.54*px,1.-.54*px,r));
}
