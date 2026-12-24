"""Colours for a mesh, straight from the drone photos: where every photo was taken, which one sees a spot best, and what the others say about it."""
import re,os,numpy as np,numba as nb
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
F,CX,CY=2798.9,2016.,1512.
def poses(log,photos):
    names=sorted(os.listdir(photos)); s=open(log,errors='ignore').read(); i=s.index('done poses'); s=s[i:s.index('\n',i)]; n=r'(-?[\d.]+(?:e-?\d+)?)'; three=', '.join([n]*3); o=[]
    for k,*v in re.findall(rf'(\d+): RealityFoundation\.PhotogrammetrySession\.Pose\(translation: SIMD3<Float>\({three}\), rotation: simd_quatf\(real: {n}, imag: SIMD3<Float>\({three}\)\)',s):
        v=list(map(float,v)); w,x,y,z=v[3:]; R=np.array([[1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y)],[2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x)],[2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)]]); o.append((names[int(k)],np.array(v[:3]),R))
    return o
LENS=[0.,0.]
def project(X,c,R):
    Y=(X-c)@R; z=-Y[...,2]; q=np.where(z>.5,z,1); a,b=Y[...,0]/q,Y[...,1]/q; r=np.minimum(a*a+b*b,1.2); m=1+LENS[0]*r+LENS[1]*r*r; return CX+F*a*m,CY-F*b*m,np.where(z>.5,z,-1)
@nb.njit(cache=True)
def zbuf(u,v,z,T,W,H):
    Z=np.full((H,W),1e9)
    for t in range(len(T)):
        a,b,c=T[t]
        if z[a]<0 or z[b]<0 or z[c]<0: continue
        x0,y0,x1,y1,x2,y2=u[a],v[a],u[b],v[b],u[c],v[c]; d=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
        if abs(d)<1e-9: continue
        for y in range(max(0,int(min(y0,y1,y2))),min(H-1,int(max(y0,y1,y2))+1)+1):
            for x in range(max(0,int(min(x0,x1,x2))),min(W-1,int(max(x0,x1,x2))+1)+1):
                p,q=x+.5,y+.5; w1=((p-x0)*(y2-y0)-(x2-x0)*(q-y0))/d; w2=((x1-x0)*(q-y0)-(p-x0)*(y1-y0))/d
                if w1>-.01 and w2>-.01 and w1+w2<1.01:
                    k=1/((1-w1-w2)/z[a]+w1/z[b]+w2/z[c])
                    if k<Z[y,x]: Z[y,x]=k
    return Z
@nb.njit(cache=True)
def texels(UV,T,N,grow):
    tri=np.full((N,N),-1,np.int32); far=np.full((N,N),1e9,np.float32); B=np.zeros((N,N,2),np.float32)
    for t in range(len(T)):
        a,b,c=T[t]; x0,y0,x1,y1,x2,y2=UV[a,0]*N,UV[a,1]*N,UV[b,0]*N,UV[b,1]*N,UV[c,0]*N,UV[c,1]*N; d=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
        if abs(d)<1e-9: continue
        for y in range(max(0,int(min(y0,y1,y2)-grow)),min(N-1,int(max(y0,y1,y2)+grow))+1):
            for x in range(max(0,int(min(x0,x1,x2)-grow)),min(N-1,int(max(x0,x1,x2)+grow))+1):
                p,q=x+.5,y+.5; w1=((p-x0)*(y2-y0)-(x2-x0)*(q-y0))/d; w2=((x1-x0)*(q-y0)-(p-x0)*(y1-y0))/d; out=max(-w1,-w2,w1+w2-1,0.)
                if out>0:                                    # a few texels of margin, taken from the nearest triangle
                    e=min(1.,max(0.,w1)),min(1.,max(0.,w2)); s=max(1.,e[0]+e[1]); r1,r2=e[0]/s,e[1]/s; dx=x0+(x1-x0)*r1+(x2-x0)*r2-p; dy=y0+(y1-y0)*r1+(y2-y0)*r2-q; dd=dx*dx+dy*dy+.001
                    if dd>grow*grow: continue
                    w1,w2=r1,r2
                else: dd=0.
                if dd<far[y,x]: far[y,x]=dd; tri[y,x]=t; B[y,x,0]=w1; B[y,x,1]=w2
    return tri,B
def load(p): return np.asarray(Image.open(p).convert('RGB'))
@nb.njit(cache=True,nogil=True)
def bilinear(I,u,v):
    o=np.zeros((len(u),3),np.float32); H,W=I.shape[:2]
    for i in range(len(u)):
        x,y=u[i]-.5,v[i]-.5; a,b=int(x),int(y); a=min(max(a,0),W-2); b=min(max(b,0),H-2); f,g=x-a,y-b
        for c in range(3): o[i,c]=(I[b,a,c]*(1-f)+I[b,a+1,c]*f)*(1-g)+(I[b+1,a,c]*(1-f)+I[b+1,a+1,c]*f)*g
    return o
