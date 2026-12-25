"""Build a separate, local-only copy of the daily lab. Do not publish the review artwork."""
from pathlib import Path
import argparse
import csv
import hashlib
import json
import re
import shutil

def checked(condition, reason):
    if not condition:
        raise ValueError(reason)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("materials",type=Path,help="Directory containing mapping.csv and the original Source folder")
    parser.add_argument("output",type=Path,help="New local staging directory, outside the repository")
    args=parser.parse_args()
    src=args.materials.resolve()
    site=args.output.resolve()
    web=Path(__file__).resolve().parent
    for root in (web.parent,src):
        checked(site!=root and root not in site.parents, "Choose a fresh, separate staging directory")
    checked(not site.exists(), "Staging directory already exists")
    data=(src/"Source").resolve()
    checked(data.parent==src,"Unexpected source folder")
    index={}
    plans=[]
    with (src/"mapping.csv").open(encoding="utf-8-sig",newline="") as f:
        for row in csv.DictReader(f):
            step=row["단계 ID"]
            image=(data/row["원장 파일명"]).resolve()
            ext=image.suffix.lower()
            checked(re.fullmatch(r"R[0-9]{3}_L[0-5]",step) and step not in index,"Bad or repeated stage")
            checked(ext in {".jpg",".png"} and image.parent==data,"Unexpected resource")
            raw=image.read_bytes()
            digest=hashlib.sha256(raw).hexdigest()
            checked(len(raw)==int(row["바이트"]) and digest==row["SHA256"],"Source mismatch "+step)
            checked(raw.startswith(b"\x89PNG\r\n\x1a\n" if ext==".png" else b"\xff\xd8\xff"),"Invalid image")
            filename=step+ext
            index[step]={"name":row["표시명"],"file":filename,"recipe":row["주문"],"material":"MAT_"+row["주문"]}
            plans.append((image,filename,digest))
    checked(len(index)==284 and len({s["recipe"] for s in index.values()})==100,"Expected dc18 release table")
    ui=site/"daily-lab"
    dst=ui/"review-tiles"
    dst.mkdir(parents=True,exist_ok=False)
    for name in ("index.html","daily.css","daily.js"):
        shutil.copyfile(web/name,ui/name)
    for image,filename,digest in plans:
        file=dst/filename
        shutil.copyfile(image,file)
        checked(hashlib.sha256(file.read_bytes()).hexdigest()==digest,"Copy mismatch "+filename)
    (dst/"index.json").write_text(json.dumps(index,ensure_ascii=False),encoding="utf-8")
    print("Verified",len(index),"review tiles in",ui)

if __name__=="__main__":
    main()
