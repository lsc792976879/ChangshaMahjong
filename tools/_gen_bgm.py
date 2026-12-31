import numpy as np, wave, os

SR = 22050
DUR = 16.0          # 16s，60BPM 下正好 16 拍，可无缝循环
N = int(SR * DUR)
t = np.arange(N) / SR

# 五声音阶 C 宫：C D E G A
NOTE = {'C4':261.63,'D4':293.66,'E4':329.63,'G4':392.00,'A4':440.00,
        'C5':523.25,'D5':587.33,'E5':659.26,'G5':783.99,'A5':880.00,
        'C3':130.81,'G3':196.00,'A3':220.00}

def pluck(freq, start, amp=0.20, dur=1.6):
    n0 = int(start * SR)
    n1 = min(N, int((start + dur) * SR))
    tt = np.arange(n1 - n0) / SR
    # 古筝式拨弦：基频 + 2次/3次谐波，指数衰减
    env = np.exp(-tt * 2.6)
    w = (np.sin(2*np.pi*freq*tt)
         + 0.5*np.sin(2*np.pi*2*freq*tt)
         + 0.22*np.sin(2*np.pi*3*freq*tt))
    w *= env
    w *= 0.3 * (1 - np.exp(-tt*400))   # 快攻
    out[n0:n1] += (amp * w).astype(np.float32)

out = np.zeros(N, dtype=np.float32)

# 低音铺底：每小节换一个根音，柔和正弦 + 慢包络
def pad(freq, start, dur=4.0, amp=0.05):
    n0 = int(start * SR); n1 = min(N, int((start+dur)*SR))
    tt = np.arange(n1-n0)/SR
    env = 0.5*(1 - np.cos(2*np.pi*tt/dur))          # 每小节淡入淡出
    out[n0:n1] += (amp * env * np.sin(2*np.pi*freq*tt)).astype(np.float32)
    out[n0:n1] += (amp*0.6 * env * np.sin(2*np.pi*freq*1.5*tt)).astype(np.float32)

# 16 拍 = 4 小节，每拍 1s
beats = 16
melody = [
    ('C5',0),('E5',1),('G5',2),('A5',3),
    ('G5',4),('E5',5),('D5',6),('C5',7),
    ('D5',8),('E5',9),('G5',10),('E5',11),
    ('A4',12),('C5',13),('D5',14),('G4',15),
]
bass = [('C3',0),('G3',4),('A3',8),('G3',12)]

for name, beat in melody:
    pluck(NOTE[name], beat * 1.0, amp=0.16)
    # 每拍加一个很轻的同度回声，制造空间感
    if beat % 2 == 0:
        pluck(NOTE[name], beat * 1.0 + 0.25, amp=0.05, dur=1.0)
for name, beat in bass:
    pad(NOTE[name], beat * 1.0, dur=4.0, amp=0.045)

# 归一化到 -6 dB 左右，避免盖过语音
peak = np.max(np.abs(out))
if peak > 0:
    out = out / peak * 0.5

pcm = (out * 32767).astype(np.int16)
path = r'D:\develop\澧县狂欢麻将\client\assets\audio\bgm.wav'
with wave.open(path, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print('BGM written:', path, os.path.getsize(path), 'bytes', f'{DUR}s')
