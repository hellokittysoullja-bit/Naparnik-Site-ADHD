import subprocess,json,base64,sys,time,urllib.request
k=sys.argv[1]
P=("Redraw this exact scene as a WIDE horizontal 16:9 desktop wallpaper. Keep the same naive wax-crayon and gouache style, same palette, same furniture and props, same paper grain. "
"Zoom out: extend the scenery naturally to the left and right with a few more simple elements of the same kind. The single empty seat stays exactly in the horizontal centre, seen from the front, "
"about 24% of the picture wide, its empty seat surface at 63% of the picture height. The top 38% in the middle is calm and plain, the bottom 24% is plain ground without objects. No animals, no people, no text, no frame.")
t=time.time()
r=subprocess.run(["curl","-s","-m","200","https://anymodel.org/v1/images/edits","-H","Authorization: Bearer x","-F","model=cx/gpt-image-2.6","-F","size=1536x1024","-F",f"image=@{k}__cx_gpt-image-2.6.png","--form-string","prompt="+P],capture_output=True,text=True).stdout
try:
    x=json.loads(r)["data"][0]; raw=base64.b64decode(x["b64_json"]) if x.get("b64_json") else urllib.request.urlopen(x["url"]).read()
    open(f"w_{k}.png","wb").write(raw); print(k,"ok",round(time.time()-t))
except Exception as e: print(k,repr(e),r[:300])
