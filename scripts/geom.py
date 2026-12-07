import json, math
def q2yaw(q): return math.degrees(2*math.atan2(q["z"], q["w"]))
def rot(q, v):
    # rotate vector v by quaternion q
    x,y,z,w=q["x"],q["y"],q["z"],q["w"]; vx,vy,vz=v["x"],v["y"],v["z"]
    tx=2*(y*vz-z*vy); ty=2*(z*vx-x*vz); tz=2*(x*vy-y*vx)
    return {"x":vx+w*tx+(y*tz-z*ty),"y":vy+w*ty+(z*tx-x*tz),"z":vz+w*tz+(x*ty-y*tx)}
def world(o, local):
    t=o["transform"]; r=rot(t["rotation"], local)
    return {k: round(r[k]+t["translation"][k],1) for k in "xyz"}
def pts(o):
    return [(p["properties"]["Location"]["value"], p["properties"]["LeaveTangent"]["value"]) for p in o["properties"]["mSplineData"]["values"]]
