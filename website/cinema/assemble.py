#!/usr/bin/env python3
"""Assemble approved local video shots. No network or paid services."""
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile

def run(args):
    return subprocess.run(args, check=True, text=True, capture_output=True).stdout

def validate(project, folder):
    if project.get("schema") != "cinemaswarm-v1":
        raise ValueError("Unsupported project schema")
    shots = project.get("shots")
    if not isinstance(shots, list) or not 1 <= len(shots) <= 1200:
        raise ValueError("Invalid shot list")
    total = 0
    result = []
    for shot in shots:
        seconds = shot.get("seconds")
        name = shot.get("file")
        if type(seconds) is not int or not 1 <= seconds <= 15 or shot.get("approved") is not True:
            raise ValueError("Every shot needs approval and a duration of 1–15 seconds")
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Missing clip filename")
        clip = (folder / name).resolve()
        if not clip.is_relative_to(folder) or not clip.is_file():
            raise ValueError("Missing clip or path outside the clips folder: " + name)
        result.append((clip, seconds))
        total += seconds
    if total > 1200:
        raise ValueError("Film exceeds 20 minutes")
    return result

def main():
    if len(sys.argv) != 4:
        raise ValueError("Usage: python assemble.py project.json clips film.mp4")
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise ValueError(tool + " must be installed on PATH")
    manifest, folder, output = map(pathlib.Path, sys.argv[1:])
    folder, output = folder.resolve(), output.resolve()
    if output.suffix.lower() != ".mp4" or output.exists():
        raise ValueError("Choose a new .mp4 output filename")
    project = json.loads(manifest.read_text(encoding="utf-8"))
    shots = validate(project, folder)
    w,h = (720,1280) if project.get("ratio") == "9:16" else (1280,720)
    with tempfile.TemporaryDirectory(prefix="cinemaswarm-") as tmp:
        temp = pathlib.Path(tmp)
        for i,(clip,seconds) in enumerate(shots):
            info = json.loads(run(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(clip)]))
            streams = info.get("streams",[])
            video = next((s for s in streams if s.get("codec_type")=="video" and not s.get("disposition",{}).get("attached_pic")),None)
            if not video:
                raise ValueError("No video stream: "+clip.name)
            duration = float(video.get("duration") or info.get("format",{}).get("duration") or 0)
            if duration + 0.05 < seconds:
                raise ValueError("Clip is shorter than planned: "+clip.name)
            has_audio = any(s.get("codec_type")=="audio" for s in streams)
            cmd=["ffmpeg","-nostdin","-v","error","-i",str(clip)]
            if not has_audio:
                cmd += ["-f","lavfi","-i","anullsrc=r=48000:cl=stereo"]
            cmd += ["-map","0:"+str(video["index"]),"-map","0:a:0" if has_audio else "1:a:0","-t",str(seconds),"-vf",f"scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24","-af","apad","-c:v","libx264","-preset","fast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-ar","48000","-ac","2",str(temp/f"shot{i:04}.mp4")]
            run(cmd)
            print(f"Normalized shot {i+1}/{len(shots)}",flush=True)
        listing=temp/"concat.txt"
        listing.write_text("".join(f"file shot{i:04}.mp4\n" for i in range(len(shots))),encoding="utf-8")
        run(["ffmpeg","-nostdin","-v","error","-f","concat","-safe","1","-i",str(listing),"-c","copy","-movflags","+faststart","-n",str(output)])
    print("Saved",output)

if __name__=="__main__":
    try:
        main()
    except (ValueError,OSError,KeyError,TypeError,subprocess.CalledProcessError) as e:
        print(getattr(e,"stderr",None) or str(e),file=sys.stderr)
        sys.exit(1)
