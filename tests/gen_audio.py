#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate the WeiweiSub Chinese test audio with edge-tts (reproducible).

Outputs (tests/audio/):
  zh_full_xiaoxiao.mp3 / .16k.wav   44.5 s, 7 sentences, digits + English
  zh_short_xiaoxiao.mp3 / .16k.wav   6.2 s, 2 sentences
  zh_full_yunxi.mp3 / .16k.wav      40.2 s, alternate male voice (backup)

Requires: edge-tts (7.3.1 tested), ffmpeg. Network access to Microsoft TTS.
Usage: python tests/gen_audio.py
"""
import asyncio
import os
import re
import subprocess

import edge_tts

HERE = os.path.dirname(os.path.abspath(__file__))
ADIR = os.path.join(HERE, "audio")
FF = os.environ.get("FFMPEG", r"C:\Users\tangliming\AppData\Roaming\Python\Python313\Scripts\ffmpeg.exe")

LONG = (
    "大家好，欢迎收听本期节目。今天我们来聊一聊人工智能如何改变我们的日常生活。"
    "根据最新的统计，2025 年全球智能手机的出货量已经超过了 12 亿部。"
    "很多人每天早上做的第一件事，就是打开手机查看消息。"
    "比如我常用的 AI 助手，可以帮我在 3 分钟内整理好一份会议纪要。"
    "当然，技术并不是万能的，我们仍然需要保持独立思考。"
    "另外，有 60% 的受访者表示，他们更愿意用语音来搜索信息。"
    "希望今天的分享能对你有所帮助，我们下期再见。"
)
SHORT = "大家好，欢迎来到本期节目。今天我们来聊一聊人工智能。"


async def gen(text, voice, rate, out_mp3):
    await edge_tts.Communicate(text, voice, rate=rate).save(out_mp3)


async def main():
    os.makedirs(ADIR, exist_ok=True)
    await gen(LONG, "zh-CN-XiaoxiaoNeural", "-4%", os.path.join(ADIR, "zh_full_xiaoxiao.mp3"))
    await gen(SHORT, "zh-CN-XiaoxiaoNeural", "-4%", os.path.join(ADIR, "zh_short_xiaoxiao.mp3"))
    await gen(LONG, "zh-CN-YunxiNeural", "-2%", os.path.join(ADIR, "zh_full_yunxi.mp3"))
    for base in ["zh_full_xiaoxiao", "zh_short_xiaoxiao", "zh_full_yunxi"]:
        mp3 = os.path.join(ADIR, base + ".mp3")
        wav = os.path.join(ADIR, base + ".16k.wav")
        subprocess.run([FF, "-y", "-loglevel", "error", "-i", mp3, "-ar", "16000", "-ac", "1",
                        "-c:a", "pcm_s16le", wav], check=True)
        err = subprocess.run([FF, "-i", mp3], capture_output=True, text=True).stderr
        m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", err)
        d = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else -1
        print(f"{base}: mp3 {os.path.getsize(mp3)} B, wav {os.path.getsize(wav)} B, duration {d:.2f} s")


if __name__ == "__main__":
    asyncio.run(main())