def ready(P,T,cams,folder,X,n,log=print):
    """photos, their depth pictures and one brightness per photo and colour, so that they agree with each other"""
    T=T.astype(np.int64); Zs=[]
    for name,c,R in cams: u,v,z=project(P,c,R); Zs.append(zbuf(u/4,v/4,z,T,1008,756))
    with ThreadPoolExecutor(6) as ex: ims=list(ex.map(lambda q:load(folder+'/'+q[0]),cams)); los=list(ex.map(lambda im:np.stack([gaussian_filter(im[::4,::4,q].astype('f4'),4) for q in range(3)],-1),ims))
    k=np.random.default_rng(0).choice(len(X),30000,replace=False); seen=np.full((len(cams),len(k),3),np.nan)
    for j,q in enumerate(cams):
        u,v,d=sight(q,Zs[j],X[k],n[k]); g=d>.15
        if g.any(): seen[j,g]=np.log(np.maximum(bilinear(los[j],u[g]/4+.4,v[g]/4+.4),4)/255)
    seen=seen[:,(~np.isnan(seen[...,0])).sum(0)>2]; gain=np.zeros((len(cams),3))
    for _ in range(30): m=np.nanmedian(seen+gain[:,None],0); gain=np.nan_to_num(np.nanmedian(m-seen,1)); gain-=gain.mean(0)
    log('brightness of the photos',np.exp(gain).round(2).min(0),np.exp(gain).round(2).max(0)); return cams,Zs,ims,los,np.exp(gain).astype('f4')
def sight(q,Z,X,n):                                    # where a photo sees these points, and how well (0: not at all)
    u,v,z=project(X,q[1],q[2]); d=np.zeros(len(X),'f4'); i=np.flatnonzero((z>0)&(u>8)&(u<4024)&(v>8)&(v<3016)); i=i[z[i]<Z[(v[i]/4).astype(int),(u[i]/4).astype(int)]*1.004+.12]
    V=q[1]-X[i]; r=np.linalg.norm(V,axis=1); d[i]=(np.clip((V*n[i]).sum(1)/r,0,1)+.03)*(60/r)**1.5*np.clip(np.minimum(np.minimum(u[i],4032-u[i])/500,np.minimum(v[i],3024-v[i])/400),.02,1); return u,v,d
def colours(kit,X,n,K=6,odd=26):
    """Broad colour: mean of the best photos. Detail: the best one. A photo that disagrees with the others does not count, so people who walked on are gone."""
    cams,Zs,ims,los,gain=kit; out=np.zeros((len(X),3),'f4')
    def part(a):
        x,m=X[a:a+400000],n[a:a+400000]; S=[sight(q,Z,x,m) for q,Z in zip(cams,Zs)]; D=np.stack([s[2] for s in S]); best=np.argsort(-D,0)[:K]; d=np.take_along_axis(D,best,0); L=np.full((K,len(x),3),np.nan,'f4')
        for r in range(K):
            for k in np.unique(best[r]): i=np.flatnonzero((best[r]==k)&(d[r]>0)); L[r,i]=bilinear(los[k],S[k][0][i]/4+.4,S[k][1][i]/4+.4)*gain[k]
        many=(d>0).sum(0); L0=np.where(np.isnan(L),0,L); mid=np.zeros((len(x),3),'f4')
        for c in range(3,K+1): i=many==c; mid[i]=np.median(L[:c,i],0)
        far=np.abs(L0-mid).max(-1); w=np.where((many>2)&(far>odd),d*1e-3,d)
        w3=w**3; tot=w3.sum(0); lo=(L0*w3[...,None]).sum(0)/np.maximum(tot,1e-20)[:,None]; one=w.argmax(0); k=np.take_along_axis(best,one[None],0)[0]; fine=np.zeros((len(x),3),'f4'); base=L0[one,np.arange(len(x))]
        for j in np.unique(k): i=np.flatnonzero((k==j)&(many>0)); fine[i]=bilinear(ims[j],S[j][0][i],S[j][1][i])*gain[j]-base[i]
        return a,lo+fine,many
    seen=np.zeros(len(X),int)
    with ThreadPoolExecutor(4) as ex:
        for a,c,m in ex.map(part,range(0,len(X),400000)): out[a:a+len(c)]=c; seen[a:a+len(m)]=m
    return out.clip(0,255),seen
