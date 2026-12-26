import numpy as np
from PIL import Image, ImageFilter
camp=Image.open('n_camp__cx_gpt-image-2.6.png').convert('RGB')
def night(src,mul,off,moonpos,stars,keepwarm):
    im=Image.open(src).convert('RGB'); a=np.asarray(im).astype(float)/255
    lum=(a@[.3,.59,.11])[...,None]
    b=(lum*.45+a*.55)*np.array(mul)+np.array(off)
    # тёплые огни (фонарь, окна, лампочки) остаются гореть
    r,g,bl=a[...,0],a[...,1],a[...,2]; m=np.zeros(r.shape)
    for x0,y0,x1,y1 in keepwarm:
        z=np.zeros(r.shape); z[y0:y1,x0:x1]=1; m=np.maximum(m,z*((r>.8)&(g>.55)&(bl<.62)))
    m=np.asarray(Image.fromarray((m*255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.2)))/255.
    glow=np.asarray(Image.fromarray((m*255).astype('uint8')).filter(ImageFilter.GaussianBlur(34)))/255.
    b=b*(1-m[...,None])+a*m[...,None]; b=b+glow[...,None]*np.array([.75,.42,.1])
    out=Image.fromarray((np.clip(b,0,1)*255).astype('uint8'))
    def paste(box,pos,size=None):
        c=camp.crop(box); ca=np.asarray(c).astype(float); w=np.clip((ca[...,0]-90)/90,0,1)
        al=Image.fromarray((w*255).astype('uint8'))
        if size: c=c.resize(size); al=al.resize(size)
        out.paste(c,pos,al)
    paste((720,20,930,225),moonpos)
    for i,p in enumerate(stars): paste([(75,118,125,170),(590,62,637,110),(825,302,874,350)][i%3],p)
    return out
night('src_glade.png',(.30,.40,.62),(.015,.025,.10),(690,120),[(70,150),(520,60),(120,470),(800,420)],[(820,740,941,900)]).save('n_glade.png')
night('src_snow.png',(.36,.42,.72),(.0,.01,.09),(60,120),[(480,70),(830,190),(420,520),(850,520)],[(590,640,760,780),(740,760,941,1200),(0,1080,140,1330)]).save('n_snow.png')
