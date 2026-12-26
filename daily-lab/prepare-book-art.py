"""Create an isolated recipe-book preview. Never deploy the review art."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("materials",type=Path,help="Directory with mapping.csv and Source")
    parser.add_argument("output",type=Path,help="New local staging directory outside source and repository")
    args=parser.parse_args()
    web=Path(__file__).resolve().parent
    source=args.materials.resolve()
    output=args.output.resolve()
    if output.exists() or any(output==root or root in output.parents for root in (source,web.parent)):
        raise ValueError("Choose a fresh independent directory")
    # Reuse the full SHA and file-type validation in the artist preview builder.
    # Its name-bearing index remains in a private temporary directory.
    with tempfile.TemporaryDirectory(prefix='cookbook-',dir=output.parent) as scratch:
        tmp=Path(scratch)/"verified"
        subprocess.run([sys.executable,"-B",str(web/"prepare-review.py"),str(source),str(tmp)],check=True)
        ui=tmp/"daily-lab"
        art=ui/"review-tiles"
        index=json.loads((art/"index.json").read_text(encoding="utf-8"))
        files={k:{key:v[key] for key in ("file","recipe","material")} for k,v in index.items()}
        target=output/"daily-lab"
        dst=target/"review-tiles"
        dst.mkdir(parents=True,exist_ok=False)
        for name in ("index.html","daily.css","daily.js"):
            shutil.copyfile(ui/name,target/name)
        for entry in files.values():
            path=entry["file"]
            shutil.copyfile(art/path,dst/path)
        (dst/"book.json").write_text(json.dumps(files,ensure_ascii=False),encoding="utf-8")
    print("Open /daily-lab/?art=book on the local review server.")


if __name__=="__main__":
    main()