def surface(P,UV,T,N,margin=4):
    """every pixel of the atlas: its place and direction on the mesh, and the triangle"""
    T=T.astype(np.int64); g=np.cross(P[T[:,1]]-P[T[:,0]],P[T[:,2]]-P[T[:,0]]); vn=np.zeros_like(P); [np.add.at(vn,T[:,k],g) for k in range(3)]; vn/=np.linalg.norm(vn,axis=1,keepdims=True)+1e-12
    tri,B=texels(UV.astype(np.float64),T,N,margin); at=np.flatnonzero(tri.ravel()>=0); t=T[tri.ravel()[at]]; b=B.reshape(-1,2)[at]; w=np.c_[1-b.sum(1),b][...,None].astype('f4'); X=(P[t]*w).sum(1); n=(vn[t]*w).sum(1); return at,X,n/(np.linalg.norm(n,axis=1,keepdims=True)+1e-9),tri.ravel()[at]

from scipy.ndimage import gaussian_filter; from scipy.optimize import minimize; from scipy.spatial.transform import Rotation
def refine(P,T,cams,folder,radius=60,n=14000,up=.8,rounds=2,log=print):
    """lens and small corrections of every camera, so that the photos agree on flat ground"""
    global F,CX,CY,LENS
    rng=np.random.default_rng(1); T=T.astype(np.int64); N=np.cross(P[T[:,1]]-P[T[:,0]],P[T[:,2]]-P[T[:,0]]); A=np.linalg.norm(N,axis=1)+1e-12; c=P[T].mean(1); ok=(np.hypot(c[:,0],c[:,2])<radius)&(N[:,1]/A>up); i=rng.choice(np.flatnonzero(ok),n,p=A[ok]/A[ok].sum()); w=rng.dirichlet([1,1,1],n)[...,None]; X=(P[T[i]]*w).sum(1)
    def prep(q): im=np.asarray(Image.open(folder+'/'+q[0]).convert('L').reduce(2),'f4'); lo=gaussian_filter(im,14); d=gaussian_filter(im,1.5)-lo; return d/np.sqrt(gaussian_filter(d*d,14)+9)
    with ThreadPoolExecutor(6) as ex: I=list(ex.map(prep,cams))
    V=[]
    for q in cams: u,v,z=project(P,q[1],q[2]); Z=zbuf(u/4,v/4,z,T,1008,756); u,v,z=project(X,q[1],q[2]); k=np.flatnonzero((z>0)&(u>20)&(u<4010)&(v>20)&(v<3000)); V.append(k[z[k]<Z[(v[k]/4).astype(int),(u[k]/4).astype(int)]*1.004+.12])
    def val(im,X,c,R): u,v,_=project(X,c,R); u=(u/2).clip(1,2013); v=(v/2).clip(1,1509); x,y=u.astype(int),v.astype(int); e,g=u-x,v-y; return (im[y,x]*(1-e)+im[y,x+1]*e)*(1-g)+(im[y+1,x]*(1-e)+im[y+1,x+1]*e)*g
    def total():
        s=np.zeros(n); s2=np.zeros(n); m=np.zeros(n)
        for q,im,k in zip(cams,I,V): a=val(im,X[k],q[1],q[2]); s[k]+=a; s2[k]+=a*a; m[k]+=1
        return s,m,-float(((s*s-s2)/np.maximum(m*(m-1),1))[m>3].mean())
    def lens(p):
        global F,CX,CY,LENS
        F,CX,CY=2798.9+p[0]*100,2016+p[3]*10,1512+p[4]*10; LENS=[p[1]*.01,p[2]*.01]; return total()[2]
    log('agreement before',-lens(np.zeros(5))); r=minimize(lens,[.26,1.8,.4,1.5,.75],method='Powell',options=dict(maxiter=4,xtol=.04,ftol=1e-4)); lens(r.x); log('lens',r.x.round(2),-r.fun)
    for _ in range(rounds):
        for j,(name,c,R) in enumerate(cams):
            k=V[j]
            if len(k)<150: continue
            s,m,_x=total() if j%8==0 else (s,m,0); mine=val(I[j],X[k],c,R); g=m[k]>2; k=k[g]
            if len(k)<150: continue
            ref=(s[k]-mine[g])/(m[k]-1); f=lambda p:-float((val(I[j],X[k],c+p[:3]*.1,Rotation.from_rotvec(p[3:]*.002).as_matrix()@R)*ref).mean())+.0005*float((p*p).sum())
            q=minimize(f,np.zeros(6),method='Powell',options=dict(maxiter=2,xtol=.05,ftol=1e-3)).x; cams[j]=(name,c+q[:3]*.1,Rotation.from_rotvec(q[3:]*.002).as_matrix()@R)
        log('agreement',-total()[2])
    return cams
