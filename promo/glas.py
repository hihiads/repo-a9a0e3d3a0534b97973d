# Free Croatian voices that run on this machine: Supertonic 3 (open weights, OpenRAIL-M, no key, no quota). build.py uses them unless spec.json has "tts":"11" (ElevenLabs).
# The licence wants the description to say that the voice is machine made.
import os, wave, numpy as np, govor
CAST=dict(narator=('M2',1.05),decko=('M1',1.08),cura=('F2',1.0),baka=('F5',.96))   # voice, speed
R='Supertone/supertonic-3/resolve/main/'; _t=None
FILES={'onnx/duration_predictor.onnx':3700147,'onnx/text_encoder.onnx':36416150,'onnx/tts.json':8253,'onnx/unicode_indexer.json':277676,'onnx/vector_estimator.onnx':256534781,'onnx/vocoder.onnx':101424195,**{f'voice_styles/{v}.json':0 for v,_ in CAST.values()}}
def record(voice,text,n,f):   # one take of one line -> wav; n is the seed, so a take can be repeated
    global _t
    if not _t:
        from supertonic import TTS
        for p,size in FILES.items(): govor.fetch('st/'+p,R+p,size)
        _t=TTS(model_dir=govor.M+'st',auto_download=False)
    v,speed=CAST[voice]; np.random.seed(n); x=_t.synthesize(text,voice_style=_t.get_voice_style(v),lang='hr',total_steps=16,speed=speed)[0][0]
    with wave.open(f,'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(_t.sample_rate); w.writeframes((x/np.abs(x).max()*.9*32767).astype(np.int16).tobytes())
