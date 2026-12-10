// Geometría del almacén de Huachipa: la misma para el servidor (rutas, tiempos de recorrido) y para el 3D (dibujo).
// Un solo origen de verdad: si cambia la distribución, cambian a la vez el recorrido de los montacargas y lo que se ve.
export const NIVEL=1.85;
export const PREFIJO={'ALM-HUA':'H','ALM-FRIO':'F','ALM-AQP':'A'};

// Distribución física (metros; x al este, z al sur). Arequipa queda archivada: ya no opera.
export function distribucion(id){
  const g={
    'ALM-HUA':{nombre:'Huachipa',ancho:50,fondo:40,filas:['A','B','C','D'],bahias:12,paso:2.9,x0:7,z:{A:5,B:6.5,C:10.2,D:11.7},pasillos:[3.2,8.35,13.55],niveles:3,
      zonas:{RECEPCION:{x:2,z:16,w:14,d:8},INSP:{x:18,z:16,w:16,d:8},RET:{x:18,z:25,w:16,d:6.5},RECH:{x:18,z:32,w:16,d:4},
        PICKING:{x:2,z:25,w:14,d:5.5},PACKING:{x:2,z:31,w:8,d:6},DESPACHO:{x:36,z:16,w:12,d:12}}},
    'ALM-FRIO':{nombre:'Cámara fría',ancho:32,fondo:26,filas:['A','B'],bahias:8,paso:2.6,x0:5,z:{A:5,B:6.5},pasillos:[3.2,8.35],niveles:3,
      zonas:{RECEPCION:{x:2,z:12,w:9,d:8},INSP:{x:12,z:12,w:10,d:6},RET:{x:12,z:19,w:10,d:3.5},RECH:{x:12,z:22.7,w:10,d:2.3},DESPACHO:{x:24,z:12,w:6.5,d:10}}},
    'ALM-AQP':{nombre:'Arequipa',ancho:26,fondo:22,filas:['A'],bahias:6,paso:2.9,x0:5,z:{A:5},pasillos:[3],niveles:3,
      zonas:{RECEPCION:{x:2,z:12,w:8,d:8},INSP:{x:11,z:11.5,w:8,d:3.6},RET:{x:11,z:15.5,w:8,d:2},RECH:{x:11,z:17.8,w:8,d:2},DESPACHO:{x:20,z:12,w:5,d:8}}}
  }[id];
  return {id,prefijo:PREFIJO[id],...g};
}

const ZONA_DE={'Q-INSP':'INSP','Q-RET':'RET','Q-RECH':'RECH',REC:'RECEPCION',DSP:'DESPACHO'};
const PASO_X=1.35,PASO_Z=1.2;

// Posiciones de una zona de piso: cuadrícula de lugares para paletas.
export function lugaresZona(d,zona){
  const r=d.zonas[zona];if(!r)return 0;
  return Math.max(1,Math.floor((r.w-0.8)/PASO_X))*Math.max(1,Math.floor((r.d-0.8)/PASO_Z));
}
export const capacidadZona=lugaresZona;

