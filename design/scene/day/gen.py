import json,urllib.request,base64,sys,time
STYLE=("Naive hand-drawn picture made with chunky wax crayons and gouache by an indie illustrator: wonky uneven shapes, fuzzy scribbled edges, loose visible zigzag strokes "
"inside big flat colour areas, dark crayon contour that does not close perfectly, black-flecked paper grain, quirky furniture proportions, charming and a bit clumsy, NOT realistic, NOT glossy, NOT 3D, no fine detail. "
"Bold confident daytime palette of 5-6 colours. Vertical phone wallpaper, full bleed. "
"COMPOSITION IS STRICT: the top 38% is one calm almost plain area of a single mid-dark or clearly light tone (space for a clock). One single empty seat stands exactly in the horizontal centre, "
"seen from the front, about 60% of the picture wide, its broad flat seat surface at 60% of the picture height, empty, nothing lying on it. "
"The bottom 22% is plain simple ground with no objects (space for buttons). Few props, only beside the seat. "
"No animals, no cat, no people, no text, no letters, no frame, no border, no user interface. ")
S={
"glade":"Bright morning forest clearing by a small lake: soft blue sky with a few chalky clouds, rounded pine trees, distant hazy hills. The seat is a wide low tree stump with a flat mossy-green round cushion on top. To the left a tiny stone fire pit with a red enamel kettle, to the right a small cream canvas tent far behind and a lantern. Grass with a few daisies.",
"rain":"Cozy living room on a rainy day: a huge window fills the upper half, behind it pale grey-blue rain streaks and blurry green garden. Warm terracotta wall, honey wooden floor. The seat is a wide plump moss-green armchair with low arms. Left: a big potted monstera. Right: a floor lamp with a glowing pleated peach shade and a small stack of books. Round lilac rug.",
"roof":"Sunny rooftop terrace above an old town: pastel tiled roofs and chimneys far below at the horizon, big warm peach-and-turquoise sky with one puffy cloud. The seat is a wide low coral-red outdoor sofa cushion bench. Left: clay pots with tomatoes and lavender. Right: a string of little laundry and an orange-and-white parasol folded. Warm pale stone floor.",
"cloud":"Dreamy daytime sky world: the ground is a big soft creamy cloud, sky turquoise to buttery yellow, two tiny striped hot-air balloons and a paper kite far away. The seat is a wide low violet velvet armchair with short wooden legs standing on the cloud. Left: a small ladder going down through the cloud. Right: a crooked street lamp with a little sun inside instead of a bulb.",
"train":"Inside an old cozy train compartment on an autumn day: a very wide window in the upper half shows golden fields, orange trees and a pale blue sky. Dark-green wooden panels, brass details, small curtains. The seat is a wide mustard velvet train bench cushion with rounded back. Left: a small folding table with a glass of tea in a metal holder. Right: a brown vintage suitcase with a knitted scarf. Patterned burgundy carpet floor.",
"snow":"Sunny snowy morning at a wooden cabin yard: pale pink and light blue sky, snow-covered fir trees, a small red cabin with smoke far behind, soft falling snowflakes. The seat is a wide low wooden sled-bench covered with a fluffy cream sheepskin and a red knitted plaid. Left: a pair of old skis and a small lantern in the snow. Right: a little fir tree with warm lights. Clean lilac-white snow ground.",
}
def gen(k,model,size):
    b=json.dumps({"model":model,"prompt":STYLE+"SCENE: "+S[k],"n":1,"size":size}).encode()
    r=urllib.request.Request("https://anymodel.org/v1/images/generations",b,{"Content-Type":"application/json","Authorization":"Bearer x","User-Agent":"curl/8"})
    t=time.time()
    try:
        d=json.load(urllib.request.urlopen(r,timeout=280))
        x=d["data"][0]
        raw=base64.b64decode(x["b64_json"]) if x.get("b64_json") else urllib.request.urlopen(x["url"],timeout=60).read()
        f=f"{k}__{model.replace('/','_')}.png"; open(f,"wb").write(raw); print(k,model,"ok",len(raw),round(time.time()-t))
    except urllib.error.HTTPError as e: print(k,model,e.code,e.read()[:300])
    except Exception as e: print(k,model,repr(e)[:300])
if __name__=="__main__": gen(*sys.argv[1:4])
