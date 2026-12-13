import importlib.util
import json
import pathlib
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
ASSEMBLER = ROOT / "website/cinema/assemble.py"
spec = importlib.util.spec_from_file_location("assemble", ASSEMBLER)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class CinemaTest(unittest.TestCase):
    def test_assemble(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            clips = root / "clips"
            clips.mkdir()
            for i in range(2):
                cmd = ["ffmpeg","-v","error","-f","lavfi","-i","color=c=blue:s=320x240:r=24"]
                if i:
                    cmd += ["-f","lavfi","-i","sine=frequency=440:sample_rate=48000"]
                cmd += ["-t","3","-c:v","libx264","-pix_fmt","yuv420p",str(clips/f"{i}.mp4")]
                subprocess.run(cmd,check=True)
            p = {"schema":"cinemaswarm-v1","ratio":"16:9","shots":[{"seconds":3,"file":f"{i}.mp4","approved":True} for i in range(2)]}
            manifest = root/"project.json"
            manifest.write_text(json.dumps(p))
            result = root/"film.mp4"
            subprocess.run(["python3",str(ASSEMBLER),str(manifest),str(clips),str(result)],check=True)
            info = json.loads(subprocess.check_output(["ffprobe","-v","error","-show_format","-show_streams","-of","json",str(result)]))
            self.assertAlmostEqual(float(info["format"]["duration"]),6,delta=.2)
            video = next(s for s in info["streams"] if s["codec_type"]=="video")
            self.assertEqual((video["width"],video["height"]),(1280,720))
            self.assertTrue(any(s["codec_type"]=="audio" for s in info["streams"]))
            p["shots"][0]["approved"]=False
            with self.assertRaises(ValueError): module.validate(p,clips)
            p["shots"][0].update(approved=True,file="../film.mp4")
            with self.assertRaises(ValueError): module.validate(p,clips)

if __name__ == "__main__":
    unittest.main()