export function geometria(d){
  const aislePos=z=>d.pasillos.reduce((a,b)=>Math.abs(b-z)<Math.abs(a-z)?b:a);
  const xc=d.x0-2.6,fondoRack=Math.max(...d.pasillos)+1.7;
  const nivelY=n=>0.2+(n-1)*NIVEL;
  const enZona=(zona,i)=>{
    const r=d.zonas[zona],cols=Math.max(1,Math.floor((r.w-0.8)/PASO_X));
    return {x:r.x+0.8+(i%cols)*PASO_X,y:0,z:r.z+0.8+Math.floor(i/cols)*PASO_Z};
  };
  function pos(ub){
    if(!ub)return null;
    let m=/^[HFA]-([A-D])(\d{2})-(\d)$/.exec(ub);
    if(m){const z=d.z[m[1]],az=aislePos(z);return {x:d.x0+(Number(m[2])-0.5)*d.paso,y:nivelY(Number(m[3])),z,az,dir:Math.sign(z-az)||1,rack:true};}
    m=/^(Q-INSP|Q-RET|Q-RECH|REC|DSP)-(\d+)$/.exec(ub);
    if(m&&d.zonas[ZONA_DE[m[1]]])return enZona(ZONA_DE[m[1]],Number(m[2])-1);
    m=/-P(\d+)$/.exec(ub);
    if(m){const i=Number(m[1])-1;return {x:2.8+(i%30)*1.4,y:0,z:fondoRack+0.6+Math.floor(i/30)*1.3};}
    const z=d.zonas[ub==='RECEPCIÓN'?'RECEPCION':ub==='DESPACHO'?'DESPACHO':ub==='PICKING'?'PICKING':ub==='PACKING'?'PACKING':null];
    if(z)return {x:z.x+z.w/2,y:0,z:z.z+z.d/2};
    return null;
  }

  // ---------- Recorrido: A* sobre una cuadrícula donde los racks son obstáculos y los pasillos son libres ----------
  const C=0.6,NX=Math.ceil(d.ancho/C),NZ=Math.ceil(d.fondo/C);
  const bloqueada=new Uint8Array(NX*NZ);
  const idx=(i,j)=>j*NX+i;
  for(const f of d.filas){
    const x1=d.x0-0.1,x2=d.x0+d.bahias*d.paso+0.1,z1=d.z[f]-0.62,z2=d.z[f]+0.62;
    for(let j=Math.floor(z1/C);j<=Math.floor(z2/C);j++)for(let i=Math.floor(x1/C);i<=Math.floor(x2/C);i++)if(i>=0&&j>=0&&i<NX&&j<NZ)bloqueada[idx(i,j)]=1;
  }
  const celda=p=>[Math.min(NX-1,Math.max(0,Math.floor(p.x/C))),Math.min(NZ-1,Math.max(0,Math.floor(p.z/C)))];
  function libreCerca(i,j){
    if(!bloqueada[idx(i,j)])return [i,j];
    for(let r=1;r<8;r++)for(let dj=-r;dj<=r;dj++)for(let di=-r;di<=r;di++){const a=i+di,b=j+dj;if(a>=0&&b>=0&&a<NX&&b<NZ&&!bloqueada[idx(a,b)])return [a,b];}
    return [i,j];
  }
  const DIRS=[[1,0],[-1,0],[0,1],[0,-1]];
  const cache=new Map();
  function ruta(a,b){
    const A=a.az!==undefined&&a.rack?{x:a.x,z:a.az}:a,B=b.az!==undefined&&b.rack?{x:b.x,z:b.az}:b;
    const clave=`${A.x.toFixed(1)},${A.z.toFixed(1)}>${B.x.toFixed(1)},${B.z.toFixed(1)}`;
    if(cache.has(clave))return cache.get(clave);
    const [si,sj]=libreCerca(...celda(A)),[gi,gj]=libreCerca(...celda(B));
    const N=NX*NZ,g=new Float32Array(N*4).fill(Infinity),padre=new Int32Array(N*4).fill(-1);
    const h=(i,j)=>Math.abs(i-gi)+Math.abs(j-gj);
    // Cola de prioridad mínima simple (montículo binario).
    const heap=[];const push=(f,s)=>{heap.push([f,s]);let k=heap.length-1;while(k>0){const p=(k-1)>>1;if(heap[p][0]<=heap[k][0])break;[heap[p],heap[k]]=[heap[k],heap[p]];k=p;}};
    const pop=()=>{const t=heap[0],u=heap.pop();if(heap.length){heap[0]=u;let k=0;for(;;){let l=2*k+1,r=l+1,m=k;if(l<heap.length&&heap[l][0]<heap[m][0])m=l;if(r<heap.length&&heap[r][0]<heap[m][0])m=r;if(m===k)break;[heap[m],heap[k]]=[heap[k],heap[m]];k=m;}}return t;};
    for(let k=0;k<4;k++){g[idx(si,sj)*4+k]=0;push(h(si,sj),idx(si,sj)*4+k);}
    let fin=-1;
    while(heap.length){
      const [,e]=pop(),c=e>>2,dir=e&3,i=c%NX,j=(c/NX)|0;
      if(i===gi&&j===gj){fin=e;break;}
      for(let k=0;k<4;k++){
        const ni=i+DIRS[k][0],nj=j+DIRS[k][1];
        if(ni<0||nj<0||ni>=NX||nj>=NZ||bloqueada[idx(ni,nj)])continue;
        const costo=g[e]+1+(k!==dir&&g[e]>0?0.6:0),ne=idx(ni,nj)*4+k;
        if(costo<g[ne]){g[ne]=costo;padre[ne]=e;push(costo+h(ni,nj),ne);}
      }
    }
    let pts=[[A.x,A.z]];
    if(fin>=0){
      const cam=[];for(let e=fin;e>=0;e=padre[e]){const c=e>>2;cam.push([(c%NX+0.5)*C,((c/NX|0)+0.5)*C]);}
      cam.reverse();cam[0]=[A.x,A.z];cam[cam.length-1]=[B.x,B.z];
      const cortes=[];
      for(let k=0;k<cam.length;k++){
        if(k===0||k===cam.length-1){cortes.push(cam[k]);continue;}
        const a1=cam[k-1],b1=cam[k],c1=cam[k+1],cr=(b1[0]-a1[0])*(c1[1]-b1[1])-(b1[1]-a1[1])*(c1[0]-b1[0]);
        if(Math.abs(cr)>1e-3)cortes.push([Math.round(b1[0]*100)/100,Math.round(b1[1]*100)/100]);
      }
      pts=cortes.slice(0,-1);
    }
    pts.push([B.x,B.z]);
    const limpio=pts.filter((p,k)=>!k||Math.hypot(p[0]-pts[k-1][0],p[1]-pts[k-1][1])>0.01);
    cache.set(clave,limpio);return limpio;
  }
  const largo=pts=>pts.reduce((t,p,k)=>k?t+Math.hypot(p[0]-pts[k-1][0],p[1]-pts[k-1][1]):0,0);
  // Punto desde el que se atiende una posición: el pasillo (rack) o el frente de la paleta (piso).
  const aproximacion=u=>u.rack?{x:u.x,z:u.az}:{x:u.x,z:u.z};
  return {pos,ruta,nivelY,xc,fondoRack,largo,aproximacion,lugares:z=>lugaresZona(d,z)};
}
